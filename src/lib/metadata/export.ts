"use client";

/**
 * Metadata JSON building, copying, and export.
 *
 * The exported JSON is a faithful, complete representation of the fields
 * that were actually read from the file — no truncation, no invented data.
 */

import type { MetadataExtraction } from "./types";
import { CATEGORY_META } from "./types";

export function buildMetadataJson(
  fileSummary: {
    name: string;
    size: number;
    detectedFormat: string;
  },
  extraction: MetadataExtraction
): string {
  const categories: Record<string, Array<Record<string, unknown>>> = {};
  for (const field of extraction.result?.fields ?? []) {
    const key = field.category;
    if (!categories[key]) categories[key] = [];
    categories[key].push({
      label: field.label,
      value: field.rawValue ?? field.value,
      displayValue: field.rawValue ? field.value : undefined,
      container: field.container,
      readOnly: field.readOnly,
      sensitive: field.sensitive,
    });
  }

  return JSON.stringify(
    {
      tool: "MetaLens",
      file: {
        name: fileSummary.name,
        size: fileSummary.size,
        detectedFormat: fileSummary.detectedFormat,
      },
      extractedAt: new Date(extraction.extractedAt).toISOString(),
      hasMetadata: extraction.result?.hasMetadata ?? false,
      categories,
    },
    null,
    2
  );
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path.
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function downloadJson(fileName: string, content: string): void {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const base = fileName.replace(/\.[^./\\]+$/, "") || fileName;
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${base}.metadata.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Give the download a tick to start before revoking.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Escapes a value for RFC 4180 CSV output. */
function csvEscape(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

/**
 * Builds a spreadsheet-friendly CSV of every field that was actually
 * read from the file — one row per field, with the category it belongs
 * to and whether it is flagged as privacy-sensitive.
 */
export function buildMetadataCsv(
  fileSummary: {
    name: string;
    size: number;
    detectedFormat: string;
  },
  extraction: MetadataExtraction
): string {
  const rows: string[][] = [
    ["category", "label", "value", "container", "read_only", "sensitive"],
  ];
  for (const field of extraction.result?.fields ?? []) {
    rows.push([
      categoryLabel(field.category),
      field.label,
      field.rawValue ?? field.value,
      field.container,
      field.readOnly ? "yes" : "no",
      field.sensitive ? "yes" : "no",
    ]);
  }
  return rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
}

export function downloadCsv(fileName: string, content: string): void {
  const blob = new Blob([`\uFEFF${content}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  try {
    const base = fileName.replace(/\.[^./\\]+$/, "") || fileName;
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${base}.metadata.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function categoryLabel(category: string): string {
  const meta = CATEGORY_META[category as keyof typeof CATEGORY_META];
  return meta ? meta.label : category;
}
