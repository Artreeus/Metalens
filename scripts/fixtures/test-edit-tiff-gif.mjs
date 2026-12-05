/**
 * Round-trip verification for TIFF EXIF/GPS editing and GIF comment/XMP
 * editing.
 *
 * Uses the app's own editor modules. Every edit is confirmed by an
 * independent re-read (the editor's reader plus ExifReader / sharp, the
 * same decode paths real viewers use) and pixel/frame data is compared
 * byte-for-byte against the original.
 * Run: bun run scripts/fixtures/test-edit-tiff-gif.mjs
 */

import { readFileSync } from "node:fs";
import sharp from "sharp";
import ExifReader from "exifreader";
import { applyTiffEdits, readTiffEditableValues, getTiffPixelRanges, parseTiff } from "@/lib/edit/tiff-editor";
import {
  applyGifEdits,
  applyGifXmpEdits,
  readGifEditableValues,
  readGifMetadata,
  gifImageDataIntact,
  walkGifBlocks,
} from "@/lib/edit/gif-editor";
import { normalizeEditValues, EditError } from "@/lib/edit/jpeg-editor";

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

function expectEditError(name, fn) {
  try {
    fn();
    check(name, false, "(no error thrown)");
  } catch (error) {
    check(name, error instanceof EditError || error?.name === "EditError", String(error));
  }
}

// ---------------------------------------------------------------------------
// TIFF fixtures
// ---------------------------------------------------------------------------

console.log("\n[1] Building TIFF fixture with sharp");
await sharp({
  create: { width: 40, height: 30, channels: 3, background: "#204060" },
})
  .tiff({ compression: "none" })
  .toFile("/tmp/metalens-test/tiff-base.tif");

const tiffOriginal = new Uint8Array(readFileSync("/tmp/metalens-test/tiff-base.tif"));
const tiffOrigBuf = toBuffer(tiffOriginal);

console.log("\nTIFF prefill (no EXIF metadata yet):");
{
  const values = readTiffEditableValues(tiffOrigBuf);
  check("no fabricated description", values["ifd0.ImageDescription"] === undefined, String(values["if0.ImageDescription"]));
  check("no fabricated GPS", values["gps.lat"] === undefined);
}

console.log("\nTIFF applying edits (text, dates, exposure, GPS, orientation):");
const tiffEdits = {
  "ifd0.ImageDescription": "Edited by MetaLens",
  "ifd0.Make": "MetaLens Camera",
  "ifd0.Model": "ML-1",
  "ifd0.Artist": "A. Photographer",
  "ifd0.Copyright": "2026 MetaLens",
  "ifd0.DateTime": "2024:03:14 09:30:00",
  "exif.DateTimeOriginal": "2023:06:15 10:00:00",
  "exif.DateTimeDigitized": "2023:06:15 10:00:01",
  "exif.ISOSpeedRatings": "400",
  "exif.FNumber": "2.8",
  "exif.ExposureTime": "1/250",
  "exif.FocalLength": "50",
  "gps.lat": "51.5074",
  "gps.lon": "-0.1278",
  "gps.alt": "11.5",
  "ifd0.Orientation": "6",
};
let tiffEdited;
{
  const normalized = normalizeEditValues(tiffEdits);
  const edited = applyTiffEdits(tiffOrigBuf, normalized);
  tiffEdited = edited;

  const readBack = readTiffEditableValues(toBuffer(edited));
  check("description round-trip", readBack["ifd0.ImageDescription"] === "Edited by MetaLens", String(readBack["ifd0.ImageDescription"]));
  check("make round-trip", readBack["ifd0.Make"] === "MetaLens Camera");
  check("file change date round-trip", readBack["ifd0.DateTime"] === "2024:03:14 09:30:00", String(readBack["ifd0.DateTime"]));
  check("date taken round-trip", readBack["exif.DateTimeOriginal"] === "2023:06:15 10:00:00", String(readBack["exif.DateTimeOriginal"]));
  check("ISO round-trip", readBack["exif.ISOSpeedRatings"] === "400", String(readBack["exif.ISOSpeedRatings"]));
  check("fnumber round-trip", Math.abs(Number(readBack["exif.FNumber"]) - 2.8) < 1e-9, String(readBack["exif.FNumber"]));
  check("exposure time round-trip", Math.abs(Number(readBack["exif.ExposureTime"]) - 1 / 250) < 1e-9, String(readBack["exif.ExposureTime"]));
  check("focal length round-trip", Math.abs(Number(readBack["exif.FocalLength"]) - 50) < 1e-9, String(readBack["exif.FocalLength"]));
  check("latitude round-trip", Math.abs(Number(readBack["gps.lat"]) - 51.5074) < 1e-6, String(readBack["gps.lat"]));
  check("longitude round-trip (negative)", Math.abs(Number(readBack["gps.lon"]) - -0.1278) < 1e-6, String(readBack["gps.lon"]));
  check("altitude round-trip", Math.abs(Number(readBack["gps.alt"]) - 11.5) < 1e-6, String(readBack["gps.alt"]));
  check("orientation round-trip", readBack["ifd0.Orientation"] === "6", String(readBack["ifd0.Orientation"]));
}

