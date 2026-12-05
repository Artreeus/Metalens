/**
 * TIFF EXIF/GPS editor.
 *
 * TIFF is the native EXIF container, so editing works at the IFD-entry
 * level: the file's IFD chain (IFD0, Exif sub-IFD, GPS sub-IFD, plus any
 * thumbnail/interop IFDs) is parsed, metadata entries are replaced,
 * deleted, or added, and the file is rebuilt with recomputed offsets.
 *
 * Pixel data is never re-encoded: strip / tile / embedded-thumbnail byte
 * ranges are copied verbatim to the end of the rebuilt file and their
 * offset entries (StripOffsets, TileOffsets, JPEGInterchangeFormat) are
 * patched with the new locations. Every other IFD and entry value is
 * preserved byte-for-byte; unknown tags and byte order (II/MM) survive.
 *
 * The original File is never modified; the result is a fresh Uint8Array.
 * Verification re-parses the written file and compares the edited fields
 * plus the copied pixel ranges; see verify-edit.ts.
 */

import piexif from "piexifjs";
import {
  EDITABLE_FIELDS,
  findEditableField,
} from "./editable-fields";
import {
  EditError,
  parseRational,
  toUint8Array,
  type FieldEdits,
} from "./jpeg-editor";

// ---------------------------------------------------------------------------
// TIFF structure model
// ---------------------------------------------------------------------------

const TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
};

export const TIFF_EXIF_POINTER = 34665; // ExifIFDPointer
export const TIFF_GPS_POINTER = 34853; // GPSInfoPointer
export const TIFF_INTEROP_POINTER = 40965; // InteroperabilityIFDPointer

/** Tags whose entry values are file offsets into the pixel-data area. */
/** Sub-IFD / free-space pointer tags we do not relocate (honest refusal instead of corruption). */
const UNSUPPORTED_POINTER_TAGS = new Set([330, 288]); // SubIFDs, FreeOffsets

export type TiffIfdRole = "0th" | "exif" | "gps" | "interop" | "ifdn";

export interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  /** Decoded value bytes (inline or read from the value offset). */
  valueBytes: Uint8Array;
  /** Original file offset of the value when stored out of line. */
  valueOffset: number | null;
}

export interface TiffIfd {
  offset: number;
  nextIfdOffset: number;
  entries: TiffEntry[];
  role: TiffIfdRole;
}

export interface ParsedTiff {
  littleEndian: boolean;
  ifds: TiffIfd[];
  /** Map from original IFD file offset to its parsed IFD. */
  byOriginalOffset: Map<number, TiffIfd>;
}

function firstLong(valueBytes: Uint8Array, littleEndian: boolean): number {
  const view = new DataView(
    valueBytes.buffer,
    valueBytes.byteOffset,
    valueBytes.byteLength
  );
  return view.getUint32(0, littleEndian);
}

/**
 * Parses a TIFF's IFD chain. Sub-IFD pointers (Exif, GPS, Interop) are
 * followed; thumbnail IFDs (next-pointer chain) are preserved with the
 * "ifdn" role. Returns null for malformed structure instead of guessing.
 */
