"use client";

import * as React from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import {
  Faq,
  Features,
  Formats,
  Hero,
  HowItWorks,
  Privacy,
} from "@/components/home/home-sections";
import { Workspace } from "@/features/workspace/components/workspace";
import { useWorkspaceStore } from "@/store/workspace-store";
import { useScrollReveal } from "@/lib/anim/reveal";

export default function HomePage() {
  const imageCount = useWorkspaceStore((s) => s.images.length);
  const workspaceActive = imageCount > 0;

  // Scroll-triggered reveals for the landing page. Re-armed when the
  // workspace opens/closes, since the landing DOM is torn down in between.
  const rootRef = React.useRef<HTMLDivElement>(null);
  useScrollReveal(rootRef, [workspaceActive]);

  return (
    <div ref={rootRef} className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        {workspaceActive ? (
          <Workspace />
        ) : (
          <>
            <Hero />
            <Features />
            <HowItWorks />
            <Formats />
            <Privacy />
            <Faq />
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
