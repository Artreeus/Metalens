/**
 * JPEG EXIF/GPS editor.
 *
 * Rewrites the EXIF APP1 segment of a JPEG in place, leaving every other
 * segment (XMP, IPTC, C2PA/JUMBF, ICC, scan data) untouched. The original
 * File is never modified; the result is a fresh Blob the user downloads.
 *
 * The EXIF dictionary primitives (load / apply / dump) are shared with the
 * WebP editor, which writes the same EXIF into the RIFF EXIF chunk.
 *
 * Verification contract: every edit is re-parsed from the produced bytes
 * with piexif (an independent parse of the written file) and only a
 * passing verification lets the app offer the download. See verifyEdit.ts.
 */

import piexif from "piexifjs";
import { walkJpegSegments } from "@/lib/image/containers";
import {
  EDITABLE_FIELDS,
  findEditableField,
  type EditableFieldDef,
  type EditableValueKind,
} from "./editable-fields";
import { editXmpPacket, readXmpValues } from "./xmp-editor";

export class EditError extends Error {
  readonly brand = "EditError";
}

export function isEditError(error: unknown): error is EditError {
  return (
    error instanceof EditError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { brand?: unknown }).brand === "EditError")
  );
}

/**
 * Edits payload: field key → new value, or null to delete the field
 * entirely. Only keys listed in EDITABLE_FIELDS are accepted.
 */
export type FieldEdits = Record<string, string | null>;

/** Raw value shape piexifjs uses inside its IFD dictionaries. */
type PiexifValue = string | number | [number, number] | [number, number][];
type PiexifIfd = Record<number, PiexifValue>;
type PiexifDict = Record<string, PiexifIfd | Record<string, PiexifValue>>;

const DATE_RE = /^\d{4}[:-]\d{2}[:-]\d{2}[ T]\d{2}:\d{2}:\d{2}$/;

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------

function parseDate(value: string): string {
  const trimmed = value.trim();
  if (!DATE_RE.test(trimmed)) {
    throw new EditError(
      `"${trimmed}" is not a valid date. Use YYYY:MM:DD HH:MM:SS.`
    );
  }
  // EXIF stores dates with colons between the date parts.
  return trimmed.replace(/(\d{4})-(\d{2})-(\d{2})[T ]/, "$1:$2:$3 ").slice(0, 19);
}

/** Converts a decimal to a small integer ratio (denominator <= 100000). */
export function decimalToRational(value: number): [number, number] {
  if (!Number.isFinite(value)) throw new EditError("Not a finite number.");
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  let bestNum = Math.round(abs);
  let bestDen = 1;
  let bestErr = Math.abs(abs - bestNum);
  for (let den = 1; den <= 100000; den++) {
    const num = Math.round(abs * den);
    const err = Math.abs(abs - num / den);
    if (err === 0) return [sign * num, den];
    if (err < bestErr) {
      bestErr = err;
      bestNum = num;
      bestDen = den;
    }
    if (err < 1e-12) break;
  }
  return [sign * bestNum, bestDen];
}

export function parseRational(value: string): [number, number] {
  const trimmed = value.trim();
  if (trimmed.includes("/")) {
    const [numRaw, denRaw] = trimmed.split("/");
    const num = Number(numRaw);
    const den = Number(denRaw);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) {
      throw new EditError(`"${trimmed}" is not a valid ratio (e.g. 1/250).`);
    }
    return [num, den];
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    throw new EditError(`"${trimmed}" is not a number.`);
  }
  return decimalToRational(num);
}

function parseIntValue(value: string): number {
  const num = Number(value.trim());
  if (!Number.isInteger(num)) {
    throw new EditError(`"${value}" is not a whole number.`);
  }
  return num;
}

function parseDecimal(value: string): number {
  const num = Number(value.trim());
  if (!Number.isFinite(num)) {
    throw new EditError(`"${value}" is not a number.`);
  }
  return num;
}

function rationalToDecimal(value: PiexifValue): number | null {
  if (typeof value === "number") return value;
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return value[1] === 0 ? null : value[0] / value[1];
  }
  return null;
}

