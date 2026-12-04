/**
 * WebP EXIF/GPS editor.
 *
 * Writes a real RIFF "EXIF" chunk (produced by piexifjs, byte-identical
 * EXIF to what the JPEG writer embeds) into the WebP container. Existing
 * EXIF chunks are replaced; XMP, ICCP, ALPH, VP8/VP8L/VP8X, ANIM/ANMF and
 * every other chunk are copied byte-for-byte. When the file has no VP8X
 * chunk, one is created (with correct canvas dimensions) and its EXIF
 * presence flag set, per the WebP container spec.
 *
 * The original File is never modified; the result is a fresh Blob.
 * Verification contract: see verifyEdit.ts.
 */

import { walkRiffChunks, type RiffChunk } from "@/lib/image/containers";
import { findEditableField } from "./editable-fields";
import {
  applyEditsToDict,
  dumpExifBytes,
  loadExifDictFromExifBytes,
  EditError,
  readEditableValuesFromExifBytes,
  toUint8Array,
  type FieldEdits,
  type PiexifDict,
} from "./jpeg-editor";
import { editXmpPacket, readXmpValues } from "./xmp-editor";

// ---------------------------------------------------------------------------
// Prefill
// ---------------------------------------------------------------------------

/**
 * Reads the current editable values from a WebP's EXIF chunk as display
 * strings. Missing fields are absent from the result (no fabrication).
 */
export function readWebpEditableValues(buffer: ArrayBuffer): Record<string, string> {
  const exifPayload = findExifPayload(new Uint8Array(buffer));
  if (!exifPayload) return {};
  return readEditableValuesFromExifBytes(exifPayload);
}

function findExifPayload(data: Uint8Array): Uint8Array | null {
  const chunks = walkRiffChunks(data);
  if (!chunks) return null;
  const exif = chunks.find((c) => c.fourcc === "EXIF");
  if (!exif) return null;
  return data.subarray(exif.start + 8, exif.end);
}

// ---------------------------------------------------------------------------
// Applying edits
// ---------------------------------------------------------------------------

/** libwebp VP8X flag bits: animation 0x02, XMP 0x04, EXIF 0x08, alpha 0x10, ICC 0x20. */
const VP8X_EXIF_FLAG = 0x08;

/**
 * Applies EXIF/GPS edits to a WebP and returns the rewritten bytes. All
 * chunks other than the EXIF chunk are copied byte-for-byte.
 */
export function applyWebpEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const key of Object.keys(edits)) {
    const def = findEditableField(key);
    if (!def || def.ifd === undefined) {
      throw new EditError(`"${key}" is not an editable field for WebP.`);
    }
  }

  const data = toUint8Array(buffer);
  const chunks = walkRiffChunks(data);
  if (!chunks) {
    throw new EditError("This file is not a structurally valid WebP (RIFF) file.");
  }

  // Load the existing EXIF dictionary (or start clean) and apply the edits.
  const exifChunk = chunks.find((c) => c.fourcc === "EXIF");
  let dict: PiexifDict;
  if (exifChunk) {
    const loaded = loadExifDictFromExifBytes(
      data.subarray(exifChunk.start + 8, exifChunk.end)
    );
    if (!loaded) {
      throw new EditError(
        "The existing EXIF chunk could not be parsed, so it cannot be edited safely."
      );
    }
    dict = loaded;
  } else {
    dict = { "0th": {}, Exif: {}, GPS: {} };
  }
  applyEditsToDict(dict, edits);
  const exifBytes = dumpExifBytes(dict);
  const exifChunkBytes = buildRiffChunk("EXIF", exifBytes);

  // Rebuild the RIFF container.
  const hasVp8x = chunks.some((c) => c.fourcc === "VP8X");
  const parts: Uint8Array[] = [data.subarray(0, 12)]; // RIFF header + WEBP form type

  if (!hasVp8x) {
    // VP8X must be the first chunk when present; create it with the real
    // canvas dimensions and the EXIF flag set.
    const canvas = readCanvasSize(data, chunks);
    if (!canvas) {
      throw new EditError(
        "The image dimensions could not be read from the coded chunk, so EXIF cannot be added."
      );
    }
    parts.push(buildVp8xChunk(canvas.width, canvas.height, VP8X_EXIF_FLAG));
  }

  for (const chunk of chunks) {
    if (chunk.fourcc === "EXIF") continue; // replaced below
    if (chunk.fourcc === "VP8X") {
      const modified = new Uint8Array(
        data.subarray(chunk.start, chunk.paddedEnd)
      );
      modified[8] |= VP8X_EXIF_FLAG; // flag byte is the first payload byte
      parts.push(modified);
      continue;
    }
    parts.push(data.subarray(chunk.start, chunk.paddedEnd));
  }
  // EXIF goes at the end, after the image data (libwebp convention).
  parts.push(exifChunkBytes);

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  // Rewrite the RIFF size (bytes after the 8-byte RIFF header).
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

// ---------------------------------------------------------------------------
// XMP chunk editing
// ---------------------------------------------------------------------------

/** libwebp VP8X flag bits: animation 0x02, XMP 0x04, EXIF 0x08, alpha 0x10, ICC 0x20. */
const VP8X_XMP_FLAG = 0x04;

