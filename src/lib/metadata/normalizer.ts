/**
 * Metadata normalizer.
 *
 * Converts ExifReader's expanded tag structure into the normalized
 * MetadataResult model. Values are never fabricated: only tags actually
 * present in the file produce fields, and raw values are kept alongside
 * formatted descriptions whenever they differ.
 */

import type { AiSignal } from "./ai-detect";
import type {
  GpsSummary,
  MetadataCategory,
  MetadataField,
  MetadataResult,
} from "./types";

export interface RawTag {
  name?: string;
  description?: unknown;
  value?: unknown;
}

export type RawTagGroup = Record<string, RawTag>;

export interface RawExpandedTags {
  file?: RawTagGroup;
  jpeg?: RawTagGroup;
  png?: RawTagGroup;
  gif?: RawTagGroup;
  exif?: RawTagGroup;
  iptc?: RawTagGroup;
  xmp?: RawTagGroup & { __all__?: unknown };
  icc?: RawTagGroup;
  mpf?: RawTagGroup;
  gps?: RawTagGroup;
  thumbnail?: { image?: unknown; type?: unknown };
  [key: string]: unknown;
}

export interface FileSummary {
  name: string;
  size: number;
  detectedFormat: string;
  mimeType: string;
  lastModified: number;
  width: number | null;
  height: number | null;
}

const DISPLAY_CAP = 1500;
const RAW_CAP = 2500;

const DATE_PATTERN =
  /(datetime|datecreated|createdate|modifydate|acquisitiontime|acquisitiondate|subsectime|offsettime|datestamp|timestamp|digitalizationdate|releasedate|expirationdate)/i;

const CAMERA_PATTERN =
  /(make$|^model|lens|serialnumber|bodyserial|firmware|software|exposuretime|exposureprogram|exposurebias|exposuremode|fnumber|isospeed|focallength|focalplane|flash$|meteringmode|whitebalance|brightnessvalue|maxaperture|subjectdistance|lightsource|contrast|saturation|sharpness|digitalzoom|scenecapture|orientation)/i;

const SENSITIVE_PATTERN =
  /(gps|latitude|longitude|altitude|serialnumber|artist|copyright|ownername|cameraowner|by-line|writer|credit|creator|rights|contributor|author|usercomment|imagedescription|caption|headline|keywords|subjectlocation|personinimage|location|city|state|country|thumbnailimage)/i;