export function parseTiff(data: Uint8Array): ParsedTiff | null {
  if (data.length < 8) return null;
  const order0 = data[0];
  const order1 = data[1];
  let littleEndian: boolean;
  if (order0 === 0x49 && order1 === 0x49) littleEndian = true;
  else if (order0 === 0x4d && order1 === 0x4d) littleEndian = false;
  else return null;

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint16(2, littleEndian) !== 42) return null;
  const ifd0Offset = view.getUint32(4, littleEndian);
  if (ifd0Offset < 8 || ifd0Offset >= data.length) return null;

  const ifds: TiffIfd[] = [];
  const byOriginalOffset = new Map<number, TiffIfd>();
  const visited = new Set<number>();

  interface QueueItem {
    offset: number;
    role: TiffIfdRole;
  }
  const queue: QueueItem[] = [{ offset: ifd0Offset, role: "0th" }];

  while (queue.length > 0) {
    const { offset, role } = queue.shift()!;
    if (visited.has(offset)) continue;
    visited.add(offset);
    if (offset < 8 || offset + 2 > data.length) return null;

    const entryCount = view.getUint16(offset, littleEndian);
    const entriesEnd = offset + 2 + entryCount * 12;
    if (entriesEnd + 4 > data.length) return null;

    const entries: TiffEntry[] = [];
    for (let e = 0; e < entryCount; e++) {
      const entryOffset = offset + 2 + e * 12;
      const tag = view.getUint16(entryOffset, littleEndian);
      const type = view.getUint16(entryOffset + 2, littleEndian);
      const count = view.getUint32(entryOffset + 4, littleEndian);
      const size = TYPE_SIZES[type];
      if (size === undefined) return null; // unknown type: refuse to edit
      const byteLength = size * count;
      if (byteLength <= 4) {
        entries.push({
          tag,
          type,
          count,
          valueBytes: data.slice(
            entryOffset + 8,
            entryOffset + 8 + byteLength
          ),
          valueOffset: null,
        });
      } else {
        const valueOffset = view.getUint32(entryOffset + 8, littleEndian);
        if (valueOffset < 8 || valueOffset + byteLength > data.length) {
          return null;
        }
        entries.push({
          tag,
          type,
          count,
          valueBytes: data.slice(valueOffset, valueOffset + byteLength),
          valueOffset,
        });
      }

      // Follow sub-IFD pointers.
      const pointerRole =
        tag === TIFF_EXIF_POINTER
          ? "exif"
          : tag === TIFF_GPS_POINTER
            ? "gps"
            : tag === TIFF_INTEROP_POINTER
              ? "interop"
              : null;
      if (pointerRole) {
        const pointerValue = firstLong(entries[entries.length - 1].valueBytes, littleEndian);
        queue.push({ offset: pointerValue, role: pointerRole });
      }
    }

    const nextIfdOffset = view.getUint32(entriesEnd, littleEndian);
    const ifd: TiffIfd = { offset, nextIfdOffset, entries, role };
    ifds.push(ifd);
    byOriginalOffset.set(offset, ifd);

    if (nextIfdOffset !== 0 && !visited.has(nextIfdOffset)) {
      queue.push({ offset: nextIfdOffset, role: `ifdn` as TiffIfdRole });
    }
  }

  return { littleEndian, ifds, byOriginalOffset };
}

function findIfd(parsed: ParsedTiff, role: TiffIfdRole): TiffIfd | undefined {
  return parsed.ifds.find((ifd) => ifd.role === role);
}

function findEntry(ifd: TiffIfd, tag: number): TiffEntry | undefined {
  return ifd.entries.find((e) => e.tag === tag);
}

// ---------------------------------------------------------------------------
// Value decoding (prefill + verification)
// ---------------------------------------------------------------------------

function decodeAscii(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) break;
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeNumeric(
  bytes: Uint8Array,
  littleEndian: boolean
): number | null {
  if (bytes.length < 2) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint16(0, littleEndian);
}

