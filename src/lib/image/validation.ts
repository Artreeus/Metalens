/**
 * Import validation pipeline.
 *
 * Runs entirely in the browser. A file is only accepted when its binary
 * signature matches a supported container and it fits the configured limits.
 */

import {
  IMPORT_LIMITS,
  type ImageFormatId,
} from "./formats";
import { detectFileSignature, type DetectedFormat } from "./signature";
import { probeImageDimensions, type ImageDimensions } from "./dimensions";

export interface ValidatedImage {
  detectedFormat: DetectedFormat;
  signatureVerified: boolean;
  formatDetail?: string;
  dimensions: ImageDimensions | null;
  previewAvailable: boolean;
}

export type ValidationErrorCode =
  | "unsupported-format"
  | "file-too-large"
  | "unreadable"
  | "workspace-full";

export class ImportValidationError extends Error {
  readonly code: ValidationErrorCode;

  constructor(code: ValidationErrorCode, message: string) {
    super(message);
    this.name = "ImportValidationError";
    this.code = code;
  }
}

export function humanizeValidationErrorCode(code: ValidationErrorCode): string {
  switch (code) {
    case "unsupported-format":
      return "Unsupported file. MetaLens accepts JPEG, PNG, WebP, TIFF, HEIC/HEIF, AVIF, and GIF images.";
    case "file-too-large":
      return `File is too large. The maximum size per image is ${formatBytes(
        IMPORT_LIMITS.maxFileSizeBytes
      )}.`;
    case "unreadable":
      return "The file could not be read. It may be corrupted or inaccessible.";
    case "workspace-full":
      return `The workspace is full. A maximum of ${IMPORT_LIMITS.maxFileCount} images can be held in memory at once.`;
  }
}

/** First-pass checks that do not require reading file contents. */
export function validateFileBasics(file: File, currentCount: number): void {
  if (file.size > IMPORT_LIMITS.maxFileSizeBytes) {
    throw new ImportValidationError("file-too-large", humanizeValidationErrorCode("file-too-large"));
  }
  if (file.size === 0) {
    throw new ImportValidationError("unreadable", humanizeValidationErrorCode("unreadable"));
  }
  if (currentCount >= IMPORT_LIMITS.maxFileCount) {
    throw new ImportValidationError("workspace-full", humanizeValidationErrorCode("workspace-full"));
  }
}

/** Full validation: signature detection plus pixel probing. */
export async function validateImageFile(
  file: File
): Promise<ValidatedImage> {
  const signature = await detectFileSignature(file);

  if (signature.format === "unknown") {
    throw new ImportValidationError(
      "unsupported-format",
      humanizeValidationErrorCode("unsupported-format")
    );
  }

  const dimensions = await probeImageDimensions(file);

  return {
    detectedFormat: signature.format,
    signatureVerified: signature.confident,
    formatDetail: signature.detail,
    dimensions,
    previewAvailable: dimensions !== null,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`;
}