function stringifyRaw(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map(stringifyRaw).join(", ");
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function cap(text: string, limit: number): string {
  return text.length > limit
    ? `${text.slice(0, limit)}… (truncated for display)`
    : text;
}

function formatDisplayValue(tag: RawTag): string {
  const description = tag.description;
  if (typeof description === "string" && description.length > 0) {
    return description;
  }
  if (typeof description === "number") {
    return String(description);
  }
  return cap(stringifyRaw(tag.value), DISPLAY_CAP);
}

function rawValueIfNeeded(tag: RawTag, display: string): string | null {
  if (typeof tag.value === "string" && tag.value === display) return null;
  const serialized = stringifyRaw(tag.value);
  if (!serialized || serialized === display) return null;
  return cap(serialized, RAW_CAP);
}

function classifyTag(sourceGroup: string, tagName: string): MetadataCategory {
  const group = sourceGroup.toLowerCase();
  if (group === "icc") return "icc";
  if (group === "iptc") return "iptc";
  if (group === "gps") return "gps";
  // Structural container facts (dimensions, JFIF density, RIFF chunks) are
  // file information, not privacy-relevant metadata.
  if (group === "file" || group === "jpeg" || group === "png" || group === "gif" || group === "riff") {
    return "file";
  }
  // ExifReader places GPS tags inside the exif group for most formats.
  if (/^gps/i.test(tagName)) return "gps";

  const name = tagName.toLowerCase();
  if (DATE_PATTERN.test(name)) return "datetime";
  if (group === "xmp") {
    if (CAMERA_PATTERN.test(name)) return "camera";
    return "xmp";
  }
  if (group === "exif") {
    if (CAMERA_PATTERN.test(name)) return "camera";
    return "exif";
  }
  return "other";
}

function containerLabel(sourceGroup: string, tagName: string): string {
  switch (sourceGroup.toLowerCase()) {
    case "exif":
      return /^gps/i.test(tagName) ? "EXIF GPS IFD" : "EXIF";
    case "xmp":
      return "XMP";
    case "iptc":
      return "IPTC IIM";
    case "icc":
      return "ICC Profile";
    case "mpf":
      return "MPF (Multi-Picture)";
    case "file":
      return "File structure";
    case "jpeg":
      return "JFIF";
    case "png":
      return "PNG chunks";
    case "gif":
      return "GIF blocks";
    case "riff":
      return "RIFF chunks";
    default:
      return sourceGroup;
  }
}

function unwrapRational(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (Array.isArray(v) && v.length === 2 && typeof v[1] === "number") {
    return v[1] === 0 ? null : v[0] / v[1];
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseDms(parts: unknown, ref: unknown): number | null {
  // parts: [deg, min, sec] where each entry may be a rational pair [n, d].
  if (!Array.isArray(parts) || parts.length < 3) return null;
  const deg = unwrapRational(parts[0]);
  const min = unwrapRational(parts[1]);
  const sec = unwrapRational(parts[2]);
  if (deg === null || min === null || sec === null) return null;
  let decimal = deg + min / 60 + sec / 3600;
  const refText =
    typeof ref === "string"
      ? ref
      : Array.isArray(ref) && typeof ref[0] === "string"
        ? ref[0]
        : "";
  if (refText === "S" || refText === "W") decimal = -decimal;
  return decimal;
}

function refSign(ref: unknown): string {
  // Ref can be a string ("S", "South latitude") or a one-element array.
  const text =
    typeof ref === "string"
      ? ref
      : Array.isArray(ref) && typeof ref[0] === "string"
        ? ref[0]
        : "";
  return text.charAt(0).toUpperCase();
}

function applyRefSign(value: number, ref: unknown, axis: "lat" | "lon"): number {
  // ExifReader exposes unsigned decimal coordinates; the hemisphere comes
  // from the separate ref tag. Negative values are already signed.
  if (value < 0) return value;
  const sign = refSign(ref);
  if (axis === "lat" && sign === "S") return -value;
  if (axis === "lon" && sign === "W") return -value;
  return value;
}

function extractGps(group: RawTagGroup): GpsSummary | null {
  const lat = group.GPSLatitude;
  const lon = group.GPSLongitude;
  if (!lat && !lon) return null;

  let latitude: number | null = null;
  let longitude: number | null = null;

  const latDescription = lat?.description;
  if (typeof latDescription === "number" && Number.isFinite(latDescription)) {
    latitude = applyRefSign(
      latDescription,
      group.GPSLatitudeRef?.value,
      "lat"
    );
  } else if (lat) {
    latitude = parseDms(lat.value, group.GPSLatitudeRef?.value);
  }

  const lonDescription = lon?.description;
  if (typeof lonDescription === "number" && Number.isFinite(lonDescription)) {
    longitude = applyRefSign(
      lonDescription,
      group.GPSLongitudeRef?.value,
      "lon"
    );
  } else if (lon) {
    longitude = parseDms(lon.value, group.GPSLongitudeRef?.value);
  }

  const valid =
    latitude !== null &&
    longitude !== null &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

  const altitudeTag = group.GPSAltitude;
  const altitude = altitudeTag
    ? typeof altitudeTag.description === "string"
      ? altitudeTag.description
      : stringifyRaw(altitudeTag.value)
    : null;

  return { latitude, longitude, altitude, valid };
}

function buildGpsFields(gps: GpsSummary): MetadataField[] {
  if (!gps.valid || gps.latitude === null || gps.longitude === null) {
    return [];
  }
  return [
    {
      id: "gps:derived:map-link",
      category: "gps",
      label: "Map link",
      value: `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`,
      rawValue: null,
      container: "Derived from GPS coordinates",
      readOnly: true,
      sensitive: true,
    },
  ];
}

function buildFileFields(summary: FileSummary): MetadataField[] {
  const facts: Array<Pick<MetadataField, "label" | "value">> = [
    { label: "File name", value: summary.name },
    { label: "File size", value: `${summary.size.toLocaleString()} bytes` },
    { label: "Detected format", value: summary.detectedFormat },
    {
      label: "Reported MIME type",
      value: summary.mimeType || "not reported",
    },
    {
      label: "Image dimensions",
      value:
        summary.width !== null && summary.height !== null
          ? `${summary.width} × ${summary.height} pixels`
          : "not decodable in this browser",
    },
    {
      label: "Last modified",
      value: new Date(summary.lastModified).toLocaleString(),
    },
  ];
  return facts.map((f, i) => ({
    id: `file:filesystem:${f.label}:${i}`,
    category: "file" as const,
    label: f.label,
    value: f.value,
    rawValue: null,
    container: "File system",
    readOnly: true,
    sensitive: false,
  }));
}

export function normalizeMetadata(
  raw: RawExpandedTags,
  summary: FileSummary,
  aiSignals: AiSignal[] = []
): MetadataResult {
  const fields: MetadataField[] = buildFileFields(summary);

  const GROUP_KEYS = [
    "file",
    "jpeg",
    "png",
    "gif",
    "riff",
    "exif",
    "iptc",
    "xmp",
    "icc",
    "mpf",
    "gps",
  ] as const;

  for (const key of GROUP_KEYS) {
    const group = raw[key];
    if (!group || typeof group !== "object") continue;
    for (const [tagKey, tag] of Object.entries(group as RawTagGroup)) {
      // XMP exposes a duplicated __all__ record; skip internal keys.
      if (tagKey.startsWith("__")) continue;
      if (!tag || typeof tag !== "object") continue;
      const tagName = (tag as RawTag).name || tagKey;
      // Embedded thumbnail pixels are handled separately below; the raw
      // array is not useful as a field value.
      if (tagName === "ThumbnailImage") continue;

      const category = classifyTag(key, tagName);
      const display = formatDisplayValue(tag);
      if (!display) continue;

      fields.push({
        id: `${category}:${key}:${tagName}`,
        category,
        label: tagName,
        value: cap(display, DISPLAY_CAP),
        rawValue: rawValueIfNeeded(tag, display),
        container: containerLabel(key, tagName),
        readOnly: true,
        sensitive: SENSITIVE_PATTERN.test(tagName),
      });
    }
  }

  // GPS summary + derived decimal field. ExifReader surfaces GPS tags in the
  // exif group for JPEG; some containers expose a dedicated gps group, which
  // may exist but be empty. Merge both so coordinates are found either way.
  const mergedGps: RawTagGroup = {
    ...(raw.exif && typeof raw.exif === "object" ? (raw.exif as RawTagGroup) : {}),
    ...(raw.gps && typeof raw.gps === "object" ? (raw.gps as RawTagGroup) : {}),
  };
  const gps = extractGps(mergedGps);
  if (gps) fields.push(...buildGpsFields(gps));

  // Embedded thumbnail presence (no pixel values are shown or kept).
  const thumbnail = raw.thumbnail as
    | { image?: unknown; type?: unknown }
    | undefined;
  if (thumbnail && thumbnail.image && typeof thumbnail.image === "object") {
    const image = thumbnail.image as { byteLength?: number; length?: number };
    const bytes = image.byteLength ?? image.length ?? 0;
    if (bytes > 0) {
      fields.push({
        id: "other:thumbnail:embedded",
        category: "other",
        label: "Embedded thumbnail",
        value: `Present, approximately ${bytes.toLocaleString()} bytes. Thumbnail pixels are not extracted or shown.`,
        rawValue: null,
        container: "EXIF IFD1",
        readOnly: true,
        sensitive: true,
      });
    }
  }

  // Structural tags were folded into the file category above; "metadata"
  // means content from real metadata containers.
  const hasMetadata = fields.some((f) => f.category !== "file");
  return { fields, hasMetadata, gps: gps ?? null, aiSignals };
}
