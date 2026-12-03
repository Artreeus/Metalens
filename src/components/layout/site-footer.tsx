import Link from "next/link";
import { Aperture } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border bg-card/50">
      <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 sm:flex-row">
        <div className="flex items-center gap-2 text-sm">
          <Aperture
            className="size-4 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <span className="font-medium">MetaLens</span>
          <span className="text-muted-foreground">— See. Edit. Protect.</span>
        </div>
        <nav aria-label="Footer" className="flex items-center gap-4 text-xs text-muted-foreground">
          <Link href="/#privacy" className="hover:text-foreground">
            Privacy
          </Link>
          <Link href="/#faq" className="hover:text-foreground">
            FAQ
          </Link>
          <span>Processing happens in your browser. No uploads, ever.</span>
        </nav>
      </div>
    </footer>
  );
}
