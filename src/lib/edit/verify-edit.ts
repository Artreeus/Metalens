/**
 * Edited-file verification.
 *
 * Editing may only claim success after proving the result: the edited
 * bytes are re-parsed (an independent re-read of the written file) and
 * every requested change is confirmed present. A decode check confirms
 * the image still renders, and the pixel-bearing byte ranges are
 * compared against the original file to prove pixels were untouched.
 * Only a passing verification lets the app offer the download.
 */

import piexif from "piexifjs";
import { walkJpegSegments, walkPngChunks, walkRiffChunks } from "@/lib/image/containers";
import { findEditableField, type EditableFieldDef } from "./editable-fields";
import { parseExifTiffBytes, parseRational, findJpegXmpPacket, type FieldEdits } from "./jpeg-editor";
import { compareXmpEdits } from "./xmp-editor";
import { decodeTextChunk, findPngExifPayload, findPngXmpPacketValue } from "./png-editor";
import { getTiffPixelRanges, readTiffEditableValues } from "./tiff-editor";
import { gifImageDataIntact, readGifComments, readGifMetadata } from "./gif-editor";

export interface EditVerification {
  ok: boolean;
  /** Pixel dimensions of the decoded edited file, null if decoding failed. */
  decoded: { width: number; height: number } | null;
  /** Keys whose expected value did not survive the write. */
  mismatches: string[];
  /** Human-readable summary for toasts and dialogs. */
  detail: string;
}

async function decodeDimensions(
  blob: Blob
): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

function asDataUrl(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

/** Splits an edits payload into EXIF-backed and XMP-backed groups. */
function partitionEdits(edits: FieldEdits): {
  exif: FieldEdits;
  xmp: FieldEdits;
} {
  const exif: FieldEdits = {};
  const xmp: FieldEdits = {};
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def) continue;
    if (def.xmpProp !== undefined) xmp[key] = value;
    else if (def.ifd !== undefined) exif[key] = value;
  }
  return { exif, xmp };
}

function rationalEquals(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    return actual[0] === expected[0] && actual[1] === expected[1];
  }
  return false;
}

function dmsToDecimal(
  value: unknown,
  ref: unknown,
  negativeRef: string
): number | null {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((v) => Array.isArray(v) && v.length === 2)
  ) {
    return null;
  }
  const [d, m, s] = value as [number, number][];
  const dec = d[1] === 0 ? null : d[0] / d[1];
  const min = m[1] === 0 ? null : m[0] / m[1];
  const sec = s[1] === 0 ? null : s[0] / s[1];
  if (dec === null || min === null || sec === null) return null;
  const sign = ref === negativeRef ? -1 : 1;
  return sign * (dec + min / 60 + sec / 3600);
}

/** Compares one edit's expectation against the re-parsed value. */
function fieldMatches(
  actual: unknown,
  kind: EditableFieldDef["kind"],
  expected: string | null
): boolean {
  if (expected === null) return actual === undefined;
  if (actual === undefined) return false;

  switch (kind) {
    case "text":
    case "date":
      return String(actual) === expected;
    case "int":
    case "orientation":
    case "rating":
      return Number(actual) === Number(expected);
    case "rational": {
      const [en, ed] = parseRational(expected);
      if (rationalEquals(actual, [en, ed])) return true;
      if (Array.isArray(actual) && actual.length === 2) {
        const [an, ad] = actual as [number, number];
        return Math.abs(an / ad - en / ed) < 1e-12;
      }
      return false;
    }
    case "decimal-lat":
      return dmsToDecimal(actual, undefined, "S") !== null; // presence only
    case "decimal-lon":
      return dmsToDecimal(actual, undefined, "W") !== null; // presence only
    case "decimal-alt":
      return Array.isArray(actual) && actual.length === 2;
    default:
      return false;
  }
}

/**
 * Compares a re-parsed EXIF dictionary against the requested edits and
 * returns the keys that did not survive the write. Shared by the JPEG,
 * WebP, and PNG-eXIf verifiers.
 */
