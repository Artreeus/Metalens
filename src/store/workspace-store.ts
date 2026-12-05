"use client";

/**
 * Workspace store.
 *
 * Holds the image queue, the selected image, and per-image processing state.
 * Original File objects are immutable and are never replaced. Object URLs are
 * created when an image enters the queue and revoked when it is removed or
 * the workspace is cleared.
 */

import { create } from "zustand";
import type { DetectedFormat } from "@/lib/image/signature";
import {
  ImportValidationError,
  humanizeValidationErrorCode,
  validateFileBasics,
  validateImageFile,
  type ImageDimensions,
} from "@/lib/image/validation";
import {
  extractRawMetadata,
} from "@/lib/metadata/reader-client";
import {
  normalizeMetadata,
  type FileSummary,
} from "@/lib/metadata/normalizer";
import { scanForAiSignals } from "@/lib/metadata/ai-detect";
import {
  CleanError,
  isCleanError,
  cleanMetadata,
  isFormatCleanable,
  type CleanResult,
} from "@/lib/clean/cleaner";
import {
  ReencodeError,
  isReencodeError,
  isReencodable,
  reencodeToPng,
  type ReencodeResult,
} from "@/lib/clean/reencode";
import {
  verifyCleanedBlob,
  verifyReencodedBlob,
  type CleanVerification,
} from "@/lib/clean/verify";
import {
  EditError,
  isEditError,
  applyJpegEdits,
  applyJpegXmpEdits,
  normalizeEditValues,
  type FieldEdits,
} from "@/lib/edit/jpeg-editor";
import { applyPngEdits, applyPngExifEdits, applyPngXmpEdits } from "@/lib/edit/png-editor";
import { applyWebpEdits, applyWebpXmpEdits } from "@/lib/edit/webp-editor";
import { applyTiffEdits } from "@/lib/edit/tiff-editor";
import { applyGifEdits, applyGifXmpEdits, readGifMetadata } from "@/lib/edit/gif-editor";
import { readXmpValues } from "@/lib/edit/xmp-editor";
import {
  verifyEditedJpeg,
  verifyEditedPng,
  verifyEditedWebp,
  verifyEditedTiff,
  verifyEditedGif,
  type EditVerification,
} from "@/lib/edit/verify-edit";
import { isFormatEditable, findEditableField } from "@/lib/edit/editable-fields";
import type { MetadataExtraction } from "@/lib/metadata/types";

export type ImageStatus = "validating" | "ready" | "error";

export interface WorkspaceImage {
  id: string;
  /** Immutable source File. Never mutated, never replaced. */
  file: File;
  name: string;
  size: number;
  lastModified: number;
  browserMimeType: string;
  objectUrl: string;
  detectedFormat: DetectedFormat;
  signatureVerified: boolean;
  formatDetail?: string;
  dimensions: ImageDimensions | null;
  previewAvailable: boolean;
  status: ImageStatus;
  errors: string[];
  addedAt: number;
}

export interface ImportIssue {
  /** Name of the rejected file (never its contents). */
  fileName: string;
  reason: string;
  code?: string;
}

interface WorkspaceState {
  images: WorkspaceImage[];
  selectedImageId: string | null;
  /** Files currently mid-validation, not yet in the queue. */
  pendingImports: number;
  importIssues: ImportIssue[];
  /** Per-image metadata extraction state, keyed by image id. */
  metadataByImageId: Record<string, MetadataExtraction>;

