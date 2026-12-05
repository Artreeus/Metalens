/**
 * Perceptual hash (pHash).
 *
 * A 64-bit fingerprint of what the image *looks like* — not its bytes.
 * Unlike SHA-256 (which changes if even one pixel shifts), perceptual
 * hashes of visually identical images match even after resizing,
 * re-compression, or format conversion. This is the practical way to
 * confirm a suspicious photo found elsewhere is really your photo.
 *
 * Algorithm (standard DCT pHash):
 * 1. Decode pixels, scale to 32x32 grayscale.
 * 2. 2D DCT-II.
 * 3. Take the low-frequency 8x8 block, threshold against its median.
 *
 * Similarity: hamming distance 0 = visually identical; <= 8 usually the
 * same picture after re-encoding; >= 20 = different images.
 */

const SIZE = 32;
const LOW_FREQ = 8;

/** Computes a 64-bit perceptual hash, hex-encoded (16 characters). */
export async function computePerceptualHash(blob: Blob): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null; // Undecodable in this browser — honest null, no fabrication.
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, SIZE, SIZE);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

    // Grayscale (Rec. 601 luma).
    const gray = new Float64Array(SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i++) {
      gray[i] =
        0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    }

    // Separable 2D DCT-II via precomputed cosine table.
    const cosT = new Float64Array(SIZE * SIZE);
    for (let u = 0; u < SIZE; u++) {
      for (let x = 0; x < SIZE; x++) {
        cosT[u * SIZE + x] = Math.cos(
          ((2 * x + 1) * u * Math.PI) / (2 * SIZE)
        );
      }
    }
    const rows = new Float64Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
      for (let u = 0; u < SIZE; u++) {
        let sum = 0;
        for (let x = 0; x < SIZE; x++) sum += gray[y * SIZE + x] * cosT[u * SIZE + x];
        rows[y * SIZE + u] = sum;
      }
    }
    const dct = new Float64Array(SIZE * SIZE);
    for (let u = 0; u < SIZE; u++) {
      for (let v = 0; v < SIZE; v++) {
        let sum = 0;
        for (let y = 0; y < SIZE; y++) sum += rows[y * SIZE + v] * cosT[u * SIZE + y];
        dct[u * SIZE + v] = sum;
      }
    }

    // Low-frequency 8x8 block (row-major, includes DC) → median threshold.
    const block: number[] = [];
    for (let u = 0; u < LOW_FREQ; u++) {
      for (let v = 0; v < LOW_FREQ; v++) {
        block.push(dct[u * SIZE + v]);
      }
    }
    const sorted = [...block].sort((a, b) => a - b);
    const median = sorted[sorted.length / 2];

    let hash = "";
    for (let i = 0; i < block.length; i += 4) {
      const nibble =
        (block[i] > median ? 8 : 0) |
        (block[i + 1] > median ? 4 : 0) |
        (block[i + 2] > median ? 2 : 0) |
        (block[i + 3] > median ? 1 : 0);
      hash += nibble.toString(16);
    }
    return hash;
  } finally {
    bitmap.close();
  }
}

/** Hamming distance between two hex-encoded hashes. -1 if malformed. */
export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return -1;
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    distance += (x & 1) + ((x >> 1) & 1) + ((x >> 2) & 1) + ((x >> 3) & 1);
  }
  return distance;
}

/** Human-readable verdict for a hamming distance. */
export function similarityVerdict(distance: number): string {
  if (distance < 0) return "Not comparable";
  if (distance === 0) return "Visually identical";
  if (distance <= 8) return "Almost certainly the same image";
  if (distance <= 16) return "Possibly related — inspect manually";
  return "Different images";
}