/** Converts piexifjs DMS rationals to signed decimal degrees. */
function dmsToDecimal(
  value: PiexifValue,
  ref: PiexifValue | undefined,
  negativeRef: string
): number | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const dec = rationalToDecimal(value[0] as PiexifValue);
  const min = rationalToDecimal(value[1] as PiexifValue);
  const sec = rationalToDecimal(value[2] as PiexifValue);
  if (dec === null || min === null || sec === null) return null;
  const sign = ref === negativeRef ? -1 : 1;
  return sign * (dec + min / 60 + sec / 3600);
}

// ---------------------------------------------------------------------------
// Reading current values (for prefill)
// ---------------------------------------------------------------------------

function readFieldRaw(dict: PiexifDict, def: EditableFieldDef): PiexifValue | undefined {
  const ifd = dict[def.ifd] as PiexifIfd | undefined;
  return ifd?.[def.tag];
}

/**
 * Loads an EXIF dictionary from raw EXIF bytes (an APP1 payload or a WebP
 * EXIF chunk payload). Accepts payloads with or without the "Exif\0\0"
 * signature. Returns null when the bytes cannot be parsed.
 */
export function loadExifDictFromExifBytes(payload: Uint8Array): PiexifDict | null {
  let tiff = payload;
  if (
    tiff.length >= 6 &&
    tiff[0] === 0x45 && // "Exif\0\0"
    tiff[1] === 0x78 &&
    tiff[2] === 0x69 &&
    tiff[3] === 0x66 &&
    tiff[4] === 0x00 &&
    tiff[5] === 0x00
  ) {
    tiff = tiff.subarray(6);
  }
  return parseExifTiffBytes(tiff);
}

/**
 * Parses a bare TIFF EXIF stream by wrapping it in a synthetic JPEG that
 * piexifjs can walk (SOI + APP1 + SOS + EOI; piexifjs stops segment
 * scanning at SOS, so a scan marker must be present). The APP1 payload
 * always carries the "Exif\0\0" signature — piexifjs locates the segment
 * by it.
 */
export function parseExifTiffBytes(
  tiff: Uint8Array
): PiexifDict | null {
  // "Exif\0\0" + TIFF; APP1 length counts its own 2 length bytes.
  const app1Length = 8 + tiff.length;
  if (app1Length > 0xffff || tiff.length === 0) return null;
  const payloadLength = 6 + tiff.length;
  const synthetic = new Uint8Array(6 + payloadLength + 4);
  synthetic[0] = 0xff;
  synthetic[1] = 0xd8; // SOI
  synthetic[2] = 0xff;
  synthetic[3] = 0xe1; // APP1
  synthetic[4] = app1Length >> 8;
  synthetic[5] = app1Length & 0xff;
  synthetic[6] = 0x45; // "Exif\0\0"
  synthetic[7] = 0x78;
  synthetic[8] = 0x69;
  synthetic[9] = 0x66;
  synthetic[10] = 0x00;
  synthetic[11] = 0x00;
  synthetic.set(tiff, 12);
  synthetic[synthetic.length - 4] = 0xff;
  synthetic[synthetic.length - 3] = 0xda; // SOS: stops piexifjs's walk
  synthetic[synthetic.length - 2] = 0xff;
  synthetic[synthetic.length - 1] = 0xd9; // EOI
  try {
    return piexif.load(bytesToDataUrl(synthetic.buffer)) as unknown as PiexifDict;
  } catch {
    return null;
  }
}

/**
 * Reads the current editable values from raw EXIF bytes (JPEG APP1 payload
 * or WebP EXIF chunk payload) as display strings.
 */
export function readEditableValuesFromExifBytes(
  payload: Uint8Array
): Record<string, string> {
  const dict = loadExifDictFromExifBytes(payload);
  return dict ? readValuesFromDict(dict) : {};
}

/**
 * Reads the current editable values from a JPEG's EXIF as display strings.
 * Missing fields come back as "" (no fabrication).
 */
export function readEditableValues(
  buffer: ArrayBuffer
): Record<string, string> {
  const dataUrl = bytesToDataUrl(buffer);
  let dict: PiexifDict;
  try {
    dict = piexif.load(dataUrl) as unknown as PiexifDict;
  } catch {
    return {};
  }
  return readValuesFromDict(dict);
}

