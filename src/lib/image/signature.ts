/**
 * File signature (magic byte) detection.
 *
 * Trusting the browser-reported MIME type alone is not enough: files can be
 * renamed or mislabeled. Every import is validated against its binary
 * signature before entering the workspace.
 */

import type { ImageFormatId } from "./formats";
import { IMPORT_LIMITS } from "./formats";

export type DetectedFormat = ImageFormatId | "unknown";

export interface SignatureResult {
  format: DetectedFormat;
  /** True when the byte pattern matched a known container unambiguously. */
  confident: boolean;
  /** Additional detail, e.g. the ISOBMFF brand for HEIC/AVIF files. */
  detail?: string;
}

function startsWith(bytes: Uint8Array, pattern: number[], offset = 0): boolean {
  if (bytes.length < offset + pattern.length) return false;
  return pattern.every((byte, i) => bytes[offset + i] === byte);
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  const end = Math.min(offset + length, bytes.length);
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

const ISOBMFF_BRANDS: Record<string, DetectedFormat> = {
  heic: "heic",
  heix: "heic",
  hevc: "heic",
  hevx: "heic",
  heim: "heic",
  heis: "heic",
  hevm: "heic",
  hevs: "heic",
  mhe1: "heic",
  heif: "heic",
  msf1: "heic",
  avif: "avif",
  avis: "avif",
};

function detectIsobmff(bytes: Uint8Array): SignatureResult | null {
  // ISO Base Media File Format: bytes 4..8 must be "ftyp".
  if (readAscii(bytes, 4, 4) !== "ftyp") return null;
  const majorBrand = readAscii(bytes, 8, 4).toLowerCase();
  // Compatible brands start at byte 16; scan them too for robustness.
  const compatibleBrands: string[] = [];
  for (let offset = 16; offset + 4 <= Math.min(bytes.length, 64); offset += 4) {
    compatibleBrands.push(readAscii(bytes, offset, 4).toLowerCase());
  }

  if (majorBrand in ISOBMFF_BRANDS) {
    return { format: ISOBMFF_BRANDS[majorBrand], confident: true, detail: majorBrand };
  }
  const compatible = compatibleBrands.find((b) => b in ISOBMFF_BRANDS);
  if (compatible) {
    return { format: ISOBMFF_BRANDS[compatible], confident: true, detail: compatible };
  }
  return null;
}

/** Synchronous detection over an in-memory byte buffer. */
export function detectFormatFromBytes(bytes: Uint8Array): SignatureResult {
  // JPEG: FF D8 FF
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { format: "jpeg", confident: true };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: "png", confident: true };
  }
  // GIF: "GIF87a" or "GIF89a"
  const gifHeader = readAscii(bytes, 0, 6);
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return { format: "gif", confident: true };
  }
  // WebP: "RIFF" .... "WEBP"
  if (readAscii(bytes, 0, 4) === "RIFF" && readAscii(bytes, 8, 4) === "WEBP") {
    return { format: "webp", confident: true };
  }
  // TIFF: little-endian "II*\0" or big-endian "MM\0*"
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00])) {
    return { format: "tiff", confident: true };
  }
  if (startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) {
    return { format: "tiff", confident: true };
  }
  // HEIC / AVIF: ISOBMFF boxes.
  const isobmff = detectIsobmff(bytes);
  if (isobmff) return isobmff;

  return { format: "unknown", confident: false };
}

/** Reads the head of the file and detects its real container format. */
export async function detectFileSignature(
  file: File
): Promise<SignatureResult> {
  try {
    const head = await file.slice(
      0,
      IMPORT_LIMITS.signatureReadBytes
    ).arrayBuffer();
    return detectFormatFromBytes(new Uint8Array(head));
  } catch {
    // The file may be unreadable; treat as unknown rather than guessing.
    return { format: "unknown", confident: false };
  }
}