function compareDictEdits(
  dict: Record<string, Record<number, unknown>>,
  edits: FieldEdits,
  gpsExpected: { latitude?: number; longitude?: number; altitude?: number }
): string[] {
  const mismatches: string[] = [];
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.ifd === undefined || def.tag === undefined) {
      mismatches.push(key);
      continue;
    }
    const ifd = dict[def.ifd];
    const actual = ifd?.[def.tag];

    if (value !== null && (def.kind === "decimal-lat" || def.kind === "decimal-lon" || def.kind === "decimal-alt")) {
      // GPS: numeric comparison after DMS round-trip.
      const expectedNum =
        def.kind === "decimal-lat"
          ? gpsExpected.latitude
          : def.kind === "decimal-lon"
            ? gpsExpected.longitude
            : gpsExpected.altitude;
      let actualNum: number | null;
      if (def.kind === "decimal-lat") {
        actualNum = dmsToDecimal(actual, ifd?.[1], "S");
      } else if (def.kind === "decimal-lon") {
        actualNum = dmsToDecimal(actual, ifd?.[3], "W");
      } else {
        actualNum =
          Array.isArray(actual) && actual.length === 2
            ? actual[0] / actual[1]
            : null;
        if (actualNum !== null && ifd?.[5] === 1) actualNum = -actualNum;
      }
      if (
        expectedNum === undefined ||
        actualNum === null ||
        Math.abs(actualNum - expectedNum) > 1e-6
      ) {
        mismatches.push(key);
      }
      continue;
    }

    if (!fieldMatches(actual, def.kind, value)) {
      mismatches.push(key);
    }
  }
  return mismatches;
}

function summarizeVerification(
  decoded: { width: number; height: number } | null,
  editCount: number,
  mismatches: string[],
  extra?: string
): EditVerification {
  const ok = decoded !== null && mismatches.length === 0;
  const parts: string[] = [];
  if (decoded) {
    parts.push(`decodes as ${decoded.width}×${decoded.height}`);
  }
  parts.push(
    mismatches.length === 0
      ? `all ${editCount} edit(s) confirmed by re-reading the file`
      : `unconfirmed edits: ${mismatches.join(", ")}`
  );
  if (extra) parts.push(extra);
  return {
    ok,
    decoded,
    mismatches,
    detail: `${parts.join("; ")}.`,
  };
}

