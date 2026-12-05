/**
 * Hidden pixel watermark (LSB steganography).
 *
 * Embeds an invisible ownership mark into the least-significant bits of
 * the image's RGB channels. The pixels visually stay identical — the
 * mark is metadata-independent, so stripping EXIF/XMP/whatever does not
 * touch it.
 *
 * HONEST ROBUSTNESS CONTRACT (also surfaced in the UI):
 * - Survives: exact re-upload, lossless re-encoding, metadata stripping,
 *   renaming.
 * - Destroyed by: resizing, re-compression (JPEG re-save, social-media
 *   processing), screenshots, heavy filters. This is a tripwire against
 *   lazy theft, not a forensic-proof system.
 *
 * Every embed is verified by re-decoding the produced PNG and reading
 * the mark back before the caller is allowed to download anything.
 */

const MAGIC = "MLWM1"; // marks files written by this tool
const MAX_MESSAGE_BYTES = 8192;

export class StegError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StegError";
  }
}

export function isStegError(error: unknown): error is StegError {
  return error instanceof StegError;
}

async function decodeToImageData(blob: Blob): Promise<ImageData> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new StegError(
      "This browser cannot decode the image pixels, so no pixel-level operation is possible."
    );
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new StegError("Canvas 2D is unavailable in this browser.");
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function imageDataToPngBlob(imageData: ImageData): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new StegError("Canvas 2D is unavailable in this browser.");
  }
  ctx.putImageData(imageData, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new StegError("The PNG encoder produced no output."));
      },
      "image/png"
    );
  });
}

/** Total number of RGB LSBs available for payload bits. */
function capacityBits(imageData: ImageData): number {
  return imageData.width * imageData.height * 3;
}

function lsbAt(imageData: ImageData, bitIndex: number): number {
  // 3 usable channels (R, G, B) per 4-byte pixel; alpha is untouched.
  return imageData.data[(bitIndex / 3 | 0) * 4 + (bitIndex % 3)] & 1;
}

function setLsbAt(imageData: ImageData, bitIndex: number, bit: number): void {
  const offset = (bitIndex / 3 | 0) * 4 + (bitIndex % 3);
  imageData.data[offset] =
    (imageData.data[offset] & 0xfe) | (bit ? 1 : 0);
}

function buildPayloadBits(message: string): number[] {
  const encoder = new TextEncoder();
  const magic = encoder.encode(MAGIC);
  const bytes = encoder.encode(message);
  const bits: number[] = [];
  const pushByte = (byte: number) => {
    for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1);
  };
  for (const byte of magic) pushByte(byte);
  const length = bytes.length;
  pushByte((length >>> 24) & 0xff);
  pushByte((length >>> 16) & 0xff);
  pushByte((length >>> 8) & 0xff);
  pushByte(length & 0xff);
  for (const byte of bytes) pushByte(byte);
  return bits;
}

export interface HiddenMark {
  message: string;
  markedPixels: boolean;
}

/**
 * Reads the LSB bit stream and looks for this tool's magic header.
 * Returns null when the image carries no recognizable mark (the vast
 * majority of images — including natural photos whose LSBs are noise —
 * will fail the magic check immediately).
 */
export async function detectHiddenMark(
  blob: Blob
): Promise<HiddenMark | null> {
  const imageData = await decodeToImageData(blob);
  const totalBits = imageData.width * imageData.height * 3;
  const magicBits = buildPayloadBits("").slice(0, MAGIC.length * 8);

  let bitIndex = 0;
  for (const expected of magicBits) {
    if (bitIndex >= totalBits || lsbAt(imageData, bitIndex) !== expected) {
      return null;
    }
    bitIndex++;
  }

  // Length prefix (uint32, big-endian).
  let length = 0;
  for (let i = 0; i < 32; i++) {
    length = (length << 1) | lsbAt(imageData, bitIndex++);
  }
  const remainingBits = totalBits - bitIndex;
  if (
    length <= 0 ||
    length > MAX_MESSAGE_BYTES ||
    length * 8 > remainingBits
  ) {
    return null;
  }

  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | lsbAt(imageData, bitIndex++);
    }
    bytes[i] = byte;
  }
  try {
    const message = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { message, markedPixels: true };
  } catch {
    return null;
  }
}

export interface EmbedResult {
  /** PNG blob carrying the hidden mark. Pixels look identical. */
  blob: Blob;
  width: number;
  height: number;
  verified: true;
}

/**
 * Embeds the mark into the pixel LSBs and, before returning, decodes the
 * produced PNG and reads the mark back. Throws StegError when the image
 * is too small, undecodable, or the written mark does not survive the
 * round-trip — in which case nothing is returned for download.
 */
export async function embedHiddenMark(
  source: Blob,
  rawMessage: string
): Promise<EmbedResult> {
  const message = rawMessage.trim();
  if (message.length === 0) {
    throw new StegError("The mark message is empty.");
  }
  const byteLength = new TextEncoder().encode(message).length;
  if (byteLength > MAX_MESSAGE_BYTES) {
    throw new StegError(
      `The mark message is too long (${byteLength} bytes; the limit is ${MAX_MESSAGE_BYTES}).`
    );
  }

  const imageData = await decodeToImageData(source);
  const bits = buildPayloadBits(message);
  if (bits.length > capacityBits(imageData)) {
    throw new StegError(
      `The image is too small for this mark (${bits.length} bits needed, ${capacityBits(imageData)} available). Use a larger image or a shorter message.`
    );
  }

  for (let i = 0; i < bits.length; i++) {
    setLsbAt(imageData, i, bits[i]);
  }

  const blob = await imageDataToPngBlob(imageData);

  // Round-trip verification: decode the produced PNG independently and
  // read the mark back. Only a verified result is returned.
  const check = await detectHiddenMark(blob);
  if (!check || check.message !== message) {
    throw new StegError(
      "The written mark did not survive the round-trip check. Nothing was produced — no fake success."
    );
  }

  return { blob, width: imageData.width, height: imageData.height, verified: true };
}