console.log("\nTIFF independent re-reads (ExifReader + sharp decode):");
{
  const tags = await ExifReader.load(toBuffer(tiffEdited), { expanded: true });
  check("ExifReader sees description", tags.exif?.ImageDescription?.description === "Edited by MetaLens", String(tags.exif?.ImageDescription?.description));
  check("ExifReader sees date taken", String(tags.exif?.DateTimeOriginal?.description ?? "").startsWith("2023:06:15"), String(tags.exif?.DateTimeOriginal?.description));
  const gpsTags = tags.gps ?? {};
  check("ExifReader sees GPS latitude", Math.abs(Number(gpsTags.Latitude ?? NaN) - 51.5074) < 1e-6, String(gpsTags.Latitude));
  check("ExifReader sees GPS longitude", Math.abs(Number(gpsTags.Longitude ?? NaN) - -0.1278) < 1e-6, String(gpsTags.Longitude));

  // sharp is a real-world TIFF decoder: it must open the edited file with
  // identical dimensions (the strips survived the IFD rebuild).
  const meta = await sharp(toBuffer(tiffEdited)).metadata();
  check("sharp decodes edited TIFF", meta.width === 40 && meta.height === 30, `${meta.width}x${meta.height}`);

  // Pixel ranges byte-identical.
  const origRanges = getTiffPixelRanges(tiffOriginal);
  const editedRanges = getTiffPixelRanges(tiffEdited);
  check("pixel ranges found", origRanges !== null && origRanges.length > 0 && editedRanges !== null);
  const identical =
    origRanges !== null &&
    editedRanges !== null &&
    origRanges.length === editedRanges.length &&
    origRanges.every(([s, e], i) => {
      const [s2, e2] = editedRanges[i];
      if (e - s !== e2 - s2) return false;
      for (let j = s; j < e; j++) if (tiffOriginal[j] !== tiffEdited[s2 + (j - s)]) return false;
      return true;
    });
  check("strip data byte-identical", identical);
}

console.log("\nTIFF editing a file that already carries metadata (second pass):");
{
  const normalized = normalizeEditValues({ "ifd0.Artist": "Second pass", "exif.DateTimeOriginal": "2022:01:01 00:00:00" });
  const twice = applyTiffEdits(toBuffer(tiffEdited), normalized);
  const readBack = readTiffEditableValues(toBuffer(twice));
  check("artist overwritten", readBack["ifd0.Artist"] === "Second pass");
  check("description survives second edit", readBack["ifd0.ImageDescription"] === "Edited by MetaLens", String(readBack["ifd0.ImageDescription"]));
  check("GPS survives second edit", Math.abs(Number(readBack["gps.lat"]) - 51.5074) < 1e-6);
  check("date taken overwritten", readBack["exif.DateTimeOriginal"] === "2022:01:01 00:00:00");
}

console.log("\nTIFF clearing fields:");
{
  const normalized = normalizeEditValues({ "ifd0.Artist": null, "gps.lat": null, "gps.alt": null });
  const cleared = applyTiffEdits(toBuffer(tiffEdited), normalized);
  const readBack = readTiffEditableValues(toBuffer(cleared));
  check("artist removed", readBack["ifd0.Artist"] === undefined);
  check("latitude removed", readBack["gps.lat"] === undefined);
  check("altitude removed", readBack["gps.alt"] === undefined);
  check("longitude survives latitude clear", Math.abs(Number(readBack["gps.lon"]) - -0.1278) < 1e-6, String(readBack["gps.lon"]));
  const parsed = parseTiff(cleared);
  const gpsIfd = parsed?.ifds.find((i) => i.role === "gps");
  check("GPSLatitudeRef (tag 1) removed with coordinates", gpsIfd && !gpsIfd.entries.some((e) => e.tag === 1));
  check("GPSAltitudeRef (tag 5) removed with coordinates", gpsIfd && !gpsIfd.entries.some((e) => e.tag === 5));
}

