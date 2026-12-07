import Link from "next/link";
import { Aperture } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border">
      <div className="mx-auto w-full max-w-7xl px-4">
        <div className="flex flex-col justify-between gap-4 py-8 sm:flex-row sm:items-end">
          <div className="flex items-center gap-2">
            <Aperture
              className="size-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <span className="text-sm font-semibold tracking-tight">
              MetaLens
            </span>
          </div>
          <nav
            aria-label="Footer"
            className="flex items-center gap-5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground"
          >
            <Link href="/#privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/#faq" className="hover:text-foreground">
              FAQ
            </Link>
          </nav>
        </div>
        <div className="flex flex-col gap-1 border-t border-border py-4 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>No servers · No uploads · No tracking</span>
          <span>0 bytes leave this device</span>
        </div>
      </div>
    </footer>
  );
}
