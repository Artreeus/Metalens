"use client";

/**
 * Privacy risk score card.
 *
 * Shows an explainable 0–100 risk score derived from the metadata that
 * was actually read from the file. Every point is itemized, and a one
 * click "Clean" offers the fix when the format supports it.
 */

import * as React from "react";
import { Eraser, Loader2, ShieldCheck, ShieldAlert, ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { computePrivacyScore, type PrivacyLevel } from "@/lib/metadata/privacy-score";
import type { MetadataResult } from "@/lib/metadata/types";
import { useWorkspaceStore } from "@/store/workspace-store";
import { runCleanWithFeedback } from "@/features/workspace/lib/run-clean";

const LEVEL_STYLES: Record<
  PrivacyLevel,
  { bar: string; text: string; badge: string; Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }> }
> = {
  low: {
    bar: "bg-emerald-500",
    text: "text-emerald-600 dark:text-emerald-400",
    badge: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    Icon: ShieldCheck,
  },
  medium: {
    bar: "bg-amber-500",
    text: "text-amber-600 dark:text-amber-400",
    badge: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
    Icon: ShieldAlert,
  },
  high: {
    bar: "bg-orange-500",
    text: "text-orange-600 dark:text-orange-400",
    badge: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-400",
    Icon: ShieldAlert,
  },
  critical: {
    bar: "bg-red-500",
    text: "text-red-600 dark:text-red-400",
    badge: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400",
    Icon: ShieldX,
  },
};

const SEVERITY_DOT: Record<string, string> = {
  high: "bg-red-500",
  medium: "bg-amber-500",
  low: "bg-muted-foreground/50",
};

export function PrivacyScoreCard({
  imageId,
  result,
}: {
  imageId: string;
  result: MetadataResult;
}) {
  const score = React.useMemo(() => computePrivacyScore(result), [result]);
  const cleanImage = useWorkspaceStore((s) => s.cleanImage);
  const isImageCleanable = useWorkspaceStore((s) => s.isImageCleanable);
  const [cleaning, setCleaning] = React.useState(false);

  const cleanable = isImageCleanable(imageId);
  const style = LEVEL_STYLES[score.level];
  const LevelIcon = style.Icon;

  const onClean = async () => {
    setCleaning(true);
    try {
      await runCleanWithFeedback(imageId, cleanImage);
    } finally {
      setCleaning(false);
    }
  };

  return (
    <section
      aria-label="Privacy risk score"
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">Privacy risk</h2>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${style.badge}`}
          >
            <LevelIcon className="size-3.5" aria-hidden={true} />
            {score.label}
          </span>
        </div>
        {cleanable && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void onClean()}
            disabled={cleaning}
            aria-label="Download a cleaned copy without the flagged metadata"
          >
            {cleaning ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Eraser className="size-3.5" aria-hidden="true" />
            )}
            Clean flagged data
          </Button>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className={`text-2xl font-semibold tabular-nums ${style.text}`}>
          {score.score}
        </span>
        <div
          className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={score.score}
          aria-label={`Privacy risk score: ${score.score} out of 100, ${score.label}`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${style.bar}`}
            style={{ width: `${Math.max(score.score, 2)}%` }}
          />
        </div>
        <span className="text-xs text-muted-foreground">/ 100</span>
      </div>

      {score.findings.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing privacy-sensitive was found in this file. The metadata that
          exists carries no location, device, or identity information.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Privacy findings">
          {score.findings.map((finding) => (
            <li key={finding.id} className="flex items-start gap-2.5">
              <span
                className={`mt-1.5 size-2 shrink-0 rounded-full ${SEVERITY_DOT[finding.severity]}`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {finding.label}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    +{finding.weight}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {finding.detail}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-[11px] text-muted-foreground">
        The score is fully explainable: every point maps to a finding above,
        computed from what was actually read from the file — never guessed.
      </p>
    </section>
  );
}
