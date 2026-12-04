/**
 * PNG text-metadata editor.
 *
 * Writes real PNG text chunks (tEXt for Latin-1-safe values, iTXt with
 * UTF-8 otherwise) and removes existing tEXt/iTXt/zTXt chunks whose
 * keyword is being edited. Every other chunk — IHDR, PLTE, IDAT, eXIf,
 * caBX (C2PA), tIME, XMP iTXt not being edited — is copied byte-for-byte,
 * so pixels, ICC profiles, and unrelated metadata are untouched. The
 * original File is never modified; the result is a fresh Blob.
 *
 * Verification contract: see verifyEdit.ts (the edited bytes are re-walked
 * and every edit is confirmed present before a download is offered).
 */

import { walkPngChunks } from "@/lib/image/containers";
import {
  findEditableField,
  getEditableFieldsForFormat,
  type EditableFieldDef,
} from "./editable-fields";
import {
  EditError,
  applyEditsToDict,
  dumpExifBytes,
  loadExifDictFromExifBytes,
  readEditableValuesFromExifBytes,
  toUint8Array,
  type FieldEdits,
  type PiexifDict,
} from "./jpeg-editor";
import { editXmpPacket, readXmpValues } from "./xmp-editor";

// ---------------------------------------------------------------------------
// Text chunk decoding (tEXt / iTXt) — used for prefill and verification
// ---------------------------------------------------------------------------

const PNG_TEXT_ENCODINGS = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
const UTF8_DECODER = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;

export interface DecodedTextChunk {
  keyword: string;
  value: string;
}

/**
 * Decodes a tEXt or iTXt chunk payload. Returns null for malformed or
 * compressed (zTXt) payloads instead of guessing.
 */
export function decodeTextChunk(
  type: string,
  payload: Uint8Array
): DecodedTextChunk | null {
  if (!UTF8_DECODER) return null;
  const nul = payload.indexOf(0);
  if (nul <= 0) return null;
  const keyword = latin1Decode(payload.subarray(0, nul));
  if (type === "tEXt") {
    return {
      keyword,
      value: latin1Decode(payload.subarray(nul + 1)),
    };
  }
  if (type === "iTXt") {
    // keyword\0 compressionFlag(1) compressionMethod(1) languageTag\0
    // translatedKeyword\0 text(UTF-8)
    let i = nul + 3; // skip NUL, flag, method
    if (payload[nul + 1] !== 0) return null; // compressed iTXt: not decoded
    const langEnd = payload.indexOf(0, i);
    if (langEnd === -1) return null;
    i = langEnd + 1;
    const translatedEnd = payload.indexOf(0, i);
    if (translatedEnd === -1) return null;
    i = translatedEnd + 1;
    return { keyword, value: UTF8_DECODER.decode(payload.subarray(i)) };
  }
  return null;
}

/** Reads the keyword of any text chunk, including zTXt (first NUL-terminated field). */
function readChunkKeyword(payload: Uint8Array): string | null {
  const nul = payload.indexOf(0);
  if (nul <= 0) return null;
  return latin1Decode(payload.subarray(0, nul));
}

function latin1Decode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function latin1Encode(value: string): Uint8Array | null {
  const out = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code > 0xff) return null; // not representable in tEXt (Latin-1)
    out[i] = code;
  }
  return out;
}

function utf8Encode(value: string): Uint8Array {
  if (!PNG_TEXT_ENCODINGS) throw new EditError("TextEncoder is unavailable.");
  return PNG_TEXT_ENCODINGS.encode(value);
}

// ---------------------------------------------------------------------------
// Prefill
// ---------------------------------------------------------------------------

/**
 * Reads the current editable text values from a PNG as display strings:
 * text chunks (tEXt/iTXt), the eXIf chunk (EXIF + GPS), and the XMP
 * iTXt packet. Missing fields are absent from the result (no
 * fabrication). Compressed zTXt chunks are not decoded for prefill.
 */
