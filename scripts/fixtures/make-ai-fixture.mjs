/**
 * AI-tagged fixture generator.
 *
 * Produces real binary fixtures that carry the AI provenance markers the
 * app must detect and strip:
 *
 *  - ai-photo.jpg    JPEG + APP11 (C2PA/JUMBF) + APP1 XMP (IPTC
 *                    trainedAlgorithmicMedia) + APP1 EXIF (orientation 6)
 *                    + COM (vendor marker)
 *  - ai-photo.png    PNG + caBX (C2PA) + tEXt "parameters" (prompt) +
 *                    iTXt XMP (trainedAlgorithmicMedia)
 *
 * No fake display values: the markers are written as real container bytes,
 * and test-clean.mjs verifies them with the app's own detection code.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const OUT = "/tmp/metalens-test";
mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------------------
// Binary helpers
// ---------------------------------------------------------------------------

function u8(n) {
  return new Uint8Array([n & 0xff]);
}

function u16be(n) {
  return new Uint8Array([(n >> 8) & 0xff, n & 0xff]);
}

function u32be(n) {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function ascii(str) {
  return new TextEncoder().encode(str);
}

function concat(parts) {
  // NOTE: Buffer.concat is broken in this Bun version for pooled buffers;
  // always copy manually into a fresh Uint8Array.
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const JPEG_SOI = new Uint8Array([0xff, 0xd8]);

/** Builds one JPEG APPn segment (marker + length + payload). */
function jpegAppSegment(marker, payload) {
  return concat([new Uint8Array([0xff, marker]), u16be(payload.length + 2), payload]);
}

function jpegComSegment(payload) {
  return concat([new Uint8Array([0xff, 0xfe]), u16be(payload.length + 2), payload]);
}

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC-32 for PNG chunks.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) {
    c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = ascii(type);
  const body = concat([typeBytes, data]);
  return concat([u32be(data.length), body, u32be(crc32(body))]);
}

// ---------------------------------------------------------------------------
// AI marker payloads
// ---------------------------------------------------------------------------

const XMP_PACKET = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/1.0/xmlns/"
    xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>
   <pdf:Producer>GenerativeAI fixture producer</pdf:Producer>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

/** Minimal but structurally plausible C2PA JUMBF box (APP11 payload). */
function jumbfPayload(label) {
  const json = JSON.stringify({
    "c2pa.manifest": label,
    claim_generator: "fixture_ai_generator/1.0",
  });
  const jsonBox = concat([u32be(8 + json.length), ascii("json "), ascii(json)]);
  const desc = concat([
    u32be(8 + 4 + 4 + label.length + 1),
    ascii("jp2d"),
    ascii("jumb"),
    u8(label.length + 1),
    ascii(label),
    new Uint8Array([0]),
  ]);
  const superbox = concat([
    u32be(8 + desc.length + jsonBox.length),
    ascii("jumb"),
    desc,
    jsonBox,
  ]);
  // JUMBF signature then the superbox.
  return concat([ascii("JUMBF\0"), superbox]);
}

const C2PA_LABEL = "c2pa manifest: fixture content credentials";

// ---------------------------------------------------------------------------
// Base pixels
// ---------------------------------------------------------------------------

async function baseJpeg() {
  // A gradient so entropy data is non-trivial.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7a4b2a"/><stop offset="1" stop-color="#2a4b7a"/>
    </linearGradient></defs>
    <rect width="800" height="500" fill="url(#g)"/>
    <circle cx="400" cy="250" r="120" fill="#e0d0b8"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
}

async function basePng() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400">
    <rect width="640" height="400" fill="#3a5a3a"/>
    <circle cx="320" cy="200" r="100" fill="#d8c8a8"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ---------------------------------------------------------------------------
// EXIF with Orientation via piexifjs (real EXIF bytes, not faked output)
// ---------------------------------------------------------------------------

async function exifOrientation6(jpegBuffer) {
  const piexif = (await import("piexifjs")).default ?? (await import("piexifjs"));
  const dataUrl = `data:image/jpeg;base64,${Buffer.from(jpegBuffer).toString("base64")}`;
  const exifDict = { "0th": { [piexif.ImageIFD.Orientation]: 6 } };
  const exifBytes = piexif.dump(exifDict);
  return piexif.insert(exifBytes, dataUrl);
}

