/**
 * Rasterizes public/logo.svg into every icon asset the SEO/PWA layer
 * needs and writes a PNG-based favicon.ico (valid ICO container with an
 * embedded PNG, supported by all modern browsers).
 *
 * Run once with: bun scripts/generate-icons.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";

const svg = readFileSync("public/logo.svg");

const targets = [
  { file: "src/app/icon.png", size: 64 },
  { file: "src/app/apple-icon.png", size: 180 },
  { file: "public/icons/icon-192.png", size: 192 },
  { file: "public/icons/icon-512.png", size: 512 },
];

mkdirSync("public/icons", { recursive: true });

for (const { file, size } of targets) {
  const png = await sharp(svg, { density: 300 })
    .resize(size, size)
    .png()
    .toBuffer();
  writeFileSync(file, png);
  console.log(`wrote ${file} (${size}x${size})`);
}

// favicon.ico: single 32x32 PNG inside an ICO container.
const png32 = await sharp(svg, { density: 300 })
  .resize(32, 32)
  .png()
  .toBuffer();

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // count

const entry = Buffer.alloc(16);
entry.writeUInt8(32, 0); // width (32)
entry.writeUInt8(32, 1); // height
entry.writeUInt8(0, 2); // palette
entry.writeUInt8(0, 3); // reserved
entry.writeUInt16LE(1, 4); // color planes
entry.writeUInt16LE(32, 6); // bits per pixel
entry.writeUInt32LE(png32.length, 8); // data size
entry.writeUInt32LE(22, 12); // data offset (6 + 16)

writeFileSync("src/app/favicon.ico", Buffer.concat([header, entry, png32]));
console.log("wrote src/app/favicon.ico (32x32)");