  addFiles: (files: File[] | FileList) => Promise<void>;
  removeImage: (id: string) => void;
  clearWorkspace: () => void;
  selectImage: (id: string | null) => void;
  dismissImportIssues: () => void;
  extractMetadata: (id: string) => Promise<void>;
  /**
   * Builds a cleaned copy of the image (original stays untouched), verifies
   * the result (decode + metadata re-read + AI rescan), and only then
   * triggers the download. Returns null when cleaning is not possible for
   * the selected image; throws CleanError when cleaning or verification
   * fails so the UI can explain why nothing was downloaded.
   */
  cleanImage: (
    id: string
  ) => Promise<{ result: CleanResult; verification: CleanVerification } | null>;
  isImageCleanable: (id: string) => boolean;
  /**
   * Rebuilds the image from its pixels into a brand-new PNG file
   * (screenshot-style, but pixel-exact and lossless). The result is
   * verified (decode + metadata re-read + AI rescan) before download.
   * Returns null when the image cannot be re-encoded; throws
   * ReencodeError on failure so the UI can explain why.
   */
  reencodeImage: (
    id: string
  ) => Promise<{
    result: ReencodeResult;
    verification: CleanVerification;
  } | null>;
  isImageReencodable: (id: string) => boolean;
  /**
   * Applies metadata edits to a verified copy and confirms every edit by
   * re-parsing the written file (decode + independent re-read) before the
   * download. Supports JPEG (EXIF+GPS+XMP), PNG (text chunks + eXIf +
   * XMP), WebP (EXIF+GPS+XMP), TIFF (EXIF+GPS via IFD rebuild), and GIF
   * (comment block + XMP). The original file is never modified.
   * Throws EditError on failure so the UI can explain why nothing was
   * downloaded.
   */
  applyEdits: (
    id: string,
    edits: Record<string, string | null>
  ) => Promise<{ fileName: string; verification: EditVerification } | null>;
  isImageEditable: (id: string) => boolean;
}

let idCounter = 0;

/**
 * Routes an edits payload into the three writer families: EXIF/GPS
 * (piexifjs dictionaries), PNG text chunks, and XMP packet properties.
 * Throws EditError for keys that are not editable fields at all.
 */
function partitionEdits(
  edits: FieldEdits
): { exif: FieldEdits; text: FieldEdits; xmp: FieldEdits } {
  const exif: FieldEdits = {};
  const text: FieldEdits = {};
  const xmp: FieldEdits = {};
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def) {
      throw new EditError(`"${key}" is not an editable field.`);
    }
    if (def.xmpProp !== undefined) xmp[key] = value;
    else if (def.pngKeyword !== undefined || def.gifComment !== undefined) {
      text[key] = value;
    } else if (def.ifd !== undefined) exif[key] = value;
    else {
      throw new EditError(`"${key}" is not backed by a writable metadata store.`);
    }
  }
  return { exif, text, xmp };
}

function createImageId(): string {
  idCounter += 1;
  return `img-${Date.now().toString(36)}-${idCounter}`;
}

