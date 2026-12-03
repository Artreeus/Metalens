/**
 * Format capability registry.
 *
 * Single source of truth for what MetaLens can do with each image format.
 * Reading support and writing support are tracked separately and must never
 * be advertised ahead of an implemented, tested implementation.
 */

export type ImageFormatId =
  | "jpeg"
  | "png"
  | "webp"
  | "tiff"
  | "heic"
  | "avif"
  | "gif";

/** Implementation status for a specific capability. */
export type CapabilityStatus =
  | "available" // implemented and verified
  | "planned" // scheduled in a defined milestone, not implemented yet
  | "unsupported"; // will not be supported for this format

export type MetadataCategory =
  | "exif"
  | "gps"
  | "iptc"
  | "xmp"
  | "icc"
  | "png-text"
  | "photoshop"
  | "jpeg-comment"
  | "container";

export interface FormatCapabilities {
  id: ImageFormatId;
  label: string;
  extensions: string[];
  mimeTypes: string[];
  /** Metadata reading (ExifReader-based, Milestone 2). */
  readStatus: CapabilityStatus;
  /** In-place metadata editing. */
  editStatus: CapabilityStatus;
  /** Metadata removal / sanitization. */
  cleanStatus: CapabilityStatus;
  /** Editable metadata categories once the writer ships. */
  editableCategories: MetadataCategory[];
  /** Removable metadata categories once the cleaner ships. */
  removableCategories: MetadataCategory[];
  /** Known preservation limitations, disclosed honestly. */
  limitations: string[];
  /** Whether the browser can decode pixels for preview (varies by platform). */
  previewDecoding: "universal" | "browser-dependent";
  milestoneNote?: string;
}