console.log("\nTIFF validation errors:");
expectEditError("orientation 9 rejected", () => applyTiffEdits(tiffOrigBuf, normalizeEditValues({ "ifd0.Orientation": "9" })));
expectEditError("non-editable field rejected", () => applyTiffEdits(tiffOrigBuf, { "ifd0.MakerNoteSafety": "x" }));
expectEditError("malformed TIFF rejected", () => applyTiffEdits(new Uint8Array([1, 2, 3, 4]), { "ifd0.Artist": "x" }));

// ---------------------------------------------------------------------------
// GIF fixtures
// ---------------------------------------------------------------------------

console.log("\n[2] Building GIF fixtures with sharp + hand-built metadata blocks");

function subBlocks(data) {
  const parts = [];
  for (let i = 0; i < data.length; i += 255) {
    const c = Math.min(255, data.length - i);
    parts.push(Buffer.from([c]), data.subarray(i, i + c));
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}
const xmpPacket = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Old GIF title</rdf:li></rdf:Alt></dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/**
 * Builds valid GIFs with sharp (real decoder output) and splices real
 * metadata extension blocks in right after the logical screen descriptor
 * + global color table — the position the GIF editors insert blocks at.
 */
async function sharpGifBase(width = 3, height = 2, frames) {
  if (!frames) {
    const single = await sharp({
      create: { width, height, channels: 3, background: { r: 32, g: 64, b: 96 } },
    })
      .gif()
      .toBuffer();
    return new Uint8Array(single);
  }
  // This sharp build cannot join frames into an animation, so build a
  // genuinely animated GIF by duplicating the real frame blocks (GCE +
  // image data) of a sharp-generated single-frame GIF.
  const base = await sharp({
    create: { width, height, channels: 3, background: { r: 32, g: 64, b: 96 } },
  })
    .gif()
    .toBuffer();
  const baseBytes = new Uint8Array(base);
  const walk = walkGifBlocks(baseBytes);
  if (!walk) throw new Error("fixture GIF failed to parse");
  const head = Buffer.from(baseBytes.subarray(0, walk.bodyStart));
  const frameBlocks = walk.blocks
    .filter((b) => b.kind === "image" || b.kind === "gce")
    .map((b) => Buffer.from(baseBytes.subarray(b.start, b.end)));
  return new Uint8Array(
    Buffer.concat([head, ...frameBlocks, ...frameBlocks, Buffer.from([0x3b])])
  );
}

function gifBodyStart(data) {
  const packed = data[10];
  return 13 + ((packed & 0x80) !== 0 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
}

function spliceGifBlocks(base, blocks) {
  const at = gifBodyStart(base);
  const inserted = Buffer.concat(blocks);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from(base.subarray(0, at)),
      inserted,
      Buffer.from(base.subarray(at)),
    ])
  );
}

function commentBlock(text) {
  return Buffer.concat([Buffer.from([0x21, 0xfe]), subBlocks(Buffer.from(text))]);
}

function xmpBlock(packet) {
  return Buffer.concat([
    Buffer.from([0x21, 0xff, 0x0b]),
    Buffer.from("XMP DataXMP"),
    subBlocks(Buffer.from(packet)),
  ]);
}

const gifPlain = await sharpGifBase(3, 2, false);
const gifAnimated = await sharpGifBase(16, 16, true);

console.log("\nGIF prefill (no metadata blocks):");
{
  const values = readGifEditableValues(toBuffer(gifPlain));
  check("no fabricated comment", values["gif.Comment"] === undefined);
  check("no fabricated XMP title", values["xmp.title"] === undefined);
}

console.log("\nGIF prefill on animated GIF (2 frames):")
{
  const meta = await sharp(toBuffer(gifAnimated)).metadata();
  check("animated fixture has 2 frames", (meta.pages ?? 1) === 2, String(meta.pages));
}

