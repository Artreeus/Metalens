/**
 * Privacy risk scoring.
 *
 * Turns the normalized metadata result into an explainable risk score
 * (0–100, higher = more personal data exposed). Every point comes from a
 * visible finding — the score is never a black box: users see exactly
 * which fields contributed what.
 */

import type { MetadataResult } from "./types";

export interface PrivacyFinding {
  id: string;
  label: string;
  /** Why this contributes risk, phrased for non-technical users. */
  detail: string;
  /** Risk points contributed. */
  weight: number;
  severity: "high" | "medium" | "low";
}

export type PrivacyLevel = "low" | "medium" | "high" | "critical";

export interface PrivacyScore {
  /** 0–100. Higher means more sensitive data travels with the file. */
  score: number;
  level: PrivacyLevel;
  label: string;
  findings: PrivacyFinding[];
}

const LEVEL_LABELS: Record<PrivacyLevel, string> = {
  low: "Minimal exposure",
  medium: "Moderate exposure",
  high: "High exposure",
  critical: "Critical exposure",
};

function levelFor(score: number): PrivacyLevel {
  if (score >= 65) return "critical";
  if (score >= 40) return "high";
  if (score >= 18) return "medium";
  return "low";
}

function fieldLabels(result: MetadataResult): string[] {
  return result.fields.map((f) => f.label.toLowerCase());
}

function hasLabel(labels: string[], ...needles: string[]): boolean {
  return labels.some((label) =>
    needles.some((needle) => label.includes(needle))
  );
}

export function computePrivacyScore(result: MetadataResult): PrivacyScore {
  const findings: PrivacyFinding[] = [];
  const labels = fieldLabels(result);

  // Location — the single biggest privacy risk in a photo.
  if (result.gps && result.gps.latitude !== null && result.gps.longitude !== null) {
    if (result.gps.valid) {
      findings.push({
        id: "gps",
        label: "Location coordinates",
        detail:
          "Exact GPS coordinates are embedded. Anyone you share the file with can see where it was taken.",
        weight: 40,
        severity: "high",
      });
    } else {
      findings.push({
        id: "gps",
        label: "Location data (partial)",
        detail:
          "GPS fields are present but incomplete or out of range. Some tools may still reconstruct an approximate location.",
        weight: 22,
        severity: "medium",
      });
    }
  } else if (result.fields.some((f) => f.category === "gps")) {
    findings.push({
      id: "gps",
      label: "Location fields present",
      detail:
        "GPS metadata containers exist in the file even though no usable coordinates were parsed.",
      weight: 10,
      severity: "low",
    });
  }

  // Device identity — cameras and phones are fingerprintable.
  if (hasLabel(labels, "camera make", "camera model", "make", "model", "body serial")) {
    findings.push({
      id: "device",
      label: "Device identity",
      detail:
        "Camera make and model identify the device used. Combined with other photos, this can fingerprint your equipment.",
      weight: 14,
      severity: "medium",
    });
  }

  // Hardware serial numbers — the strongest device identifier.
  if (hasLabel(labels, "serial")) {
    findings.push({
      id: "serial",
      label: "Serial number",
      detail:
        "A hardware serial number is embedded. It uniquely identifies your specific device.",
      weight: 12,
      severity: "high",
    });
  }

  // Personal identity — author, creator, copyright, owner.
  if (hasLabel(labels, "artist", "creator", "author", "copyright", "owner", "by-line")) {
    findings.push({
      id: "identity",
      label: "Personal identity",
      detail:
        "Author, creator, or copyright fields may contain your name or organization.",
      weight: 12,
      severity: "medium",
    });
  }

  // Free text users forget they typed in.
  if (hasLabel(labels, "comment", "description", "user comment", "keywords", "subject")) {
    findings.push({
      id: "free-text",
      label: "Free-text notes",
      detail:
        "Comments, descriptions, or keywords are embedded. People often forget what they typed there.",
      weight: 6,
      severity: "low",
    });
  }

  // Software trail reveals your editing workflow.
  if (hasLabel(labels, "software")) {
    findings.push({
      id: "software",
      label: "Editing software trail",
      detail:
        "The software used to create or edit the file is recorded — it reveals your toolchain.",
      weight: 5,
      severity: "low",
    });
  }

  // Timeline — capture timestamps are usually fine, but they are data.
  if (hasLabel(labels, "date taken", "date/time", "create date", "date created", "digitized")) {
    findings.push({
      id: "timeline",
      label: "Capture timeline",
      detail:
        "Timestamps reveal when and in what rhythm you take photos.",
      weight: 5,
      severity: "low",
    });
  }

  // AI provenance tags — not personal, but worth surfacing.
  if (result.aiSignals.length > 0) {
    findings.push({
      id: "ai-signals",
      label: "AI provenance tags",
      detail: `${result.aiSignals.length} AI-generation or provenance marker${result.aiSignals.length === 1 ? "" : "s"} detected. Removable with Clean if you want them gone.`,
      weight: 10,
      severity: "medium",
    });
  }

  const score = Math.min(
    100,
    findings.reduce((sum, f) => sum + f.weight, 0)
  );

  return {
    score,
    level: levelFor(score),
    label: LEVEL_LABELS[levelFor(score)],
    findings: findings.sort((a, b) => b.weight - a.weight),
  };
}
