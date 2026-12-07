"use client";

import Link from "next/link";
import { Aperture } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { useWorkspaceStore } from "@/store/workspace-store";
import { useScrollProgressBar } from "@/lib/anim/reveal";
import * as React from "react";

const NAV_LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "Process" },
  { href: "/#formats", label: "Formats" },
  { href: "/#privacy", label: "Privacy" },
  { href: "/#faq", label: "FAQ" },
];

export function SiteHeader() {
  const imageCount = useWorkspaceStore((s) => s.images.length);
  const clearWorkspace = useWorkspaceStore((s) => s.clearWorkspace);
  const barRef = React.useRef<HTMLDivElement>(null);
  useScrollProgressBar(barRef);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      {/* Scroll progress: 1px emerald line, scrubbed by ScrollTrigger */}
      <div
        ref={barRef}
        aria-hidden="true"
        className="absolute bottom-0 left-0 h-px w-full origin-left scale-x-0 bg-emerald-500"
      />
      <div className="mx-auto flex h-12 w-full max-w-7xl items-center justify-between gap-4 px-4">
        <button
          type="button"
          className="group inline-flex items-center gap-2"
          onClick={() => {
            if (imageCount > 0) clearWorkspace();
            window.scrollTo({ top: 0 });
          }}
          aria-label="MetaLens home"
        >
          <Aperture
            className="size-4 text-emerald-600 transition-transform duration-500 group-hover:rotate-90 dark:text-emerald-400"
            aria-hidden="true"
          />
          <span className="text-sm font-semibold tracking-tight">MetaLens</span>
          <span className="hidden font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground sm:inline">
            / See. Edit. Protect.
          </span>
        </button>

        <nav aria-label="Primary" className="hidden items-center md:flex">
          {NAV_LINKS.map((link, i) => (
            <Link
              key={link.href}
              href={link.href}
              className="relative px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground transition-colors after:absolute after:bottom-0.5 after:left-3 after:right-3 after:h-px after:origin-right after:scale-x-0 after:bg-emerald-500 after:transition-transform after:duration-300 after:ease-out hover:text-foreground hover:after:origin-left hover:after:scale-x-100"
            >
              <span className="mr-1.5 text-[9px] text-border dark:text-muted-foreground/60">
                {String(i + 1).padStart(2, "0")}
              </span>
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground sm:inline-flex">
            <span
              className="inline-block size-1.5 bg-emerald-500"
              aria-hidden="true"
            />
            Local-only
          </span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