console.log("\nGIF comment editing (single-frame and animated):");
let gifCommented;
{
  gifCommented = applyGifEdits(toBuffer(gifPlain), normalizeEditValues({ "gif.Comment": "Frame-safe comment" }));
  const comments = readGifMetadata(gifCommented)?.comments ?? [];
  check("comment written as real extension", comments.length === 1 && comments[0] === "Frame-safe comment", JSON.stringify(comments));
  check("image data byte-identical", gifImageDataIntact(gifPlain, gifCommented));
  const decoded = await sharp(toBuffer(gifCommented)).metadata();
  check("sharp still decodes the GIF", decoded.width === 3 && decoded.height === 2, `${decoded.width}x${decoded.height}`);

  const editedAnimated = applyGifEdits(toBuffer(gifAnimated), normalizeEditValues({ "gif.Comment": "anim" }));
  check("all animation frames byte-identical", gifImageDataIntact(gifAnimated, editedAnimated));
  const animMeta = await sharp(toBuffer(editedAnimated)).metadata();
  check("animated GIF still has 2 frames after edit", (animMeta.pages ?? 1) === 2, String(animMeta.pages));
  check("animated GIF comment present", (readGifMetadata(editedAnimated)?.comments ?? [])[0] === "anim");
}

console.log("\nGIF comment replacement and clearing:");
{
  const replaced = applyGifEdits(toBuffer(gifCommented), normalizeEditValues({ "gif.Comment": "Replaced" }));
  const comments = readGifMetadata(replaced)?.comments ?? [];
  check("old comment replaced (no duplicates)", comments.length === 1 && comments[0] === "Replaced", JSON.stringify(comments));
  const cleared = applyGifEdits(toBuffer(gifCommented), normalizeEditValues({ "gif.Comment": null }));
  check("comment removed on clear", (readGifMetadata(cleared)?.comments ?? []).length === 0);
}

console.log("\nGIF XMP editing:");
{
  const gifWithXmp = spliceGifBlocks(gifPlain, [xmpBlock(xmpPacket)]);
  const values = readGifEditableValues(toBuffer(gifWithXmp));
  check("existing XMP title prefilled", values["xmp.title"] === "Old GIF title", String(values["xmp.title"]));

  const edited = applyGifXmpEdits(toBuffer(gifWithXmp), normalizeEditValues({ "xmp.title": "New GIF title", "xmp.subject": "tag1, tag2", "xmp.rating": "4" }));
  const readBack = readGifEditableValues(toBuffer(edited));
  check("XMP title round-trip", readBack["xmp.title"] === "New GIF title", String(readBack["xmp.title"]));
  check("XMP subject round-trip", readBack["xmp.subject"] === "tag1, tag2", String(readBack["xmp.subject"]));
  check("XMP rating round-trip", readBack["xmp.rating"] === "4", String(readBack["xmp.rating"]));
  check("image data untouched by XMP edit", gifImageDataIntact(gifWithXmp, edited));
  // Count real "XMP DataXMP" application extensions in the output bytes.
  const sig = Buffer.from("XMP DataXMP");
  let xmpOccurrences = 0;
  for (let i = 0; i + sig.length <= edited.length; i++) {
    if (Buffer.from(edited.subarray(i, i + sig.length)).equals(sig)) xmpOccurrences++;
  }
  check("exactly one XMP extension after edit", xmpOccurrences === 1, String(xmpOccurrences));

  // XMP added to a file that has none.
  const added = applyGifXmpEdits(toBuffer(gifPlain), normalizeEditValues({ "xmp.description": "Added packet" }));
  check("XMP packet created when absent", readGifEditableValues(toBuffer(added))["xmp.description"] === "Added packet");

  // Comment + XMP both survive each other's edits.
  const both = applyGifEdits(toBuffer(edited), normalizeEditValues({ "gif.Comment": "both present" }));
  const bothValues = readGifEditableValues(toBuffer(both));
  check("XMP survives comment edit", bothValues["xmp.title"] === "New GIF title");
  check("comment survives alongside XMP", bothValues["gif.Comment"] === "both present");
}

console.log("\nGIF validation errors:");
expectEditError("unknown GIF field rejected", () => applyGifEdits(toBuffer(gifPlain), { "png.Title": "x" }));
expectEditError("empty comment rejected", () => applyGifEdits(toBuffer(gifPlain), normalizeEditValues({ "gif.Comment": "" })));
expectEditError("EXIF key on GIF rejected", () => applyGifEdits(toBuffer(gifPlain), { "ifd0.Artist": "x" }));
expectEditError("malformed GIF rejected", () => applyGifEdits(new Uint8Array([0x47, 0x49, 0x46, 0x38]), { "gif.Comment": "x" }));

// ---------------------------------------------------------------------------

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
