"use client";

/**
 * Image import dropzone.
 *
 * Supports drag-and-drop and a file picker with multi-select. All validation
 * runs locally; nothing is transmitted anywhere. Rejected files surface as
 * toasts plus persistent issues listed in the workspace.
 */

import * as React from "react";
import Link from "next/link";
import { ImageUp, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";
import { ACCEPT_ATTRIBUTE } from "@/lib/image/formats";

export function ImportDropzone({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const addFiles = useWorkspaceStore((s) => s.addFiles);
  const pendingImports = useWorkspaceStore((s) => s.pendingImports);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const dragDepth = React.useRef(0);

  const openPicker = React.useCallback(() => {
    inputRef.current?.click();
  }, []);

  const handleFiles = React.useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      void addFiles(files);
    },
    [addFiles]
  );

  const onDragEnter = React.useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current += 1;
    if (e.dataTransfer.types.includes("Files")) {
      setIsDragging(true);
    }
  }, []);

  const onDragOver = React.useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragLeave = React.useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setIsDragging(false);
  }, []);

  const onDrop = React.useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth.current = 0;
      setIsDragging(false);
      handleFiles(e.dataTransfer.files);
    },
    [handleFiles]
  );

  // Listen for import failures to surface them as toasts. The store keeps
  // the persistent record; toasts are ephemeral feedback.
  const importIssues = useWorkspaceStore((s) => s.importIssues);
  const reportedCount = React.useRef(0);
  React.useEffect(() => {
    for (let i = reportedCount.current; i < importIssues.length; i++) {
      const issue = importIssues[i];
      toast.error(issue.fileName, { description: issue.reason });
    }
    reportedCount.current = importIssues.length;
  }, [importIssues]);

  const busy = pendingImports > 0;

  return (
    <div
      className={cn(
        "group relative flex flex-col items-center justify-center rounded-xl border border-dashed transition-colors",
        "border-border bg-card/50",
        isDragging && "border-primary bg-accent/60",
        className
      )}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      role="button"
      tabIndex={0}
      aria-label="Import images. Drop files here or press Enter to browse."
      onClick={openPicker}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openPicker();
        }
      }}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          handleFiles(e.target.files);
          // Reset so selecting the same file again still fires onChange.
          e.target.value = "";
        }}
      />

      <div
        className={cn(
          "flex flex-col items-center gap-3 px-6 text-center",
          compact ? "py-6" : "py-10 sm:py-14"
        )}
      >
        <div
          className={cn(
            "flex items-center justify-center rounded-full border border-border bg-background",
            compact ? "size-10" : "size-14"
          )}
        >
          {busy ? (
            <Loader2
              className={cn("animate-spin text-muted-foreground", compact ? "size-5" : "size-6")}
              aria-hidden="true"
            />
          ) : (
            <ImageUp
              className={cn("text-muted-foreground transition-colors group-hover:text-foreground", compact ? "size-5" : "size-7")}
              aria-hidden="true"
            />
          )}
        </div>

        <div className="space-y-1">
          <p className={cn("font-medium", compact ? "text-sm" : "text-base sm:text-lg")}>
            {busy
              ? "Validating files locally…"
              : "Drop images here, or click to browse"}
          </p>
          {!compact && (
            <p className="text-sm text-muted-foreground">
              JPEG, PNG, WebP, TIFF, HEIC/HEIF, AVIF, and GIF · up to 50 MB per
              file · up to 20 images
            </p>
          )}
        </div>

        {!compact && (
          <p className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Files are processed on this device only
          </p>
        )}
      </div>
    </div>
  );
}

export function ImportPrivacyNote() {
  return (
    <p className="text-xs text-muted-foreground">
      Nothing is uploaded. Images are read with the browser&apos;s File API and
      stay in this tab&apos;s memory. See{" "}
      <Link href="/#privacy" className="underline underline-offset-2 hover:text-foreground">
        how privacy works
      </Link>
      .
    </p>
  );
}
