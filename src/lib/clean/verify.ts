/**
 * Cleaned-file verification.
 *
 * The cleaner may only claim a format is cleanable after proving the result:
 * the cleaned bytes are decoded as an image, re-read with the same metadata
 * reader the inspector uses, and re-scanned for AI provenance markers. Only
 * a passing verification lets the app offer the download.
 *
 * Deliberately kept containers (ICC color profiles, JFIF headers, structural
 * chunks) are not counted as failures — they are disclosed to the user.
 */

import { extractRawMetadata } from "@/lib/metadata/reader-client";
import { scanForAiSignals } from "@/lib/metadata/ai-detect";
import type { AiSignal } from "@/lib/metadata/ai-detect";

export interface CleanVerification {
  ok: boolean;
  /** Pixel dimensions of the decoded cleaned file, null if decoding failed. */
  decoded: { width: number; height: number } | null;
  /** Metadata groups that unexpectedly survived the clean. */
  remainingMetadataGroups: string[];
  /** AI signals that unexpectedly survived the clean. */
  remainingAiSignals: AiSignal[];
  /** Human-readable summary for toasts and dialogs. */
  detail: string;
}

/** Groups that must be empty after a clean. ICC is kept on purpose. */
const MUST_BE_EMPTY_GROUPS = [
  "exif",
  "gps",
  "iptc",
  "xmp",
  "mpf",
  "thumbnail",
] as const;

async function decodeDimensions(blob: Blob): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap !== "function") {
    // Older browsers without createImageBitmap: skip decode check rather
    // than fail — ExifReader round-trip still ran below.
    return null;
  }
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

function emptyGroup(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== "object") return false;
  return Object.keys(value as Record<string, unknown>).length === 0;
}

export async function verifyReencodedBlob(
  blob: Blob,
  expected: { width: number; height: number } | null
): Promise<CleanVerification> {
  const decoded = await decodeDimensions(blob);

  try {
    const buffer = await blob.arrayBuffer();
    const raw = await extractRawMetadata(buffer);
    // A freshly re-encoded PNG must contain no metadata groups at all.
    const remainingMetadataGroups = MUST_BE_EMPTY_GROUPS.filter(
      (group) => !emptyGroup(raw[group])
    );

    const aiScan = scanForAiSignals(buffer, "png");
    const remainingAiSignals = aiScan.signals;

    const dimsMatch =
      expected === null ||
      (decoded !== null &&
        decoded.width === expected.width &&
        decoded.height === expected.height);

    const ok =
      decoded !== null &&
      dimsMatch &&
      remainingMetadataGroups.length === 0 &&
      remainingAiSignals.length === 0;

    const parts: string[] = [];
    if (decoded) {
      parts.push(`decodes as ${decoded.width}×${decoded.height}`);
    }
    parts.push("contains no metadata by construction");
    parts.push("no AI provenance markers remain");
    if (expected && !dimsMatch) {
      parts.push(`dimensions differ from the decoded source`);
    }

    return {
      ok,
      decoded,
      remainingMetadataGroups,
      remainingAiSignals,
      detail: ok
        ? `Verified: ${parts.join(", ")}.`
        : [
            decoded === null ? "re-encoded file failed to decode" : null,
            remainingMetadataGroups.length > 0
              ? `metadata groups unexpectedly present: ${remainingMetadataGroups.join(", ")}`
              : null,
            remainingAiSignals.length > 0
              ? `${remainingAiSignals.length} AI marker(s) still present`
              : null,
            dimsMatch ? null : "dimension mismatch versus the source image",
          ]
            .filter(Boolean)
            .join("; "),
    };
  } catch (error) {
    return {
      ok: false,
      decoded,
      remainingMetadataGroups: [],
      remainingAiSignals: [],
      detail:
        error instanceof Error
          ? `Verification could not re-read the re-encoded file: ${error.message}`
          : "Verification could not re-read the re-encoded file.",
    };
  }
}

export async function verifyCleanedBlob(
  blob: Blob,
  format: string
): Promise<CleanVerification> {
  const decoded = await decodeDimensions(blob);

  let remainingMetadataGroups: string[] = [];
  try {
    const buffer = await blob.arrayBuffer();
    const raw = await extractRawMetadata(buffer);
    remainingMetadataGroups = MUST_BE_EMPTY_GROUPS.filter(
      (group) => !emptyGroup(raw[group])
    );

    const aiScan = scanForAiSignals(buffer, format);
    const remainingAiSignals = aiScan.signals;

    const ok = decoded !== null && remainingMetadataGroups.length === 0 && remainingAiSignals.length === 0;

    const parts: string[] = [];
    if (decoded) {
      parts.push(`decodes as ${decoded.width}×${decoded.height}`);
    }
    parts.push("no EXIF / IPTC / XMP metadata remains");
    parts.push("no AI provenance markers remain");

    return {
      ok,
      decoded,
      remainingMetadataGroups,
      remainingAiSignals,
      detail: ok
        ? `Verified: ${parts.join(", ")}.`
        : [
            decoded === null ? "cleaned file failed to decode" : null,
            remainingMetadataGroups.length > 0
              ? `metadata groups still present: ${remainingMetadataGroups.join(", ")}`
              : null,
            remainingAiSignals.length > 0
              ? `${remainingAiSignals.length} AI marker(s) still present`
              : null,
          ]
            .filter(Boolean)
            .join("; "),
    };
  } catch (error) {
    return {
      ok: false,
      decoded,
      remainingMetadataGroups: [],
      remainingAiSignals: [],
      detail:
        error instanceof Error
          ? `Verification could not re-read the cleaned file: ${error.message}`
          : "Verification could not re-read the cleaned file.",
    };
  }
}
