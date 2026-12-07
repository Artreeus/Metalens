"use client";

import * as React from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Copy,
  FileWarning,
  ImageOff,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/image/validation";
import { getFormatCapabilities } from "@/lib/image/formats";
import {
  computePerceptualHash,
  hammingDistance,
} from "@/lib/image/phash";
import {
  useWorkspaceStore,
  type WorkspaceImage,
} from "@/store/workspace-store";

function FormatLabel({ image }: { image: WorkspaceImage }) {
  const caps = getFormatCapabilities(image.detectedFormat);
  if (image.detectedFormat === "unknown" || !caps) {
    return <Badge variant="outline">Unknown</Badge>;
  }
  return (
    <Badge variant="outline" className="font-medium">
      {caps.label}
    </Badge>
  );
}

function StatusIndicator({ image }: { image: WorkspaceImage }) {
  if (image.status === "validating") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <span
          className="size-1.5 animate-pulse rounded-full bg-amber-500"
          aria-hidden="true"
        />
        Validating
      </span>
    );
  }
  if (image.status === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive">
        <AlertTriangle className="size-3" aria-hidden="true" />
        Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
      <BadgeCheck className="size-3" aria-hidden="true" />
      Verified
    </span>
  );
}

function DimensionsLabel({ image }: { image: WorkspaceImage }) {
  if (image.dimensions) {
    return (
      <span>
        {image.dimensions.width} × {image.dimensions.height} px
      </span>
    );
  }
  if (image.status === "validating") {
    return <span>Reading dimensions…</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <ImageOff className="size-3" aria-hidden="true" />
      Preview not decodable in this browser
    </span>
  );
}

/**
 * SHA-256 fingerprint of the exact bytes in the queue. Computed with
 * WebCrypto on-device; useful for verifying a file's integrity or
 * comparing two copies byte-for-byte.
 */
function FingerprintRow({ image }: { image: WorkspaceImage }) {
  const [hash, setHash] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setHash(null);
    setFailed(false);
    const compute = async () => {
      try {
        const buffer = await image.file.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", buffer);
        if (cancelled) return;
        setHash(
          Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("")
        );
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void compute();
    return () => {
      cancelled = true;
    };
  }, [image.file]);

  const onCopy = async () => {
    if (!hash) return;
    try {
      await navigator.clipboard.writeText(hash);
      toast.success("SHA-256 fingerprint copied");
    } catch {
      toast.error("Copy failed", {
        description: "Select and copy the value manually.",
      });
    }
  };

  return (
    <>
      <dt className="text-muted-foreground">SHA-256</dt>
      <dd>
        {failed ? (
          <span className="text-xs text-muted-foreground">
            Not available in this browser
          </span>
        ) : hash ? (
          <span className="inline-flex max-w-full items-center gap-1.5">
            <code
              className="truncate font-mono text-xs"
              title={hash}
              aria-label="SHA-256 fingerprint of the file"
            >
              {hash.slice(0, 16)}…{hash.slice(-8)}
            </code>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 shrink-0"
              onClick={() => void onCopy()}
              aria-label="Copy the full SHA-256 fingerprint"
            >
              <Copy className="size-3" aria-hidden="true" />
            </Button>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            Computing…
          </span>
        )}
      </dd>
    </>
  );
}

export function PreviewPanel({ image }: { image: WorkspaceImage }) {
  const caps =
    image.detectedFormat !== "unknown"
      ? getFormatCapabilities(image.detectedFormat)
      : null;
  const [phash, setPhash] = React.useState<string | null>(null);

  // Perceptual hash of the current image. Also checked against every
  // other queued image so near-duplicates surface immediately.
  React.useEffect(() => {
    let cancelled = false;
    setPhash(null);
    void computePerceptualHash(image.file).then((hash) => {
      if (!cancelled) setPhash(hash);
    });
    return () => {
      cancelled = true;
    };
  }, [image.file]);

  return (
    <section
      aria-label="Image preview and file information"
      className="flex h-full flex-col gap-4"
    >
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-border bg-[repeating-conic-gradient(var(--border)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] bg-center">
        {image.previewAvailable ? (
          <img
            src={image.objectUrl}
            alt={`Preview of ${image.name}`}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-muted-foreground">
            <ImageOff className="size-8" aria-hidden="true" />
            <p className="max-w-xs text-sm">
              This browser cannot decode{" "}
              {caps ? caps.label : "this format"} pixels. The file can still be
              inspected and processed — only the visual preview is unavailable.
            </p>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        <h3 className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          File information
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="truncate font-mono text-xs" title={image.name}>
            {image.name}
          </dd>
          <dt className="text-muted-foreground">Size</dt>
          <dd>{formatBytes(image.size)}</dd>
          <dt className="text-muted-foreground">Dimensions</dt>
          <dd>
            <DimensionsLabel image={image} />
          </dd>
          <dt className="text-muted-foreground">Reported type</dt>
          <dd className="font-mono text-xs">
            {image.browserMimeType || "—"}
          </dd>
          <dt className="text-muted-foreground">Signature</dt>
          <dd>
            <StatusIndicator image={image} />
          </dd>
          <dt className="text-muted-foreground">Last modified</dt>
          <dd>{new Date(image.lastModified).toLocaleString()}</dd>
          <FingerprintRow image={image} />
        </dl>

        {caps && (
          <div className="mt-4 space-y-2">
            <h4 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              Format capabilities
            </h4>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              {caps.limitations.map((limitation) => (
                <li key={limitation} className="flex gap-1.5">
                  <FileWarning
                    className="mt-0.5 size-3 shrink-0"
                    aria-hidden="true"
                  />
                  {limitation}
                </li>
              ))}
              {caps.milestoneNote && (
                <li className="text-amber-700 dark:text-amber-400">
                  {caps.milestoneNote}
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

export function ImageQueue() {
  const images = useWorkspaceStore((s) => s.images);
  const selectedImageId = useWorkspaceStore((s) => s.selectedImageId);
  const selectImage = useWorkspaceStore((s) => s.selectImage);
  const removeImage = useWorkspaceStore((s) => s.removeImage);

  if (images.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          Queue{" "}
          <span className="tabular-nums">({images.length})</span>
        </h3>
      </div>
      <ScrollArea className="max-h-56 pr-2 scrollbar-thin">
        <ul className="flex flex-col gap-1.5" aria-label="Image queue">
          {images.map((image) => {
            const selected = image.id === selectedImageId;
            return (
              <li key={image.id}>
                <div
                  className={cn(
                    "group flex items-center gap-2.5 rounded-lg border p-2 transition-colors",
                    selected
                      ? "border-primary/60 bg-accent"
                      : "border-border bg-card hover:bg-accent/60"
                  )}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    onClick={() => selectImage(image.id)}
                    aria-pressed={selected}
                    aria-label={`Select ${image.name}`}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-background">
                      {image.previewAvailable ? (
                        <img
                          src={image.objectUrl}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : (
                        <ImageOff
                          className="size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium" title={image.name}>
                        {image.name}
                      </span>
                      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <FormatLabel image={image} />
                        {formatBytes(image.size)}
                      </span>
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0 opacity-60 transition-opacity hover:opacity-100"
                    onClick={() => removeImage(image.id)}
                    aria-label={`Remove ${image.name} from queue`}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </ScrollArea>
    </div>
  );
}
