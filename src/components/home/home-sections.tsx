"use client";

import {
  Brush,
  Eraser,
  Layers,
  ScanSearch,
  ShieldCheck,
  Lock,
  WifiOff,
  ServerCrash,
  Stamp,
} from "lucide-react";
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
import { useHeroIntro } from "@/lib/anim/reveal";
import * as React from "react";

/* ------------------------------------------------------------------ *
 * Shared section heading: mono kicker + large display title.
 * ------------------------------------------------------------------ */

function SectionHead({
  index,
  kicker,
  title,
  description,
}: {
  index: string;
  kicker: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="max-w-2xl" data-reveal>
      <p className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        <span className="text-emerald-600 dark:text-emerald-400">
          [{index}]
        </span>
        {kicker}
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </p>
      <h2 className="mt-4 text-3xl font-semibold leading-none tracking-tight sm:text-4xl">
        {title}
      </h2>
      {description && (
        <p className="mt-4 text-pretty text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Hero
 * ------------------------------------------------------------------ */

const HERO_STATS = [
  { label: "Uplink", value: "0", unit: "bytes" },
  { label: "Formats", value: "8", unit: "read", count: 8 },
  {
    label: "Fields mapped",
    value: "55+",
    unit: "inspect",
    count: 55,
    suffix: "+",
  },
  { label: "Telemetry", value: "None", unit: "ever" },
] as const;

export function Hero() {
  const heroRef = React.useRef<HTMLElement>(null);
  useHeroIntro(heroRef);

  return (
    <section
      ref={heroRef}
      className="relative overflow-hidden border-b border-border"
    >  {/* Blueprint grid backdrop, faded out downward */}
      <div
        aria-hidden="true"
        className="bg-grid-faint pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_80%_65%_at_50%_0%,black_25%,transparent_100%)]"
      />

      <div className="relative mx-auto w-full max-w-5xl px-4 pb-16 pt-16 sm:pt-24">
        <div className="mx-auto max-w-3xl">
          <p
            data-hero-kicker
            className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
          >
            <span
              className="inline-block size-1.5 bg-emerald-500"
              aria-hidden="true"
            />
            Local-first photo forensics
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
            v1.0
          </p>

          <h1 className="mt-6 text-6xl font-semibold leading-[0.92] tracking-tighter sm:text-8xl">
            <span className="block overflow-hidden">
              <span data-hero-line className="block">
                See. Edit.
              </span>
            </span>
            <span className="block overflow-hidden">
              <span
                data-hero-line
                className="block text-emerald-600 dark:text-emerald-400"
              >
                Protect.
              </span>
            </span>
          </h1>

          <p
            data-hero-fade
            className="mt-6 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            Inspect the metadata hidden inside your photos, correct what is
            wrong, and strip what is sensitive — without your images ever
            leaving this device.
          </p>

          <div data-hero-fade className="mt-10">
            <ImportDropzone />
          </div>

          {/* Data strip: the product's honest numbers, stated as instruments do */}
          <dl
            data-hero-fade
            className="mt-12 grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4"
          >
            {HERO_STATS.map((stat) => (
              <div
                key={stat.label}
                className="bg-background px-4 py-3"
              >
                <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  {stat.label}
                </dt>
                <dd className="mt-1.5 flex items-baseline gap-1.5">
                  <span
                    {...("count" in stat
                      ? {
                          "data-count": stat.count,
                          "data-suffix": "suffix" in stat ? stat.suffix : "",
                        }
                      : {})}
                    className="text-2xl font-medium tabular-nums tracking-tight"
                  >
                    {stat.value}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    {stat.unit}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * Features — border grid, no floating cards
 * ------------------------------------------------------------------ */

const FEATURES = [
  {
    icon: ScanSearch,
    title: "Inspect",
    description:
      "Read EXIF, GPS, IPTC, XMP, ICC, and C2PA data directly from the file. Search, copy, and export metadata as JSON or CSV.",
  },
  {
    icon: Brush,
    title: "Edit",
    description:
      "Correct descriptions, dates, camera fields, GPS coordinates, and XMP properties — every edit re-read and verified before download.",
  },
  {
    icon: Eraser,
    title: "Protect",
    description:
      "Detect hidden AI tags (C2PA Content Credentials, IPTC digital source types, generative text chunks) and download a cleaned copy with metadata removed — pixels untouched.",
  },
  {
    icon: Stamp,
    title: "Claim",
    description:
      "Embed an invisible ownership mark into the pixels themselves — visually identical, survives metadata stripping and lossless re-encoding. Re-import any copy here to reveal your proof.",
  },
  {
    icon: Layers,
    title: "Understand",
    description:
      "An explainable privacy risk score, SHA-256 file fingerprints, and a clear before/after story for every operation — no black boxes.",
  },
  {
    icon: ShieldCheck,
    title: "Verify",
    description:
      "Every write operation is re-parsed and compared against intent before anything is downloaded. Failed verification produces no file — no fake success, ever.",
  },
] as const;

export function Features() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="scroll-mt-16 border-b border-border"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-16">
        <SectionHead
          index="01"
          kicker="Capabilities"
          title="One tool, six jobs"
          description="MetaLens is both a metadata inspector/editor and a privacy cleaner. Each capability ships only after it is implemented and verified — status labels below are honest, not aspirational."
        />

        <div className="mt-10 grid border-t border-l border-border sm:grid-cols-2 lg:grid-cols-3" data-reveal-group>
          {FEATURES.map((feature, i) => (
            <article
              key={feature.title}
              data-reveal-item
              className="group border-b border-r border-border p-5 transition-colors hover:bg-accent/50"
            >
              <div className="flex items-center justify-between">
                <feature.icon
                  className="size-4 text-foreground"
                  aria-hidden="true"
                />
                <span
                  className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground/70"
                  aria-hidden="true"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              <h3 className="mt-4 font-medium tracking-tight">
                {feature.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {feature.description}
              </p>
              <p className="mt-4 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-400">
                <span
                  className="inline-block size-1 bg-emerald-500"
                  aria-hidden="true"
                />
                Available now
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * How it works — numbered rail
 * ------------------------------------------------------------------ */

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
    <section
      id="how-it-works"
      aria-labelledby="hiw-heading"
      className="scroll-mt-16 border-b border-border bg-card/40"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-16">
        <SectionHead
          index="02"
          kicker="Process"
          title="How it works"
          description="Four stages, all on-device. Each one shows its work."
        />

        <ol className="mt-10 grid gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-4" data-reveal-group>
          {STEPS.map((step, index) => (
            <li key={step.title} data-reveal-item className="flex flex-col gap-3 bg-card p-5">
              <span
                className="font-mono text-3xl font-medium leading-none tracking-tighter text-muted-foreground/50"
                aria-hidden="true"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="text-sm font-medium tracking-tight">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {step.description}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * Formats — instrument table
 * ------------------------------------------------------------------ */

export function Formats() {
  return (
    <section id="formats" aria-labelledby="formats-heading" className="scroll-mt-16">
      <div className="mx-auto w-full max-w-5xl px-4 py-16">
        <SectionHead
          index="03"
          kicker="Matrix"
          title="Supported formats"
          description="Import support and metadata write support are different things. A format is only advertised as editable once its writer is implemented and tested."
        />

        <div className="mt-10 overflow-x-auto border border-border">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">
              Metadata capability by image format
            </caption>
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left">
                <th
                  scope="col"
                  className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
                >
                  Format
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
                >
                  Import
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
                >
                  Inspect
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
                >
                  Edit
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
                >
                  Clean
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground"
                >
                  Preview
                </th>
              </tr>
            </thead>
            <tbody data-reveal-group>
              {SUPPORTED_FORMAT_IDS.map((id) => {
                const caps = FORMAT_REGISTRY[id];
                return (
                  <tr
                    key={id}
                    data-reveal-item
                    className="border-b border-border transition-colors last:border-0 hover:bg-accent/40"
                  >
                    <th scope="row" className="px-4 py-3.5 text-left">
                      <span className="font-medium">{caps.label}</span>
                      <span className="ml-2.5 font-mono text-[11px] text-muted-foreground">
                        {caps.extensions.join(" ")}
                      </span>
                    </th>
                    <td className="px-4 py-3.5">
                      <span className="font-mono text-xs text-emerald-600 dark:text-emerald-400">
                        Supported
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <CapabilityBadge
                        label="Read"
                        status={caps.readStatus}
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <CapabilityBadge
                        label="Write"
                        status={caps.editStatus}
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <CapabilityBadge
                        label="Strip"
                        status={caps.cleanStatus}
                      />
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-muted-foreground">
                      {caps.previewDecoding === "universal"
                        ? "All browsers"
                        : "Browser-dependent"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-3xl text-xs leading-relaxed text-muted-foreground">
          Inspection runs locally for JPEG, PNG, WebP, TIFF, HEIC/HEIF, AVIF,
          and GIF. Editing is live for JPEG and WebP (EXIF + GPS + XMP), PNG
          (text chunks + eXIf + XMP), TIFF (EXIF + GPS, pixel data verified
          byte-identical), and GIF (comment + XMP, frames untouched) — every
          edit is re-read and verified before download. HEIC/AVIF write support
          is not planned yet. Features are enabled only when they actually
          work.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * Privacy — inverted block
 * ------------------------------------------------------------------ */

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
    <section
      id="privacy"
      aria-labelledby="privacy-heading"
      className="scroll-mt-16 border-y border-border bg-foreground text-background"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-16">
        <div data-reveal>
          <p className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.2em] text-background/60">
            <span className="text-emerald-500">[04]</span>
            Architecture
            <span
              className="h-px flex-1 bg-background/20"
              aria-hidden="true"
            />
          </p>
          <h2
            id="privacy-heading"
            className="mt-4 max-w-2xl text-3xl font-semibold leading-none tracking-tight sm:text-4xl"
          >
            Privacy by architecture
          </h2>
          <p className="mt-4 max-w-2xl text-pretty text-sm leading-relaxed text-background/70">
            Local processing is not a setting you toggle — it is how the product
            is built. That said, no tool can promise absolute anonymity; we make
            only claims we can stand behind.
          </p>
        </div>

        <div className="mt-10 grid divide-y divide-background/20 border-y border-background/20 md:grid-cols-3 md:divide-x md:divide-y-0" data-reveal-group>
          {PRIVACY_POINTS.map((point) => (
            <div key={point.title} data-reveal-item className="flex flex-col gap-3 p-5 md:p-6">
              <point.icon
                className="size-4 text-emerald-500"
                aria-hidden="true"
              />
              <h3 className="text-sm font-medium tracking-tight">
                {point.title}
              </h3>
              <p className="text-sm leading-relaxed text-background/70">
                {point.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * FAQ
 * ------------------------------------------------------------------ */

const FAQ_ITEMS = FAQ_ITEMS_SHARED;

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-16">
      <div className="mx-auto w-full max-w-3xl px-4 py-16">
        <SectionHead index="05" kicker="Questions" title="FAQ" />

        <Accordion type="single" collapsible className="mt-8" data-reveal-group>
          {FAQ_ITEMS.map((item, i) => (
            <AccordionItem
              key={item.question}
              value={`item-${i}`}
              data-reveal-item
              className="border-border"
            >
              <AccordionTrigger className="items-baseline gap-4 py-5 text-left hover:no-underline">
                <span className="flex items-baseline gap-4">
                  <span
                    className="font-mono text-[11px] tabular-nums text-muted-foreground"
                    aria-hidden="true"
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-[15px] font-medium tracking-tight">
                    {item.question}
                  </span>
                </span>
              </AccordionTrigger>
              <AccordionContent className="pb-5 pl-8 text-sm leading-relaxed text-muted-foreground">
                {item.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
