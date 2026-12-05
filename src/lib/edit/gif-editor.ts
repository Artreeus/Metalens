/**
 * GIF metadata editor.
 *
 * Writes real GIF metadata blocks: comment extensions (0x21 0xFE) and the
 * Adobe XMP Application Extension (0x21 0xFF, "XMP DataXMP"). Image data
 * — image descriptors, LZW-encoded color data, graphic control
 * extensions, color tables — is copied byte-for-byte; animated GIFs keep
 * every frame untouched. The original File is never modified.
 *
 * Verification contract: the edited bytes are re-walked and every edit is
 * confirmed present (re-parsed comments / XMP packet) and the image-data
 * byte ranges are compared against the original before anything is
 * offered for download. See verify-edit.ts.
 */

import {
  EditError,
  toUint8Array,
  type FieldEdits,
} from "./jpeg-editor";
import {
  findEditableField,
} from "./editable-fields";
import { editXmpPacket, readXmpValues } from "./xmp-editor";

// ---------------------------------------------------------------------------
// Block walker
// ---------------------------------------------------------------------------

export type GifBlockKind =
  | "image"
  | "gce"
  | "comment"
  | "plaintext"
  | "application";

export interface GifBlock {
  kind: GifBlockKind;
  start: number;
  end: number;
  /** Application identifier for 0xFF blocks ("XMP DataXMP" etc.). */
  applicationId?: string;
  /** Concatenated sub-block data for comment / application blocks. */
  data?: Uint8Array;
}

export interface GifWalk {
  version: string;
  /** Offset just after the logical screen descriptor (+ global color table). */
  bodyStart: number;
  blocks: GifBlock[];
}

