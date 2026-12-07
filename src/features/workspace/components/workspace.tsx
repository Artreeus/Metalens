"use client";

/**
 * Main editor workspace shell.
 *
 * Desktop: left panel (preview + queue) and center/right panel (metadata
 * categories). Mobile: accessible stacked layout. The bottom action bar
 * offers only actions that are actually implemented in the current
 * milestone; future capabilities are shown as clearly disabled controls.
 */

import * as React from "react";
import {
  AlertCircle,
  Brush,
  Camera,
  Download,
  Eraser,
  Info,
  ScanSearch,
  Stamp,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isCleanError } from "@/lib/clean/cleaner";
import { isReencodeError } from "@/lib/clean/reencode";
import { EDIT_EVENT } from "@/features/metadata/components/edit-panel";
import { runCleanWithFeedback } from "../lib/run-clean";
import { HideMarkDialog } from "./hide-mark-dialog";
import { usePanelIntro } from "@/lib/anim/reveal";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ImportDropzone } from "@/features/import/components/import-dropzone";
import { MetadataPanel } from "@/features/metadata/components/metadata-panel";
import {
  ImageQueue,
  PreviewPanel,
} from "./panels";
import {
  selectSelectedImage,
  useWorkspaceStore,
} from "@/store/workspace-store";