export function readPngEditableValues(buffer: ArrayBuffer | Uint8Array): Record<string, string> {
  const data = toUint8Array(buffer);
  const chunks = walkPngChunks(data);
  if (!chunks) {
    throw new EditError("This file is not a structurally valid PNG.");
  }
  const out: Record<string, string> = {};
  for (const chunk of chunks) {
    if (chunk.type !== "tEXt" && chunk.type !== "iTXt") continue;
    const payload = chunkPayload(data, chunk.start, chunk.end);
    const decoded = decodeTextChunk(chunk.type, payload);
    if (!decoded) continue;
    if (decoded.keyword.toLowerCase() === XMP_ITXT_KEYWORD.toLowerCase()) {
      continue; // XMP values are read below
    }
    const def = PNG_FIELDS_BY_KEYWORD.get(decoded.keyword);
    if (def) out[def.key] = decoded.value;
  }
  // EXIF (eXIf chunk) and XMP (iTXt packet) values use the shared readers.
  const exif = readPngExifEditableValues(data);
  for (const [key, value] of Object.entries(exif)) out[key] = value;
  const xmp = readPngXmpEditableValues(data);
  for (const [key, value] of Object.entries(xmp)) out[key] = value;
  return out;
}

function chunkPayload(data: Uint8Array, start: number, end: number): Uint8Array {
  return data.subarray(start + 8, end - 4); // skip length + type, drop CRC
}

const PNG_FIELDS_BY_KEYWORD: Map<string, EditableFieldDef> = new Map(
  getEditableFieldsForFormat("png")
    .filter((def) => def.pngKeyword !== undefined)
    .map((def) => [def.pngKeyword as string, def])
);

// ---------------------------------------------------------------------------
// Chunk building
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Builds a complete PNG chunk (length + type + data + CRC). */
function buildChunk(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, payload.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  view.setUint32(8 + payload.length, crc32(out, 4, 8 + payload.length), false);
  return out;
}

/** Builds the tEXt or iTXt payload for a keyword/value pair. */
export function buildTextChunk(keyword: string, value: string): Uint8Array {
  const keywordBytes = utf8Encode(keyword); // keywords are Latin-1 by spec
  for (const byte of keywordBytes) {
    if (byte > 0xff || byte === 0) {
      throw new EditError("Text keywords must be Latin-1 without NUL bytes.");
    }
  }
  const cleanValue = value.replace(/\0/g, "");
  const latin1Value = latin1Encode(cleanValue);
  if (latin1Value !== null) {
    // tEXt: keyword\0text (Latin-1)
    const payload = new Uint8Array(keywordBytes.length + 1 + latin1Value.length);
    payload.set(keywordBytes, 0);
    payload[keywordBytes.length] = 0;
    payload.set(latin1Value, keywordBytes.length + 1);
    return buildChunk("tEXt", payload);
  }
  // iTXt: keyword\0 flag(0) method(0) langTag\0 translatedKeyword\0 text(UTF-8)
  const valueBytes = utf8Encode(cleanValue);
  const payload = new Uint8Array(keywordBytes.length + 5 + valueBytes.length);
  let off = 0;
  payload.set(keywordBytes, off);
  off += keywordBytes.length;
  payload[off++] = 0; // keyword terminator
  payload[off++] = 0; // compression flag: uncompressed
  payload[off++] = 0; // compression method
  payload[off++] = 0; // language tag (empty)
  payload[off++] = 0; // translated keyword (empty)
  payload.set(valueBytes, off);
  return buildChunk("iTXt", payload);
}

// ---------------------------------------------------------------------------
// Applying edits
// ---------------------------------------------------------------------------

/**
 * Applies text edits to a PNG and returns the rewritten bytes. All chunks
 * other than the edited text chunks are copied byte-for-byte.
 */
export function applyPngEdits(buffer: ArrayBuffer | Uint8Array, edits: FieldEdits): Uint8Array {
  // Validate keys and build the keyword → new-value map up front, so an
  // invalid payload fails before any bytes are touched.
  const keywordEdits = new Map<string, string | null>();
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.pngKeyword === undefined) {
      throw new EditError(`"${key}" is not an editable field for PNG.`);
    }
    if (value !== null && value.replace(/\0/g, "") === "") {
      throw new EditError(`"${def.label}" cannot be an empty text chunk.`);
    }
    keywordEdits.set(def.pngKeyword, value);
  }

  const data = toUint8Array(buffer);
  const chunks = walkPngChunks(data);
  if (!chunks) {
    throw new EditError("This file is not a structurally valid PNG.");
  }
  if (chunks[chunks.length - 1].type !== "IEND") {
    throw new EditError("PNG structure is incomplete; refusing to edit.");
  }

  // Build the replacement chunk bytes once.
  const newChunks = new Map<string, Uint8Array>();
  for (const [keyword, value] of keywordEdits) {
    if (value !== null) newChunks.set(keyword, buildTextChunk(keyword, value));
  }

  const parts: Uint8Array[] = [data.subarray(0, 8)]; // PNG signature
  let textInserted = false;

  for (const chunk of chunks) {
    const isTextChunk =
      chunk.type === "tEXt" || chunk.type === "iTXt" || chunk.type === "zTXt";
    if (isTextChunk) {
      const keyword = readChunkKeyword(chunkPayload(data, chunk.start, chunk.end));
      if (keyword !== null && keywordEdits.has(keyword)) {
        continue; // replaced or removed by this edit
      }
    }

    if (!textInserted && chunk.type !== "IHDR") {
      // Text chunks go right after IHDR, before any other chunk.
      for (const bytes of newChunks.values()) parts.push(bytes);
      textInserted = true;
    }
    parts.push(data.subarray(chunk.start, chunk.end));
  }
  if (!textInserted) {
    for (const bytes of newChunks.values()) parts.push(bytes);
  }

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// EXIF (eXIf chunk) editing
// ---------------------------------------------------------------------------

