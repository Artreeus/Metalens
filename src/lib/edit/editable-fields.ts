/**
 * Editable-field registry.
 *
 * Single source of truth for which metadata fields can be edited per
 * format. Nothing appears in the edit UI unless it is implemented and
 * verified by the round-trip test suite. Editing writes real metadata
 * (EXIF via piexifjs, PNG text chunks as real tEXt/iTXt chunks) and is
 * verified by re-parsing the written file before anything is downloaded.
 *
 * Scope (honest): JPEG EXIF + GPS + XMP, WebP EXIF + GPS + XMP (RIFF
 * chunks), TIFF EXIF + GPS (IFD rebuild with byte-identical pixel data),
 * PNG text chunks (tEXt/iTXt) + EXIF (eXIf chunk) + XMP (iTXt packet),
 * and GIF comments + XMP (Application Extension). IPTC, HEIC, and AVIF
 * editing are NOT supported yet and stay disabled.
 */

import type { ImageFormatId } from "@/lib/image/formats";

export type EditableSection =
  | "description"
  | "datetime"
  | "exposure"
  | "location"
  | "orientation"
  | "xmp"
  | "png-text"
  | "gif-comment";

export type EditableValueKind =
  | "text"
  | "date"
  | "int"
  | "rational"
  | "decimal-lat"
  | "decimal-lon"
  | "decimal-alt"
  | "orientation"
  | "rating";

export interface EditableFieldDef {
  /** Stable key used in the edits payload, e.g. "gps.lat". */
  key: string;
  label: string;
  section: EditableSection;
  /** Formats this field applies to. */
  formats: ImageFormatId[];
  /** piexifjs IFD dictionary name (EXIF-backed fields only). */
  ifd?: "0th" | "Exif" | "GPS";
  /** EXIF tag number (EXIF-backed fields only). */
  tag?: number;
  /** PNG text chunk keyword (PNG text fields only). */
  pngKeyword?: string;
  /** GIF comment block (GIF comment field only). */
  gifComment?: string;
  /** XMP property (XMP-backed fields only). */
  xmpProp?: "title" | "description" | "creator" | "subject" | "rating";
  kind: EditableValueKind;
  /** Input hint shown under the field. */
  hint?: string;
}

/**
 * EXIF tag numbers. Kept numeric (not via piexif constants) so the
 * registry is decoupled from the writer library.
 */