/** Reads a sub-block chain (sequences of len-byte chunks terminated by 0x00). */
function readSubBlockChain(
  data: Uint8Array,
  start: number
): { data: Uint8Array; end: number } | null {
  const parts: Uint8Array[] = [];
  let i = start;
  for (;;) {
    if (i >= data.length) return null;
    const len = data[i];
    if (len === 0) return { data: concat(parts), end: i + 1 };
    if (i + 1 + len > data.length) return null;
    parts.push(data.subarray(i + 1, i + 1 + len));
    i += 1 + len;
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function colorTableSize(packed: number): number {
  return (packed & 0x80) !== 0 ? 3 * 2 ** ((packed & 0x07) + 1) : 0;
}

/**
 * Walks GIF blocks. Returns null for malformed structure instead of
 * guessing, so editing never runs on a file that does not parse cleanly.
 */
export function walkGifBlocks(data: Uint8Array): GifWalk | null {
  if (data.length < 14) return null;
  const signature = String.fromCharCode(...data.subarray(0, 6));
  if (signature !== "GIF87a" && signature !== "GIF89a") return null;

  const packed = data[10];
  const bodyStart = 13 + colorTableSize(packed);
  if (bodyStart > data.length) return null;

  const blocks: GifBlock[] = [];
  let i = bodyStart;

  for (;;) {
    if (i >= data.length) return null;
    const introducer = data[i];

    if (introducer === 0x3b) {
      // Trailer — must be the last byte.
      if (i + 1 !== data.length) return null;
      return { version: signature, bodyStart, blocks };
    }

    if (introducer === 0x2c) {
      // Image descriptor: 9 bytes, optional local color table, LZW data.
      if (i + 10 > data.length) return null;
      let j = i + 10;
      j += colorTableSize(data[i + 9]);
      if (j + 1 > data.length) return null;
      j += 1; // LZW minimum code size
      const chain = readSubBlockChain(data, j);
      if (!chain) return null;
      blocks.push({ kind: "image", start: i, end: chain.end });
      i = chain.end;
      continue;
    }

    if (introducer === 0x21) {
      // Extension: label, then sub-block chain.
      if (i + 2 > data.length) return null;
      const label = data[i + 1];
      const chain = readSubBlockChain(data, i + 2);
      if (!chain) return null;

      if (label === 0xf9) {
        blocks.push({ kind: "gce", start: i, end: chain.end });
      } else if (label === 0xfe) {
        blocks.push({
          kind: "comment",
          start: i,
          end: chain.end,
          data: chain.data,
        });
      } else if (label === 0x01) {
        // Plain-text extension: 12-byte header sub-block, then text data.
        blocks.push({ kind: "plaintext", start: i, end: chain.end });
      } else if (label === 0xff) {
        // Application extension: first sub-block is the 11-byte id.
        const first = data[i + 2]; // length byte of the first sub-block
        const id =
          chain.data.length >= first
            ? String.fromCharCode(...chain.data.subarray(0, first))
            : "";
        blocks.push({
          kind: "application",
          start: i,
          end: chain.end,
          applicationId: id,
          data: chain.data.length > first ? chain.data.subarray(first) : new Uint8Array(0),
        });
      } else {
        // Unknown extension label: preserved but not interpreted.
        blocks.push({ kind: "application", start: i, end: chain.end });
      }
      i = chain.end;
      continue;
    }

    return null; // Unknown block introducer: refuse rather than guess.
  }
}

const XMP_APPLICATION_ID = "XMP DataXMP";

// ---------------------------------------------------------------------------
// Reading (prefill + inspection)
// ---------------------------------------------------------------------------

export interface GifMetadata {
  comments: string[];
  xmpPacket: string | null;
  applicationIds: string[];
}

const UTF8 = new TextDecoder("utf-8");

/** Parses GIF metadata blocks: comments, XMP packet, application ids. */
export function readGifMetadata(data: Uint8Array): GifMetadata | null {
  const walk = walkGifBlocks(data);
  if (!walk) return null;
  const comments: string[] = [];
  let xmpPacket: string | null = null;
  const applicationIds: string[] = [];
  for (const block of walk.blocks) {
    if (block.kind === "comment" && block.data) {
      comments.push(UTF8.decode(block.data));
    } else if (
      block.kind === "application" &&
      block.applicationId === XMP_APPLICATION_ID &&
      block.data
    ) {
      xmpPacket = UTF8.decode(block.data);
    } else if (block.kind === "application" && block.applicationId) {
      applicationIds.push(block.applicationId);
    }
  }
  return { comments, xmpPacket, applicationIds };
}

/**
 * Reads the current editable values from a GIF as display strings
 * (prefill). Missing fields are absent from the result (no fabrication).
 */
export function readGifEditableValues(
  buffer: ArrayBuffer | Uint8Array
): Record<string, string> {
  const data = toUint8Array(buffer);
  const metadata = readGifMetadata(data);
  if (!metadata) {
    throw new EditError("This file is not a structurally valid GIF.");
  }
  const out: Record<string, string> = {};
  if (metadata.comments.length > 0) {
    out["gif.Comment"] = metadata.comments.join("\n");
  }
  if (metadata.xmpPacket !== null) {
    for (const [key, value] of Object.entries(readXmpValues(metadata.xmpPacket))) {
      out[key] = value;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Block building
// ---------------------------------------------------------------------------

function subBlocks(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let i = 0; i < data.length; i += 255) {
    const len = Math.min(255, data.length - i);
    parts.push(new Uint8Array([len]), data.subarray(i, i + len));
  }
  parts.push(new Uint8Array([0])); // terminator
  return concat(parts);
}

function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function buildCommentExtension(text: string): Uint8Array {
  return concat([
    new Uint8Array([0x21, 0xfe]),
    subBlocks(utf8Bytes(text)),
  ]);
}

function buildXmpApplicationExtension(packet: string): Uint8Array {
  return concat([
    new Uint8Array([0x21, 0xff, 0x0b]),
    utf8Bytes(XMP_APPLICATION_ID),
    subBlocks(utf8Bytes(packet)),
  ]);
}

// ---------------------------------------------------------------------------
// Applying edits
// ---------------------------------------------------------------------------

/**
 * Applies comment edits to a GIF and returns the rewritten bytes. All
 * existing comment extensions are replaced by the edited comment (or
 * removed when the edit is a clear); every other block — including all
 * animation frames — is copied byte-for-byte.
 */
export function applyGifEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.gifComment === undefined) {
      throw new EditError(`"${key}" is not an editable field for GIF.`);
    }
    if (value !== null && value.replace(/\0/g, "") === "") {
      throw new EditError(`"${def.label}" cannot be an empty comment.`);
    }
  }

  const data = toUint8Array(buffer);
  const walk = walkGifBlocks(data);
  if (!walk) {
    throw new EditError("This file is not a structurally valid GIF.");
  }

  const insertions: Uint8Array[] = [];
  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key)!;
    if (def.gifComment !== undefined && value !== null) {
      insertions.push(buildCommentExtension(value.replace(/\0/g, "")));
    }
  }

  // Copy everything except existing comment extensions; insert at body start.
  const parts: Uint8Array[] = [data.subarray(0, walk.bodyStart)];
  parts.push(...insertions);
  for (const block of walk.blocks) {
    if (block.kind === "comment") continue;
    parts.push(data.subarray(block.start, block.end));
  }
  // The walker excludes the trailer; it must end every GIF.
  parts.push(data.subarray(data.length - 1));
  return concat(parts);
}

