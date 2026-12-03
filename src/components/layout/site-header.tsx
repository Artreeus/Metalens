"use client";

import Link from "next/link";
import { Aperture, ShieldCheck } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { useWorkspaceStore } from "@/store/workspace-store";

const NAV_LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#formats", label: "Formats" },
  { href: "/#privacy", label: "Privacy" },
  { href: "/#faq", label: "FAQ" },
];

export function SiteHeader() {
  const imageCount = useWorkspaceStore((s) => s.images.length);
  const clearWorkspace = useWorkspaceStore((s) => s.clearWorkspace);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-4 px-4">
        <button
          type="button"
          className="inline-flex items-center gap-2 font-semibold tracking-tight"
          onClick={() => {
            if (imageCount > 0) clearWorkspace();
            window.scrollTo({ top: 0 });
          }}
          aria-label="MetaLens home"
        >
          <Aperture className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          MetaLens
        </button>

        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
            <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            100% local
          </span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