export const FORMAT_REGISTRY: Record<ImageFormatId, FormatCapabilities> = {
  jpeg: {
    id: "jpeg",
    label: "JPEG",
    extensions: [".jpg", ".jpeg", ".jpe"],
    mimeTypes: ["image/jpeg"],
    readStatus: "available",
    editStatus: "available",
    cleanStatus: "available",
    editableCategories: ["exif", "gps", "xmp"],
    removableCategories: ["exif", "gps", "iptc", "xmp", "photoshop", "jpeg-comment"],
    limitations: [
      "Editing covers EXIF IFD0/Exif, GPS, and the XMP packet (title, description, creator, keywords, rating).",
      "Metadata-only cleaning rewrites segments without re-encoding pixels.",
      "JFIF (APP0), ICC profile (APP2), and Adobe decode hints (APP14) are preserved.",
    ],
    previewDecoding: "universal",
    milestoneNote:
      "Inspection, cleaning, and EXIF/GPS/XMP editing available. Every edit is verified before download.",
  },
  png: {
    id: "png",
    label: "PNG",
    extensions: [".png"],
    mimeTypes: ["image/png"],
    readStatus: "available",
    editStatus: "available",
    cleanStatus: "available",
    editableCategories: ["png-text", "exif", "gps", "xmp"],
    removableCategories: ["png-text"],
    limitations: [
      "Editing covers the standard text chunks (tEXt/iTXt), the eXIf chunk (EXIF + GPS tags), and the XMP packet (title, description, creator, keywords, rating).",
      "ICC profile is preserved by default; removing it may change appearance.",
      "Cleaning drops text chunks (tEXt/iTXt/zTXt), eXIf, caBX (C2PA), and tIME.",
    ],
    previewDecoding: "universal",
    milestoneNote:
      "Inspection, cleaning, and text/eXIf/XMP editing available. Every edit is verified before download.",
  },
  webp: {
    id: "webp",
    label: "WebP",
    extensions: [".webp"],
    mimeTypes: ["image/webp"],
    readStatus: "available",
    editStatus: "available",
    cleanStatus: "available",
    editableCategories: ["exif", "gps", "xmp"],
    removableCategories: ["exif", "xmp", "container"],
    limitations: [
      "Editing writes a real RIFF EXIF chunk (EXIF + GPS tags) and rewrites the XMP packet (title, description, creator, keywords, rating).",
      "When a file has no VP8X chunk, one is created with the real canvas dimensions so the EXIF/XMP flags can be set.",
      "Metadata lives in RIFF chunks; EXIF and XMP chunks are removed by cleaning and VP8X flags updated.",
      "Animation frames must be preserved byte-for-byte.",
    ],
    previewDecoding: "universal",
    milestoneNote:
      "Inspection, cleaning, and EXIF/GPS/XMP editing available. Every edit is verified before download.",
  },
  tiff: {
    id: "tiff",
    label: "TIFF",
    extensions: [".tif", ".tiff"],
    mimeTypes: ["image/tiff"],
    readStatus: "available",
    editStatus: "available",
    cleanStatus: "planned",
    editableCategories: ["exif", "gps"],
    removableCategories: ["exif", "gps"],
    limitations: [
      "Editing covers IFD0, the Exif sub-IFD, and the GPS sub-IFD (description, camera, dates, exposure, lens, location, orientation).",
      "The IFD chain is rebuilt with recomputed offsets; strip/tile pixel data and embedded thumbnails are copied byte-for-byte and verified.",
      "Exotic sub-IFD features (SubIFDs, free-space lists) are refused rather than risk corrupting the file.",
      "Browsers cannot display TIFF, so verification proves pixel integrity by byte comparison instead of a decode check.",
    ],
    previewDecoding: "browser-dependent",
    milestoneNote:
      "Inspection and EXIF/GPS editing available. Every edit is verified by re-reading the file.",
  },
  heic: {
    id: "heic",
    label: "HEIC / HEIF",
    extensions: [".heic", ".heif"],
    mimeTypes: ["image/heic", "image/heif"],
    readStatus: "available",
    editStatus: "unsupported",
    cleanStatus: "planned",
    editableCategories: [],
    removableCategories: ["exif", "xmp", "container"],
    limitations: [
      "Preview decoding depends on browser/OS support (native in Safari).",
      "Metadata lives in ISOBMFF boxes; write support is not planned yet.",
      "Reading coverage is limited: ISOBMFF metadata is only partially exposed.",
    ],
    previewDecoding: "browser-dependent",
    milestoneNote: "Inspection available where the browser can decode the container.",
  },
  avif: {
    id: "avif",
    label: "AVIF",
    extensions: [".avif"],
    mimeTypes: ["image/avif"],
    readStatus: "available",
    editStatus: "unsupported",
    cleanStatus: "planned",
    editableCategories: [],
    removableCategories: ["exif", "xmp", "container"],
    limitations: [
      "Preview decoding depends on browser/OS support.",
      "Metadata lives in ISOBMFF boxes; write support is not planned yet.",
    ],
    previewDecoding: "browser-dependent",
    milestoneNote: "Inspection available where the browser can decode the container.",
  },
  gif: {
    id: "gif",
    label: "GIF",
    extensions: [".gif"],
    mimeTypes: ["image/gif"],
    readStatus: "available",
    editStatus: "available",
    cleanStatus: "planned",
    editableCategories: ["xmp", "jpeg-comment"],
    removableCategories: ["jpeg-comment", "xmp"],
    limitations: [
      "Editing writes a real comment extension (0x21 0xFE) and rewrites the XMP Application Extension (\"XMP DataXMP\").",
      "All image data — descriptors, LZW frames, color tables, graphic control extensions — is copied byte-for-byte, so animations keep every frame.",
      "GIF carries no EXIF/IPTC; editing is limited to comment and XMP properties.",
    ],
    previewDecoding: "universal",
    milestoneNote:
      "Inspection (comments, XMP) and comment/XMP editing available. Every edit is verified before download.",
  },
};

export const SUPPORTED_FORMAT_IDS = Object.keys(
  FORMAT_REGISTRY
) as ImageFormatId[];

export const ACCEPTED_MIME_TYPES = SUPPORTED_FORMAT_IDS.flatMap(
  (id) => FORMAT_REGISTRY[id].mimeTypes
);

export const ACCEPT_ATTRIBUTE = SUPPORTED_FORMAT_IDS.flatMap(
  (id) => FORMAT_REGISTRY[id].extensions.concat(FORMAT_REGISTRY[id].mimeTypes)
).join(",");

export const IMPORT_LIMITS = {
  /** Maximum number of images in the workspace at once. */
  maxFileCount: 20,
  /** Maximum size per file in bytes (50 MB). */
  maxFileSizeBytes: 50 * 1024 * 1024,
  /** Bytes read for signature detection. */
  signatureReadBytes: 64,
} as const;

export function getFormatCapabilities(id: ImageFormatId): FormatCapabilities {
  return FORMAT_REGISTRY[id];
}

/** Human-readable capability summary used by badges across the UI. */
export function describeCapability(status: CapabilityStatus): string {
  switch (status) {
    case "available":
      return "Available";
    case "planned":
      return "Planned";
    case "unsupported":
      return "Unsupported";
  }
}