function decodeRational(
  bytes: Uint8Array,
  littleEndian: boolean
): [number, number] | null {
  if (bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const num = view.getUint32(0, littleEndian);
  const den = view.getUint32(4, littleEndian);
  return [num, den];
}

/** Converts parsed DMS rationals to signed decimal degrees. */
function dmsToDecimal(
  bytes: Uint8Array,
  refBytes: Uint8Array | undefined,
  negativeRef: string,
  littleEndian: boolean
): number | null {
  if (bytes.length < 48) return null; // 3 RATIONALs = 48 bytes
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let total = 0;
  for (let i = 0; i < 3; i++) {
    const num = view.getUint32(i * 8, littleEndian);
    const den = view.getUint32(i * 8 + 4, littleEndian);
    if (den === 0) return null;
    total += num / den / Math.pow(60, i);
  }
  const ref = refBytes ? decodeAscii(refBytes) : "";
  return (ref === negativeRef ? -1 : 1) * total;
}

/**
 * Reads the current editable values from a TIFF as display strings
 * (prefill). Missing fields are absent from the result (no fabrication).
 */
export function readTiffEditableValues(
  buffer: ArrayBuffer | Uint8Array
): Record<string, string> {
  const data = toUint8Array(buffer);
  const parsed = parseTiff(data);
  if (!parsed) {
    throw new EditError("This file is not a structurally valid TIFF.");
  }

  const roleForIfdName: Record<string, TiffIfdRole> = {
    "0th": "0th",
    Exif: "exif",
    GPS: "gps",
  };
  const out: Record<string, string> = {};
  for (const def of EDITABLE_FIELDS) {
    if (!def.formats.includes("tiff")) continue;
    if (def.ifd === undefined || def.tag === undefined) continue;
    const ifd = findIfd(parsed, roleForIfdName[def.ifd]);
    if (!ifd) continue;
    const entry = findEntry(ifd, def.tag);
    if (!entry) continue;
    const le = parsed.littleEndian;

    switch (def.kind) {
      case "text":
      case "date":
        out[def.key] = decodeAscii(entry.valueBytes);
        break;
      case "int":
      case "orientation": {
        const n = decodeNumeric(entry.valueBytes, le);
        if (n !== null) out[def.key] = String(n);
        break;
      }
      case "rational":
      case "decimal-alt": {
        const r = decodeRational(entry.valueBytes, le);
        if (r && r[1] !== 0) {
          const dec = r[0] / r[1];
          out[def.key] = String(
            def.kind === "decimal-alt" && findEntry(ifd, 5)?.valueBytes?.[0] === 1
              ? -dec
              : dec
          );
        }
        break;
      }
      case "decimal-lat":
      case "decimal-lon": {
        const refTag = def.kind === "decimal-lat" ? 1 : 3;
        const dec = dmsToDecimal(
          entry.valueBytes,
          findEntry(ifd, refTag)?.valueBytes,
          def.kind === "decimal-lat" ? "S" : "W",
          le
        );
        if (dec !== null) out[def.key] = String(dec);
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Value serialization
// ---------------------------------------------------------------------------

function asciiBytes(value: string): Uint8Array {
  const out = new Uint8Array(value.length + 1);
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code > 0xff) {
      throw new EditError(
        "TIFF text fields must be Latin-1; the value contains characters that cannot be stored."
      );
    }
    out[i] = code;
  }
  out[value.length] = 0; // NUL terminator per spec
  return out;
}

function shortBytes(value: number, littleEndian: boolean): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, littleEndian);
  return out;
}

function rationalBytes(
  num: number,
  den: number,
  littleEndian: boolean
): { type: number; bytes: Uint8Array } {
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  if (num < 0) {
    view.setInt32(0, num, littleEndian); // SRATIONAL
    view.setUint32(4, den, littleEndian);
    return { type: 10, bytes: out };
  }
  view.setUint32(0, num, littleEndian);
  view.setUint32(4, den, littleEndian);
  return { type: 5, bytes: out };
}

function degToDmsRational(deg: number): [number, number][] {
  const helper = (
    piexif as unknown as {
      GPSHelper: { degToDmsRational: (d: number) => [number, number][] };
    }
  ).GPSHelper;
  return helper.degToDmsRational(deg);
}

/** Sets one entry's serialized value on an IFD (creating it if missing). */
function upsertEntry(
  ifd: TiffIfd,
  tag: number,
  type: number,
  valueBytes: Uint8Array
): void {
  const existing = findEntry(ifd, tag);
  if (existing) {
    existing.type = type;
    existing.count = type === 2 ? valueBytes.length : Math.max(1, valueBytes.length / TYPE_SIZES[type]);
    existing.valueBytes = valueBytes;
    existing.valueOffset = null;
  } else {
    ifd.entries.push({
      tag,
      type,
      count: type === 2 ? valueBytes.length : valueBytes.length / TYPE_SIZES[type],
      valueBytes,
      valueOffset: null,
    });
  }
}

function removeEntry(ifd: TiffIfd, tag: number): void {
  ifd.entries = ifd.entries.filter((e) => e.tag !== tag);
}

function applyEditsToIfds(parsed: ParsedTiff, edits: FieldEdits): void {
  const le = parsed.littleEndian;

  const ensureIfd = (
    role: TiffIfdRole,
    pointerTag: number
  ): TiffIfd => {
    const existing = findIfd(parsed, role);
    if (existing) return existing;
    const created: TiffIfd = {
      offset: -1, // brand new
      nextIfdOffset: 0,
      entries: [],
      role,
    };
    parsed.ifds.push(created);
    // The pointer entry lives in IFD0; add it if absent.
    const ifd0 = findIfd(parsed, "0th")!;
    if (!findEntry(ifd0, pointerTag)) {
      upsertEntry(ifd0, pointerTag, 4, new Uint8Array(4)); // LONG, patched at rebuild
    }
    return created;
  };

  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.ifd === undefined || def.tag === undefined) {
      throw new EditError(`"${key}" is not an EXIF-editable field.`);
    }
    const pointerTag =
      def.ifd === "0th" ? 0 : def.ifd === "Exif" ? TIFF_EXIF_POINTER : TIFF_GPS_POINTER;
    const ifd =
      def.ifd === "0th"
        ? findIfd(parsed, "0th")
        : ensureIfd(
            def.ifd === "Exif" ? "exif" : "gps",
            def.ifd === "Exif" ? TIFF_EXIF_POINTER : TIFF_GPS_POINTER
          );
    if (!ifd) throw new EditError("TIFF IFD0 is missing; refusing to edit.");

    if (value === null) {
      removeEntry(ifd, def.tag);
      if (def.ifd === "GPS") {
        if (def.kind === "decimal-lat") removeEntry(ifd, 1);
        else if (def.kind === "decimal-lon") removeEntry(ifd, 3);
        else if (def.kind === "decimal-alt") removeEntry(ifd, 5);
      }
      continue;
    }

    switch (def.kind) {
      case "text":
        upsertEntry(ifd, def.tag, 2, asciiBytes(value));
        break;
      case "date":
        upsertEntry(ifd, def.tag, 2, asciiBytes(value));
        break;
      case "int":
      case "orientation": {
        const n = Number(value);
        if (!Number.isInteger(n)) {
          throw new EditError(`"${value}" is not a whole number.`);
        }
        upsertEntry(ifd, def.tag, 3, shortBytes(n, le));
        break;
      }
      case "rational": {
        const [num, den] = parseRational(value);
        const { type, bytes } = rationalBytes(num, den, le);
        upsertEntry(ifd, def.tag, type, bytes);
        break;
      }
      case "decimal-lat":
      case "decimal-lon":
      case "decimal-alt": {
        const decimal = Number(value);
        if (!Number.isFinite(decimal)) {
          throw new EditError(`"${value}" is not a number.`);
        }
        const gps = ensureIfd("gps", TIFF_GPS_POINTER);
        if (def.kind === "decimal-alt") {
          const abs = Math.abs(decimal);
          const { type, bytes } = rationalBytes(
            Math.round(abs * 10000),
            10000,
            le
          );
          upsertEntry(gps, 6, type, bytes);
          upsertEntry(gps, 5, 1, new Uint8Array([decimal < 0 ? 1 : 0]));
          break;
        }
        const dms = degToDmsRational(Math.abs(decimal));
        const parts = new Uint8Array(48);
        const view = new DataView(parts.buffer);
        dms.forEach(([num, den], i) => {
          view.setUint32(i * 8, Math.abs(num), le);
          view.setUint32(i * 8 + 4, den, le);
        });
        if (def.kind === "decimal-lat") {
          upsertEntry(gps, 2, 5, parts);
          upsertEntry(gps, 1, 2, asciiBytes(decimal < 0 ? "S" : "N"));
        } else {
          upsertEntry(gps, 4, 5, parts);
          upsertEntry(gps, 3, 2, asciiBytes(decimal < 0 ? "W" : "E"));
        }
        break;
      }
      default:
        throw new EditError(`"${key}" cannot be written to a TIFF file.`);
    }
  }
}