/**
 * Reads the current EXIF/GPS-editable values from a PNG's eXIf chunk as
 * display strings. Missing fields are absent from the result.
 */
export function readPngExifEditableValues(
  buffer: ArrayBuffer | Uint8Array
): Record<string, string> {
  const data = toUint8Array(buffer);
  const payload = findPngExifPayload(data);
  if (!payload) return {};
  return readEditableValuesFromExifBytes(payload);
}

/** Finds the raw eXIf chunk payload (bare TIFF or "Exif\0\0"+TIFF). */
export function findPngExifPayload(data: Uint8Array): Uint8Array | null {
  const chunks = walkPngChunks(data);
  if (!chunks) return null;
  const exif = chunks.find((c) => c.type === "eXIf");
  if (!exif) return null;
  return chunkPayload(data, exif.start, exif.end);
}

/**
 * Applies EXIF/GPS edits to a PNG's eXIf chunk and returns the rewritten
 * bytes. The eXIf chunk is replaced in place (or inserted before the
 * image data), and every other chunk — including IDAT pixel data — is
 * copied byte-for-byte.
 */
export function applyPngExifEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const key of Object.keys(edits)) {
    const def = findEditableField(key);
    if (!def || def.ifd === undefined) {
      throw new EditError(`"${key}" is not an EXIF-editable field.`);
    }
  }

  const data = toUint8Array(buffer);
  const chunks = walkPngChunks(data);
  if (!chunks) {
    throw new EditError("This file is not a structurally valid PNG.");
  }
  if (chunks[chunks.length - 1].type !== "IEND") {
    throw new EditError("PNG structure is incomplete; refusing to edit.");
  }

  const existingPayload = findPngExifPayload(data);
  let dict: PiexifDict;
  if (existingPayload) {
    const loaded = loadExifDictFromExifBytes(existingPayload);
    if (!loaded) {
      throw new EditError(
        "The existing eXIf chunk could not be parsed, so it cannot be edited safely."
      );
    }
    dict = loaded;
  } else {
    dict = { "0th": {}, Exif: {}, GPS: {} };
  }
  applyEditsToDict(dict, edits);

  // dumpExifBytes yields "Exif\0\0" + TIFF. PNG eXIf readers (ExifReader
  // among them) expect a bare TIFF stream, so strip the prefix before
  // building the chunk; the reader accepts both forms, the writer is
  // conservative and writes the bare-TIFF form the PNG spec describes.
  const exifBytes = dumpExifBytes(dict);
  const hasSig =
    exifBytes.length >= 6 &&
    exifBytes[0] === 0x45 && exifBytes[1] === 0x78 && exifBytes[2] === 0x69 &&
    exifBytes[3] === 0x66 && exifBytes[4] === 0x00 && exifBytes[5] === 0x00;
  const tiffPayload = hasSig ? exifBytes.subarray(6) : exifBytes;
  const exifChunkBytes = buildChunk("eXIf", tiffPayload);

  // Replacement goes where the old eXIf lived; a new eXIf goes right
  // before the first IDAT (metadata must precede the image data).
  const firstIdat = chunks.find((c) => c.type === "IDAT");
  const insertAt = firstIdat ? firstIdat.start : chunks[chunks.length - 1].start;

  const parts: Uint8Array[] = [data.subarray(0, 8)]; // PNG signature
  let exifPlaced = false;
  for (const chunk of chunks) {
    if (chunk.type === "eXIf" && !exifPlaced) {
      parts.push(exifChunkBytes); // replace the first existing eXIf
      exifPlaced = true;
      continue;
    }
    // Drop any further (stale duplicate) eXIf chunks.
    if (chunk.type === "eXIf") continue;
    if (!exifPlaced && chunk.start === insertAt) {
      parts.push(exifChunkBytes);
      exifPlaced = true;
    }
    parts.push(data.subarray(chunk.start, chunk.end));
  }
  if (!exifPlaced) parts.push(exifChunkBytes);

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// XMP packet (iTXt "XML:com.adobe.xmp") editing
// ---------------------------------------------------------------------------

