"use client";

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

export default function HomePage() {
  const imageCount = useWorkspaceStore((s) => s.images.length);
  const workspaceActive = imageCount > 0;

  return (
    <div className="flex min-h-screen flex-col">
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
