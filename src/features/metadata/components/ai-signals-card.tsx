"use client";

/**
 * AI generation signals card.
 *
 * Shown in the metadata inspector whenever byte-level scanning found AI
 * provenance metadata (C2PA manifests, IPTC digital source types, vendor
 * markers, generative text chunks). Offers two verbatim-local operations:
 *
 * 1. Clean copy — rebuilds the same container format without metadata
 *    segments. Pixels are copied byte-for-byte (lossless).
 * 2. Re-encode as PNG — rebuilds the file from its pixels alone, like a
 *    pixel-exact screenshot. Metadata cannot exist in the output.
 *
 * The original file is never modified. Both operations are verified before
 * the download is offered. Pixel-level invisible watermarks cannot be
 * removed by either method and the card says so plainly.
 */

import { useState } from "react";
import { Camera, Eraser, Loader2, ShieldAlert, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useWorkspaceStore, type WorkspaceImage } from "@/store/workspace-store";
import { isCleanError } from "@/lib/clean/cleaner";
import { isReencodeError } from "@/lib/clean/reencode";
import type { AiSignal } from "@/lib/metadata/ai-detect";

export function AiSignalsCard({
  image,
  signals,
}: {
  image: WorkspaceImage;
  signals: AiSignal[];
}) {
  const cleanImage = useWorkspaceStore((s) => s.cleanImage);
  const reencodeImage = useWorkspaceStore((s) => s.reencodeImage);
  const isCleanable = useWorkspaceStore((s) => s.isImageCleanable(image.id));
  const isReencodable = useWorkspaceStore((s) => s.isImageReencodable(image.id));
  const [busy, setBusy] = useState<"clean" | "reencode" | null>(null);

  const onClean = async () => {
    setBusy("clean");
    try {
      const outcome = await cleanImage(image.id);
      if (!outcome) return;
      toast.success("Cleaned copy downloaded", {
        description:
          outcome.result.removed.length > 0
            ? `Removed: ${outcome.result.removed.join(", ")}. Pixels untouched. Original file untouched.`
            : "No removable metadata was found; the copy matches the original.",
      });
    } catch (error) {
      const message = isCleanError(error)
        ? error.message
        : isReencodeError(error)
          ? error.message
          : "The file could not be cleaned.";
      toast.error("Cleaning failed", { description: message });
    } finally {
      setBusy(null);
    }
  };

  const onReencode = async () => {
    setBusy("reencode");
    try {
      const result = await reencodeImage(image.id);
      if (!result) return;
      toast.success("Re-encoded PNG downloaded", {
        description: `A brand-new ${result.result.width}×${result.result.height} PNG built from the pixels only. No metadata exists in it by construction.`,
      });
    } catch (error) {
      const message = isReencodeError(error)
        ? error.message
        : isCleanError(error)
          ? error.message
          : "The image could not be re-encoded.";
      toast.error("Re-encoding failed", { description: message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-label="AI generation signals"
      className="rounded-lg border border-amber-600/40 bg-amber-600/5 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-amber-700 dark:text-amber-400">
          <Sparkles className="size-4" aria-hidden="true" />
          AI generation signals ({signals.length})
        </p>
        <div className="flex flex-wrap gap-2">
          {isCleanable && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void onClean()}
              disabled={busy !== null}
              aria-label="Download a cleaned copy with metadata segments removed, pixels untouched"
            >
              {busy === "clean" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Eraser className="size-3.5" aria-hidden="true" />
              )}
              Strip metadata (lossless)
            </Button>
          )}
          {isReencodable && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void onReencode()}
              disabled={busy !== null}
              aria-label="Re-encode the image pixels as a brand-new PNG file with no metadata"
            >
              {busy === "reencode" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="size-3.5" aria-hidden="true" />
              )}
              Re-encode as new PNG
            </Button>
          )}
        </div>
      </div>

      <ul className="mt-2 flex flex-col gap-2">
        {signals.map((signal) => (
          <li
            key={signal.id}
            className="rounded-md border border-border bg-card px-2.5 py-2"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium">{signal.label}</span>
              <Badge
                variant="outline"
                className={
                  signal.removable
                    ? "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
                    : undefined
                }
              >
                {signal.removable ? "Removable" : "Not removable"}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{signal.detail}</p>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              {signal.location}
            </p>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex items-start gap-1.5 text-[11px] text-muted-foreground">
        <ShieldAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-medium text-foreground">
            Strip metadata
          </span>{" "}
          rebuilds the file without metadata segments — pixels are copied
          byte-for-byte.{" "}
          <span className="font-medium text-foreground">Re-encode as PNG</span>{" "}
          rebuilds the file from the pixels alone — like a screenshot, but
          pixel-exact with no quality loss. Both are verified before download.
          Note: invisible pixel-level watermarks (such as SynthID) are part of
          the pixels themselves and{" "}
          <span className="font-medium text-foreground">
            neither method can remove them
          </span>
          . Your original file is never modified.
        </p>
      </div>
    </section>
  );
}
