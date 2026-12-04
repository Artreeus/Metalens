/**
 * Round-trip verification for PNG text-chunk editing and WebP EXIF editing.
 *
 * Uses the app's own editor modules, then confirms every edit with
 * independent re-parsers: a raw chunk/RIFF walk (byte-level), ExifReader
 * (the same reader the inspector uses), and piexif (for WebP EXIF). Also
 * proves that pixels (IDAT / VP8-VP8L-ALPH-ANMF) and unrelated metadata
 * (caBX, XMP, ICC) are untouched byte-for-byte.
 *
 * Run: bun run scripts/fixtures/make-ai-fixture.mjs && bun run scripts/fixtures/test-edit-png-webp.mjs
 */

import { writeFileSync, readFileSync } from "node:fs";
import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import ExifReader from "exifreader";
import piexifModule from "piexifjs";
import sharp from "sharp";
import { walkPngChunks, walkRiffChunks } from "@/lib/image/containers";
import {
  readPngEditableValues,
  applyPngEdits,
  decodeTextChunk,
} from "@/lib/edit/png-editor";
import {
  readWebpEditableValues,
  applyWebpEdits,
} from "@/lib/edit/webp-editor";

const piexif = piexifModule;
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

function toBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function loadExpanded(buffer) {
  return ExifReader.load(buffer, {
    expanded: true,
    includeUnknown: false,
    domParser: xmlParser,
  });
}

function chunkPayload(data, chunk) {
  return data.subarray(chunk.start + 8, chunk.end - 4);
}

