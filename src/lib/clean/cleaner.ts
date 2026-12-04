/**
 * Metadata cleaner.
 *
 * Rebuilds JPEG / PNG / WebP containers without metadata-carrying segments
 * and chunks. Pixels are copied byte-for-byte — no re-encoding, so quality
 * is untouched. The source File is never modified; the result is a fresh
 * Blob the user downloads.
 *
 * Preserved by design (disclosed in the format registry): ICC color
 * profiles, JFIF headers, and structural/decoding data.
 */

import {
  jpegSegmentName,
  walkJpegSegments,
  walkPngChunks,
  walkRiffChunks,
} from "@/lib/image/containers";

export class CleanError extends Error {
  /** Brand used for reliable detection across module/chunk boundaries. */
  readonly brand = "CleanError";
}

/** Detects CleanError reliably even if instanceof fails across chunks. */
export function isCleanError(error: unknown): error is CleanError {
  return (
    error instanceof CleanError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { brand?: unknown }).brand === "CleanError")
  );
}

export interface CleanResult {
  blob: Blob;
  mimeType: string;
  /** Human-readable list of what was removed. */
  removed: string[];
  /** Human-readable list of what was deliberately kept. */
  kept: string[];
}

export function isFormatCleanable(format: string): boolean {
  return format === "jpeg" || format === "png" || format === "webp";
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

/** APP segments and comments are metadata; these structural ones are kept. */
const JPEG_KEEP_SEGMENTS = new Set([0xe0, 0xe2, 0xee]);

function cleanJpeg(data: Uint8Array, mimeType: string): CleanResult {
  const walk = walkJpegSegments(data);
  if (!walk) {
    throw new CleanError("This file is not a structurally valid JPEG.");
  }

  const removed = new Set<string>();
  const kept = new Set<string>();
  const parts: Uint8Array[] = [data.subarray(0, 2)]; // SOI

  for (const seg of walk.segments) {
    const isMetadata =
      seg.marker >= 0xe0 && seg.marker <= 0xef && !JPEG_KEEP_SEGMENTS.has(seg.marker);
    const isComment = seg.marker === 0xfe;
    if (isMetadata || isComment) {
      removed.add(jpegSegmentName(seg.marker));
    } else if (seg.marker !== 0xda) {
      kept.add(jpegSegmentName(seg.marker));
      parts.push(data.subarray(seg.start, seg.end));
    }
  }

  if (walk.sosStart !== null) {
    // Copy scan header + entropy-coded data + EOI verbatim.
    parts.push(data.subarray(walk.sosStart, data.length));
    if (!walk.hasEoi) {
      throw new CleanError("JPEG scan data is truncated; refusing to clean.");
    }
  } else if (!walk.hasEoi) {
    throw new CleanError("JPEG structure is incomplete; refusing to clean.");
  }

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }

  return {
    blob: new Blob([out], { type: mimeType }),
    mimeType,
    removed: [...removed].sort(),
    kept: [...kept].sort(),
  };
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

const PNG_DROP_CHUNKS = new Set([
  "tEXt",
  "zTXt",
  "iTXt",
  "eXIf",
  "caBX", // C2PA / Content Credentials
  "tIME",
]);

function cleanPng(data: Uint8Array, mimeType: string): CleanResult {
  const chunks = walkPngChunks(data);
  if (!chunks) {
    throw new CleanError("This file is not a structurally valid PNG.");
  }

  const removed = new Set<string>();
  const kept = new Set<string>();
  const parts: Uint8Array[] = [data.subarray(0, 8)]; // PNG signature

  for (const chunk of chunks) {
    if (PNG_DROP_CHUNKS.has(chunk.type)) {
      removed.add(`PNG ${chunk.type} chunk`);
    } else {
      kept.add(chunk.type);
      parts.push(data.subarray(chunk.start, chunk.end));
    }
  }

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }

  return {
    blob: new Blob([out], { type: mimeType }),
    mimeType,
    removed: [...removed].sort(),
    kept: [...kept].sort(),
  };
}

// ---------------------------------------------------------------------------
// WebP (RIFF)
// ---------------------------------------------------------------------------

const WEBP_DROP_CHUNKS = new Set(["EXIF", "XMP ", "c2pa"]);

/** libwebp VP8X flag bits: animation 0x02, XMP 0x04, EXIF 0x08, alpha 0x10, ICC 0x20. */
const VP8X_XMP_FLAG = 0x04;
const VP8X_EXIF_FLAG = 0x08;

function cleanWebp(data: Uint8Array, mimeType: string): CleanResult {
  const chunks = walkRiffChunks(data);
  if (!chunks) {
    throw new CleanError("This file is not a structurally valid WebP (RIFF) file.");
  }

  const removed = new Set<string>();
  const kept = new Set<string>();
  const parts: Uint8Array[] = [data.subarray(0, 12)]; // RIFF header + WEBP form type

  for (const chunk of chunks) {
    if (WEBP_DROP_CHUNKS.has(chunk.fourcc)) {
      removed.add(`WebP ${chunk.fourcc.trim()} chunk`);
      continue;
    }
    kept.add(chunk.fourcc.trim());
    parts.push(data.subarray(chunk.start, chunk.paddedEnd));
  }

  if (removed.size === 0) {
    // Nothing to strip; return the original bytes unchanged.
    return {
      blob: new Blob([data], { type: mimeType }),
      mimeType,
      removed: [],
      kept: [...kept].sort(),
    };
  }

  // Clear the EXIF/XMP presence bits in a kept VP8X chunk (flag byte is the
  // first payload byte) and rewrite the RIFF size.
  const out = new Uint8Array(total(parts));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  if (out.length > 12 + 9 && String.fromCharCode(out[12], out[13], out[14], out[15]) === "VP8X") {
    out[20] &= ~(VP8X_XMP_FLAG | VP8X_EXIF_FLAG);
  }
  new DataView(out.buffer).setUint32(4, out.length - 8, true);

  return {
    blob: new Blob([out], { type: mimeType }),
    mimeType,
    removed: [...removed].sort(),
    kept: [...kept].sort(),
  };
}

function total(parts: Uint8Array[]): number {
  return parts.reduce((n, p) => n + p.length, 0);
}

// ---------------------------------------------------------------------------

export function cleanMetadata(
  buffer: ArrayBuffer,
  format: string,
  mimeType: string
): CleanResult {
  const data = new Uint8Array(buffer);
  switch (format) {
    case "jpeg":
      return cleanJpeg(data, mimeType);
    case "png":
      return cleanPng(data, mimeType);
    case "webp":
      return cleanWebp(data, mimeType);
    default:
      throw new CleanError(
        `Metadata cleaning is not implemented for ${format.toUpperCase()} yet.`
      );
  }
}
