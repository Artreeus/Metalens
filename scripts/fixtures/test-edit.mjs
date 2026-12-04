/**
 * Round-trip verification for JPEG EXIF/GPS editing.
 *
 * Uses the app's own editor modules. Every edit is confirmed by an
 * independent re-parse (piexif on the written bytes) and by ExifReader
 * (the same reader the inspector uses). Also proves that editing leaves
 * XMP, C2PA/JUMBF, and scan data untouched.
 * Run: bun run scripts/fixtures/test-edit.mjs
 */

import { readFileSync } from "node:fs";
import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import ExifReader from "exifreader";
import piexifModule from "piexifjs";
import { walkJpegSegments } from "@/lib/image/containers";
import { scanForAiSignals } from "@/lib/metadata/ai-detect";
import {
  applyJpegEdits,
  normalizeEditValues,
  readEditableValues,
  EditError,
} from "@/lib/edit/jpeg-editor";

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

function scanBytes(bytes) {
  const walk = walkJpegSegments(new Uint8Array(bytes));
  if (!walk || walk.sosStart === null) return null;
  return new Uint8Array(bytes).subarray(walk.sosStart);
}

function dmsToDecimal(value, ref, negativeRef) {
  const [d, m, s] = value;
  const dec = d[1] ? d[0] / d[1] : 0;
  const min = m[1] ? m[0] / m[1] : 0;
  const sec = s[1] ? s[0] / s[1] : 0;
  const sign = ref === negativeRef ? -1 : 1;
  return sign * (dec + min / 60 + sec / 3600);
}

const orig = new Uint8Array(readFileSync("/tmp/metalens-test/ai-photo.jpg"));
const origBuf = toBuffer(orig);

console.log("\nPrefill (current values read from the file):");
{
  const values = readEditableValues(origBuf);
  check("orientation 6 read back", values["ifd0.Orientation"] === "6", JSON.stringify(values["ifd0.Orientation"]));
  check("make absent when not in file", values["ifd0.Make"] === undefined, String(values["ifd0.Make"]));
  check("artist empty when absent", values["ifd0.Artist"] === undefined || values["ifd0.Artist"] === "", String(values["ifd0.Artist"]));
  console.log("  sample values:", JSON.stringify(values, null, 0).slice(0, 220));
}

