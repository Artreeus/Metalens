"use client";

/**
 * Dialog for embedding a hidden ownership mark into the image pixels.
 *
 * The mark lives in the pixel LSBs, so metadata stripping cannot remove
 * it. The embed result is round-trip verified before download and the
 * UI states the honest robustness limits up front.
 */

import * as React from "react";
import { Loader2, Stamp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { isStegError, embedHiddenMark } from "@/lib/image/steg";

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function HideMarkDialog({
  image,
  open,
  onOpenChange,
}: {
  image: { id: string; name: string; file: File };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [message, setMessage] = React.useState("");
  const [embedding, setEmbedding] = React.useState(false);

  const onEmbed = async () => {
    if (message.trim().length === 0) return;
    setEmbedding(true);
    try {
      const result = await embedHiddenMark(image.file, message);
      const base = image.name.replace(/\.[^./\\]+$/, "") || image.name;
      downloadBlob(result.blob, `${base}-marked.png`);
      toast.success("Hidden mark embedded and verified", {
        description: `A visually identical ${result.width}×${result.height} PNG was downloaded. The mark lives in the pixels, so metadata stripping cannot remove it.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Embedding failed", {
        description: isStegError(error)
          ? error.message
          : "The mark could not be embedded.",
      });
    } finally {
      setEmbedding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="inline-flex items-center gap-2">
            <Stamp className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Add hidden ownership mark
          </DialogTitle>
          <DialogDescription>
            An invisible mark is written into the pixel data itself. The
            image looks exactly the same, and stripping metadata does not
            remove it — anyone re-importing the file here can reveal your
            message.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Ownership message</span>
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="© Your name — your@email.example"
              maxLength={200}
              aria-label="Hidden ownership message"
            />
            <span className="text-xs text-muted-foreground">
              Example: copyright line, portfolio URL, or contact. Only you
              know what the mark says — that is what makes it a proof.
            </span>
          </label>

          <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Honest robustness:</p>
            <p>
              Survives metadata stripping, renaming, and exact re-uploads.
              Destroyed by resizing, re-compression, screenshots, or
              social-media processing. Combine it with the perceptual-hash
              fingerprint below the preview for the strongest case.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => void onEmbed()}
            disabled={embedding || message.trim().length === 0}
            aria-label="Embed the hidden mark and download a verified PNG"
          >
            {embedding ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Stamp className="size-4" aria-hidden="true" />
            )}
            Embed and download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