function readValuesFromDict(dict: PiexifDict): Record<string, string> {
  const out: Record<string, string> = {};
  for (const def of EDITABLE_FIELDS) {
    if (def.ifd === undefined || def.tag === undefined) continue; // PNG text fields
    const raw = readFieldRaw(dict, def);
    if (raw === undefined) continue;
    switch (def.kind) {
      case "text":
      case "date":
        out[def.key] = String(raw);
        break;
      case "int":
      case "orientation":
        out[def.key] = String(raw);
        break;
      case "rational": {
        const dec = rationalToDecimal(raw);
        if (dec !== null) out[def.key] = String(dec);
        break;
      }
      case "decimal-lat":
        out[def.key] = String(
          dmsToDecimal(raw, (dict["GPS"] as PiexifIfd | undefined)?.[1], "S") ?? ""
        );
        break;
      case "decimal-lon":
        out[def.key] = String(
          dmsToDecimal(raw, (dict["GPS"] as PiexifIfd | undefined)?.[3], "W") ?? ""
        );
        break;
      case "decimal-alt": {
        const dec = rationalToDecimal(raw);
        if (dec !== null) out[def.key] = String(dec);
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Applying edits
// ---------------------------------------------------------------------------

function setGpsCoordinate(
  gps: PiexifIfd,
  def: EditableFieldDef,
  decimal: number
): void {
  const abs = Math.abs(decimal);
  const dms = piexif.GPSHelper.degToDmsRational(abs);
  if (def.kind === "decimal-lat") {
    gps[2] = dms; // GPSLatitude (DMS rationals)
    gps[1] = decimal < 0 ? "S" : "N"; // GPSLatitudeRef
  } else if (def.kind === "decimal-lon") {
    gps[4] = dms; // GPSLongitude (DMS rationals)
    gps[3] = decimal < 0 ? "W" : "E"; // GPSLongitudeRef
  } else {
    gps[6] = decimalToRational(abs); // GPSAltitude
    gps[5] = decimal < 0 ? 1 : 0; // GPSAltitudeRef
  }
}

/**
 * Loads the EXIF dictionary of a JPEG file. Returns a clean IFD structure
 * when the file has no EXIF yet.
 */
function loadJpegDict(dataUrl: string): PiexifDict {
  let dict: PiexifDict;
  try {
    dict = piexif.load(dataUrl) as unknown as PiexifDict;
  } catch {
    // No EXIF yet: start from a clean IFD structure.
    dict = { "0th": {}, Exif: {}, GPS: {} };
  }
  if (!dict["0th"]) dict["0th"] = {};
  if (!dict["Exif"]) dict["Exif"] = {};
  if (!dict["GPS"]) dict["GPS"] = {};
  return dict;
}

/**
 * Mutates an EXIF dictionary in place with the requested edits. Shared by
 * the JPEG editor (APP1 rewrite) and the WebP editor (RIFF EXIF chunk).
 * Throws EditError for unknown keys or invalid values.
 */
export function applyEditsToDict(dict: PiexifDict, edits: FieldEdits): void {
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.ifd === undefined || def.tag === undefined) {
      throw new EditError(`"${key}" is not an EXIF-editable field.`);
    }
    const ifd = dict[def.ifd] as PiexifIfd;

    if (value === null) {
      // Delete the field and its associated reference tags.
      delete ifd[def.tag];
      if (def.ifd === "GPS") {
        if (def.kind === "decimal-lat") {
          deleteGpsRef(dict, 1);
        } else if (def.kind === "decimal-lon") {
          deleteGpsRef(dict, 3);
        } else if (def.kind === "decimal-alt") {
          deleteGpsRef(dict, 5);
        }
      }
      continue;
    }

    switch (def.kind) {
      case "text":
      case "date":
        ifd[def.tag] =
          def.kind === "date" ? parseDate(value) : normalizeText(value);
        break;
      case "int":
        ifd[def.tag] = parseIntValue(value);
        break;
      case "orientation": {
        const n = parseIntValue(value);
        if (n < 1 || n > 8) {
          throw new EditError("Orientation must be between 1 and 8.");
        }
        ifd[def.tag] = n;
        break;
      }
      case "rational":
        ifd[def.tag] = parseRational(value);
        break;
      case "decimal-lat":
      case "decimal-lon":
      case "decimal-alt":
        setGpsCoordinate(dict["GPS"] as PiexifIfd, def, parseDecimal(value));
        break;
      default: {
        const exhaustive: never = def.kind;
        throw new EditError(`Unhandled field kind: ${String(exhaustive)}`);
      }
    }
  }
}

/** Serializes an EXIF dictionary to raw EXIF bytes ("Exif\0\0" + TIFF). */
export function dumpExifBytes(dict: PiexifDict): Uint8Array {
  let exifString: string;
  try {
    exifString = piexif.dump(dict as unknown as Parameters<typeof piexif.dump>[0]);
  } catch (error) {
    throw new EditError(
      error instanceof Error
        ? `The edited EXIF could not be written: ${error.message}`
        : "The edited EXIF could not be written."
    );
  }
  const out = new Uint8Array(exifString.length);
  for (let i = 0; i < exifString.length; i++) {
    out[i] = exifString.charCodeAt(i) & 0xff;
  }
  return out;
}

/**
 * Applies edits to a JPEG and returns the rewritten bytes. Other segments
 * (XMP, IPTC, C2PA, ICC, scan data) pass through untouched.
 */
export function applyJpegEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const key of Object.keys(edits)) {
    if (!findEditableField(key)) {
      throw new EditError(`"${key}" is not an editable field.`);
    }
  }

  const dataUrl = bytesToDataUrl(toUint8Array(buffer));
  const dict = loadJpegDict(dataUrl);
  applyEditsToDict(dict, edits);

  const exifBytes = dumpExifBytes(dict);

  let newDataUrl: string;
  try {
    newDataUrl = piexif.insert(exifBytesToString(exifBytes), dataUrl);
  } catch (error) {
    throw new EditError(
      error instanceof Error
        ? `The edited EXIF could not be inserted: ${error.message}`
        : "The edited EXIF could not be inserted."
    );
  }

  return dataUrlToBytes(newDataUrl);
}

