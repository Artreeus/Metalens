"use client";

import { Badge } from "@/components/ui/badge";
import {
  describeCapability,
  type CapabilityStatus,
} from "@/lib/image/formats";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<CapabilityStatus, string> = {
  available:
    "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  planned: "border-amber-600/30 bg-amber-600/10 text-amber-700 dark:text-amber-400",
  unsupported: "border-border bg-muted text-muted-foreground",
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
      className={cn("font-medium", STATUS_STYLES[status], className)}
    >
      {label}: {describeCapability(status)}
    </Badge>
  );
}