console.log("\nApplying edits (text, date, rational, int, GPS):");
{
  const rawEdits = {
    "ifd0.Artist": "Test Author",
    "ifd0.Copyright": "© 2025 Test",
    "exif.DateTimeOriginal": "2023-01-02 03:04:05", // dash format must normalize
    "exif.ExposureTime": "1/250",
    "exif.FNumber": "2.8",
    "exif.ISOSpeedRatings": "400",
    "exif.FocalLength": "50",
    "ifd0.Orientation": "1",
    "gps.lat": "51.5074",
    "gps.lon": "-0.1278",
    "gps.alt": "11",
  };
  const edits = normalizeEditValues(rawEdits);
  check("dash date normalized to EXIF colons", edits["exif.DateTimeOriginal"] === "2023:01:02 03:04:05", edits["exif.DateTimeOriginal"]);
  check("text kept", edits["ifd0.Artist"] === "Test Author");

  const edited = applyJpegEdits(origBuf, edits);
  const dict = piexif.load(`data:image/jpeg;base64,${Buffer.from(edited).toString("base64")}`);

  check("Artist written", dict["0th"][piexif.ImageIFD.Artist] === "Test Author", String(dict["0th"][piexif.ImageIFD.Artist]));
  check("Copyright written", dict["0th"][piexif.ImageIFD.Copyright] === "© 2025 Test", String(dict["0th"][piexif.ImageIFD.Copyright]));
  check("DateTimeOriginal written", dict["Exif"][piexif.ExifIFD.DateTimeOriginal] === "2023:01:02 03:04:05", String(dict["Exif"][piexif.ExifIFD.DateTimeOriginal]));
  check("ExposureTime written as 1/250", JSON.stringify(dict["Exif"][piexif.ExifIFD.ExposureTime]) === "[1,250]", JSON.stringify(dict["Exif"][piexif.ExifIFD.ExposureTime]));
  check("FNumber written as 14/5 (2.8)", Math.abs(dict["Exif"][piexif.ExifIFD.FNumber][0] / dict["Exif"][piexif.ExifIFD.FNumber][1] - 2.8) < 1e-9, JSON.stringify(dict["Exif"][piexif.ExifIFD.FNumber]));
  check("ISO written", dict["Exif"][piexif.ExifIFD.ISOSpeedRatings] === 400, String(dict["Exif"][piexif.ExifIFD.ISOSpeedRatings]));
  check("FocalLength written", Math.abs(dict["Exif"][piexif.ExifIFD.FocalLength][0] / dict["Exif"][piexif.ExifIFD.FocalLength][1] - 50) < 1e-9, JSON.stringify(dict["Exif"][piexif.ExifIFD.FocalLength]));
  check("Orientation rewritten to 1", dict["0th"][piexif.ImageIFD.Orientation] === 1, String(dict["0th"][piexif.ImageIFD.Orientation]));

  const lat = dmsToDecimal(dict["GPS"][piexif.GPSIFD.GPSLatitude], dict["GPS"][piexif.GPSIFD.GPSLatitudeRef], "S");
  const lon = dmsToDecimal(dict["GPS"][piexif.GPSIFD.GPSLongitude], dict["GPS"][piexif.GPSIFD.GPSLongitudeRef], "W");
  check("GPS latitude round-trips to 51.5074", Math.abs(lat - 51.5074) < 1e-6, String(lat));
  check("GPS longitude round-trips to -0.1278 (west)", Math.abs(lon - -0.1278) < 1e-6, String(lon));
  check("GPS altitude written", Math.abs(dict["GPS"][piexif.GPSIFD.GPSAltitude][0] / dict["GPS"][piexif.GPSIFD.GPSAltitude][1] - 11) < 1e-9, JSON.stringify(dict["GPS"][piexif.GPSIFD.GPSAltitude]));
  check("GPS altitude ref above sea level", dict["GPS"][piexif.GPSIFD.GPSAltitudeRef] === 0, String(dict["GPS"][piexif.GPSIFD.GPSAltitudeRef]));

  console.log("\nIndependent verification with ExifReader:");
  const raw = loadExpanded(toBuffer(edited));
  check("ExifReader sees new DateTimeOriginal", String(raw.exif.DateTimeOriginal.description) === "2023:01:02 03:04:05", String(raw.exif.DateTimeOriginal?.description));
  check("ExifReader sees new Artist", String(raw.exif?.Artist?.description ?? raw.ifd0?.Artist?.value) === "Test Author", JSON.stringify(raw.exif?.Artist ?? raw.ifd0?.Artist));
  check("ExifReader sees new GPS latitude", raw.gps && Math.abs(raw.gps.Latitude - 51.5074) < 1e-6, JSON.stringify(raw.gps?.Latitude));
  check("ExifReader sees west longitude", raw.gps && Math.abs(raw.gps.Longitude - -0.1278) < 1e-6, JSON.stringify(raw.gps?.Longitude));

  console.log("\nPreservation (edit must touch EXIF only):");
  check("XMP preserved", raw.xmp && Object.keys(raw.xmp).length > 0);
  const aiScan = scanForAiSignals(toBuffer(edited), "jpeg");
  check("C2PA APP11 preserved", aiScan.signals.some((s) => s.kind === "c2pa"), JSON.stringify(aiScan.signals.map((s) => s.kind)));
  const a = scanBytes(orig);
  const b = scanBytes(edited);
  check("scan data byte-identical", a !== null && b !== null && a.length === b.length && a.every((v, i) => v === b[i]));

  console.log("\nField deletion (clear):");
  const cleared = applyJpegEdits(toBuffer(edited), { "ifd0.Artist": null, "gps.lat": null });
  const dict2 = piexif.load(`data:image/jpeg;base64,${Buffer.from(cleared).toString("base64")}`);
  check("Artist removed", dict2["0th"][piexif.ImageIFD.Artist] === undefined);
  check("GPSLatitudeRef removed with coordinates", dict2["GPS"][piexif.GPSIFD.GPSLatitudeRef] === undefined, JSON.stringify(dict2["GPS"][piexif.GPSIFD.GPSLatitudeRef]));
  check("GPSLongitude untouched by latitude clear", dict2["GPS"][piexif.GPSIFD.GPSLongitude] !== undefined);

  console.log("\nValidation errors:");
  try {
    normalizeEditValues({ "exif.DateTimeOriginal": "not a date" });
    check("invalid date rejected", false);
  } catch (e) {
    check("invalid date rejected", e instanceof EditError);
  }
  try {
    normalizeEditValues({ "ifd0.Orientation": "9" });
    check("orientation 9 rejected", false);
  } catch (e) {
    check("orientation 9 rejected", e instanceof EditError);
  }
  try {
    normalizeEditValues({ "totally.fake.field": "nope" });
    check("non-editable field rejected", false);
  } catch (e) {
    check("non-editable field rejected", e instanceof EditError);
  }
  try {
    normalizeEditValues({ "xmp.rating": "9" });
    check("rating 9 rejected", false);
  } catch (e) {
    check("rating 9 rejected", e instanceof EditError);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
