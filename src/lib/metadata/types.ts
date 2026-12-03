/**
 * Normalized metadata model.
 *
 * The UI never touches ExifReader output structures directly; everything is
 * mapped into these types by the normalizer first.
 */

import type { AiSignal } from "./ai-detect";

export type MetadataCategory =
  | "file"
  | "camera"
  | "exif"
  | "gps"
  | "iptc"
  | "xmp"
  | "icc"
  | "datetime"
  | "other";

export interface MetadataField {
  /** Stable id: `${category}:${sourceGroup}:${label}`. */
  id: string;
  category: MetadataCategory;
  label: string;
  /** Human-formatted display value (dates formatted, numbers readable). */
  value: string;
  /** JSON-serialized original value, only when it differs from the display value. */
  rawValue: string | null;
  /** Source metadata container, e.g. "EXIF IFD0", "XMP", "File system". */
  container: string;
  readOnly: boolean;
  /** Privacy-relevant field (location, identity, serial numbers, comments). */
  sensitive: boolean;
}

export interface GpsSummary {
  /** Decimal latitude, or null when not derivable. */
  latitude: number | null;
  longitude: number | null;
  altitude: string | null;
  /** True when coordinates fall in a valid range. */
  valid: boolean;
}

export interface MetadataResult {
  fields: MetadataField[];
  /** False when the image carries no readable metadata beyond file-system facts. */
  hasMetadata: boolean;
  gps: GpsSummary | null;
  /** AI provenance signals found by byte-level container scanning. */
  aiSignals: AiSignal[];
}

export interface MetadataExtraction {
  status: "pending" | "ready" | "error";
  result: MetadataResult | null;
  error?: string;
  extractedAt: number;
}

export const CATEGORY_ORDER: MetadataCategory[] = [
  "file",
  "camera",
  "exif",
  "gps",
  "datetime",
  "iptc",
  "xmp",
  "icc",
  "other",
];

export const CATEGORY_META: Record<
  MetadataCategory,
  { label: string; description: string }
> = {
  file: {
    label: "General File Information",
    description: "Facts about the file itself, read from the local filesystem.",
  },
  camera: {
    label: "Camera Information",
    description: "Device, lens, and exposure settings recorded at capture time.",
  },
  exif: {
    label: "EXIF",
    description: "Standard exchangeable image file data.",
  },
  gps: {
    label: "GPS",
    description: "Location data. Treated as sensitive privacy information.",
  },
  datetime: {
    label: "Date and Time",
    description: "Capture, digitization, and modification timestamps.",
  },
  iptc: {
    label: "IPTC",
    description: "Press and publishing metadata.",
  },
  xmp: {
    label: "XMP",
    description: "Extensible metadata platform (Adobe-style) fields.",
  },
  icc: {
    label: "ICC / Color Profile",
    description:
      "Color profile data. Preserved by default — removing it can change appearance.",
  },
  other: {
    label: "Other Metadata",
    description: "Fields that do not fit a standard category.",
  },
};
