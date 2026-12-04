"use client";

/**
 * Shared cleaning flow with user feedback, used by both the workspace
 * action bar and the privacy score card so behavior and messaging stay
 * identical everywhere.
 */

import { toast } from "sonner";
import { isCleanError, type CleanResult } from "@/lib/clean/cleaner";
import { isReencodeError } from "@/lib/clean/reencode";
import type { CleanVerification } from "@/lib/clean/verify";

type CleanFn = (
  id: string
) => Promise<{ result: CleanResult; verification: CleanVerification } | null>;

/** Runs cleanImage for an image and reports the outcome via toasts. */
export async function runCleanWithFeedback(
  id: string,
  cleanImage: CleanFn
): Promise<boolean> {
  try {
    const outcome = await cleanImage(id);
    if (!outcome) return false;
    toast.success("Cleaned copy downloaded", {
      description:
        outcome.result.removed.length > 0
          ? `Removed: ${outcome.result.removed.join(", ")}. Pixels untouched. Original file untouched.`
          : "No removable metadata was found; the copy matches the original.",
    });
    return true;
  } catch (error) {
    const message = isCleanError(error)
      ? error.message
      : isReencodeError(error)
        ? error.message
        : "The file could not be cleaned.";
    toast.error("Cleaning failed", { description: message });
    return false;
  }
}