/** Finds and decodes the "XMP " RIFF chunk of a WebP (null if absent). */
export function findWebpXmpPacket(data: Uint8Array): string | null {
  const chunks = walkRiffChunks(data);
  if (!chunks) return null;
  const xmp = chunks.find((c) => c.fourcc === "XMP ");
  if (!xmp) return null;
  return new TextDecoder("utf-8").decode(
    data.subarray(xmp.start + 8, xmp.end)
  );
}

/**
 * Reads the current XMP-editable values from a WebP as display strings.
 * Missing fields are absent from the result (no fabrication).
 */
export function readWebpXmpEditableValues(
  buffer: ArrayBuffer | Uint8Array
): Record<string, string> {
  const data = toUint8Array(buffer);
  const packet = findWebpXmpPacket(data);
  if (packet === null) return {};
  return readXmpValues(packet);
}

/**
 * Applies XMP edits to a WebP and returns the rewritten bytes. The
 * "XMP " RIFF chunk is replaced in place (or appended at the end), the
 * VP8X XMP-presence flag is kept set, and every other chunk — including
 * the coded pixel data — is copied byte-for-byte.
 */
export function applyWebpXmpEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const key of Object.keys(edits)) {
    const def = findEditableField(key);
    if (!def || def.xmpProp === undefined) {
      throw new EditError(`"${key}" is not an XMP-editable field.`);
    }
  }

  const data = toUint8Array(buffer);
  const chunks = walkRiffChunks(data);
  if (!chunks) {
    throw new EditError("This file is not a structurally valid WebP (RIFF) file.");
  }

  const existingPacket = findWebpXmpPacket(data);
  const newPacket = editXmpPacket(existingPacket, edits);
  const xmpChunkBytes = buildRiffChunk("XMP ", new TextEncoder().encode(newPacket));

  const hasVp8x = chunks.some((c) => c.fourcc === "VP8X");
  const parts: Uint8Array[] = [data.subarray(0, 12)];

  if (!hasVp8x) {
    const canvas = readCanvasSize(data, chunks);
    if (!canvas) {
      throw new EditError(
        "The image dimensions could not be read from the coded chunk, so XMP cannot be added."
      );
    }
    parts.push(buildVp8xChunk(canvas.width, canvas.height, VP8X_XMP_FLAG));
  }

  for (const chunk of chunks) {
    if (chunk.fourcc === "XMP ") {
      parts.push(xmpChunkBytes); // replaced in place
      continue;
    }
    if (chunk.fourcc === "VP8X") {
      const modified = new Uint8Array(
        data.subarray(chunk.start, chunk.paddedEnd)
      );
      modified[8] |= VP8X_XMP_FLAG;
      parts.push(modified);
      continue;
    }
    parts.push(data.subarray(chunk.start, chunk.paddedEnd));
  }
  if (!chunks.some((c) => c.fourcc === "XMP ")) {
    parts.push(xmpChunkBytes); // appended after the image data
  }

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

// ---------------------------------------------------------------------------
// RIFF primitives
// ---------------------------------------------------------------------------

function buildRiffChunk(fourcc: string, payload: Uint8Array): Uint8Array {
  const padded = payload.length % 2 === 1;
  const out = new Uint8Array(8 + payload.length + (padded ? 1 : 0));
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = fourcc.charCodeAt(i);
  view.setUint32(4, payload.length, true);
  out.set(payload, 8);
  return out;
}

function buildVp8xChunk(width: number, height: number, flags: number): Uint8Array {
  const payload = new Uint8Array(10);
  payload[0] = flags;
  // Canvas size minus one, as unsigned 24-bit little-endian.
  payload[4] = (width - 1) & 0xff;
  payload[5] = ((width - 1) >> 8) & 0xff;
  payload[6] = ((width - 1) >> 16) & 0xff;
  payload[7] = (height - 1) & 0xff;
  payload[8] = ((height - 1) >> 8) & 0xff;
  payload[9] = ((height - 1) >> 16) & 0xff;
  return buildRiffChunk("VP8X", payload);
}

/**
 * Reads the canvas dimensions from the coded chunk (VP8 lossy or VP8L
 * lossless) of a simple WebP file.
 */
export function readCanvasSize(
  data: Uint8Array,
  chunks: RiffChunk[]
): { width: number; height: number } | null {
  for (const chunk of chunks) {
    const payloadStart = chunk.start + 8;
    if (chunk.fourcc === "VP8 ") {
      // Frame tag (3 bytes) + sync code 0x9d 0x01 0x2a, then 16-bit sizes.
      const base = payloadStart + 3;
      if (
        chunk.end - payloadStart >= 10 &&
        data[base] === 0x9d &&
        data[base + 1] === 0x01 &&
        data[base + 2] === 0x2a
      ) {
        const width = data[payloadStart + 6] | (data[payloadStart + 7] << 8);
        const height = data[payloadStart + 8] | (data[payloadStart + 9] << 8);
        return { width: width & 0x3fff, height: height & 0x3fff };
      }
    } else if (chunk.fourcc === "VP8L") {
      // Signature 0x2f, then 14-bit width-1 and height-1 packed in 4 bytes.
      if (chunk.end - payloadStart >= 5 && data[payloadStart] === 0x2f) {
        const bits =
          data[payloadStart + 1] |
          (data[payloadStart + 2] << 8) |
          (data[payloadStart + 3] << 16) |
          (data[payloadStart + 4] << 24);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >>> 14) & 0x3fff) + 1,
        };
      }
    }
  }
  return null;
}