// ---------------------------------------------------------------------------
// Rebuild
// ---------------------------------------------------------------------------

interface StripRegion {
  originalStart: number;
  length: number;
}

/**
 * Collects the pixel-data byte regions (strips, tiles, embedded
 * thumbnails) referenced by an IFD chain. Throws EditError when the
 * references are inconsistent — a corrupt or exotic file is refused
 * instead of silently corrupted.
 */
function collectPixelRegions(
  parsed: ParsedTiff,
  data: Uint8Array
): StripRegion[] {
  const le = parsed.littleEndian;
  const regions: StripRegion[] = [];
  for (const ifd of parsed.ifds) {
    for (const offsetsTag of [273, 324, 513]) {
      const entry = findEntry(ifd, offsetsTag);
      if (!entry) continue;
      const counts = stripByteCount(ifd, offsetsTag, le);
      if (!counts) {
        throw new EditError(
          "This TIFF has strip data without byte counts; refusing to edit."
        );
      }
      const offsets = decodeOffsets(entry, le);
      const countList = decodeOffsets(counts, le);
      if (!offsets || !countList || offsets.length !== countList.length) {
        throw new EditError(
          "This TIFF's strip offsets could not be mapped safely; refusing to edit."
        );
      }
      for (let i = 0; i < offsets.length; i++) {
        const start = offsets[i];
        const length = countList[i];
        if (start < 0 || start + length > data.length) {
          throw new EditError(
            "This TIFF's pixel data is out of bounds; refusing to edit."
          );
        }
        regions.push({ originalStart: start, length });
      }
    }
  }
  return regions;
}