function gpsRef(dict: PiexifDict, tag: number): PiexifValue | undefined {
  return (dict["GPS"] as PiexifIfd | undefined)?.[tag];
}

/**
 * Validates and normalizes an edits payload: dates become EXIF format,
 * text is cleaned, integers validated. Returns a payload safe to hand to
 * both applyJpegEdits and verifyEditedJpeg. Throws EditError on invalid
 * input before any bytes are touched.
 */
export function normalizeEditValues(edits: FieldEdits): FieldEdits {
  const out: FieldEdits = {};
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def) {
      throw new EditError(`"${key}" is not an editable field.`);
    }
    if (value === null) {
      out[key] = null;
      continue;
    }
    switch (def.kind) {
      case "text":
        out[key] = normalizeText(value);
        break;
      case "date":
        out[key] = parseDate(value);
        break;
      case "int":
        out[key] = String(parseIntValue(value));
        break;
      case "rating": {
        const n = parseIntValue(value);
        if (n < 0 || n > 5) {
          throw new EditError("Rating must be between 0 and 5.");
        }
        out[key] = String(n);
        break;
      }
      case "orientation": {
        const n = parseIntValue(value);
        if (n < 1 || n > 8) {
          throw new EditError("Orientation must be between 1 and 8.");
        }
        out[key] = String(n);
        break;
      }
      default:
        out[key] = value;
    }
  }
  return out;
}

function deleteGpsRef(dict: PiexifDict, tag: number): void {
  const gps = dict["GPS"] as PiexifIfd | undefined;
  if (gps) delete gps[tag];
}

function normalizeText(value: string): string {
  // EXIF ASCII strings must not contain the string terminator.
  return value.replace(/\0/g, "");
}

// ---------------------------------------------------------------------------
// XMP APP1 packet editing
// ---------------------------------------------------------------------------

/** APP1 payload signature for XMP: namespace URI + NUL terminator. */
const XMP_APP1_SIGNATURE = "http://ns.adobe.com/xap/1.0/\0";

/** Finds and decodes the first XMP APP1 packet of a JPEG (null if absent). */
export function findJpegXmpPacket(data: Uint8Array): string | null {
  const walk = walkJpegSegments(data);
  if (!walk) return null;
  for (const segment of walk.segments) {
    if (segment.marker !== 0xe1) continue;
    const payload = data.subarray(segment.start + 4, segment.end);
    if (payload.length <= XMP_APP1_SIGNATURE.length) continue;
    let matches = true;
    for (let i = 0; i < XMP_APP1_SIGNATURE.length; i++) {
      if (payload[i] !== XMP_APP1_SIGNATURE.charCodeAt(i)) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return new TextDecoder("utf-8").decode(
        payload.subarray(XMP_APP1_SIGNATURE.length)
      );
    }
  }
  return null;
}

