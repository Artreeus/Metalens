/**
 * Site-wide configuration shared by metadata (SEO), structured data,
 * robots/sitemap, and landing-page copy. Single source of truth so the
 * JSON-LD and the visible content can never drift apart.
 */

export const SITE = {
  name: "MetaLens",
  shortName: "MetaLens",
  tagline: "See. Edit. Protect.",
  /**
   * Canonical origin. Override with NEXT_PUBLIC_SITE_URL when deploying
   * to a real domain — every SEO surface (canonical, OG, sitemap,
   * JSON-LD) derives from this value.
   */
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://metalens.app",
  description:
    "Inspect, edit, and strip photo metadata (EXIF, GPS, XMP, IPTC, C2PA) entirely in your browser. MetaLens never uploads your images — privacy-first by architecture, not by policy.",
  keywords: [
    "photo metadata viewer",
    "EXIF editor",
    "EXIF viewer online",
    "metadata remover",
    "GPS metadata remover",
    "image privacy",
    "strip EXIF data",
    "XMP editor",
    "C2PA content credentials",
    "AI photo detection",
    "photo metadata inspector",
    "browser-based EXIF tool",
    "hidden watermark",
    "invisible photo watermark",
    "photo ownership proof",
    "no upload metadata editor",
    "MetaLens",
  ],
  category: "Photography",
} as const;

export const SITE_URL = SITE.url;

/** FAQ content shared between the visible landing page and FAQPage JSON-LD. */
export const FAQ_ITEMS = [
  {
    question: "Are my photos uploaded anywhere?",
    answer:
      "No. MetaLens has no image-upload endpoint at all. Files are read locally with the browser File API, held in the tab's memory, and processed by JavaScript running on your device.",
  },
  {
    question: "What is photo metadata, exactly?",
    answer:
      "Metadata is information embedded alongside the pixels: camera model, lens, exposure settings, timestamps, GPS coordinates, author and copyright fields, editing software, color profiles, and more. It often travels with the file when you share it.",
  },
  {
    question: "Can you edit metadata in every format?",
    answer:
      "Editing is live for JPEG and WebP (EXIF, GPS, and XMP), PNG (text chunks, EXIF, and XMP), TIFF (EXIF and GPS), and GIF (comment and XMP). Every edit is re-read and verified against the written file before anything is downloaded. Formats are marked editable only after their writer passes the verification suite — never before.",
  },
  {
    question: "Does cleaning metadata change how my photo looks?",
    answer:
      "No. Cleaning removes metadata containers and keeps pixel data untouched. ICC color profiles are preserved by default because removing them can change how colors are displayed.",
  },
  {
    question: "What happens to my files when I close the tab?",
    answer:
      "They are gone. There is no persistence layer. If you want to keep a processed image, download it before closing the tab.",
  },
  {
    question: "Can you add an invisible watermark to prove a photo is mine?",
    answer:
      "Yes, with honest limits. MetaLens can embed an invisible ownership mark into the least-significant bits of the pixels: the image looks identical, metadata stripping does not touch it, and re-importing any copy here reveals your message as proof of authorship. It is a tripwire, not forensics — resizing, re-compression (including social-media processing), and screenshots destroy it. Forensic-grade watermarks like Digimarc or SynthID are out of scope.",
  },
  {
    question: "Is the cleaning verified or just claimed?",
    answer:
      "Verified. After every cleaning or editing operation, the generated file is read back and compared against the intended changes, and you see a report of what was removed and what remains.",
  },
] as const;
