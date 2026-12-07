"use client";

import { Badge } from "@/components/ui/badge";
import type { CapabilityStatus } from "@/lib/image/formats";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<CapabilityStatus, string> = {
  available:
    "border-emerald-600/40 text-emerald-700 dark:text-emerald-400",
  planned: "border-amber-600/40 text-amber-700 dark:text-amber-400",
  unsupported: "border-border text-muted-foreground",
};

const STATUS_DOT: Record<CapabilityStatus, string> = {
  available: "bg-emerald-500",
  planned: "bg-amber-500",
  unsupported: "bg-muted-foreground/40",
};

export function CapabilityBadge({
  status,
  label,
  className,
}: {
  status: CapabilityStatus;
  label: string;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1.5 bg-transparent font-mono text-[11px] font-normal uppercase tracking-[0.08em]",
        STATUS_STYLES[status],
        className
      )}
    >
      <span
        className={cn("inline-block size-1.5", STATUS_DOT[status])}
        aria-hidden="true"
      />
      {label}
    </Badge>
  );
}