/**
 * Applies XMP edits to a GIF and returns the rewritten bytes. The XMP
 * Application Extension is replaced (or created right after the logical
 * screen descriptor); every other block — including all frames — is
 * copied byte-for-byte.
 */
export function applyGifXmpEdits(
  buffer: ArrayBuffer | Uint8Array,
  edits: FieldEdits
): Uint8Array {
  for (const key of Object.keys(edits)) {
    const def = findEditableField(key);
    if (!def || def.xmpProp === undefined || !def.formats.includes("gif")) {
      throw new EditError(`"${key}" is not an XMP-editable field for GIF.`);
    }
  }

  const data = toUint8Array(buffer);
  const walk = walkGifBlocks(data);
  if (!walk) {
    throw new EditError("This file is not a structurally valid GIF.");
  }

  const metadata = readGifMetadata(data);
  const newPacket = editXmpPacket(metadata?.xmpPacket ?? null, edits);
  const xmpBlock = buildXmpApplicationExtension(newPacket);

  const parts: Uint8Array[] = [data.subarray(0, walk.bodyStart)];
  parts.push(xmpBlock);
  for (const block of walk.blocks) {
    if (
      block.kind === "application" &&
      block.applicationId === XMP_APPLICATION_ID
    ) {
      continue; // replaced by the edited packet
    }
    parts.push(data.subarray(block.start, block.end));
  }
  // The walker excludes the trailer; it must end every GIF.
  parts.push(data.subarray(data.length - 1));
  return concat(parts);
}

// ---------------------------------------------------------------------------
// Pixel-data integrity (verification helpers)
// ---------------------------------------------------------------------------

/** Byte ranges of a GIF's image data + graphic control blocks (must not change). */
export function gifImageDataRanges(data: Uint8Array): [number, number][] {
  const walk = walkGifBlocks(data);
  if (!walk) return [];
  const ranges: [number, number][] = [];
  for (const block of walk.blocks) {
    if (block.kind === "image" || block.kind === "gce") {
      ranges.push([block.start, block.end]);
    }
  }
  return ranges;
}

/** Byte-for-byte comparison of image-data ranges between two files. */
export function gifImageDataIntact(
  original: Uint8Array,
  edited: Uint8Array
): boolean {
  const a = gifImageDataRanges(original);
  const b = gifImageDataRanges(edited);
  if (a.length !== b.length) return false;
  return a.every(([s, e], i) => {
    const [s2, e2] = b[i];
    if (e - s !== e2 - s2) return false;
    for (let j = 0; j < e - s; j++) {
      if (original[s + j] !== edited[s2 + j]) return false;
    }
    return true;
  });
}

/** Re-reads comments from GIF bytes (verification helper). */
export function readGifComments(data: Uint8Array): string[] {
  const metadata = readGifMetadata(data);
  return metadata?.comments ?? [];
}