/** Keyword of the iTXt chunk that carries the XMP packet (PNG 1.2 ext). */
const XMP_ITXT_KEYWORD = "XML:com.adobe.xmp";

/** Finds and decodes the XMP packet carried by a PNG's iTXt chunk. */
export function findPngXmpPacketValue(data: Uint8Array): string | null {
  const chunks = walkPngChunks(data);
  if (!chunks) return null;
  for (const chunk of chunks) {
    if (chunk.type !== "iTXt") continue;
    const decoded = decodeTextChunk(
      "iTXt",
      chunkPayload(data, chunk.start, chunk.end)
    );
    if (
      decoded &&
      decoded.keyword.toLowerCase() === XMP_ITXT_KEYWORD.toLowerCase()
    ) {
      return decoded.value;
    }
  }
  return null;
}

/**
 * Reads the current XMP-editable values from a PNG's XMP iTXt packet as
 * display strings. Missing fields are absent from the result.
 */
export function readPngXmpEditableValues(
  buffer: ArrayBuffer | Uint8Array
): Record<string, string> {
  const data = toUint8Array(buffer);
  const packet = findPngXmpPacketValue(data);
  if (packet === null) return {};
  return readXmpValues(packet);
}

/** Builds the iTXt chunk carrying the XMP packet (always uncompressed iTXt). */
function buildXmpChunk(packet: string): Uint8Array {
  const keywordBytes = new TextEncoder().encode(XMP_ITXT_KEYWORD);
  const valueBytes = new TextEncoder().encode(packet);
  // keyword\0 flag(0) method(0) langTag\0 translatedKeyword\0 text
  const payload = new Uint8Array(keywordBytes.length + 5 + valueBytes.length);
  let off = 0;
  payload.set(keywordBytes, off);
  off += keywordBytes.length;
  payload[off++] = 0; // keyword terminator
  payload[off++] = 0; // compression flag: uncompressed
  payload[off++] = 0; // compression method
  payload[off++] = 0; // language tag (empty)
  payload[off++] = 0; // translated keyword (empty)
  payload.set(valueBytes, off);
  return buildChunk("iTXt", payload);
}

/**
 * Applies XMP edits to a PNG and returns the rewritten bytes. The XMP
 * iTXt chunk is replaced in place (or inserted right after IHDR), and
 * every other chunk — including IDAT pixel data — is copied byte-for-byte.
 */
export function applyPngXmpEdits(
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
  const chunks = walkPngChunks(data);
  if (!chunks) {
    throw new EditError("This file is not a structurally valid PNG.");
  }
  if (chunks[chunks.length - 1].type !== "IEND") {
    throw new EditError("PNG structure is incomplete; refusing to edit.");
  }

  const existingPacket = findPngXmpPacketValue(data);
  const newPacket = editXmpPacket(existingPacket, edits);
  const xmpChunkBytes = buildXmpChunk(newPacket);

  const parts: Uint8Array[] = [data.subarray(0, 8)]; // PNG signature
  let xmpPlaced = false;
  for (const chunk of chunks) {
    if (chunk.type === "iTXt") {
      const keyword = readChunkKeyword(chunkPayload(data, chunk.start, chunk.end));
      if (
        keyword !== null &&
        keyword.toLowerCase() === XMP_ITXT_KEYWORD.toLowerCase()
      ) {
        if (!xmpPlaced) {
          parts.push(xmpChunkBytes); // replace the first XMP packet
          xmpPlaced = true;
        }
        continue; // drop stale duplicates
      }
    }
    if (!xmpPlaced && chunk.type !== "IHDR") {
      parts.push(xmpChunkBytes); // new packet: right after IHDR
      xmpPlaced = true;
    }
    parts.push(data.subarray(chunk.start, chunk.end));
  }
  if (!xmpPlaced) parts.push(xmpChunkBytes);

  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