export const EDITABLE_FIELDS: EditableFieldDef[] = [
  // Description & camera — IFD0 ASCII
  {
    key: "ifd0.ImageDescription",
    label: "Image description",
    section: "description",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 270, // ImageDescription
    kind: "text",
    hint: "Free-text caption stored in the file.",
  },
  {
    key: "ifd0.Make",
    label: "Camera make",
    section: "description",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 271, // Make
    kind: "text",
  },
  {
    key: "ifd0.Model",
    label: "Camera model",
    section: "description",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 272, // Model
    kind: "text",
  },
  {
    key: "ifd0.Software",
    label: "Software",
    section: "description",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 305, // Software
    kind: "text",
    hint: "Name of the software that created/edited the file.",
  },
  {
    key: "ifd0.Artist",
    label: "Artist",
    section: "description",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 315, // Artist
    kind: "text",
  },
  {
    key: "ifd0.Copyright",
    label: "Copyright",
    section: "description",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 33432, // Copyright
    kind: "text",
  },
  {
    key: "ifd0.DateTime",
    label: "File change date",
    section: "datetime",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 306, // DateTime
    kind: "date",
    hint: "Stored exactly as picked — no timezone conversion.",
  },
  // Dates — Exif IFD ASCII
  {
    key: "exif.DateTimeOriginal",
    label: "Date taken",
    section: "datetime",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 36867, // DateTimeOriginal
    kind: "date",
    hint: "When the photo was captured — stored in local time.",
  },
  {
    key: "exif.DateTimeDigitized",
    label: "Date digitized",
    section: "datetime",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 36868, // DateTimeDigitized
    kind: "date",
    hint: "When the image was digitized — stored in local time.",
  },
  // Exposure — Exif IFD
  {
    key: "exif.ExposureTime",
    label: "Exposure time",
    section: "exposure",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 33434, // ExposureTime
    kind: "rational",
    hint: "Seconds — e.g. 1/250 or 0.004",
  },
  {
    key: "exif.FNumber",
    label: "F-number",
    section: "exposure",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 33437, // FNumber
    kind: "rational",
    hint: "Aperture — e.g. 2.8",
  },
  {
    key: "exif.ISOSpeedRatings",
    label: "ISO speed",
    section: "exposure",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 34855, // ISOSpeedRatings
    kind: "int",
    hint: "Whole number, e.g. 400",
  },
  {
    key: "exif.FocalLength",
    label: "Focal length",
    section: "exposure",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 37386, // FocalLength
    kind: "rational",
    hint: "Millimeters — e.g. 50",
  },
  {
    key: "exif.LensMake",
    label: "Lens make",
    section: "exposure",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 42033, // LensMake
    kind: "text",
  },
  {
    key: "exif.LensModel",
    label: "Lens model",
    section: "exposure",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "Exif",
    tag: 42034, // LensModel
    kind: "text",
  },
  // Location — GPS IFD
  {
    key: "gps.lat",
    label: "Latitude",
    section: "location",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "GPS",
    tag: 2, // GPSLatitude (+ ref tag 1)
    kind: "decimal-lat",
    hint: "Decimal degrees — negative for south, e.g. 51.5074",
  },
  {
    key: "gps.lon",
    label: "Longitude",
    section: "location",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "GPS",
    tag: 4, // GPSLongitude (+ ref tag 3)
    kind: "decimal-lon",
    hint: "Decimal degrees — negative for west, e.g. -0.1278",
  },
  {
    key: "gps.alt",
    label: "Altitude",
    section: "location",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "GPS",
    tag: 6, // GPSAltitude (+ ref tag 5)
    kind: "decimal-alt",
    hint: "Meters above sea level — negative for below, e.g. 11",
  },
  // Orientation — IFD0 SHORT
  {
    key: "ifd0.Orientation",
    label: "Orientation",
    section: "orientation",
    formats: ["jpeg", "webp", "png", "tiff"],
    ifd: "0th",
    tag: 274, // Orientation
    kind: "orientation",
    hint: "How the image should be rotated/flipped for display.",
  },
  // XMP packet properties (JPEG APP1, WebP "XMP " chunk, PNG iTXt)
  {
    key: "xmp.title",
    label: "XMP title",
    section: "xmp",
    formats: ["jpeg", "webp", "png", "gif"],
    xmpProp: "title",
    kind: "text",
    hint: "dc:title in the XMP packet.",
  },
  {
    key: "xmp.description",
    label: "XMP description",
    section: "xmp",
    formats: ["jpeg", "webp", "png", "gif"],
    xmpProp: "description",
    kind: "text",
    hint: "dc:description in the XMP packet.",
  },
  {
    key: "xmp.creator",
    label: "XMP creator",
    section: "xmp",
    formats: ["jpeg", "webp", "png", "gif"],
    xmpProp: "creator",
    kind: "text",
    hint: "dc:creator in the XMP packet.",
  },
  {
    key: "xmp.subject",
    label: "XMP keywords",
    section: "xmp",
    formats: ["jpeg", "webp", "png", "gif"],
    xmpProp: "subject",
    kind: "text",
    hint: "dc:subject — keywords separated by commas.",
  },
  {
    key: "xmp.rating",
    label: "XMP rating",
    section: "xmp",
    formats: ["jpeg", "webp", "png", "gif"],
    xmpProp: "rating",
    kind: "rating",
    hint: "xmp:Rating — a number from 0 to 5.",
  },
  // PNG text chunks (tEXt / iTXt)
  {
    key: "png.Title",
    label: "Title",
    section: "png-text",
    formats: ["png"],
    pngKeyword: "Title",
    kind: "text",
    hint: "Short title stored as a real PNG text chunk.",
  },
  {
    key: "png.Author",
    label: "Author",
    section: "png-text",
    formats: ["png"],
    pngKeyword: "Author",
    kind: "text",
  },
  {
    key: "png.Description",
    label: "Description",
    section: "png-text",
    formats: ["png"],
    pngKeyword: "Description",
    kind: "text",
    hint: "Longer free-text description of the image.",
  },
  {
    key: "png.Copyright",
    label: "Copyright",
    section: "png-text",
    formats: ["png"],
    pngKeyword: "Copyright",
    kind: "text",
  },
  {
    key: "png.Software",
    label: "Software",
    section: "png-text",
    formats: ["png"],
    pngKeyword: "Software",
    kind: "text",
    hint: "Name of the software that created/edited the file.",
  },
  {
    key: "png.Comment",
    label: "Comment",
    section: "png-text",
    formats: ["png"],
    pngKeyword: "Comment",
    kind: "text",
  },
  // GIF comment block
  {
    key: "gif.Comment",
    label: "Comment",
    section: "gif-comment",
    formats: ["gif"],
    gifComment: "Comment",
    kind: "text",
    hint: "Stored as a real GIF comment extension; frames stay untouched.",
  },
];

export const EDITABLE_SECTION_LABELS: Record<EditableSection, string> = {
  description: "Description and camera",
  datetime: "Dates",
  exposure: "Exposure and lens",
  location: "Location (GPS)",
  orientation: "Display orientation",
  xmp: "XMP metadata (packet rewrite)",
  "png-text": "Text metadata (PNG text chunks)",
  "gif-comment": "Text metadata (GIF comment block)",
};

export const EDITABLE_SECTION_ORDER: EditableSection[] = [
  "description",
  "datetime",
  "exposure",
  "location",
  "orientation",
  "xmp",
  "png-text",
  "gif-comment",
];

/** Badge text describing the editable scope for a format. */
export const EDITABLE_FORMAT_BADGES: Partial<Record<ImageFormatId, string>> = {
  jpeg: "JPEG EXIF + GPS + XMP",
  webp: "WebP EXIF + GPS + XMP",
  png: "PNG text + EXIF + XMP",
  tiff: "TIFF EXIF + GPS",
  gif: "GIF comment + XMP",
};

export function findEditableField(key: string): EditableFieldDef | undefined {
  return EDITABLE_FIELDS.find((f) => f.key === key);
}

/** Field definitions that apply to a given format. */
export function getEditableFieldsForFormat(
  format: string
): EditableFieldDef[] {
  return EDITABLE_FIELDS.filter(
    (f) => f.formats.includes(format as ImageFormatId)
  );
}

/** Formats supported for editing today. Only formats with verified writers. */
export function isFormatEditable(format: string): boolean {
  return (
    format === "jpeg" ||
    format === "png" ||
    format === "webp" ||
    format === "tiff" ||
    format === "gif"
  );
}
