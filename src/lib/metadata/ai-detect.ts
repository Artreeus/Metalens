/**
 * AI provenance signal detection.
 *
 * Scans the raw container bytes for metadata that indicates the image was
 * generated or altered by AI: C2PA / Content Credentials manifests, IPTC
 * digital source types ("TrainedAlgorithmicMedia"), and generative-tool
 * text chunks. Detection is content-based and conservative — every signal
 * reports exactly where it was found so the user can judge it.
 *
 * What is NOT detectable here: pixel-level watermarks (e.g. Google SynthID)
 * that live inside the image data itself. The UI communicates that honestly.
 */

import { walkJpegSegments, walkPngChunks, walkRiffChunks } from "@/lib/image/containers";

export interface AiSignal {
  id: string;
  /** Stable marker key used for grouping, e.g. "c2pa", "trained-algorithmic". */
  kind: string;
  label: string;
  detail: string;
  /** Where the signal physically lives, e.g. "JPEG APP11 (JUMBF)". */
  location: string;
  /** True when the metadata cleaner can strip this container. */
  removable: boolean;
}

export interface AiScanResult {
  signals: AiSignal[];
  detected: boolean;
}

/**
 * Vocabulary searched inside XMP / IPTC / text payloads. Kept deliberately
 * specific to avoid false positives on ordinary photography metadata.
 */
const AI_MARKERS: Array<{ needle: string; kind: string; label: string }> = [
  {
    needle: "TrainedAlgorithmicMedia",
    kind: "trained-algorithmic",
    label: "Marked as AI-generated (IPTC digital source type)",
  },
  {
    needle: "compositeWithTrainedAlgorithmicMedia",
    kind: "trained-algorithmic",
    label: "Marked as AI-composited (IPTC digital source type)",
  },
  {
    needle: "ai_generated",
    kind: "ai-flag",
    label: "Explicit AI-generated flag",
  },
  {
    needle: "aiGenerated",
    kind: "ai-flag",
    label: "Explicit AI-generated flag",
  },
  {
    needle: "GenerativeAI",
    kind: "ai-flag",
    label: "Generative AI marker",
  },
  {
    needle: "SynthID",
    kind: "synthid",
    label: "SynthID watermark reference",
  },
  {
    needle: "c2pa",
    kind: "c2pa",
    label: "C2PA / Content Credentials reference",
  },
  {
    needle: "Adobe Firefly",
    kind: "vendor",
    label: "Adobe Firefly marker",
  },
  {
    needle: "DALL",
    kind: "vendor",
    label: "DALL·E marker",
  },
  {
    needle: "Midjourney",
    kind: "vendor",
    label: "Midjourney marker",
  },
  {
    needle: "Stable Diffusion",
    kind: "vendor",
    label: "Stable Diffusion marker",
  },
];

/** PNG text-chunk keywords that generative tools use for prompts/settings. */
const GENERATIVE_TEXT_KEYWORDS = ["parameters", "prompt"];

function collectMarkers(bytes: Uint8Array, offset: number, length: number): string[] {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(
    bytes.subarray(offset, offset + length)
  );
  const lower = text.toLowerCase();
  const found: string[] = [];
  for (const { needle } of AI_MARKERS) {
    if (lower.includes(needle.toLowerCase()) && !found.includes(needle)) {
      found.push(needle);
    }
  }
  return found;
}

function markerSignal(
  marker: string,
  location: string,
  containerId: string
): AiSignal | null {
  const entry = AI_MARKERS.find((m) => m.needle === marker);
  if (!entry) return null;
  return {
    id: `${containerId}:${entry.kind}:${marker}`,
    kind: entry.kind,
    label: entry.label,
    detail: `Found "${marker}" in ${location}.`,
    location,
    removable: true,
  };
}

function pushUnique(signals: AiSignal[], signal: AiSignal | null) {
  if (signal && !signals.some((s) => s.id === signal.id)) signals.push(signal);
}

function scanJpeg(bytes: Uint8Array): AiSignal[] {
  const signals: AiSignal[] = [];
  const walk = walkJpegSegments(bytes);
  if (!walk) return signals;

  for (const seg of walk.segments) {
    if (seg.marker === 0xeb) {
      // APP11 is reserved for JUMBF / C2PA Content Credentials.
      pushUnique(signals, {
        id: "jpeg:c2pa:app11",
        kind: "c2pa",
        label: "C2PA / Content Credentials manifest",
        detail:
          "A JUMBF container was found in the APP11 segment. This is the standard carrier for provenance manifests written by AI cameras and generators.",
        location: "JPEG APP11 (JUMBF)",
        removable: true,
      });
      continue;
    }
    // APP1: EXIF or XMP payload — scan both for marker strings.
    if (seg.marker === 0xe1) {
      const payloadOffset = seg.start + 4;
      const payloadLength = seg.end - payloadOffset;
      const isExif =
        bytes[payloadOffset] === 0x45 && // "E" of "Exif\0\0"
        bytes[payloadOffset + 1] === 0x78;
      const location = isExif ? "JPEG APP1 (EXIF)" : "JPEG APP1 (XMP)";
      for (const marker of collectMarkers(bytes, payloadOffset, payloadLength)) {
        pushUnique(signals, markerSignal(marker, location, "jpeg"));
      }
      continue;
    }
    // APP13: Photoshop / IPTC payload.
    if (seg.marker === 0xed) {
      const location = "JPEG APP13 (Photoshop / IPTC)";
      for (const marker of collectMarkers(bytes, seg.start + 4, seg.end - seg.start - 4)) {
        pushUnique(signals, markerSignal(marker, location, "jpeg"));
      }
      continue;
    }
    // COM: free-form comment, sometimes used to store prompts.
    if (seg.marker === 0xfe) {
      const location = "JPEG COM (comment)";
      for (const marker of collectMarkers(bytes, seg.start + 4, seg.end - seg.start - 4)) {
        pushUnique(signals, markerSignal(marker, location, "jpeg"));
      }
    }
  }
  return signals;
}

