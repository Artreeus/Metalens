"use client";

import * as React from "react";
import { Check, Copy, Lock, MapPin, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/metadata/export";
import type { MetadataField } from "@/lib/metadata/types";

const OSM_MAP_BASE = 15;

function openStreetMapHref(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${OSM_MAP_BASE}/${lat}/${lon}`;
}

export function FieldRow({
  field,
  gps,
}: {
  field: MetadataField;
  gps?: { latitude: number | null; longitude: number | null; valid: boolean } | null;
}) {
  const [copied, setCopied] = React.useState(false);
  const [showRaw, setShowRaw] = React.useState(false);

  const onCopy = async () => {
    const ok = await copyToClipboard(field.rawValue ?? field.value);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else {
      toast.error("Copy failed", {
        description: "The clipboard is unavailable in this context.",
      });
    }
  };

  const isMapLink = field.id === "gps:derived:map-link";
  const hasMapCoords =
    isMapLink &&
    gps?.valid &&
    gps.latitude !== null &&
    gps.longitude !== null;

  return (
    <li className="group flex flex-col gap-1 rounded-md px-2 py-2 transition-colors hover:bg-accent/40">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">{field.label}</span>
            {field.sensitive && (
              <Badge
                variant="outline"
                className="border-rose-600/30 bg-rose-600/10 text-rose-700 dark:text-rose-400"
              >
                <ShieldAlert className="size-3" aria-hidden="true" />
                Sensitive
              </Badge>
            )}
            <Badge variant="outline" className="text-[11px] font-normal">
              {field.container}
            </Badge>
            {field.readOnly ? (
              <Badge
                variant="outline"
                className="text-[11px] font-normal text-muted-foreground"
              >
                <Lock className="size-3" aria-hidden="true" />
                Read-only
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 text-[11px] font-normal"
              >
                Editable
              </Badge>
            )}
          </div>
          <p
            className="mt-1 break-words font-mono text-xs text-muted-foreground select-all"
            title={field.rawValue ?? field.value}
          >
            {field.value}
          </p>
          {field.rawValue && (
            <div className="mt-1">
              <button
                type="button"
                className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                onClick={() => setShowRaw((v) => !v)}
                aria-expanded={showRaw}
              >
                {showRaw ? "Hide original value" : "Show original value"}
              </button>
              {showRaw && (
                <pre className="scrollbar-thin mt-1 max-h-32 overflow-auto rounded border border-border bg-muted/50 p-2 font-mono text-[11px] whitespace-pre-wrap break-all">
                  {field.rawValue}
                </pre>
              )}
            </div>
          )}
          {hasMapCoords && (
            <a
              href={openStreetMapHref(
                gps!.latitude as number,
                gps!.longitude as number
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 text-xs text-emerald-600 underline underline-offset-2 hover:underline dark:text-emerald-400"
              onClick={(e) => e.stopPropagation()}
            >
              <MapPin className="size-3" aria-hidden="true" />
              Open location on OpenStreetMap
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 opacity-50 transition-opacity hover:opacity-100"
          onClick={onCopy}
          aria-label={`Copy ${field.label} value`}
        >
          {copied ? (
            <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
        </Button>
      </div>
    </li>
  );
}