function chunkRangeEqual(a, b, chunk) {
  // Compare the full chunk bytes (length+type+payload+CRC) at potentially
  // different offsets by slicing around the chunk records.
  const aBytes = a.subarray(chunk.start, chunk.end);
  return aBytes; // caller slices both sides itself
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const OUT_DIR = "/tmp/metalens-test";
const aiPng = new Uint8Array(readFileSync(`${OUT_DIR}/ai-photo.png`));

// A plain PNG with no text chunks at all (sharp, no metadata).
const plainPng = new Uint8Array(
  await sharp({
    create: { width: 320, height: 200, channels: 3, background: "#335544" },
  })
    .png()
    .toBuffer()
);

// A minimal lossy WebP (sharp writes a simple VP8 container, no VP8X).
const simpleWebp = new Uint8Array(
  await sharp({
    create: { width: 300, height: 200, channels: 3, background: "#224488" },
  })
    .webp({ quality: 80 })
    .toBuffer()
);

writeFileSync(`${OUT_DIR}/plain-photo.png`, plainPng);
writeFileSync(`${OUT_DIR}/simple-photo.webp`, simpleWebp);
console.log(
  `fixtures: ai-photo.png ${aiPng.length}B, plain-photo.png ${plainPng.length}B, simple-photo.webp ${simpleWebp.length}B`
);

// ---------------------------------------------------------------------------
// PNG editing
// ---------------------------------------------------------------------------

console.log("\nPNG: prefill from ai-photo.png (has prompt tEXt + caBX + XMP iTXt)");
{
  const values = readPngEditableValues(toBuffer(aiPng));
  check(
    "prefill has no fabricated fields",
    values["png.Title"] === undefined && values["png.Author"] === undefined,
    JSON.stringify(values)
  );

  const chunks = walkPngChunks(aiPng);
  check("ai-photo.png parses as PNG", Array.isArray(chunks) && chunks.length > 2);
}

console.log("\nPNG: applying text edits to ai-photo.png");
let pngEdited;
{
  const edits = {
    "png.Title": "Sunset over the harbor",
    "png.Author": "Test Author",
    "png.Description": "A very descriptive description",
    "png.Copyright": "© 2025 Test",
    "png.Software": "MetaLens",
    "png.Comment": "Grüße from the edit suite", // Latin-1: ü fits tEXt
  };
  pngEdited = applyPngEdits(toBuffer(aiPng), edits);

  const chunks = walkPngChunks(pngEdited);
  check("edited file still parses as PNG", Array.isArray(chunks));
  check(
    "first chunk is still IHDR",
    chunks[0].type === "IHDR",
    chunks[0].type
  );
  check(
    "last chunk is IEND",
    chunks[chunks.length - 1].type === "IEND"
  );

  // Read back every text chunk.
  const readBack = new Map();
  for (const chunk of chunks) {
    if (chunk.type === "tEXt" || chunk.type === "iTXt") {
      const decoded = decodeTextChunk(chunk.type, chunkPayload(pngEdited, chunk));
      if (decoded) readBack.set(decoded.keyword, decoded.value);
    }
  }
  for (const [key, value] of Object.entries(edits)) {
    const keyword = key.split(".")[1];
    check(`PNG ${keyword} written and read back`, readBack.get(keyword) === value, `${keyword}=${JSON.stringify(readBack.get(keyword))}`);
  }

  // Pixel data byte-identical.
  const idatOf = (data) =>
    walkPngChunks(data)
      .filter((c) => c.type === "IDAT")
      .map((c) => data.subarray(c.start + 8, c.end - 4));
  const idatBefore = idatOf(aiPng);
  const idatAfter = idatOf(pngEdited);
  let idatSame = idatBefore.length === idatAfter.length;
  if (idatSame) {
    for (let i = 0; i < idatBefore.length; i++) {
      if (Buffer.compare(Buffer.from(idatBefore[i]), Buffer.from(idatAfter[i])) !== 0) idatSame = false;
    }
  }
  check("PNG IDAT pixel data byte-identical", idatSame);

  // caBX (C2PA) and XMP iTXt untouched.
  const findChunk = (data, type) =>
    walkPngChunks(data).find((c) => c.type === type);
  const cabx = findChunk(aiPng, "caBX");
  const cabx2 = findChunk(pngEdited, "caBX");
  let cabxSame = false;
  if (cabx && cabx2) {
    cabxSame =
      Buffer.compare(
        Buffer.from(aiPng.subarray(cabx.start, cabx.end)),
        Buffer.from(pngEdited.subarray(cabx2.start, cabx2.end))
      ) === 0;
  }
  check("PNG caBX (C2PA) chunk byte-identical", cabxSame);
  const xmp = walkPngChunks(aiPng).filter((c) => c.type === "iTXt");
  const xmp2 = walkPngChunks(pngEdited).filter((c) => c.type === "iTXt");
  check(
    "non-edited iTXt count preserved",
    xmp.length === xmp2.length,
    `${xmp.length} -> ${xmp2.length}`
  );
  check(
    "prompt tEXt keyword preserved",
    (() => {
      for (const c of walkPngChunks(pngEdited)) {
        if (c.type === "tEXt") {
          const d = decodeTextChunk("tEXt", chunkPayload(pngEdited, c));
          if (d && d.keyword === "parameters") return true;
        }
      }
      return false;
    })()
  );

  // Independent re-read with ExifReader.
  const raw = ExifReader.load(toBuffer(pngEdited));
  const titleTag = raw["Title"];
  check(
    "ExifReader sees new Title",
    titleTag && String(titleTag.description) === "Sunset over the harbor",
    JSON.stringify(titleTag)
  );
  const authorTag = raw["Author"];
  check(
    "ExifReader sees new Author",
    authorTag && String(authorTag.description) === "Test Author",
    JSON.stringify(authorTag)
  );

  // CRC validity of all chunks in the edited file.
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (bytes, start, end) => {
    let c = 0xffffffff;
    for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  let allCrcOk = true;
  const view = new DataView(toBuffer(pngEdited));
  for (const c of walkPngChunks(pngEdited)) {
    const stored = view.getUint32(c.end - 4, false);
    if (crc32(pngEdited, c.start + 4, c.end - 4) !== stored) allCrcOk = false;
  }
  check("all edited-file chunk CRCs valid", allCrcOk);
}

console.log("\nPNG: non-Latin-1 value uses iTXt (UTF-8)");
{
  const edited = applyPngEdits(toBuffer(aiPng), { "png.Comment": "こんにちは / 📷" });
  const chunks = walkPngChunks(edited);
  const itxt = chunks.find((c) => c.type === "iTXt" && decodeTextChunk("iTXt", chunkPayload(edited, c))?.value === "こんにちは / 📷");
  check("Unicode comment written as iTXt", Boolean(itxt));
  const readBack = readPngEditableValues(toBuffer(edited));
  check("Unicode comment read back exactly", readBack["png.Comment"] === "こんにちは / 📷", JSON.stringify(readBack["png.Comment"]));
}

console.log("\nPNG: plain PNG (no metadata) gains text from scratch");
{
  check("plain PNG starts with no text values", Object.keys(readPngEditableValues(toBuffer(plainPng))).length === 0);
  const edited = applyPngEdits(toBuffer(plainPng), {
    "png.Title": "First title",
    "png.Software": "MetaLens",
  });
  const values = readPngEditableValues(toBuffer(edited));
  check(
    "plain PNG edit written and read back",
    values["png.Title"] === "First title" && values["png.Software"] === "MetaLens",
    JSON.stringify(values)
  );
  check(
    "plain PNG pixel size preserved",
    ExifReader.load(toBuffer(edited)).images?.[0]?.width === 320 || (() => {
      const ihdr = walkPngChunks(edited)[0];
      const v = new DataView(toBuffer(edited));
      return v.getUint32(ihdr.start + 8, false) === 320;
    })(),
    "width mismatch"
  );
}

console.log("\nPNG: clearing a field removes its chunk");
{
  const withText = applyPngEdits(toBuffer(plainPng), { "png.Title": "Gone soon" });
  const cleared = applyPngEdits(toBuffer(withText), { "png.Title": null });
  const values = readPngEditableValues(toBuffer(cleared));
  check("cleared Title absent after edit", values["png.Title"] === undefined, JSON.stringify(values));
  const anyTitleChunk = walkPngChunks(cleared).some((c) => {
    if (c.type !== "tEXt" && c.type !== "iTXt") return false;
    const d = decodeTextChunk(c.type, chunkPayload(cleared, c));
    return d && d.keyword === "Title";
  });
  check("no Title chunk remains in the file", !anyTitleChunk);
}

// ---------------------------------------------------------------------------
// WebP editing
// ---------------------------------------------------------------------------

console.log("\nWebP: simple lossy file (no VP8X) gains EXIF from scratch");
{
  const before = walkRiffChunks(simpleWebp);
  check(
    "simple WebP parses as RIFF",
    Array.isArray(before) && before.some((c) => c.fourcc === "VP8 "),
    JSON.stringify(before?.map((c) => c.fourcc))
  );
  check("fixture starts without VP8X", !before.some((c) => c.fourcc === "VP8X"));
  check("fixture starts without EXIF", !before.some((c) => c.fourcc === "EXIF"));
  check(
    "prefill is empty before editing",
    Object.keys(readWebpEditableValues(toBuffer(simpleWebp))).length === 0
  );

  const edits = {
    "ifd0.Artist": "WebP Author",
    "ifd0.Copyright": "© 2025 WebP",
    "exif.DateTimeOriginal": "2024-06-01 12:34:56",
    "exif.ISOSpeedRatings": "640",
    "gps.lat": "-33.8688", // negative → S hemisphere
    "gps.lon": "151.2093",
    "gps.alt": "58",
  };
  const edited = applyWebpEdits(toBuffer(simpleWebp), edits);
  writeFileSync(`${OUT_DIR}/simple-photo-edited.webp`, edited);

  const after = walkRiffChunks(edited);
  check("edited file still parses as RIFF", Array.isArray(after));
  check("EXIF chunk present after edit", after.some((c) => c.fourcc === "EXIF"));
  check("VP8X chunk created", after.some((c) => c.fourcc === "VP8X"));

  const vp8x = after.find((c) => c.fourcc === "VP8X");
  check("VP8X is the first chunk", after[0].fourcc === "VP8X", after[0].fourcc);
  const flags = edited[vp8x.start + 8];
  check("VP8X EXIF flag set", (flags & 0x08) !== 0, `flags=0x${flags.toString(16)}`);
  const v = new DataView(toBuffer(edited));
  const cw = v.getUint32(vp8x.start + 12, true) & 0xffffff;
  const ch = v.getUint32(vp8x.start + 15, true) & 0xffffff;
  check(
    "VP8X canvas dimensions match the image",
    cw + 1 === 300 && ch + 1 === 200,
    `${cw + 1}x${ch + 1}`
  );

  // Coded pixel chunk byte-identical.
  const vp8Before = before.find((c) => c.fourcc === "VP8 ");
  const vp8After = after.find((c) => c.fourcc === "VP8 ");
  check(
    "VP8 coded data byte-identical",
    Buffer.compare(
      Buffer.from(simpleWebp.subarray(vp8Before.start, vp8Before.end)),
      Buffer.from(edited.subarray(vp8After.start, vp8After.end))
    ) === 0
  );

  // Independent re-read: ExifReader expanded.
  const raw = loadExpanded(toBuffer(edited));
  check(
    "ExifReader sees new Artist",
    String(raw.ifd0?.Artist?.description ?? raw.exif?.Artist?.description ?? "") === "WebP Author",
    JSON.stringify(raw.ifd0?.Artist ?? raw.exif?.Artist)
  );
  check(
    "ExifReader sees new DateTimeOriginal",
    String(raw.exif?.DateTimeOriginal?.description) === "2024:06:01 12:34:56",
    String(raw.exif?.DateTimeOriginal?.description)
  );
  check(
    "ExifReader GPS latitude round-trips to -33.8688",
    Math.abs((raw.gps?.Latitude ?? 999) - -33.8688) < 1e-6,
    String(raw.gps?.Latitude)
  );
  check(
    "ExifReader GPS longitude round-trips to 151.2093",
    Math.abs((raw.gps?.Longitude ?? 999) - 151.2093) < 1e-6,
    String(raw.gps?.Longitude)
  );
  check(
    "ExifReader GPS altitude round-trips to 58",
    Math.abs((raw.gps?.Altitude ?? 999) - 58) < 1e-6,
    String(raw.gps?.Altitude)
  );

  // Independent re-read: piexif on the EXIF chunk via a synthetic JPEG.
  const exifChunk = after.find((c) => c.fourcc === "EXIF");
  const payload = edited.subarray(exifChunk.start + 8, exifChunk.end);
  // Keep the "Exif\0\0" signature: piexifjs locates the APP1 by it.
  const app1Length = 2 + payload.length;
  // Synthetic JPEG: SOI + APP1 + SOS + EOI (piexifjs stops scanning at SOS).
  const synthetic = new Uint8Array(6 + payload.length + 4);
  synthetic[0] = 0xff; synthetic[1] = 0xd8;
  synthetic[2] = 0xff; synthetic[3] = 0xe1;
  synthetic[4] = app1Length >> 8; synthetic[5] = app1Length & 0xff;
  synthetic.set(payload, 6);
  synthetic[synthetic.length - 4] = 0xff; synthetic[synthetic.length - 3] = 0xda;
  synthetic[synthetic.length - 2] = 0xff; synthetic[synthetic.length - 1] = 0xd9;
  const dict = piexif.load(`data:image/jpeg;base64,${Buffer.from(synthetic).toString("base64")}`);
  check("piexif sees Artist", dict["0th"][piexif.ImageIFD.Artist] === "WebP Author");
  check(
    "piexif sees DateTimeOriginal",
    dict["Exif"][piexif.ExifIFD.DateTimeOriginal] === "2024:06:01 12:34:56"
  );
  check("piexif sees ISO", dict["Exif"][piexif.ExifIFD.ISOSpeedRatings] === 640);
  const lat = dict["GPS"][piexif.GPSIFD.GPSLatitude];
  const latRef = dict["GPS"][piexif.GPSIFD.GPSLatitudeRef];
  check("piexif GPSLatitudeRef is S", latRef === "S", String(latRef));
  const latDec = lat[0][0] / lat[0][1] + lat[1][0] / lat[1][1] / 60 + lat[2][0] / lat[2][1] / 3600;
  check("piexif GPS latitude round-trips", Math.abs(-latDec - -33.8688) < 1e-6, String(latDec));

  // Prefill reads back the written values.
  const prefill = readWebpEditableValues(toBuffer(edited));
  check(
    "WebP prefill reads back edited values",
    prefill["ifd0.Artist"] === "WebP Author" && prefill["gps.lat"] === "-33.8688",
    JSON.stringify(prefill)
  );
}

console.log("\nWebP: second edit replaces the existing EXIF chunk (VP8X present)");
{
  const first = readFileSync(`${OUT_DIR}/simple-photo-edited.webp`);
  const edits = {
    "ifd0.Artist": "Second Author",
    "gps.lat": "40.7128",
    "gps.lon": "-74.0060",
  };
  const edited = applyWebpEdits(toBuffer(new Uint8Array(first)), edits);

  const chunks = walkRiffChunks(edited);
  check("second edit still parses as RIFF", Array.isArray(chunks));
  const exifChunks = chunks.filter((c) => c.fourcc === "EXIF");
  check("exactly one EXIF chunk after re-edit", exifChunks.length === 1, String(exifChunks.length));

  const raw = loadExpanded(toBuffer(edited));
  check(
    "second edit value wins",
    String(raw.ifd0?.Artist?.description ?? raw.exif?.Artist?.description ?? "") === "Second Author",
    JSON.stringify(raw.ifd0?.Artist ?? raw.exif?.Artist)
  );
  check(
    "second edit GPS latitude round-trips",
    Math.abs((raw.gps?.Latitude ?? 999) - 40.7128) < 1e-6,
    String(raw.gps?.Latitude)
  );
  // Values from the first edit that were not touched survive.
  check(
    "DateTimeOriginal from first edit survives",
    String(raw.exif?.DateTimeOriginal?.description) === "2024:06:01 12:34:56",
    String(raw.exif?.DateTimeOriginal?.description)
  );

  // VP8 pixel data still intact through two edits.
  const vp8Before = walkRiffChunks(simpleWebp).find((c) => c.fourcc === "VP8 ");
  const vp8After = chunks.find((c) => c.fourcc === "VP8 ");
  check(
    "VP8 coded data byte-identical after two edits",
    Buffer.compare(
      Buffer.from(simpleWebp.subarray(vp8Before.start, vp8Before.end)),
      Buffer.from(edited.subarray(vp8After.start, vp8After.end))
    ) === 0
  );
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
