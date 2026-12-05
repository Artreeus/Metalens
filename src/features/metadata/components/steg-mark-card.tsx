"use client";

/**
 * Hidden-mark detection card.
 *
 * Automatically scans the selected image's pixels for a MetaLens hidden
 * ownership mark and, when one is found, reveals the embedded message.
 * Silent when nothing is found — absence is the normal case for natural
 * photos.
 */

import * as React from "react";
import { Loader2, ScanEye, Stamp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { detectHiddenMark, isStegError } from "@/lib/image/steg";
import type { WorkspaceImage } from "@/store/workspace-store";

export function StegMarkCard({ image }: { image: WorkspaceImage }) {
  const [mark, setMark] = React.useState<{ message: string } | null>(null);
  const [scanning, setScanning] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    setMark(null);
    setScanning(true);
    const scan = async () => {
      try {
        const found = await detectHiddenMark(image.file);
        if (!cancelled) setMark(found);
      } catch (error) {
        // Undecodable pixels: no scan possible — honest silence.
        if (!cancelled && !isStegError(error)) {
          console.warn("Hidden-mark scan failed", error);
        }
        if (!cancelled) setMark(null);
      } finally {
        if (!cancelled) setScanning(false);
      }
    };
    void scan();
    return () => {
      cancelled = true;
    };
  }, [image.file, image.id]);

  if (scanning) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        Checking pixels for a hidden ownership mark…
      </div>
    );
  }

  if (!mark) return null;

  return (
    <section
      aria-label="Hidden ownership mark detected"
      className="flex flex-col gap-2 rounded-lg border border-emerald-600/40 bg-emerald-600/5 p-4"
    >
      <p className="inline-flex items-center gap-1.5 text-sm font-medium">
        <Stamp className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        Hidden ownership mark detected
        <Badge variant="outline" className="font-normal">
          pixel-embedded
        </Badge>
      </p>
      <div className="rounded-md border border-border bg-background px-3 py-2">
        <p className="break-words font-mono text-sm">{mark.message}</p>
      </div>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ScanEye className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        This mark lives in the pixels themselves — metadata stripping cannot
        remove it. If this is your mark, this file is a copy of yours even
        if its metadata was rewritten.
      </p>
    </section>
  );
}
