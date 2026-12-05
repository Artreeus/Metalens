"use client";

/**
 * Metadata edit panel.
 *
 * Rendered inside the metadata inspector when the selected image supports
 * editing (JPEG: EXIF+GPS, WebP: EXIF+GPS, TIFF: EXIF+GPS, PNG: text+EXIF
 * +XMP, GIF: comment+XMP). Fields are grouped into collapsible sections
 * and prefilled from the file's real metadata. Edits are applied to a
 * verified copy download; the original file is never modified, and
 * nothing is enabled that has not passed the round-trip verification
 * suite.
 */

import * as React from "react";
import {
  Loader2,
  Pencil,
  Save,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Accordion } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  EDITABLE_SECTION_LABELS,
  EDITABLE_SECTION_ORDER,
  EDITABLE_FORMAT_BADGES,
  getEditableFieldsForFormat,
  type EditableFieldDef,
  type EditableSection,
} from "@/lib/edit/editable-fields";
import { isEditError } from "@/lib/edit/jpeg-editor";
import {
  useWorkspaceStore,
  type WorkspaceImage,
} from "@/store/workspace-store";
import { EditableFieldRow, EditableSectionBody } from "./edit-field-row";

export const EDIT_EVENT = "metalens:edit-metadata";

export function EditPanel({ image }: { image: WorkspaceImage }) {
  const applyEdits = useWorkspaceStore((s) => s.applyEdits);
  const editable = useWorkspaceStore((s) => s.isImageEditable(image.id));

  const fields = React.useMemo(
    () => getEditableFieldsForFormat(image.detectedFormat),
    [image.detectedFormat]
  );
  const sections = React.useMemo(
    () =>
      EDITABLE_SECTION_ORDER.filter((section) =>
        fields.some((f) => f.section === section)
      ),
    [fields]
  );
  const scopeBadge =
    EDITABLE_FORMAT_BADGES[image.detectedFormat] ?? "Metadata";

  const [open, setOpen] = React.useState(false);
  const [current, setCurrent] = React.useState<Record<string, string>>({});
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [cleared, setCleared] = React.useState<Set<string>>(new Set());
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [openSections, setOpenSections] = React.useState<string[]>([]);
  const panelRef = React.useRef<HTMLDivElement>(null);

  const prefill = React.useCallback(async () => {
    setLoading(true);
    try {
      const buffer = await image.file.arrayBuffer();
      // Dynamic imports keep the editors out of the initial bundle.
      let found: Record<string, string>;
      if (image.detectedFormat === "png") {
        // Aggregated: text chunks + eXIf (EXIF/GPS) + XMP packet.
        const { readPngEditableValues } = await import(
          "@/lib/edit/png-editor"
        );
        found = readPngEditableValues(buffer);
      } else if (image.detectedFormat === "webp") {
        const { readWebpEditableValues, readWebpXmpEditableValues } =
          await import("@/lib/edit/webp-editor");
        found = {
          ...readWebpEditableValues(buffer),
          ...readWebpXmpEditableValues(buffer),
        };
      } else if (image.detectedFormat === "tiff") {
        const { readTiffEditableValues } = await import(
          "@/lib/edit/tiff-editor"
        );
        found = readTiffEditableValues(buffer);
      } else if (image.detectedFormat === "gif") {
        const { readGifEditableValues } = await import(
          "@/lib/edit/gif-editor"
        );
        found = readGifEditableValues(buffer);
      } else {
        const { readEditableValues, readJpegXmpEditableValues } =
          await import("@/lib/edit/jpeg-editor");
        found = {
          ...readEditableValues(buffer),
          ...readJpegXmpEditableValues(buffer),
        };
      }
      setCurrent(found);
      setValues(found);
      setCleared(new Set());
    } catch {
      toast.error("Edit prefill failed", {
        description:
          "The metadata of this file could not be parsed, so it cannot be edited.",
      });
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }, [image.file, image.detectedFormat]);

  React.useEffect(() => {
    const onEdit = () => {
      if (!editable) return;
      setOpen(true);
      void prefill();
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(EDIT_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_EVENT, onEdit);
  }, [editable, prefill]);

  const onToggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    // Open the first section by default so the panel starts focused.
    setOpenSections(sections.length > 0 ? [sections[0]] : []);
    void prefill();
  };

  const changes = React.useMemo(() => {
    const count: string[] = [];
    for (const def of fields) {
      if (cleared.has(def.key)) {
        if (current[def.key] !== undefined) count.push(def.key);
        continue;
      }
      const value = (values[def.key] ?? "").trim();
      if (value === "") continue;
      if (def.kind === "date") {
        if (
          normalizeDateForCompare(value) !==
          normalizeDateForCompare(current[def.key] ?? "")
        ) {
          count.push(def.key);
        }
      } else if (value !== (current[def.key] ?? "")) {
        count.push(def.key);
      }
    }
    return count;
  }, [values, current, cleared, fields]);

  const onSave = async () => {
    if (changes.length === 0) return;
    setSaving(true);
    const payload: Record<string, string | null> = {};
    for (const key of changes) {
      payload[key] = cleared.has(key)
        ? null
        : (values[key] ?? "").trim();
    }
    try {
      const result = await applyEdits(image.id, payload);
      if (!result) return;
      toast.success("Edited copy downloaded", {
        description: `${result.verification.detail} Original file untouched.`,
      });
      // Reset to the saved state.
      setOpen(false);
    } catch (error) {
      toast.error("Editing failed", {
        description: isEditError(error)
          ? error.message
          : "The file could not be edited.",
      });
    } finally {
      setSaving(false);
    }
  };

  const resetAll = () => {
    setValues(current);
    setCleared(new Set());
  };

  if (!editable) return null;

  return (
    <div
      ref={panelRef}
      className="flex flex-col gap-3 rounded-lg border border-teal-600/40 bg-teal-600/5 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-sm font-medium">
          <Pencil className="size-4" aria-hidden="true" />
          Edit metadata
          <Badge variant="outline" className="font-normal">
            {scopeBadge}
          </Badge>
        </p>
        <Button
          size="sm"
          variant={open ? "ghost" : "outline"}
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? "Close the metadata editor" : "Open the metadata editor"}
        >
          {open ? (
            <>
              <X className="size-3.5" aria-hidden="true" />
              Close editor
            </>
          ) : (
            <>
              <Pencil className="size-3.5" aria-hidden="true" />
              Edit {scopeBadge}
            </>
          )}
        </Button>
      </div>

      {open && (
        <div className="flex flex-col gap-3">
          {loading ? (
            <p className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Reading current values…
            </p>
          ) : (
            <Accordion
              type="multiple"
              value={openSections}
              onValueChange={setOpenSections}
              className="rounded-md border border-border bg-card"
            >
              {EDITABLE_SECTION_ORDER.filter((section) =>
                sections.includes(section)
              ).map((section) => {
                const sectionFields = fields.filter(
                  (f) => f.section === section
                );
                const changedCount = sectionFields.filter((f) =>
                  changes.includes(f.key)
                ).length;
                return (
                  <EditableSectionBody
                    key={section}
                    section={section}
                    fields={sectionFields}
                    changedCount={changedCount}
                    current={current}
                    values={values}
                    cleared={cleared}
                    setValues={setValues}
                    setCleared={setCleared}
                  />
                );
              })}
            </Accordion>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2">
            <p className="text-xs text-muted-foreground">
              {changes.length === 0
                ? "Your original file is never modified — the edited copy is re-read and verified before download."
                : `${changes.length} field${changes.length === 1 ? "" : "s"} changed. Saving downloads a verified copy — the original file stays untouched.`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={resetAll}
                disabled={saving || changes.length === 0}
                aria-label="Reset all edits to the current file values"
              >
                Reset
              </Button>
              <Button
                size="sm"
                onClick={() => void onSave()}
                disabled={saving || changes.length === 0}
                aria-label={`Save edits and download a verified copy (${changes.length} change${changes.length === 1 ? "" : "s"})`}
              >
                {saving ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="size-3.5" aria-hidden="true" />
                )}
                Save{changes.length > 0 ? ` (${changes.length})` : ""}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Compares datetimes regardless of EXIF vs input date punctuation. */
export function normalizeDateForCompare(value: string): string {
  return value
    .trim()
    .replace(/^(\d{4})-(\d{2})-(\d{2})[T ]/, "$1:$2:$3 ");
}