/**
 * Reads the current XMP-editable values from a JPEG as display strings.
 * Missing fields are absent from the result (no fabrication).
 */
export function readJpegXmpEditableValues(
  buffer: ArrayBuffer | Uint8Array
): Record<string, string> {
  const data = toUint8Array(buffer);
  const packet = findJpegXmpPacket(data);
  if (packet === null) return {};
  return readXmpValues(packet);
}

/** Builds a complete XMP APP1 segment (marker + length + signature + packet). */
function buildJpegXmpSegment(packet: string): Uint8Array {
  const packetBytes = new TextEncoder().encode(packet);
  const payloadLength = XMP_APP1_SIGNATURE.length + packetBytes.length;
  const segmentLength = 2 + payloadLength; // length bytes count themselves
  if (segmentLength > 0xffff) {
    throw new EditError(
      "The edited XMP packet is too large for a JPEG APP1 segment."
    );
  }
  const out = new Uint8Array(2 + segmentLength);
  out[0] = 0xff;
  out[1] = 0xe1;
  out[2] = segmentLength >> 8;
  out[3] = segmentLength & 0xff;
  for (let i = 0; i < XMP_APP1_SIGNATURE.length; i++) {
    out[4 + i] = XMP_APP1_SIGNATURE.charCodeAt(i);
  }
  out.set(packetBytes, 4 + XMP_APP1_SIGNATURE.length);
  return out;
}

/**
 * Applies XMP edits to a JPEG and returns the rewritten bytes. The first
 * XMP APP1 segment is replaced with the edited packet; if the file has no
 * XMP, a new APP1 segment is inserted after JFIF (APP0) when present, or
 * directly after SOI. Everything else — EXIF, IPTC, ICC, scan data — is
 * copied byte-for-byte.
 */
export function applyJpegXmpEdits(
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
  const walk = walkJpegSegments(data);
  if (!walk) {
    throw new EditError("This file is not a structurally valid JPEG.");
  }

  const existingPacket = findJpegXmpPacket(data);
  const newPacket = editXmpPacket(existingPacket, edits);
  const newSegment = buildJpegXmpSegment(newPacket);

  // Locate the segment to replace (if any) and the insertion point.
  let replaceRange: { start: number; end: number } | null = null;
  let insertAt = 2; // default: directly after SOI
  let sawApp0 = false;
  for (const segment of walk.segments) {
    if (segment.marker === 0xe0) {
      sawApp0 = true;
      insertAt = segment.end;
      continue;
    }
    if (segment.marker === 0xe1 && replaceRange === null) {
      const payload = data.subarray(segment.start + 4, segment.end);
      let matches = payload.length > XMP_APP1_SIGNATURE.length;
      for (let i = 0; matches && i < XMP_APP1_SIGNATURE.length; i++) {
        if (payload[i] !== XMP_APP1_SIGNATURE.charCodeAt(i)) matches = false;
      }
      if (matches) {
        replaceRange = { start: segment.start, end: segment.end };
        break;
      }
    }
    if (sawApp0 && replaceRange === null && segment.marker !== 0xe0) {
      insertAt = segment.start; // after the last APP0 block
      sawApp0 = false;
    }
  }

  const parts: Uint8Array[] = [];
  if (replaceRange) {
    parts.push(data.subarray(0, replaceRange.start));
    parts.push(newSegment);
    parts.push(data.subarray(replaceRange.end));
  } else {
    parts.push(data.subarray(0, insertAt));
    parts.push(newSegment);
    parts.push(data.subarray(insertAt));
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
// Byte helpers
// ---------------------------------------------------------------------------

/** Normalizes ArrayBuffer / Uint8Array inputs into a byte array view. */
export function toUint8Array(buffer: ArrayBuffer | Uint8Array): Uint8Array {
  return buffer instanceof Uint8Array
    ? buffer
    : new Uint8Array(buffer);
}

function bytesToDataUrl(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = toUint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

/** Converts EXIF bytes to a binary string without stack-overflow spreads. */
function exifBytesToString(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return binary;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1];
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
