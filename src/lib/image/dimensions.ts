/**
 * Image dimension probing.
 *
 * Uses createImageBitmap where available and falls back to an
 * HTMLImageElement. Failure to decode (e.g. HEIC in Chromium) is not an
 * import error: the file can still be inspected, only the pixel preview is
 * unavailable.
 */

export interface ImageDimensions {
  width: number;
  height: number;
}

function probeWithImageElement(
  objectUrl: string
): Promise<ImageDimensions> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };
    img.onerror = () => {
      reject(new Error("Pixel decoding is not supported in this browser."));
    };
    img.src = objectUrl;
  });
}

export async function probeImageDimensions(
  blob: Blob
): Promise<ImageDimensions | null> {
  // createImageBitmap is not available in all Secure-Context-less
  // environments; guard before use.
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return dims;
    } catch {
      // Fall through to the HTMLImageElement path.
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    return await probeWithImageElement(objectUrl);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