/**
 * Byte ranges of a TIFF's pixel data (strips, tiles, thumbnails). Used
 * by verification to prove pixels were untouched. Returns null when the
 * file does not parse.
 */
export function getTiffPixelRanges(
  data: Uint8Array
): [number, number][] | null {
  const parsed = parseTiff(data);
  if (!parsed) return null;
  try {
    return collectPixelRegions(parsed, data).map(
      (r) => [r.originalStart, r.originalStart + r.length] as [number, number]
    );
  } catch {
    return null;
  }
}

function stripByteCount(
  ifd: TiffIfd,
  offsetsTag: number,
  littleEndian: boolean
): TiffEntry | undefined {
  const countTag =
    offsetsTag === 273 ? 279 : offsetsTag === 324 ? 325 : offsetsTag === 513 ? 514 : 0;
  return findEntry(ifd, countTag);
}

/** Decodes an offsets entry (array of SHORT or LONG) into file offsets. */
function decodeOffsets(entry: TiffEntry, littleEndian: boolean): number[] | null {
  const view = new DataView(
    entry.valueBytes.buffer,
    entry.valueBytes.byteOffset,
    entry.valueBytes.byteLength
  );
  const out: number[] = [];
  if (entry.type === 3) {
    if (entry.valueBytes.length < entry.count * 2) return null;
    for (let i = 0; i < entry.count; i++) {
      out.push(view.getUint16(i * 2, littleEndian));
    }
    return out;
  }
  if (entry.type === 4) {
    if (entry.valueBytes.length < entry.count * 4) return null;
    for (let i = 0; i < entry.count; i++) {
      out.push(view.getUint32(i * 4, littleEndian));
    }
    return out;
  }
  return null;
}

function encodeOffsetsAsLong(
  offsets: number[],
  littleEndian: boolean
): Uint8Array {
  const out = new Uint8Array(offsets.length * 4);
  const view = new DataView(out.buffer);
  offsets.forEach((off, i) => view.setUint32(i * 4, off, littleEndian));
  return out;
}

/**
 * Rebuilds the TIFF file from parsed (and edited) IFDs. Value data and
 * pixel regions are laid out fresh; everything else is byte-preserving.
 */