async function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(",")[1];
  return new Uint8Array(Buffer.from(b64, "base64"));
}

// ---------------------------------------------------------------------------
// Fixture assembly
// ---------------------------------------------------------------------------

/** Pulls the complete first APP1-EXIF segment (marker through payload end). */
function extractFirstApp1Exif(bytes) {
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    while (bytes[i] === 0xff) i++;
    const marker = bytes[i];
    if (marker === 0xda) return null;
    const len = (bytes[i + 1] << 8) | bytes[i + 2];
    const segStart = i - 1;
    const segEnd = i + 1 + len;
    if (marker === 0xe1) {
      const p = i + 3;
      if (bytes[p] === 0x45 && bytes[p + 1] === 0x78 && bytes[p + 2] === 0x69) {
        return bytes.slice(segStart, segEnd);
      }
    }
    i = segEnd;
  }
  return null;
}

/** All bytes from the end of the EXIF APP1 segment to EOF (other segments + scan). */
function segmentBytesAfterExif(bytes) {
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) throw new Error("bad JPEG structure");
    while (bytes[i] === 0xff) i++;
    const marker = bytes[i];
    const len = (bytes[i + 1] << 8) | bytes[i + 2];
    const segEnd = i + 1 + len;
    if (marker === 0xe1 && bytes[i + 3] === 0x45 && bytes[i + 4] === 0x78) {
      return [bytes.slice(segEnd)];
    }
    i = segEnd;
  }
  throw new Error("no EXIF APP1 found");
}

async function buildAiJpeg() {
  const base = new Uint8Array(await baseJpeg());
  const withExif = await dataUrlToBytes(await exifOrientation6(base));

  const xmpPayload = concat([
    ascii("http://ns.adobe.com/xap/1.0/\0"),
    ascii(XMP_PACKET),
  ]);
  const exifApp1 = extractFirstApp1Exif(withExif);
  if (!exifApp1) throw new Error("piexif did not produce an EXIF APP1 segment");

  const out = concat([
    JPEG_SOI,
    exifApp1,
    jpegAppSegment(0xe1, xmpPayload), // XMP APP1 with trainedAlgorithmicMedia
    jpegAppSegment(0xeb, jumbfPayload(C2PA_LABEL)), // C2PA / JUMBF APP11
    jpegComSegment(ascii("Generated with Adobe Firefly fixture")),
    ...segmentBytesAfterExif(withExif),
  ]);
  writeFileSync(`${OUT}/ai-photo.jpg`, out);
  console.log(`ai-photo.jpg        ${out.length} bytes`);
}

async function buildAiPng() {
  const base = new Uint8Array(await basePng());

  const caBxJson = JSON.stringify({
    "c2pa.manifest": C2PA_LABEL,
    claim_generator: "fixture_ai_generator/1.0",
  });
  const caBx = pngChunk("caBX", ascii(caBxJson));

  const parameters = pngChunk(
    "tEXt",
    concat([ascii("parameters\0"), ascii("-s 30 -p 'a photo of a sphere'")])
  );

  const iTXtXmp = pngChunk(
    "iTXt",
    concat([
      ascii("XML:com.adobe.xmp\0"),
      new Uint8Array([0x00, 0x00]), // compression flag + method
      new Uint8Array([0x00, 0x00]), // language tag + translated keyword (empty)
      ascii(XMP_PACKET),
    ])
  );

  // Insert the AI chunks before IEND.
  const iendIdx = base.length - 12;
  const iend = base.slice(iendIdx);
  const rest = base.slice(8, iendIdx);
  const out = concat([PNG_SIG, rest, caBx, parameters, iTXtXmp, iend]);
  writeFileSync(`${OUT}/ai-photo.png`, out);
  console.log(`ai-photo.png        ${out.length} bytes`);
}

await buildAiJpeg();
await buildAiPng();
console.log("fixtures written to", OUT);
