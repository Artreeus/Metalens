/**
 * Round-trip verification for AI-tag detection and metadata cleaning.
 *
 * Uses the app's own modules (containers walker, AI detector, cleaner) and
 * the same ExifReader configuration the inspector uses in the worker.
 * Run: bun run scripts/fixtures/test-clean.mjs
 *
 * Principle: nothing is advertised as cleanable in the UI until these
 * assertions pass on real binary fixtures.
 */

import { readFileSync } from "node:fs";
import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import ExifReader from "exifreader";
import { walkJpegSegments, walkPngChunks } from "@/lib/image/containers";
import { scanForAiSignals } from "@/lib/metadata/ai-detect";
import { cleanMetadata, isFormatCleanable } from "@/lib/clean/cleaner";

const OUT = "/tmp/metalens-test";
const xmlParser = new DOMParser({ onError: onErrorStopParsing });

let passed = 0;
let failed = 0;

function check(name, cond, extra = "") {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.error(`  FAIL  ${name} ${extra}`);
  }
}

function loadExpanded(buffer) {
  return ExifReader.load(buffer, {
    expanded: true,
    includeUnknown: false,
    domParser: xmlParser,
  });
}

function groupEmpty(group) {
  if (group === undefined || group === null) return true;
  if (typeof group !== "object") return false;
  return Object.keys(group).length === 0;
}

function scanRangesEqual(a, b) {
  // JPEG losslessness: bytes from SOS start to EOF must be identical.
  const walkA = walkJpegSegments(a);
  const walkB = walkJpegSegments(b);
  if (!walkA || !walkB || walkA.sosStart === null || walkB.sosStart === null) {
    return false;
  }
  const scanA = a.subarray(walkA.sosStart);
  const scanB = b.subarray(walkB.sosStart);
  if (scanA.length !== scanB.length) return false;
  for (let i = 0; i < scanA.length; i++) {
    if (scanA[i] !== scanB[i]) return false;
  }
  return true;
}

function pngIdatEqual(a, b) {
  const chunksA = walkPngChunks(a);
  const chunksB = walkPngChunks(b);
  if (!chunksA || !chunksB) return false;
  // Compare the exact byte span of every IDAT chunk (length field through
  // CRC), nothing before or after.
  const spans = (chunks, data) =>
    chunks
      .filter((c) => c.type === "IDAT")
      .map((c) => data.subarray(c.start + 8, c.end - 4));
  const idatA = spans(chunksA, a);
  const idatB = spans(chunksB, b);
  if (idatA.length !== idatB.length) return false;
  for (let i = 0; i < idatA.length; i++) {
    if (idatA[i].length !== idatB[i].length) return false;
    for (let j = 0; j < idatA[i].length; j++) {
      if (idatA[i][j] !== idatB[i][j]) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

console.log("\nJPEG fixture (C2PA APP11 + XMP trainedAlgorithmicMedia + COM):");
{
  const orig = readFileSync(`${OUT}/ai-photo.jpg`);
  const origBuf = orig.buffer.slice(orig.byteOffset, orig.byteOffset + orig.byteLength);

  check("format is registered as cleanable", isFormatCleanable("jpeg"));

  const scan = scanForAiSignals(origBuf, "jpeg");
  check("AI signals detected", scan.detected, `got ${scan.signals.length} signals`);
  const kinds = new Set(scan.signals.map((s) => s.kind));
  check("C2PA / JUMBF detected", kinds.has("c2pa"));
  check("IPTC trainedAlgorithmicMedia detected", kinds.has("trained-algorithmic"));
  check("vendor marker detected", kinds.has("vendor"));
  console.log(
    "   signals:",
    scan.signals.map((s) => `${s.kind} @ ${s.location}`).join(" | ")
  );

  const raw = loadExpanded(origBuf.slice(0));
  check("EXIF group populated before clean", !groupEmpty(raw.exif));
  check("XMP group populated before clean", !groupEmpty(raw.xmp));

  const result = cleanMetadata(origBuf, "jpeg", "image/jpeg");
  check(
    "cleaner reports APP11 removal",
    result.removed.some((r) => r.includes("APP11")),
    JSON.stringify(result.removed)
  );
  check(
    "cleaner reports APP1 removal",
    result.removed.some((r) => r.includes("APP1")),
    JSON.stringify(result.removed)
  );
  check(
    "cleaner reports COM removal",
    result.removed.some((r) => r.includes("COM")),
    JSON.stringify(result.removed)
  );

  const cleanedBuf = await result.blob.arrayBuffer();
  check("cleaned file is smaller than original", result.blob.size < orig.length);
  check("JPEG scan data is byte-identical (lossless)", scanRangesEqual(new Uint8Array(origBuf), new Uint8Array(cleanedBuf)));

  const re = loadExpanded(cleanedBuf.slice(0));
  check("no EXIF remains", groupEmpty(re.exif));
  check("no XMP remains", groupEmpty(re.xmp));
  check("no IPTC remains", groupEmpty(re.iptc));
  check("no GPS remains", groupEmpty(re.gps));

  const rescan = scanForAiSignals(cleanedBuf, "jpeg");
  check("no AI signals remain", rescan.signals.length === 0, JSON.stringify(rescan.signals));
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

console.log("\nPNG fixture (caBX C2PA + tEXt parameters + iTXt XMP):");
{
  const orig = readFileSync(`${OUT}/ai-photo.png`);
  const origBuf = orig.buffer.slice(orig.byteOffset, orig.byteOffset + orig.byteLength);

  check("format is registered as cleanable", isFormatCleanable("png"));

  const scan = scanForAiSignals(origBuf, "png");
  check("AI signals detected", scan.detected, `got ${scan.signals.length} signals`);
  const kinds = new Set(scan.signals.map((s) => s.kind));
  check("C2PA caBX detected", kinds.has("c2pa"));
  check("generative parameters chunk detected", kinds.has("generative-parameters"));
  check("trainedAlgorithmicMedia detected", kinds.has("trained-algorithmic"));
  console.log(
    "   signals:",
    scan.signals.map((s) => `${s.kind} @ ${s.location}`).join(" | ")
  );

  const raw = loadExpanded(origBuf.slice(0));
  check("XMP group populated before clean", !groupEmpty(raw.xmp));

  const result = cleanMetadata(origBuf, "png", "image/png");
  check(
    "cleaner reports caBX removal",
    result.removed.some((r) => r.includes("caBX")),
    JSON.stringify(result.removed)
  );
  check(
    "cleaner reports tEXt removal",
    result.removed.some((r) => r.includes("tEXt")),
    JSON.stringify(result.removed)
  );

  const cleanedBuf = await result.blob.arrayBuffer();
  check("cleaned file is smaller than original", result.blob.size < orig.length);
  check("PNG IDAT data is byte-identical (lossless)", pngIdatEqual(new Uint8Array(origBuf), new Uint8Array(cleanedBuf)));

  const re = loadExpanded(cleanedBuf.slice(0));
  check("no XMP remains", groupEmpty(re.xmp));
  check("no EXIF remains", groupEmpty(re.exif));

  const rescan = scanForAiSignals(cleanedBuf, "png");
  check("no AI signals remain", rescan.signals.length === 0, JSON.stringify(rescan.signals));
}

// ---------------------------------------------------------------------------

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