function rebuildTiff(parsed: ParsedTiff, data: Uint8Array): Uint8Array {
  const le = parsed.littleEndian;

  for (const ifd of parsed.ifds) {
    for (const entry of ifd.entries) {
      if (UNSUPPORTED_POINTER_TAGS.has(entry.tag)) {
        throw new EditError(
          "This TIFF uses sub-IFD features (tag " +
            entry.tag +
            ") that MetaLens cannot rewrite safely, so it refuses to edit rather than corrupt the file."
        );
      }
    }
  }

  // ---- Collect pixel-data regions from the original file. --------------
  const regions = collectPixelRegions(parsed, data);
  const regionOwners: { ifd: TiffIfd; entry: TiffEntry }[] = []; // entry per offsets tag
  for (const ifd of parsed.ifds) {
    for (const offsetsTag of [273, 324, 513]) {
      const entry = findEntry(ifd, offsetsTag);
      if (entry) regionOwners.push({ ifd, entry });
    }
  }

  // ---- Pre-patch offset-carrying entries with placeholder bytes. -------
  // The strip-offset arrays must have their final size before layout, but
  // the actual offsets are only known after layout — so allocate
  // placeholder value bytes here and fill them in after layout.
  const offsetPatches: { entry: TiffEntry; originalOffsets: number[] }[] = [];
  for (const { ifd, entry } of regionOwners) {
    const countTag =
      entry.tag === 273 ? 279 : entry.tag === 324 ? 325 : 514;
    const counts = findEntry(ifd, countTag);
    if (!counts) continue;
    const offsets = decodeOffsets(entry, le);
    const countList = decodeOffsets(counts, le);
    if (!offsets || !countList) continue;
    entry.type = 4; // LONG: new file may exceed SHORT range
    entry.count = offsets.length;
    entry.valueBytes = new Uint8Array(offsets.length * 4); // filled below
    entry.valueOffset = null;
    offsetPatches.push({ entry, originalOffsets: offsets });
  }

  // ---- Assign new offsets. ---------------------------------------------
  // Layout: header | IFDs | out-of-line values | pixel regions.
  const newIfdOffsets = new Map<TiffIfd, number>();
  const newRegionOffsets: number[] = [];

  let pos = 8;
  for (const ifd of parsed.ifds) {
    newIfdOffsets.set(ifd, pos);
    pos += 2 + ifd.entries.length * 12 + 4;
  }
  const valueOffsets = new Map<TiffEntry, number>();
  for (const ifd of parsed.ifds) {
    for (const entry of ifd.entries) {
      if (entry.valueBytes.length > 4) {
        if (pos % 2 === 1) pos += 1;
        valueOffsets.set(entry, pos);
        pos += entry.valueBytes.length;
      }
    }
  }
  for (let i = 0; i < regions.length; i++) {
    if (pos % 2 === 1) pos += 1;
    newRegionOffsets.push(pos);
    pos += regions[i].length;
  }
  const totalSize = pos;

  // ---- Fill the placeholder strip-offset arrays with real offsets. -----
  for (const { entry, originalOffsets } of offsetPatches) {
    const patched: number[] = [];
    for (const originalOffset of originalOffsets) {
      const index = regions.findIndex(
        (r) => r.originalStart === originalOffset
      );
      patched.push(index >= 0 ? newRegionOffsets[index] : originalOffset);
    }
    entry.valueBytes = encodeOffsetsAsLong(patched, le);
  }

  // Patch sub-IFD pointers (Exif, GPS, Interop) with the new IFD offsets.
  for (const ifd of parsed.ifds) {
    for (const entry of ifd.entries) {
      if (
        entry.tag !== TIFF_EXIF_POINTER &&
        entry.tag !== TIFF_GPS_POINTER &&
        entry.tag !== TIFF_INTEROP_POINTER
      ) {
        continue;
      }
      const originalPointer = firstLong(entry.valueBytes, le);
      const target = parsed.byOriginalOffset.get(originalPointer);
      const patched = new Uint8Array(4);
      new DataView(patched.buffer).setUint32(
        0,
        target ? (newIfdOffsets.get(target) ?? 0) : 0,
        le
      );
      entry.type = 4;
      entry.count = 1;
      entry.valueBytes = patched;
      entry.valueOffset = null;
    }
  }

  // For brand-new sub-IFDs (created by ensureIfd), the IFD0 pointer entry
  // was added with placeholder bytes — patch it with the new IFD offset.
  const ifd0 = findIfd(parsed, "0th");
  if (ifd0) {
    for (const entry of ifd0.entries) {
      if (entry.tag !== TIFF_EXIF_POINTER && entry.tag !== TIFF_GPS_POINTER) {
        continue;
      }
      const target = findIfd(
        parsed,
        entry.tag === TIFF_EXIF_POINTER ? "exif" : "gps"
      );
      if (!target) continue;
      const isPlaceholder = entry.valueBytes.length === 4 && new DataView(entry.valueBytes.buffer, entry.valueBytes.byteOffset, 4).getUint32(0, le) === 0;
      if (isPlaceholder) {
        const patched = new Uint8Array(4);
        new DataView(patched.buffer).setUint32(0, newIfdOffsets.get(target) ?? 0, le);
        entry.valueBytes = patched;
      }
    }
  }

  // Entries must be sorted by tag number per the TIFF spec.
  for (const ifd of parsed.ifds) {
    ifd.entries.sort((a, b) => a.tag - b.tag);
  }

  // ---- Serialize. --------------------------------------------------------
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  out[0] = le ? 0x49 : 0x4d;
  out[1] = le ? 0x49 : 0x4d;
  view.setUint16(2, 42, le);
  view.setUint32(4, newIfdOffsets.get(parsed.ifds[0]) ?? 8, le);

  for (const ifd of parsed.ifds) {
    const ifdPos = newIfdOffsets.get(ifd)!;
    view.setUint16(ifdPos, ifd.entries.length, le);
    for (let e = 0; e < ifd.entries.length; e++) {
      const entry = ifd.entries[e];
      const entryPos = ifdPos + 2 + e * 12;
      view.setUint16(entryPos, entry.tag, le);
      view.setUint16(entryPos + 2, entry.type, le);
      view.setUint32(entryPos + 4, entry.count, le);
      if (entry.valueBytes.length <= 4) {
        out.set(entry.valueBytes, entryPos + 8);
      } else {
        view.setUint32(
          entryPos + 8,
          valueOffsets.get(entry) ?? 0,
          le
        );
      }
    }
    // next-IFD pointer: only the IFD0 chain keeps a next link.
    const nextTarget =
      ifd.nextIfdOffset !== 0
        ? parsed.byOriginalOffset.get(ifd.nextIfdOffset)
        : undefined;
    view.setUint32(
      ifdPos + 2 + ifd.entries.length * 12,
      nextTarget ? (newIfdOffsets.get(nextTarget) ?? 0) : 0,
      le
    );
  }

  for (const [entry, offset] of valueOffsets) {
    out.set(entry.valueBytes, offset);
  }

  for (let i = 0; i < regions.length; i++) {
    out.set(
      data.subarray(regions[i].originalStart, regions[i].originalStart + regions[i].length),
      newRegionOffsets[i]
    );
  }

  return out;
}

/**
 * Applies edits to a TIFF and returns the rewritten bytes. Pixel data
 * (strips, tiles, embedded thumbnails) is copied byte-for-byte; only the
 * metadata area is rebuilt.
 */
export function applyTiffEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const key of Object.keys(edits)) {
    const def = findEditableField(key);
    if (!def || def.ifd === undefined || !def.formats.includes("tiff")) {
      throw new EditError(`"${key}" is not an editable field for TIFF.`);
    }
  }

  const data = toUint8Array(buffer);
  const parsed = parseTiff(data);
  if (!parsed) {
    throw new EditError("This file is not a structurally valid TIFF.");
  }

  applyEditsToIfds(parsed, edits);
  return rebuildTiff(parsed, data);
}
