# Metalens

**See. Edit. Protect.** — A privacy-first, browser-only photo metadata inspector, editor, and cleaner built with Next.js, React, and TypeScript.

MetaLens reads, edits, and strips image metadata entirely on your device using the browser File API, Web Workers, and Canvas/binary container parsers. No image bytes, file names, or metadata ever leave the browser.

## Core Capabilities

- **Inspect**: Reads EXIF, GPS, IPTC, XMP, ICC, and container metadata off the main thread via an `ExifReader` Web Worker (`@xmldom/xmldom` XML parsing with main-thread fallback), with search, per-field copy, and lossless JSON / RFC 4180 CSV export.
- **Edit with Round-Trip Verification**: Edits metadata in place without modifying pixel data, then re-parses and verifies every edited field and pixel span before offering a download:
  - **JPEG**: EXIF IFD0/Exif, GPS, and XMP packet (`title`, `description`, `creator`, `subject`, `rating`)
  - **PNG**: `tEXt`/`iTXt` chunks, `eXIf` chunk (EXIF + GPS), and XMP `iTXt` packet
  - **WebP**: RIFF `EXIF` chunk (with automatic `VP8X` flag synthesis) and `XMP ` chunk
  - **TIFF**: IFD0 / Exif / GPS IFD rebuild with byte-identical strip/tile pixel verification
  - **GIF**: Comment extension (`0x21 0xFE`) and XMP Application Extension (`XMP DataXMP`), preserving animation frames byte-for-byte
- **Protect & Clean**:
  - **AI Signal Scanner**: Scans raw containers for C2PA / JUMBF manifests, IPTC digital source types (`TrainedAlgorithmicMedia`), generative PNG `parameters`/`prompt` chunks, and vendor markers.
  - **Lossless Container Strip**: Rewrites JPEG, PNG, and WebP containers without metadata segments while preserving pixels byte-for-byte (and keeping ICC color profiles by default).
  - **Pixel-Only PNG Re-encode**: Reconstructs a fresh PNG strictly from decoded pixel data via Canvas.
  - **Explainable Privacy Risk Score**: Computes a transparent 0–100 score itemized by concrete findings (GPS coordinates, device identity, timestamps, author/serial tags).
- **Ownership & Fingerprinting**:
  - **SHA-256 Digest & 64-bit DCT pHash**: In-browser cryptographic and perceptual image fingerprints.
  - **Hidden Pixel Ownership Mark**: Optional RGB LSB pixel mark (`MLWM1` payload) with round-trip verification and automatic detection on re-import (honestly documented as a tripwire rather than forensic watermarking).

## Format Support Matrix

| Format | Import | Inspect | Edit | Clean |
| --- | --- | --- | --- | --- |
| JPEG (`.jpg`, `.jpeg`, `.jpe`) | Supported | Available | EXIF, GPS, XMP | Lossless strip |
| PNG (`.png`) | Supported | Available | `tEXt`/`iTXt`, `eXIf`, XMP | Lossless strip |
| WebP (`.webp`) | Supported | Available | EXIF, GPS, XMP | Lossless strip |
| TIFF (`.tif`, `.tiff`) | Supported | Available | EXIF, GPS | Planned |
| GIF (`.gif`) | Supported | Available | Comment, XMP | Planned |
| HEIC / HEIF (`.heic`, `.heif`) | Supported | Available | Unsupported | Planned |
| AVIF (`.avif`) | Supported | Available | Unsupported | Planned |

Files are validated by **binary magic-byte signature** rather than file extension or browser MIME type, capped at **50 MB per file** and **20 files per workspace**.

## Security & Privacy Architecture

See [SECURITY.md](./SECURITY.md) for the complete threat model and honest limits. Key properties enforced in [next.config.ts](./next.config.ts):

- Zero image upload endpoints, cookies, sessions, or external network calls (`connect-src 'self' blob:`, `form-action 'none'`, `frame-ancestors 'none'`, `object-src 'none'`).
- Strict `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, and HSTS headers.

## Tech Stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Styling & UI**: Tailwind CSS v4, shadcn/ui (Radix UI), Lucide icons, Framer Motion, Sonner
- **State**: Zustand (`src/store/workspace-store.ts`)
- **Metadata & Image Tooling**: `exifreader`, `piexifjs`, `@xmldom/xmldom`, custom JPEG/PNG/RIFF/TIFF/GIF binary walkers & writers

## Project Structure

```text
src/
├── app/                # Root layout, landing/workspace entry, PWA manifest, robots, sitemap, OG/Twitter images
├── components/         # Header, footer, landing sections, capability badges, theme toggle, shadcn/ui primitives
├── features/           # Import dropzone, metadata inspector, edit panel, privacy score, AI card, steg dialog, workspace
├── lib/
│   ├── clean/          # Lossless cleaner, PNG re-encoder, and clean verification
│   ├── edit/           # Editable field registry, XMP/JPEG/PNG/WebP/TIFF/GIF editors, edit verification
│   ├── image/          # Format registry, magic-byte signatures, container walkers, validation, pHash, LSB steg
│   └── metadata/       # Types, ExifReader Web Worker & client, normalizer, AI detection, privacy score, export
└── store/              # Zustand workspace state & verified action pipelines
scripts/
├── generate-icons.mjs  # Rasterizes public/logo.svg into app & PWA icon assets
└── fixtures/           # Binary fixture generator and round-trip edit/clean verification suites
```

## Development

```bash
# Install dependencies
bun install   # or npm install

# Run development server
bun run dev   # or npm run dev

# Build for production (Next.js standalone)
bun run build
```

### Verification Suites

The fixture suites use Bun to resolve TypeScript path aliases (`@/*`) directly:

```bash
bun run scripts/fixtures/make-ai-fixture.mjs
bun run scripts/fixtures/test-clean.mjs
bun run scripts/fixtures/test-edit.mjs
bun run scripts/fixtures/test-edit-png-webp.mjs
bun run scripts/fixtures/test-edit-tiff-gif.mjs
bun run scripts/fixtures/test-edit-xmp.mjs
```

### Optional Environment Variables

- `NEXT_PUBLIC_SITE_URL`: Overrides the canonical site origin (`https://metalens.app` by default) used in Open Graph metadata, `robots.txt`, `sitemap.xml`, and JSON-LD structured data.