function verificationReadError(decoded: { width: number; height: number } | null, error: unknown): EditVerification {
  return {
    ok: false,
    decoded,
    mismatches: [],
    detail:
      error instanceof Error
        ? `Verification could not re-read the edited file: ${error.message}`
        : "Verification could not re-read the edited file.",
  };
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

/**
 * Verifies an edited JPEG: decodes it, re-parses the EXIF (piexif) and
 * the XMP APP1 packet, and checks every edit landed as requested. GPS
 * values are compared numerically after DMS round-trip. When the original
 * bytes are provided, the entropy-coded scan data must be byte-identical.
 */
export async function verifyEditedJpeg(
  bytes: Uint8Array,
  edits: FieldEdits,
  gpsExpected: { latitude?: number; longitude?: number; altitude?: number },
  original?: Uint8Array
): Promise<EditVerification> {
  const decoded = await decodeDimensions(
    new Blob([bytes], { type: "image/jpeg" })
  );

  try {
    const { exif, xmp } = partitionEdits(edits);
    const mismatches: string[] = [];

    if (Object.keys(exif).length > 0) {
      const dict = piexif.load(
        asDataUrl(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
      ) as unknown as Record<string, Record<number, unknown>>;
      mismatches.push(...compareDictEdits(dict, exif, gpsExpected));
    }

    if (Object.keys(xmp).length > 0) {
      const packet = findJpegXmpPacket(bytes);
      if (packet === null) {
        mismatches.push(...Object.keys(xmp));
      } else {
        mismatches.push(...compareXmpEdits(packet, xmp));
      }
    }

    let extra: string | undefined;
    if (original) {
      const scanIntact = jpegScanIntact(original, bytes);
      extra = scanIntact
        ? "scan data unchanged (entropy-coded bytes identical)"
        : "SCAN DATA CHANGED — verification failed";
    }
    const verification = summarizeVerification(
      decoded,
      Object.keys(edits).length,
      mismatches,
      extra
    );
    if (original && !jpegScanIntact(original, bytes)) {
      return { ...verification, ok: false };
    }
    return verification;
  } catch (error) {
    return verificationReadError(decoded, error);
  }
}

/** Compares each file's entropy-coded scan data (SOS to EOF) for equality. */
function jpegScanIntact(original: Uint8Array, edited: Uint8Array): boolean {
  const a = walkJpegSegments(original);
  const b = walkJpegSegments(edited);
  if (!a || !b || a.sosStart === null || b.sosStart === null) return false;
  const aScan = original.subarray(a.sosStart);
  const bScan = edited.subarray(b.sosStart);
  if (aScan.length !== bScan.length) return false;
  for (let i = 0; i < aScan.length; i++) {
    if (aScan[i] !== bScan[i]) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

/** Collects the editable text values (keyword → value) present in a PNG. */
function collectPngTextValues(
  data: Uint8Array
): Map<string, string> {
  const values = new Map<string, string>();
  const chunks = walkPngChunks(data);
  if (!chunks) return values;
  for (const chunk of chunks) {
    if (chunk.type !== "tEXt" && chunk.type !== "iTXt") continue;
    const payload = data.subarray(chunk.start + 8, chunk.end - 4);
    const decoded = decodeTextChunk(chunk.type, payload);
    if (decoded) values.set(decoded.keyword, decoded.value);
  }
  return values;
}

/** Byte ranges of a PNG's IDAT chunk payloads (pixel data, must not change). */
function idatRanges(data: Uint8Array): [number, number][] {
  const ranges: [number, number][] = [];
  const chunks = walkPngChunks(data);
  if (!chunks) return ranges;
  for (const chunk of chunks) {
    if (chunk.type === "IDAT") {
      ranges.push([chunk.start + 8, chunk.end - 4]);
    }
  }
  return ranges;
}

/** Byte-for-byte comparison of IDAT payload ranges between two files. */
function idatIntact(original: Uint8Array, edited: Uint8Array): boolean {
  const idatOriginal = idatRanges(original);
  const idatEdited = idatRanges(edited);
  return (
    idatOriginal.length === idatEdited.length &&
    idatOriginal.every(([s, e], i) => {
      const [s2, e2] = idatEdited[i];
      if (e - s !== e2 - s2) return false;
      for (let j = 0; j < e - s; j++) {
        if (original[s + j] !== edited[s2 + j]) return false;
      }
      return true;
    })
  );
}

/**
 * Verifies an edited PNG: decodes it, re-walks the chunks, and checks
 * every edit landed as requested — text chunks (tEXt/iTXt), the eXIf
 * chunk (EXIF + GPS), and the XMP iTXt packet. Also confirms the IDAT
 * pixel data is byte-identical to the original file.
 */
export async function verifyEditedPng(
  bytes: Uint8Array,
  edits: FieldEdits,
  gpsExpected: { latitude?: number; longitude?: number; altitude?: number },
  original: Uint8Array
): Promise<EditVerification> {
  const decoded = await decodeDimensions(
    new Blob([bytes], { type: "image/png" })
  );

  try {
    const mismatches: string[] = [];
    const text: FieldEdits = {};
    let hasExif = false;
    let hasXmp = false;
    for (const [key, value] of Object.entries(edits)) {
      const def = findEditableField(key);
      if (def?.pngKeyword !== undefined) text[key] = value;
      else if (def?.ifd !== undefined) hasExif = true;
      else if (def?.xmpProp !== undefined) hasXmp = true;
      else mismatches.push(key);
    }

    if (Object.keys(text).length > 0) {
      const values = collectPngTextValues(bytes);
      for (const [key, value] of Object.entries(text)) {
        const def = findEditableField(key);
        if (!def || def.pngKeyword === undefined) {
          mismatches.push(key);
          continue;
        }
        const actual = values.get(def.pngKeyword);
        if (value === null) {
          if (actual !== undefined) mismatches.push(key);
        } else if (actual !== value.replace(/\0/g, "")) {
          mismatches.push(key);
        }
      }
    }

    if (hasExif) {
      const payload = findPngExifPayload(bytes);
      if (!payload) {
        mismatches.push("eXIf chunk missing from the edited file");
      } else {
        const dict = parseExifTiffBytes(payload) as Record<
          string,
          Record<number, unknown>
        > | null;
        if (!dict) {
          mismatches.push("eXIf chunk could not be re-parsed");
        } else {
          mismatches.push(
            ...compareDictEdits(
              dict,
              Object.fromEntries(
                Object.entries(edits).filter(
                  ([k]) => findEditableField(k)?.ifd !== undefined
                )
              ),
              gpsExpected
            )
          );
        }
      }
    }

    if (hasXmp) {
      const packet = findPngXmpPacketValue(bytes);
      if (packet === null) {
        mismatches.push("XMP packet missing from the edited file");
      } else {
        mismatches.push(
          ...compareXmpEdits(
            packet,
            Object.fromEntries(
              Object.entries(edits).filter(
                ([k]) => findEditableField(k)?.xmpProp !== undefined
              )
            )
          )
        );
      }
    }

    // Pixel data must survive the edit byte-for-byte.
    const pixelsIntact = idatIntact(original, bytes);
    const extra = pixelsIntact
      ? "pixel data unchanged (IDAT byte-identical)"
      : "PIXEL DATA CHANGED — verification failed";
    const verification = summarizeVerification(
      decoded,
      Object.keys(edits).length,
      mismatches,
      extra
    );
    if (!pixelsIntact) {
      return { ...verification, ok: false };
    }
    return verification;
  } catch (error) {
    return verificationReadError(decoded, error);
  }
}

// ---------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------

/** Byte ranges of a WebP's coded pixel chunks (must not change). */
function webpPixelRanges(data: Uint8Array): [number, number][] {
  const ranges: [number, number][] = [];
  const chunks = walkRiffChunks(data);
  if (!chunks) return ranges;
  for (const chunk of chunks) {
    // Coded image data and animation frames; metadata/ICC chunks excluded.
    if (
      chunk.fourcc === "VP8 " ||
      chunk.fourcc === "VP8L" ||
      chunk.fourcc === "ALPH" ||
      chunk.fourcc === "ANMF" ||
      chunk.fourcc === "ANIM"
    ) {
      ranges.push([chunk.start + 8, chunk.end]);
    }
  }
  return ranges;
}

function pixelRangesIntact(
  original: Uint8Array,
  edited: Uint8Array
): boolean {
  const a = webpPixelRanges(original);
  const b = webpPixelRanges(edited);
  if (a.length !== b.length) return false;
  return a.every(([s, e], i) => {
    const [s2, e2] = b[i];
    if (e - s !== e2 - s2) return false;
    for (let j = 0; j < e - s; j++) {
      if (original[s + j] !== edited[s2 + j]) return false;
    }
    return true;
  });
}

function findWebpXmpPacketForVerify(data: Uint8Array): string | null {
  const chunks = walkRiffChunks(data);
  if (!chunks) return null;
  const xmp = chunks.find((c) => c.fourcc === "XMP ");
  if (!xmp) return null;
  return new TextDecoder("utf-8").decode(data.subarray(xmp.start + 8, xmp.end));
}

/**
 * Verifies an edited WebP: decodes it, re-parses the EXIF chunk and the
 * XMP chunk, and checks every edit landed as requested. Also confirms
 * the coded pixel chunks are byte-identical to the original file.
 */
export async function verifyEditedWebp(
  bytes: Uint8Array,
  edits: FieldEdits,
  gpsExpected: { latitude?: number; longitude?: number; altitude?: number },
  original: Uint8Array
): Promise<EditVerification> {
  const decoded = await decodeDimensions(
    new Blob([bytes], { type: "image/webp" })
  );

  try {
    const { exif, xmp } = partitionEdits(edits);
    const mismatches: string[] = [];

    if (Object.keys(exif).length > 0) {
      const chunks = walkRiffChunks(bytes);
      const exifChunk = chunks?.find((c) => c.fourcc === "EXIF");
      if (!exifChunk) {
        mismatches.push("EXIF chunk missing from the edited file");
      } else {
        const payload = bytes.subarray(exifChunk.start + 8, exifChunk.end);
        let tiff = payload;
        if (
          tiff.length >= 6 &&
          tiff[0] === 0x45 && tiff[1] === 0x78 && tiff[2] === 0x69 &&
          tiff[3] === 0x66 && tiff[4] === 0x00 && tiff[5] === 0x00
        ) {
          tiff = tiff.subarray(6);
        }
        const dict = parseExifTiffBytes(tiff) as Record<
          string,
          Record<number, unknown>
        > | null;
        if (!dict) {
          mismatches.push("EXIF chunk could not be re-parsed");
        } else {
          mismatches.push(...compareDictEdits(dict, exif, gpsExpected));
        }
      }
    }

    if (Object.keys(xmp).length > 0) {
      const packet = findWebpXmpPacketForVerify(bytes);
      if (packet === null) {
        mismatches.push("XMP chunk missing from the edited file");
      } else {
        mismatches.push(...compareXmpEdits(packet, xmp));
      }
    }

    const pixelsIntact = pixelRangesIntact(original, bytes);
    const extra = pixelsIntact
      ? "pixel data unchanged (coded chunks byte-identical)"
      : "PIXEL DATA CHANGED — verification failed";
    const verification = summarizeVerification(
      decoded,
      Object.keys(edits).length,
      mismatches,
      extra
    );
    if (!pixelsIntact) {
      return { ...verification, ok: false };
    }
    return verification;
  } catch (error) {
    return verificationReadError(decoded, error);
  }
}

// ---------------------------------------------------------------------------
// TIFF
// ---------------------------------------------------------------------------

/**
 * Verifies an edited TIFF: re-parses the IFD chain, re-reads every edited
 * field, and compares the pixel-data byte ranges (strips, tiles,
 * embedded thumbnails) against the original. Browsers cannot decode TIFF
 * for display, so the decode check is replaced by the byte-range proof.
 */
export async function verifyEditedTiff(
  bytes: Uint8Array,
  edits: FieldEdits,
  gpsExpected: { latitude?: number; longitude?: number; altitude?: number },
  original: Uint8Array
): Promise<EditVerification> {
  void gpsExpected;
  try {
    const actual = readTiffEditableValues(bytes); // throws EditError on malformed structure
    const mismatches: string[] = [];

    for (const [key, value] of Object.entries(edits)) {
      const def = findEditableField(key);
      if (!def) {
        mismatches.push(key);
        continue;
      }
      const present = Object.prototype.hasOwnProperty.call(actual, key);
      if (value === null) {
        if (present) mismatches.push(key);
        continue;
      }
      if (!present) {
        mismatches.push(key);
        continue;
      }
      const readBack = actual[key];
      switch (def.kind) {
        case "text":
        case "date":
          if (readBack !== value) mismatches.push(key);
          break;
        case "int":
        case "orientation":
          if (Number(readBack) !== Number(value)) mismatches.push(key);
          break;
        case "rational": {
          const [en, ed] = parseRational(value);
          const expected = en / ed;
          if (Math.abs(Number(readBack) - expected) > 1e-9) mismatches.push(key);
          break;
        }
        case "decimal-lat":
        case "decimal-lon":
        case "decimal-alt":
          if (Math.abs(Number(readBack) - Number(value)) > 1e-6) {
            mismatches.push(key);
          }
          break;
        default:
          mismatches.push(key);
      }
    }

    // Pixel data must survive the rebuild byte-for-byte.
    const originalRanges = getTiffPixelRanges(original);
    const editedRanges = getTiffPixelRanges(bytes);
    const pixelsIntact =
      originalRanges !== null &&
      editedRanges !== null &&
      originalRanges.length === editedRanges.length &&
      originalRanges.every(([s, e], i) => {
        const [s2, e2] = editedRanges[i];
        if (e - s !== e2 - s2) return false;
        for (let j = 0; j < e - s; j++) {
          if (original[s + j] !== bytes[s2 + j]) return false;
        }
        return true;
      });

    const extra = pixelsIntact
      ? "pixel data unchanged (strip bytes identical; TIFF has no browser decode)"
      : "PIXEL DATA CHANGED — verification failed";
    const verification = summarizeVerification(
      null,
      Object.keys(edits).length,
      mismatches,
      extra
    );
    // A TIFF cannot be decoded by the browser, so ok does not require a decode.
    if (!pixelsIntact) return { ...verification, ok: false };
    return { ...verification, ok: mismatches.length === 0 };
  } catch (error) {
    return {
      ok: false,
      decoded: null,
      mismatches: [],
      detail:
        error instanceof Error
          ? `Verification could not re-read the edited file: ${error.message}`
          : "Verification could not re-read the edited file.",
    };
  }
}

// ---------------------------------------------------------------------------
// GIF
// ---------------------------------------------------------------------------

/**
 * Verifies an edited GIF: re-walks the blocks, re-parses the comment and
 * XMP extension, decodes the image, and compares the image-data byte
 * ranges (all frames) against the original file.
 */
export async function verifyEditedGif(
  bytes: Uint8Array,
  edits: FieldEdits,
  gpsExpected: { latitude?: number; longitude?: number; altitude?: number },
  original: Uint8Array
): Promise<EditVerification> {
  void gpsExpected;
  const decoded = await decodeDimensions(
    new Blob([bytes], { type: "image/gif" })
  );

  try {
    const mismatches: string[] = [];
    const text: FieldEdits = {};
    const xmp: FieldEdits = {};
    for (const [key, value] of Object.entries(edits)) {
      const def = findEditableField(key);
      if (def?.gifComment !== undefined) text[key] = value;
      else if (def?.xmpProp !== undefined && def.formats.includes("gif")) {
        xmp[key] = value;
      } else {
        mismatches.push(key);
      }
    }

    if (Object.keys(text).length > 0) {
      const joined = readGifComments(bytes).join("\n");
      for (const [key, value] of Object.entries(text)) {
        if (value === null) {
          if (joined !== "") mismatches.push(key);
        } else if (joined !== value.replace(/\0/g, "")) {
          mismatches.push(key);
        }
      }
    }

    if (Object.keys(xmp).length > 0) {
      const metadata = readGifMetadata(bytes);
      const packet = metadata?.xmpPacket ?? null;
      if (packet === null) {
        mismatches.push(...Object.keys(xmp));
      } else {
        mismatches.push(...compareXmpEdits(packet, xmp));
      }
    }

    const pixelsIntact = gifImageDataIntact(original, bytes);
    const extra = pixelsIntact
      ? "image data unchanged (frame bytes identical)"
      : "IMAGE DATA CHANGED — verification failed";
    const verification = summarizeVerification(
      decoded,
      Object.keys(edits).length,
      mismatches,
      extra
    );
    if (!pixelsIntact) return { ...verification, ok: false };
    return verification;
  } catch (error) {
    return verificationReadError(decoded, error);
  }
}
