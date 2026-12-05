"use client";

import { Brush, Eraser, Layers, ScanSearch, Stamp } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { CapabilityBadge } from "@/components/capability-badge";
import { FORMAT_REGISTRY, SUPPORTED_FORMAT_IDS } from "@/lib/image/formats";
import { FAQ_ITEMS as FAQ_ITEMS_SHARED } from "@/lib/site";
import { useWorkspaceStore } from "@/store/workspace-store";
import { ImportDropzone } from "@/features/import/components/import-dropzone";
import { ShieldCheck, Lock, WifiOff, ServerCrash } from "lucide-react";

export function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-12 sm:pt-20">
        <div className="mx-auto max-w-2xl space-y-4 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
            <ShieldCheck
              className="size-3.5 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            Privacy-first · Browser-only · No account needed
          </span>
          <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
            See. Edit. Protect.
          </h1>
          <p className="text-balance text-base text-muted-foreground sm:text-lg">
            Inspect the metadata hidden inside your photos, correct what is
            wrong, and strip what is sensitive — without your images ever
            leaving this device.
          </p>
        </div>

        <div className="mx-auto mt-8 max-w-3xl">
          <ImportDropzone />
        </div>
      </div>
    </section>
  );
}

const FEATURES = [
  {
    icon: ScanSearch,
    title: "Inspect",
    description:
      "Read EXIF, GPS, IPTC, XMP, ICC, and C2PA data directly from the file. Search, copy, and export metadata as JSON or CSV.",
    status: "Available now",
  },
  {
    icon: Brush,
    title: "Edit",
    description:
      "Correct descriptions, dates, camera fields, GPS coordinates, and XMP properties in JPEG, WebP, PNG, TIFF, and GIF — every edit re-read and verified before download.",
    status: "Available now",
  },
  {
    icon: Eraser,
    title: "Protect",
    description:
      "Detect hidden AI tags (C2PA Content Credentials, IPTC digital source types, generative text chunks) and download a cleaned copy with metadata removed — pixels untouched.",
    status: "Available now",
  },
  {
    icon: Stamp,
    title: "Claim",
    description:
      "Embed an invisible ownership mark into the pixels themselves — visually identical, survives metadata stripping and lossless re-encoding. Re-import any copy here to reveal your proof.",
    status: "Available now",
  },
  {
    icon: Layers,
    title: "Understand",
    description:
      "An explainable privacy risk score, SHA-256 file fingerprints, and a clear before/after story for every operation — no black boxes.",
    status: "Available now",
  },
] as const;