function fileToArray(files: File[] | FileList): File[] {
  return Array.from(files);
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  images: [],
  selectedImageId: null,
  pendingImports: 0,
  importIssues: [],
  metadataByImageId: {},

  addFiles: async (filesInput) => {
    const files = fileToArray(filesInput);
    if (files.length === 0) return;

    const issues: ImportIssue[] = [];

    // Reserve capacity eagerly so a burst of drops cannot exceed the limit.
    set((state) => ({
      pendingImports: state.pendingImports + files.length,
    }));

    for (const file of files) {
      const currentCount =
        get().images.length + (get().pendingImports - 1);

      try {
        validateFileBasics(file, currentCount);
      } catch (error) {
        const code =
          error instanceof ImportValidationError ? error.code : undefined;
        issues.push({
          fileName: file.name,
          reason:
            error instanceof ImportValidationError
              ? error.message
              : humanizeValidationErrorCode("unreadable"),
          code,
        });
        set((state) => ({ pendingImports: state.pendingImports - 1 }));
        continue;
      }

      const id = createImageId();
      const objectUrl = URL.createObjectURL(file);

      const placeholder: WorkspaceImage = {
        id,
        file,
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        browserMimeType: file.type,
        objectUrl,
        detectedFormat: "unknown",
        signatureVerified: false,
        dimensions: null,
        previewAvailable: false,
        status: "validating",
        errors: [],
        addedAt: Date.now(),
      };

      set((state) => ({
        images: [...state.images, placeholder],
        selectedImageId: state.selectedImageId ?? id,
      }));

      try {
        const validated = await validateImageFile(file);
        set((state) => ({
          images: state.images.map((img) =>
            img.id === id
              ? {
                  ...img,
                  detectedFormat: validated.detectedFormat,
                  signatureVerified: validated.signatureVerified,
                  formatDetail: validated.formatDetail,
                  dimensions: validated.dimensions,
                  previewAvailable: validated.previewAvailable,
                  status: "ready",
                }
              : img
          ),
          pendingImports: state.pendingImports - 1,
        }));
      } catch (error) {
        const reason =
          error instanceof ImportValidationError
            ? error.message
            : "The file could not be processed.";
        const code =
          error instanceof ImportValidationError ? error.code : undefined;
        // Reject the file: revoke its preview URL and drop it from the queue.
        URL.revokeObjectURL(objectUrl);
        issues.push({ fileName: file.name, reason, code });
        set((state) => ({
          images: state.images.filter((img) => img.id !== id),
          selectedImageId:
            state.selectedImageId === id
              ? state.images.find((img) => img.id !== id)?.id ?? null
              : state.selectedImageId,
          pendingImports: state.pendingImports - 1,
        }));
      }
    }

    if (issues.length > 0) {
      set((state) => ({ importIssues: [...state.importIssues, ...issues] }));
    }
  },

  removeImage: (id) => {
    set((state) => {
      const target = state.images.find((img) => img.id === id);
      if (target) {
        URL.revokeObjectURL(target.objectUrl);
      }
      const remaining = state.images.filter((img) => img.id !== id);
      // Drop the metadata record with the image to avoid retaining memory.
      const metadataByImageId = { ...state.metadataByImageId };
      delete metadataByImageId[id];
      return {
        images: remaining,
        metadataByImageId,
        selectedImageId:
          state.selectedImageId === id
            ? remaining[0]?.id ?? null
            : state.selectedImageId,
      };
    });
  },

  clearWorkspace: () => {
    set((state) => {
      for (const img of state.images) {
        URL.revokeObjectURL(img.objectUrl);
      }
      return {
        images: [],
        selectedImageId: null,
        importIssues: [],
        metadataByImageId: {},
      };
    });
  },

  selectImage: (id) => {
    set({ selectedImageId: id });
  },

  dismissImportIssues: () => {
    set({ importIssues: [] });
  },

  isImageCleanable: (id) => {
    const image = get().images.find((img) => img.id === id);
    return Boolean(image && image.status === "ready" && isFormatCleanable(image.detectedFormat));
  },

  cleanImage: async (id) => {
    const image = get().images.find((img) => img.id === id);
    if (!image || image.status !== "ready") return null;
    if (!isFormatCleanable(image.detectedFormat)) return null;

    try {
      const buffer = await image.file.arrayBuffer();
      const result = cleanMetadata(buffer, image.detectedFormat, image.browserMimeType);

      // Prove the result before offering it: decode, re-read metadata with
      // the same reader the inspector uses, and re-scan for AI markers.
      const verification = await verifyCleanedBlob(
        result.blob,
        image.detectedFormat
      );
      if (!verification.ok) {
        throw new CleanError(
          `The cleaned copy did not pass verification (${verification.detail}). Nothing was downloaded.`
        );
      }

      const base = image.name.replace(/\.[^./\\]+$/, "") || image.name;
      const extension = image.name.includes(".") ? image.name.slice(image.name.lastIndexOf(".")) : "";
      const cleanedName = `${base}-cleaned${extension}`;
      downloadBlob(result.blob, cleanedName);
      return { result, verification };
    } catch (error) {
      if (isCleanError(error)) throw error;
      throw new CleanError(
        error instanceof Error
          ? `The file could not be cleaned: ${error.message}`
          : "The file could not be cleaned."
      );
    }
  },

  isImageReencodable: (id) => {
    const image = get().images.find((img) => img.id === id);
    return Boolean(
      image &&
        isReencodable({ status: image.status, previewAvailable: image.previewAvailable })
    );
  },

  reencodeImage: async (id) => {
    const image = get().images.find((img) => img.id === id);
    if (!image || image.status !== "ready") return null;
    if (!isReencodable({ status: image.status, previewAvailable: image.previewAvailable })) {
      return null;
    }

    try {
      const result = await reencodeToPng(image.file);

      // Prove the result before offering it: decode it, re-read metadata
      // with the same reader the inspector uses, and re-scan for AI markers.
      const verification = await verifyReencodedBlob(result.blob, {
        width: result.width,
        height: result.height,
      });
      if (!verification.ok) {
        throw new CleanError(
          `The re-encoded copy did not pass verification (${verification.detail}). Nothing was downloaded.`
        );
      }

      const base = image.name.replace(/\.[^./\\]+$/, "") || image.name;
      downloadBlob(result.blob, `${base}-reencoded.png`);
      return { result, verification };
    } catch (error) {
      if (isReencodeError(error) || isCleanError(error)) throw error;
      throw new ReencodeError(
        error instanceof Error
          ? `The image could not be re-encoded: ${error.message}`
          : "The image could not be re-encoded."
      );
    }
  },

  isImageEditable: (id) => {
    const image = get().images.find((img) => img.id === id);
    return Boolean(
      image && image.status === "ready" && isFormatEditable(image.detectedFormat)
    );
  },

  applyEdits: async (id, rawEdits) => {
    const image = get().images.find((img) => img.id === id);
    if (!image || image.status !== "ready") return null;
    const format = image.detectedFormat;
    if (!isFormatEditable(format)) {
      throw new EditError(
        `Editing is not implemented for ${format.toUpperCase()} yet.`
      );
    }
    if (Object.keys(rawEdits).length === 0) return null;

    try {
      // Normalize + validate first (dates to EXIF format, ratings 0–5,
      // text cleaned) — before any bytes are touched.
      const edits = normalizeEditValues(rawEdits);
      const { exif, text, xmp } = partitionEdits(edits);

      const gpsExpected: { latitude?: number; longitude?: number; altitude?: number } = {};
      for (const [key, value] of Object.entries(edits)) {
        if (value === null) continue;
        if (key === "gps.lat") gpsExpected.latitude = Number(value);
        if (key === "gps.lon") gpsExpected.longitude = Number(value);
        if (key === "gps.alt") gpsExpected.altitude = Number(value);
      }

      const buffer = await image.file.arrayBuffer();
      const original = new Uint8Array(buffer);

      // Each writer family transforms the bytes sequentially; each one
      // copies every byte it does not own, so pixel data is never touched.
      let editedBytes: Uint8Array = original;

      if (format === "jpeg") {
        if (Object.keys(exif).length > 0) {
          editedBytes = applyJpegEdits(editedBytes, exif);
        }
        if (Object.keys(xmp).length > 0) {
          editedBytes = applyJpegXmpEdits(editedBytes, xmp);
        }
      } else if (format === "png") {
        if (Object.keys(text).length > 0) {
          editedBytes = applyPngEdits(editedBytes, text);
        }
        if (Object.keys(exif).length > 0) {
          editedBytes = applyPngExifEdits(editedBytes, exif);
        }
        if (Object.keys(xmp).length > 0) {
          editedBytes = applyPngXmpEdits(editedBytes, xmp);
        }
      } else if (format === "webp") {
        if (Object.keys(exif).length > 0) {
          editedBytes = applyWebpEdits(editedBytes, exif);
        }
        if (Object.keys(xmp).length > 0) {
          editedBytes = applyWebpXmpEdits(editedBytes, xmp);
        }
      } else if (format === "tiff") {
        if (Object.keys(exif).length === 0) {
          throw new EditError(
            "TIFF editing covers EXIF and GPS fields; nothing to write."
          );
        }
        editedBytes = applyTiffEdits(editedBytes, exif);
      } else if (format === "gif") {
        if (Object.keys(exif).length > 0) {
          throw new EditError(
            "GIF files do not carry EXIF; edit the comment or XMP fields instead."
          );
        }
        if (Object.keys(text).length > 0) {
          editedBytes = applyGifEdits(editedBytes, text);
        }
        if (Object.keys(xmp).length > 0) {
          editedBytes = applyGifXmpEdits(editedBytes, xmp);
        }
      } else {
        throw new EditError(
          `Editing is not implemented for ${format.toUpperCase()} yet.`
        );
      }

      // Prove the result before offering it: decode + independent re-parse
      // of every writer family's output, + pixel/scan-data integrity check.
      let verification: EditVerification;
      let mimeType: string;
      const base = image.name.replace(/\.[^./\\]+$/, "") || image.name;
      if (format === "jpeg") {
        verification = await verifyEditedJpeg(editedBytes, edits, gpsExpected, original);
        mimeType = "image/jpeg";
      } else if (format === "png") {
        verification = await verifyEditedPng(editedBytes, edits, gpsExpected, original);
        mimeType = "image/png";
      } else if (format === "tiff") {
        verification = await verifyEditedTiff(editedBytes, edits, gpsExpected, original);
        mimeType = "image/tiff";
      } else if (format === "gif") {
        verification = await verifyEditedGif(editedBytes, edits, gpsExpected, original);
        mimeType = "image/gif";
      } else {
        verification = await verifyEditedWebp(editedBytes, edits, gpsExpected, original);
        mimeType = "image/webp";
      }

      if (!verification.ok) {
        throw new EditError(
          `The edited copy did not pass verification (${verification.detail}). Nothing was downloaded.`
        );
      }

      const fileName = `${base}-edited.${format === "jpeg" ? "jpg" : format}`;
      downloadBlob(
        new Blob([editedBytes], { type: mimeType }),
        fileName
      );
      return { fileName, verification };
    } catch (error) {
      if (isEditError(error)) throw error;
      throw new EditError(
        error instanceof Error
          ? `The file could not be edited: ${error.message}`
          : "The file could not be edited."
      );
    }
  },

  extractMetadata: async (id) => {
    const existing = get().metadataByImageId[id];
    if (existing && existing.status === "pending") return;

    const image = get().images.find((img) => img.id === id);
    if (!image || image.status !== "ready") return;

    set((state) => ({
      metadataByImageId: {
        ...state.metadataByImageId,
        [id]: {
          status: "pending",
          result: null,
          extractedAt: Date.now(),
        },
      },
    }));

    try {
      // Read a fresh copy of the bytes; the buffer is only used here.
      const buffer = await image.file.arrayBuffer();
      const raw = await extractRawMetadata(buffer);

      // GIF: ExifReader only reads the file header, so block-level
      // metadata (comment extensions, XMP Application Extension) is
      // merged from a custom block walk.
      if (image.detectedFormat === "gif") {
        const gifMeta = readGifMetadata(new Uint8Array(buffer));
        if (gifMeta) {
          const gifGroup: Record<string, unknown> = { ...(raw.gif ?? {}) };
          if (gifMeta.comments.length > 0) {
            gifGroup["Comment"] = {
              description: gifMeta.comments.join("\n"),
              value: gifMeta.comments.join("\n"),
            };
          }
          raw.gif = gifGroup;
          if (gifMeta.xmpPacket !== null) {
            const xmpValues = readXmpValues(gifMeta.xmpPacket);
            const labelFor: Record<string, string> = {
              title: "Title",
              description: "Description",
              creator: "Creator",
              subject: "Subject",
              rating: "Rating",
            };
            const xmpGroup: Record<string, unknown> = { ...(raw.xmp ?? {}) };
            for (const [prop, value] of Object.entries(xmpValues)) {
              const label = labelFor[prop] ?? prop;
              xmpGroup[label] = { description: value, value };
            }
            raw.xmp = xmpGroup as typeof raw.xmp;
          }
        }
      }
      const summary: FileSummary = {
        name: image.name,
        size: image.size,
        detectedFormat:
          image.detectedFormat === "unknown"
            ? "unknown"
            : image.detectedFormat.toUpperCase(),
        mimeType: image.browserMimeType,
        lastModified: image.lastModified,
        width: image.dimensions?.width ?? null,
        height: image.dimensions?.height ?? null,
      };
      const result = normalizeMetadata(raw, summary);
      const aiScan = scanForAiSignals(buffer, image.detectedFormat);
      set((state) => ({
        metadataByImageId: {
          ...state.metadataByImageId,
          [id]: {
            status: "ready",
            result: { ...result, aiSignals: aiScan.signals },
            extractedAt: Date.now(),
          },
        },
      }));
    } catch (error) {
      set((state) => ({
        metadataByImageId: {
          ...state.metadataByImageId,
          [id]: {
            status: "error",
            result: null,
            error:
              error instanceof Error
                ? error.message
                : "Metadata could not be read from this file.",
            extractedAt: Date.now(),
          },
        },
      }));
    }
  },
}));

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Give the download a tick to start before revoking.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function selectSelectedImage(
  state: WorkspaceState
): WorkspaceImage | null {
  return (
    state.images.find((img) => img.id === state.selectedImageId) ??
    state.images[0] ??
    null
  );
}
