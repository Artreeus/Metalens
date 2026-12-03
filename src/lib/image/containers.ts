/**
 * Binary container walkers for JPEG segments, PNG chunks, and RIFF chunks.
 *
 * These are the primitives shared by AI-signal detection and the metadata
 * cleaner. All walkers are pure, allocation-light, and return null when the
 * container structure is malformed instead of throwing.
 */

export interface JpegSegment {
  /** Marker byte without the 0xFF prefix, e.g. 0xE1 for APP1. */
  marker: number;
  /** Offset of the 0xFF marker byte. */
  start: number;
  /** Offset just past the segment payload (or past its length bytes). */
  end: number;
}

export interface JpegWalkResult {
  segments: JpegSegment[];
  /** Offset of the SOS header start; scan data runs from here to EOF. */
  sosStart: number | null;
  hasEoi: boolean;
}

const STANDALONE_JPEG_MARKERS = new Set([
  0x01, // TEM
  0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, // RST0-7
]);

/**
 * Walks JPEG segments up to (and including) SOS. Entropy-coded scan data is
 * not segmented, so the caller copies everything from sosStart verbatim.
 */
export function walkJpegSegments(data: Uint8Array): JpegWalkResult | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;

  const segments: JpegSegment[] = [];
  let i = 2;

  while (i + 1 < data.length) {
    // Skip fill bytes between markers.
    if (data[i] !== 0xff) return null;
    while (i < data.length && data[i] === 0xff) i++;
    if (i >= data.length) return null;
    const marker = data[i];
    const markerStart = i - 1;
    i += 1;

    if (marker === 0xd9) {
      // EOI
      segments.push({ marker, start: markerStart, end: i });
      return { segments, sosStart: null, hasEoi: true };
    }
    if (STANDALONE_JPEG_MARKERS.has(marker)) {
      segments.push({ marker, start: markerStart, end: i });
      continue;
    }
    if (i + 1 >= data.length) return null;
    const length = (data[i] << 8) | data[i + 1];
    if (length < 2) return null;
    const segmentEnd = i + length;
    if (segmentEnd > data.length) return null;

    if (marker === 0xda) {
      // Start of Scan: header ends here, entropy data follows to EOI.
      segments.push({ marker, start: markerStart, end: segmentEnd });
      const hasEoi =
        data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9;
      return { segments, sosStart: markerStart, hasEoi };
    }

    segments.push({ marker, start: markerStart, end: segmentEnd });
    i = segmentEnd;
  }
  return null;
}

export function jpegSegmentName(marker: number): string {
  switch (marker) {
    case 0xc0: case 0xc1: case 0xc2: case 0xc3:
    case 0xc5: case 0xc6: case 0xc7:
    case 0xc9: case 0xca: case 0xcb:
    case 0xcd: case 0xce: case 0xcf:
      return "SOF (frame header)";
    case 0xc4: return "DHT (Huffman tables)";
    case 0xdb: return "DQT (quantization tables)";
    case 0xdd: return "DRI (restart interval)";
    case 0xda: return "SOS (scan data)";
    case 0xe0: return "APP0 (JFIF)";
    case 0xe1: return "APP1 (EXIF / XMP)";
    case 0xe2: return "APP2 (ICC profile)";
    case 0xec: return "APP12 (PictureInfo)";
    case 0xeb: return "APP11 (C2PA / JUMBF)";
    case 0xed: return "APP13 (Photoshop / IPTC)";
    case 0xee: return "APP14 (Adobe)";
    case 0xfe: return "COM (comment)";
    default:
      if (marker >= 0xe0 && marker <= 0xef) {
        return `APP${marker - 0xe0}`;
      }
      return `marker 0x${marker.toString(16).toUpperCase()}`;
  }
}

export interface PngChunk {
  type: string;
  start: number;
  end: number;
}

/** Walks PNG chunks; start is the chunk length field, end is past its CRC. */
export function walkPngChunks(data: Uint8Array): PngChunk[] | null {
  const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 8) return null;
  for (let i = 0; i < 8; i++) {
    if (data[i] !== SIGNATURE[i]) return null;
  }

  const chunks: PngChunk[] = [];
  let i = 8;
  while (i + 12 <= data.length) {
    const view = new DataView(data.buffer, data.byteOffset + i, 8);
    const length = view.getUint32(0, false);
    const type = String.fromCharCode(data[i + 4], data[i + 5], data[i + 6], data[i + 7]);
    const end = i + 12 + length; // length + type + data + CRC
    if (end > data.length || length > 0x7fffffff) return null;
    chunks.push({ type, start: i, end });
    if (type === "IEND") return chunks;
    i = end;
  }
  return null;
}

export interface RiffChunk {
  fourcc: string;
  start: number;
  end: number;
  /** Total chunk span including the pad byte for odd-sized payloads. */
  paddedEnd: number;
}

/** Walks RIFF (WebP) chunks. data starts at the "RIFF" signature. */
export function walkRiffChunks(data: Uint8Array): RiffChunk[] | null {
  if (data.length < 12) return null;
  const riff = String.fromCharCode(data[0], data[1], data[2], data[3]);
  if (riff !== "RIFF") return null;

  const chunks: RiffChunk[] = [];
  let i = 12; // skip RIFF header + form type
  while (i + 8 <= data.length) {
    const fourcc = String.fromCharCode(data[i], data[i + 1], data[i + 2], data[i + 3]);
    // RIFF chunk sizes are little-endian.
    const size =
      data[i + 4] |
      (data[i + 5] << 8) |
      (data[i + 6] << 16) |
      (data[i + 7] << 24);
    if (size < 0 || i + 8 + size > data.length) return null;
    const end = i + 8 + size;
    const paddedEnd = size % 2 === 1 ? end + 1 : end;
    chunks.push({ fourcc, start: i, end, paddedEnd });
    i = paddedEnd;
  }
  return chunks;
}
