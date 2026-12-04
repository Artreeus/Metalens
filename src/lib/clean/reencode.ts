/**
 * Re-encode as a brand-new PNG ("screenshot-style" copy, done properly).
 *
 * The idea: instead of surgically editing metadata containers, rebuild the
 * file from its pixels alone — exactly what a screenshot produces, except
 * pixel-exact (PNG is lossless, so there is no quality loss in the pixels).
 *
 * What this guarantees:
 * - The output is a freshly constructed PNG: no EXIF, no XMP, no IPTC, no
 *   C2PA/JUMBF, no text chunks can exist in it by construction.
 * - Pixel values are identical to the decoded source image (no generation
 *   loss, unlike a JPEG re-save).
 * - EXIF orientation is baked in by the browser decoder, so the new file
 *   displays the same way everywhere.
 *
 * What this cannot do (disclosed honestly in the UI):
 * - It does NOT remove pixel-level invisible watermarks (e.g. SynthID).
 *   Those are part of the pixels themselves and survive any re-encode.
 * - The ICC color profile is not carried over (the browser decodes to the
 *   display color space), so wide-gamut images may shift slightly.
 * - PNG is larger than a JPEG photo; that is the price of losslessness.
 */

export class ReencodeError extends Error {
  /** Brand used for reliable detection across module/chunk boundaries. */
  readonly brand = "ReencodeError";
}

/** Detects ReencodeError reliably even if instanceof fails across chunks. */
export function isReencodeError(error: unknown): error is ReencodeError {
  return (
    error instanceof ReencodeError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { brand?: unknown }).brand === "ReencodeError")
  );
}

export interface ReencodeResult {
  blob: Blob;
  mimeType: "image/png";
  /** Pixel dimensions of the produced PNG (orientation applied). */
  width: number;
  height: number;
}

/** Canvas max dimension on mainstream browsers; refuse beyond it. */
const MAX_CANVAS_DIMENSION = 16384;

function loadImage(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new ReencodeError(
          "This image could not be decoded in your browser, so it cannot be re-encoded."
        )
      );
    img.src = objectUrl;
  });
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.type === "image/png") {
          resolve(blob);
        } else {
          reject(
            new ReencodeError(
              "The browser failed to produce the PNG file."
            )
          );
        }
      },
      "image/png"
    );
  });
}

export function isReencodable(image: {
  status: string;
  previewAvailable: boolean;
}): boolean {
  return image.status === "ready" && image.previewAvailable;
}

/**
 * Rebuilds a source image as a brand-new PNG containing pixels only.
 * The source Blob is read, never modified.
 */
export async function reencodeToPng(source: Blob): Promise<ReencodeResult> {
  if (typeof document === "undefined") {
    throw new ReencodeError("Re-encoding requires a browser environment.");
  }

  const objectUrl = URL.createObjectURL(source);
  try {
    const img = await loadImage(objectUrl);
    const width = img.naturalWidth;
    const height = img.naturalHeight;

    if (width === 0 || height === 0) {
      throw new ReencodeError("The decoded image has no pixels.");
    }
    if (width > MAX_CANVAS_DIMENSION || height > MAX_CANVAS_DIMENSION) {
      throw new ReencodeError(
        `This image is larger than ${MAX_CANVAS_DIMENSION}px on a side, which the browser canvas cannot hold.`
      );
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ReencodeError("The browser canvas could not be created.");
    }

    // drawImage from a decoded <img> bakes EXIF orientation on all modern
    // browsers, so the new PNG displays identically everywhere.
    ctx.drawImage(img, 0, 0);

    const blob = await canvasToPng(canvas);
    return { blob, mimeType: "image/png", width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