function scanPng(bytes: Uint8Array): AiSignal[] {
  const signals: AiSignal[] = [];
  const chunks = walkPngChunks(bytes);
  if (!chunks) return signals;

  for (const chunk of chunks) {
    if (chunk.type === "caBX") {
      pushUnique(signals, {
        id: "png:c2pa:cabx",
        kind: "c2pa",
        label: "C2PA / Content Credentials manifest",
        detail:
          "A caBX chunk was found. This is the standard PNG carrier for C2PA provenance manifests written by AI tools.",
        location: "PNG caBX chunk",
        removable: true,
      });
      continue;
    }
    if (chunk.type === "tEXt" || chunk.type === "iTXt" || chunk.type === "zTXt") {
      const dataStart = chunk.start + 8;
      const dataLength = chunk.end - 4 - dataStart;
      // Keyword is the first null-terminated string of the chunk.
      const keywordEnd = bytes.indexOf(0x00, dataStart);
      if (keywordEnd > dataStart && keywordEnd < dataStart + 100) {
        const keyword = new TextDecoder("utf-8", { fatal: false })
          .decode(bytes.subarray(dataStart, keywordEnd))
          .toLowerCase();
        if (GENERATIVE_TEXT_KEYWORDS.includes(keyword)) {
          pushUnique(signals, {
            id: `png:generative:${keyword}`,
            kind: "generative-parameters",
            label: "Generation parameters text chunk",
            detail: `PNG ${chunk.type} chunk with keyword "${keyword}" — generative tools store prompts and settings here.`,
            location: `PNG ${chunk.type} chunk`,
            removable: true,
          });
        }
      }
      const location = `PNG ${chunk.type} chunk`;
      for (const marker of collectMarkers(bytes, dataStart, dataLength)) {
        pushUnique(signals, markerSignal(marker, location, "png"));
      }
    }
    // XMP lives in an iTXt chunk with keyword "XML:com.adobe.xmp" — the
    // collectMarkers call above already scans its content for markers.
  }
  return signals;
}

function scanWebp(bytes: Uint8Array): AiSignal[] {
  const signals: AiSignal[] = [];
  const chunks = walkRiffChunks(bytes);
  if (!chunks) return signals;

  for (const chunk of chunks) {
    if (chunk.fourcc === "XMP ") {
      const location = "WebP XMP chunk";
      const dataStart = chunk.start + 8;
      for (const marker of collectMarkers(bytes, dataStart, chunk.end - dataStart)) {
        pushUnique(signals, markerSignal(marker, location, "webp"));
      }
    }
    if (chunk.fourcc === "EXIF") {
      const location = "WebP EXIF chunk";
      const dataStart = chunk.start + 8;
      for (const marker of collectMarkers(bytes, dataStart, chunk.end - dataStart)) {
        pushUnique(signals, markerSignal(marker, location, "webp"));
      }
    }
    if (chunk.fourcc === "c2pa") {
      pushUnique(signals, {
        id: "webp:c2pa:chunk",
        kind: "c2pa",
        label: "C2PA / Content Credentials manifest",
        detail: "A c2pa RIFF chunk was found in this WebP file.",
        location: "WebP c2pa chunk",
        removable: true,
      });
    }
  }
  return signals;
}

/**
 * Scans a file for AI provenance signals based on its detected format.
 * Formats whose metadata lives in ISOBMFF boxes (HEIC/AVIF/TIFF) are not
 * scanned yet — no signal is reported for them rather than a guess.
 */
export function scanForAiSignals(
  buffer: ArrayBuffer,
  format: string
): AiScanResult {
  const bytes = new Uint8Array(buffer);
  let signals: AiSignal[] = [];
  switch (format) {
    case "jpeg":
      signals = scanJpeg(bytes);
      break;
    case "png":
      signals = scanPng(bytes);
      break;
    case "webp":
      signals = scanWebp(bytes);
      break;
    default:
      signals = [];
  }
  return { signals, detected: signals.length > 0 };
}
