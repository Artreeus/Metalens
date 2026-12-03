"use client";

/**
 * Metadata inspector panel.
 *
 * Renders normalized metadata grouped into expandable categories with
 * search, per-field copy, copy-as-JSON, and JSON export. Only values
 * actually read from the file are displayed; empty categories are shown
 * honestly as empty.
 */

import * as React from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileSearch,
  RefreshCw,
  Search,
  Sheet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { FieldRow } from "./field-row";
import { AiSignalsCard } from "./ai-signals-card";
import { EditPanel } from "./edit-panel";
import { PrivacyScoreCard } from "./privacy-score-card";
import { StegMarkCard } from "./steg-mark-card";
import {
  buildMetadataJson,
  buildMetadataCsv,
  copyToClipboard,
  downloadJson,
  downloadCsv,
  categoryLabel,
} from "@/lib/metadata/export";
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  type MetadataCategory,
} from "@/lib/metadata/types";
import {
  selectSelectedImage,
  useWorkspaceStore,
  type WorkspaceImage,
} from "@/store/workspace-store";

const FOCUS_EVENT = "metalens:focus-metadata";

export function MetadataPanel({ image }: { image: WorkspaceImage }) {
  const extraction = useWorkspaceStore((s) => s.metadataByImageId[image.id]);
  const extractMetadata = useWorkspaceStore((s) => s.extractMetadata);
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState<string[]>(["file", "camera"]);
  const containerRef = React.useRef<HTMLDivElement>(null);

  // Extract lazily once the image has passed validation. Re-runs when the
  // image transitions from "validating" to "ready".
  React.useEffect(() => {
    if (!extraction && image.status === "ready") {
      void extractMetadata(image.id);
    }
  }, [extraction, image.status, image.id, extractMetadata]);

  // "Inspect" action: clear the search, expand everything, and bring the
  // panel into view.
  React.useEffect(() => {
    const onFocus = () => {
      setSearch("");
      setOpen([...CATEGORY_ORDER]);
      containerRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    };
    window.addEventListener(FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_EVENT, onFocus);
  }, []);

  const fields = extraction?.result?.fields ?? [];

  const filtered = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return fields;
    return fields.filter(
      (f) =>
        f.label.toLowerCase().includes(query) ||
        f.value.toLowerCase().includes(query) ||
        f.container.toLowerCase().includes(query)
    );
  }, [fields, search]);

  const grouped = React.useMemo(() => {
    const map = new Map<MetadataCategory, typeof filtered>();
    for (const f of filtered) {
      const list = map.get(f.category) ?? [];
      list.push(f);
      map.set(f.category, list);
    }
    return map;
  }, [filtered]);

  // While searching, expand categories that have matches.
  const effectiveOpen = React.useMemo(() => {
    if (!search.trim()) return open;
    return [...grouped.keys()];
  }, [search, grouped, open]);

  const categoriesWithCounts = React.useMemo(
    () =>
      CATEGORY_ORDER.map((category) => ({
        category,
        fields: grouped.get(category) ?? [],
      })),
    [grouped]
  );

  const onCopyJson = async () => {
    if (!extraction?.result) return;
    const json = buildMetadataJson(image, extraction);
    const ok = await copyToClipboard(json);
    if (ok) {
      toast.success("Metadata copied as JSON");
    } else {
      toast.error("Copy failed", {
        description: "Use Export JSON instead.",
      });
    }
  };

  const onExportJson = () => {
    if (!extraction?.result) return;
    downloadJson(image.name, buildMetadataJson(image, extraction));
    toast.success("Metadata exported as JSON");
  };

  const onExportCsv = () => {
    if (!extraction?.result) return;
    downloadCsv(image.name, buildMetadataCsv(image, extraction));
    toast.success("Metadata exported as CSV");
  };

  return (
    <section
      ref={containerRef}
      aria-label="Metadata inspector"
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">Metadata</h2>
          {extraction?.status === "ready" && (
            <Badge variant="secondary" className="font-normal">
              {fields.length} field{fields.length === 1 ? "" : "s"} ·{" "}
              {grouped.size || 0} categor
              {grouped.size === 1 ? "y" : "ies"}
            </Badge>
          )}
        </div>
        {extraction?.status === "ready" && (
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={onCopyJson}
              aria-label="Copy all metadata as JSON"
            >
              <Copy className="size-3.5" aria-hidden="true" />
              Copy JSON
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onExportJson}
              aria-label="Export metadata as JSON file"
            >
              <Download className="size-3.5" aria-hidden="true" />
              Export JSON
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onExportCsv}
              aria-label="Export metadata as CSV file"
            >
              <Sheet className="size-3.5" aria-hidden="true" />
              Export CSV
            </Button>
          </div>
        )}
      </div>

      {extraction?.status === "ready" && extraction.result && (
        <PrivacyScoreCard
          imageId={image.id}
          result={extraction.result}
        />
      )}

      {extraction?.status === "ready" && (
        <StegMarkCard image={image} />
      )}

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search metadata fields and values…"
          className="pl-8"
          aria-label="Search metadata fields"
        />
      </div>

      {extraction?.status === "ready" && (
        <EditPanel image={image} />
      )}

      {extraction?.status === "ready" &&
        (extraction.result?.aiSignals.length ?? 0) > 0 && (
          <AiSignalsCard
            image={image}
            signals={extraction.result!.aiSignals}
          />
        )}

      {extraction === undefined || extraction.status === "pending" ? (
        <div className="flex flex-col gap-2 py-2" aria-busy="true">
          <span className="sr-only">Reading metadata…</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-11/12" />
          <Skeleton className="h-10 w-4/5" />
        </div>
      ) : extraction.status === "error" ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3"
        >
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-destructive">
            <AlertCircle className="size-4" aria-hidden="true" />
            Metadata could not be read
          </p>
          <p className="text-xs text-muted-foreground">
            {extraction.error}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => void extractMetadata(image.id)}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : (
        <>
          {!extraction.result?.hasMetadata && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <FileSearch
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  No readable metadata was found in this image.
                </span>{" "}
                The file was parsed completely — nothing was fabricated.
                Formatting and pixel data are the only content this file
                carries.
              </p>
            </div>
          )}

          <Accordion
            type="multiple"
            value={effectiveOpen}
            onValueChange={setOpen}
            className="scrollbar-thin max-h-[52vh] overflow-y-auto pr-1"
          >
            {categoriesWithCounts.map(({ category, fields: catFields }) => {
              const meta = CATEGORY_META[category];
              const count = catFields.length;
              return (
                <AccordionItem key={category} value={category}>
                  <AccordionTrigger className="py-2.5 text-sm">
                    <span className="flex items-center gap-2">
                      {meta.label}
                      {count > 0 ? (
                        <Badge
                          variant="secondary"
                          className="h-5 px-1.5 font-normal"
                        >
                          {count}
                        </Badge>
                      ) : (
                        <span className="text-xs font-normal text-muted-foreground">
                          (none found)
                        </span>
                      )}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    <p className="mb-1.5 px-2 text-xs text-muted-foreground">
                      {meta.description}
                    </p>
                    {count === 0 ? (
                      <p className="px-2 text-xs text-muted-foreground">
                        No {categoryLabel(category).toLowerCase()} fields were
                        found in this file.
                      </p>
                    ) : (
                      <ul
                        className="flex flex-col divide-y divide-border/60"
                        aria-label={`${meta.label} fields`}
                      >
                        {catFields.map((field) => (
                          <FieldRow
                            key={field.id}
                            field={field}
                            gps={extraction.result?.gps ?? null}
                          />
                        ))}
                      </ul>
                    )}
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>

          <p className="text-[11px] text-muted-foreground">
            Editing is available for JPEG (EXIF + GPS + XMP), WebP (EXIF +
            GPS + XMP), TIFF (EXIF + GPS, pixel data verified
            byte-identical), PNG (text chunks + eXIf + XMP), and GIF
            (comment + XMP, frames untouched) — see the edit panel above.
            Other formats and containers are read-only; support expands only
            after a format passes the verification suite. Values are shown
            exactly as read from the file.
          </p>
        </>
      )}
    </section>
  );
}