function downloadOriginal(objectUrl: string, fileName: string) {
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function ImportIssues() {
  const issues = useWorkspaceStore((s) => s.importIssues);
  const dismiss = useWorkspaceStore((s) => s.dismissImportIssues);
  if (issues.length === 0) return null;

  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3"
    >
      <div className="flex items-center justify-between">
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          {issues.length} file{issues.length > 1 ? "s" : ""} rejected
        </p>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={dismiss}
          aria-label="Dismiss import issues"
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <ul className="scrollbar-thin max-h-24 space-y-1 overflow-y-auto text-xs">
        {issues.slice(0, 10).map((issue, i) => (
          <li key={`${issue.fileName}-${i}`} className="text-muted-foreground">
            <span className="font-mono">{issue.fileName}</span> — {issue.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Toolbar({ image }: { image: { name: string } }) {
  const pendingImports = useWorkspaceStore((s) => s.pendingImports);
  const imageCount = useWorkspaceStore((s) => s.images.length);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="truncate text-sm font-medium" title={image.name}>
          {image.name}
        </h2>
        {pendingImports > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <span
              className="size-1.5 animate-pulse rounded-full bg-amber-500"
              aria-hidden="true"
            />
            Processing {pendingImports} file
            {pendingImports > 1 ? "s" : ""}…
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {imageCount} image{imageCount > 1 ? "s" : ""} in local workspace
      </p>
    </div>
  );
}

function focusMetadata() {
  window.dispatchEvent(new CustomEvent("metalens:focus-metadata"));
}

function ActionBar() {
  const selected = useWorkspaceStore(selectSelectedImage);
  const cleanImage = useWorkspaceStore((s) => s.cleanImage);
  const reencodeImage = useWorkspaceStore((s) => s.reencodeImage);
  const isImageCleanable = useWorkspaceStore((s) => s.isImageCleanable);
  const isImageReencodable = useWorkspaceStore((s) => s.isImageReencodable);
  const isImageEditable = useWorkspaceStore((s) => s.isImageEditable);
  const cleanable = selected ? isImageCleanable(selected.id) : false;
  const reencodable = selected ? isImageReencodable(selected.id) : false;
  const editable = selected ? isImageEditable(selected.id) : false;
  const [markOpen, setMarkOpen] = React.useState(false);
  // Pixel operations need decodable pixels; the dialog reports honest
  // StegErrors otherwise, but a disabled control is clearer up front.
  const markable = Boolean(selected && selected.previewAvailable);

  const onClean = async () => {
    if (!selected) return;
    await runCleanWithFeedback(selected.id, cleanImage);
  };

  const onReencode = async () => {
    if (!selected) return;
    try {
      const result = await reencodeImage(selected.id);
      if (!result) return;
      toast.success("Re-encoded PNG downloaded", {
        description: `A brand-new ${result.result.width}\u00d7${result.result.height} PNG built from the pixels only. No metadata exists in it by construction.`,
      });
    } catch (error) {
      const message = isReencodeError(error)
        ? error.message
        : isCleanError(error)
          ? error.message
          : "The image could not be re-encoded.";
      toast.error("Re-encoding failed", { description: message });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="default"
        size="sm"
        onClick={() => {
          if (selected) downloadOriginal(selected.objectUrl, selected.name);
        }}
        disabled={!selected}
        aria-label="Download the original, untouched image file"
      >
        <Download className="size-4" aria-hidden="true" />
        Download original
      </Button>

      <Button
        variant="outline"
        size="sm"
        onClick={focusMetadata}
        disabled={!selected}
        aria-label="Expand all metadata categories and focus the inspector"
      >
        <ScanSearch className="size-4" aria-hidden="true" />
        Inspect
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.dispatchEvent(new CustomEvent(EDIT_EVENT))}
        disabled={!editable}
        aria-label={
          editable
            ? "Open the metadata editor for this image's editable fields"
            : "Editing is not implemented for this format yet"
        }
      >
        <Brush className="size-4" aria-hidden="true" />
        Edit
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void onClean()}
        disabled={!cleanable}
        aria-label={
          cleanable
            ? "Download a cleaned copy with metadata segments removed, pixels untouched"
            : "Cleaning is not implemented for this format yet"
        }
      >
        <Eraser className="size-4" aria-hidden="true" />
        Clean
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void onReencode()}
        disabled={!reencodable}
        aria-label={
          reencodable
            ? "Re-encode the image pixels as a brand-new PNG file with no metadata"
            : "This image cannot be decoded, so it cannot be re-encoded"
        }
      >
        <Camera className="size-4" aria-hidden="true" />
        Re-encode PNG
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setMarkOpen(true)}
        disabled={!markable}
        aria-label={
          markable
            ? "Embed an invisible ownership mark into the image pixels and download a verified PNG"
            : "The pixels must be decodable to embed a hidden ownership mark"
        }
      >
        <Stamp className="size-4" aria-hidden="true" />
        Hide mark
      </Button>
      {selected && (
        <HideMarkDialog
          image={{ id: selected.id, name: selected.name, file: selected.file }}
          open={markOpen}
          onOpenChange={setMarkOpen}
        />
      )}

      <span className="ml-auto hidden max-w-md text-right text-xs text-muted-foreground lg:inline">
        Clean strips metadata segments losslessly (JPEG, PNG, WebP). Re-encode
        builds a new PNG from the pixels only. The hidden pixel mark survives
        both.
      </span>
    </div>
  );
}

export function Workspace() {
  const images = useWorkspaceStore((s) => s.images);
  const selected = useWorkspaceStore(selectSelectedImage);
  const clearWorkspace = useWorkspaceStore((s) => s.clearWorkspace);
  const [confirmClear, setConfirmClear] = React.useState(false);

  // Soft panel entrance whenever the workspace view appears or the
  // selection changes. Reduced-motion users get none of it.
  const wsRef = React.useRef<HTMLDivElement>(null);
  usePanelIntro(wsRef, [selected?.id]);

  React.useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

  if (!selected) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10">
        <div className="space-y-1.5 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            Workspace
          </h1>
          <p className="text-sm text-muted-foreground">
            Import an image to begin. Everything happens locally in your
            browser.
          </p>
        </div>
        <ImportDropzone />
        <ImportIssues />
      </div>
    );
  }

  return (
    <div ref={wsRef} className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-6">
      <div data-ws-reveal>
        <Toolbar image={selected} />
      </div>
      <ImportIssues />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
        {/* Left: preview + queue */}
        <div data-ws-reveal className="flex min-w-0 flex-col gap-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <PreviewPanel image={selected} />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
            <ImageQueue />
            <ImportDropzone compact />
          </div>
        </div>

        {/* Right: metadata categories */}
        <div data-ws-reveal className="min-h-[420px] min-w-0 lg:min-h-0">
          <ScrollArea className="h-full max-h-[75vh] pr-2 scrollbar-thin">
            <MetadataPanel image={selected} />
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                The queue holds up to 20 images. Failed files never block the
                rest, and your original file objects are never modified —
                metadata is read from the untouched source every time.
              </p>
            </div>
          </ScrollArea>
        </div>
      </div>

      <Separator />

      <div data-ws-reveal className="flex flex-wrap items-center justify-between gap-3">
        <ActionBar />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (confirmClear) {
              clearWorkspace();
              setConfirmClear(false);
            } else {
              setConfirmClear(true);
            }
          }}
          aria-label={
            confirmClear
              ? "Confirm clearing the workspace"
              : "Clear the workspace"
          }
        >
          <Trash2
            className={confirmClear ? "size-4 text-destructive" : "size-4"}
            aria-hidden="true"
          />
          {confirmClear ? "Confirm clear?" : "Clear workspace"}
        </Button>
      </div>
    </div>
  );
}