export function Features() {
  return (
    <section id="features" aria-labelledby="features-heading" className="scroll-mt-20">
      <div className="mx-auto w-full max-w-5xl px-4 py-12">
        <h2 id="features-heading" className="text-2xl font-semibold tracking-tight">
          One tool, five jobs
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          MetaLens is both a metadata inspector/editor and a privacy cleaner.
          Each capability ships only after it is implemented and verified —
          status labels below are honest, not aspirational.
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature) => (
            <div
              key={feature.title}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5"
            >
              <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-background">
                <feature.icon className="size-4.5 text-foreground" aria-hidden="true" />
              </div>
              <h3 className="font-medium">{feature.title}</h3>
              <p className="flex-1 text-sm text-muted-foreground">
                {feature.description}
              </p>
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {feature.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  {
    title: "Import locally",
    description:
      "Drop or pick images. Files are validated by binary signature — not just by extension — and stay in this tab's memory.",
  },
  {
    title: "Inspect metadata",
    description:
      "Every readable field is shown with its actual value, source container, and read/write status. Nothing is invented.",
  },
  {
    title: "Edit or clean",
    description:
      "Change supported fields with format-correct typing, or strip sensitive categories. Original files are never modified.",
  },
  {
    title: "Verify and export",
    description:
      "Generated files are re-read and compared against intent before download. Unverified claims of success never happen.",
  },
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="hiw-heading" className="scroll-mt-20 border-t border-border bg-card/40">
      <div className="mx-auto w-full max-w-5xl px-4 py-12">
        <h2 id="hiw-heading" className="text-2xl font-semibold tracking-tight">
          How it works
        </h2>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5"
            >
              <span className="flex size-7 items-center justify-center rounded-full border border-border text-xs font-medium">
                {index + 1}
              </span>
              <h3 className="font-medium">{step.title}</h3>
              <p className="text-sm text-muted-foreground">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function Formats() {
  return (
    <section id="formats" aria-labelledby="formats-heading" className="scroll-mt-20">
      <div className="mx-auto w-full max-w-5xl px-4 py-12">
        <h2 id="formats-heading" className="text-2xl font-semibold tracking-tight">
          Supported formats
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Import support and metadata write support are different things. A
          format is only advertised as editable once its writer is implemented
          and tested.
        </p>
        <div className="mt-8 overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">
              Metadata capability by image format
            </caption>
            <thead>
              <tr className="border-b border-border bg-card text-left">
                <th scope="col" className="px-4 py-3 font-medium">Format</th>
                <th scope="col" className="px-4 py-3 font-medium">Import</th>
                <th scope="col" className="px-4 py-3 font-medium">Inspect</th>
                <th scope="col" className="px-4 py-3 font-medium">Edit</th>
                <th scope="col" className="px-4 py-3 font-medium">Clean</th>
                <th scope="col" className="px-4 py-3 font-medium">Preview</th>
              </tr>
            </thead>
            <tbody>
              {SUPPORTED_FORMAT_IDS.map((id) => {
                const caps = FORMAT_REGISTRY[id];
                return (
                  <tr key={id} className="border-b border-border last:border-0">
                    <th scope="row" className="px-4 py-3 text-left font-medium">
                      {caps.label}
                      <span className="ml-2 font-mono text-xs text-muted-foreground">
                        {caps.extensions.join(" ")}
                      </span>
                    </th>
                    <td className="px-4 py-3">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Supported
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <CapabilityBadge
                        label="Read"
                        status={caps.readStatus}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <CapabilityBadge
                        label="Write"
                        status={caps.editStatus}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <CapabilityBadge
                        label="Strip"
                        status={caps.cleanStatus}
                      />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {caps.previewDecoding === "universal"
                        ? "All browsers"
                        : "Depends on browser"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Inspection runs locally for JPEG, PNG, WebP, TIFF, HEIC/HEIF, AVIF,
          and GIF. Editing is live for JPEG and WebP (EXIF + GPS + XMP), PNG
          (text chunks + eXIf + XMP), TIFF (EXIF + GPS, pixel data verified
          byte-identical), and GIF (comment + XMP, frames untouched) — every
          edit is re-read and verified before download. HEIC/AVIF write
          support is not planned yet. Features are enabled only when they
          actually work.
        </p>
      </div>
    </section>
  );
}

const PRIVACY_POINTS = [
  {
    icon: WifiOff,
    title: "No network transmission",
    description:
      "Images are read with the browser File API and processed in JavaScript on your device. No image bytes are ever sent to any server.",
  },
  {
    icon: ServerCrash,
    title: "No backend, no cloud storage",
    description:
      "There is no account, no database, and no storage. Closing the tab discards everything — nothing persists without explicit download.",
  },
  {
    icon: Lock,
    title: "Validated and contained",
    description:
      "Files are checked by binary signature, malformed files are handled safely, metadata values are sanitized before rendering, and object URLs are revoked when images are removed.",
  },
] as const;

export function Privacy() {
  return (
    <section id="privacy" aria-labelledby="privacy-heading" className="scroll-mt-20 border-t border-border bg-card/40">
      <div className="mx-auto w-full max-w-5xl px-4 py-12">
        <h2 id="privacy-heading" className="text-2xl font-semibold tracking-tight">
          Privacy by architecture
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Local processing is not a setting you toggle — it is how the product
          is built. That said, no tool can promise absolute anonymity; we make
          only claims we can stand behind.
        </p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {PRIVACY_POINTS.map((point) => (
            <div
              key={point.title}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5"
            >
              <point.icon
                className="size-5 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <h3 className="font-medium">{point.title}</h3>
              <p className="text-sm text-muted-foreground">
                {point.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const FAQ_ITEMS = FAQ_ITEMS_SHARED;

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-20">
      <div className="mx-auto w-full max-w-3xl px-4 py-12">
        <h2 id="faq-heading" className="text-2xl font-semibold tracking-tight">
          Frequently asked questions
        </h2>
        <Accordion type="single" collapsible className="mt-6">
          {FAQ_ITEMS.map((item, i) => (
            <AccordionItem key={item.question} value={`item-${i}`}>
              <AccordionTrigger className="text-left">
                {item.question}
              </AccordionTrigger>
              <AccordionContent className="text-sm text-muted-foreground">
                {item.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
