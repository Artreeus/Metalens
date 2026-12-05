"use client";

/**
 * Edit-panel building blocks: an accordion section body and the per-field
 * row. Fields render friendly, purpose-built controls:
 *  - date fields get a real date/time picker plus a "now" shortcut
 *  - orientation gets a labelled dropdown
 *  - text fields get plain inputs with a short hint
 * Clearing a field removes the tag from the file; a restore link undoes
 * it before saving.
 */

import * as React from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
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
  type EditableFieldDef,
} from "@/lib/edit/editable-fields";
import { normalizeDateForCompare } from "./edit-panel";

const ORIENTATION_OPTIONS: { value: string; label: string }[] = [
  { value: "1", label: "Normal" },
  { value: "2", label: "Flip horizontal" },
  { value: "3", label: "Rotate 180°" },
  { value: "4", label: "Flip vertical" },
  { value: "5", label: "Transpose" },
  { value: "6", label: "Rotate 90° clockwise" },
  { value: "7", label: "Transverse" },
  { value: "8", label: "Rotate 90° counter-clockwise" },
];

/**
 * EXIF stores "YYYY:MM:DD HH:MM:SS"; <input type="datetime-local">
 * wants "YYYY-MM-DDTHH:MM:SS". These helpers convert in both directions
 * without changing the instant — EXIF datetimes have no timezone, so the
 * picker edits the stored wall-clock time directly.
 */
function exifDateToLocalInput(value: string): string {
  const m = value
    .trim()
    .match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return "";
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}`;
}

function localInputToExifDate(value: string): string {
  const m = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return value; // let the writer's validator report the problem
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? "00"}`;
}

/** Formats the current local wall time as an EXIF datetime string. */
function nowAsExifDate(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(
    d.getDate()
  )} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function EditableSectionBody({
  section,
  fields,
  changedCount,
  current,
  values,
  cleared,
  setValues,
  setCleared,
}: {
  section: EditableFieldDef["section"];
  fields: EditableFieldDef[];
  changedCount: number;
  current: Record<string, string>;
  values: Record<string, string>;
  cleared: Set<string>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setCleared: React.Dispatch<React.SetStateAction<Set<string>>>;
}) {
  return (
    <AccordionItem value={section} className="border-b border-border last:border-b-0">
      <AccordionTrigger className="px-4 py-3 text-sm hover:no-underline">
        <span className="flex items-center gap-2">
          {EDITABLE_SECTION_LABELS[section]}
          {changedCount > 0 && (
            <span className="rounded-full bg-teal-600/15 px-2 py-0.5 text-[11px] font-medium text-teal-700 dark:text-teal-400">
              {changedCount} changed
            </span>
          )}
          <span className="text-[11px] font-normal text-muted-foreground">
            {fields.length} field{fields.length === 1 ? "" : "s"}
          </span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="px-4 pb-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((def) => (
            <EditableFieldRow
              key={def.key}
              def={def}
              current={current[def.key]}
              value={values[def.key] ?? ""}
              isCleared={cleared.has(def.key)}
              onChange={(value) => {
                setValues((prev) => ({ ...prev, [def.key]: value }));
                setCleared((prev) => {
                  const next = new Set(prev);
                  next.delete(def.key);
                  return next;
                });
              }}
              onClear={() => {
                setCleared((prev) => new Set(prev).add(def.key));
              }}
              onRestore={() => {
                setCleared((prev) => {
                  const next = new Set(prev);
                  next.delete(def.key);
                  return next;
                });
              }}
            />
          ))}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

export function EditableFieldRow({
  def,
  current,
  value,
  isCleared,
  onChange,
  onClear,
  onRestore,
}: {
  def: EditableFieldDef;
  current: string | undefined;
  value: string;
  isCleared: boolean;
  onChange: (value: string) => void;
  onClear: () => void;
  onRestore: () => void;
}) {
  const trimmed = value.trim();
  const changed =
    isCleared ||
    (trimmed !== "" &&
      (def.kind === "date"
        ? normalizeDateForCompare(trimmed) !==
          normalizeDateForCompare(current ?? "")
        : trimmed !== (current ?? "")));

  const hasCurrent = current !== undefined && current !== "";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <label htmlFor={`edit-${def.key}`} className="text-xs font-medium">
          {def.label}
        </label>
        {isCleared ? (
          <button
            type="button"
            onClick={onRestore}
            className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            aria-label={`Restore ${def.label} to its current value`}
          >
            <CheckCircle2 className="size-3" aria-hidden="true" />
            restore
          </button>
        ) : (
          hasCurrent && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-destructive"
              aria-label={`Remove ${def.label} from the file`}
            >
              <XCircle className="size-3" aria-hidden="true" />
              remove
            </button>
          )
        )}
      </div>

      {def.kind === "date" ? (
        <div className="flex items-center gap-1">
          <Input
            id={`edit-${def.key}`}
            type="datetime-local"
            step={1}
            value={isCleared ? "" : exifDateToLocalInput(value)}
            disabled={isCleared}
            onChange={(e) => onChange(localInputToExifDate(e.target.value))}
            className={changed ? "border-teal-600" : undefined}
            aria-label={`${def.label} — date and time picker`}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-9 shrink-0 px-2 text-xs text-muted-foreground"
            disabled={isCleared}
            onClick={() => onChange(nowAsExifDate())}
            aria-label={`Set ${def.label} to the current date and time`}
          >
            now
          </Button>
        </div>
      ) : def.kind === "orientation" ? (
        <Select
          value={isCleared ? undefined : value || undefined}
          onValueChange={onChange}
          disabled={isCleared}
        >
          <SelectTrigger
            id={`edit-${def.key}`}
            className={changed ? "border-teal-600" : undefined}
            aria-label={def.label}
          >
            <SelectValue
              placeholder={
                hasCurrent
                  ? ORIENTATION_OPTIONS.find((o) => o.value === current)
                    ?.label ?? current
                  : "Not set"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {ORIENTATION_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id={`edit-${def.key}`}
          value={isCleared ? "" : value}
          disabled={isCleared}
          onChange={(e) => onChange(e.target.value)}
          placeholder={hasCurrent ? current : "Not set"}
          className={changed ? "border-teal-600" : undefined}
          aria-label={def.label}
        />
      )}

      {def.hint && def.kind !== "orientation" && (
        <p className="text-[11px] leading-snug text-muted-foreground">
          {def.hint}
        </p>
      )}

      {isCleared && (
        <p className="text-[11px] text-destructive">
          Will be removed from the file.
        </p>
      )}
    </div>
  );
}
