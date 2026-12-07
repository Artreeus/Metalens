"use client";

/**
 * Animation choreography hooks.
 *
 * Every hook:
 * - runs only when the user has not asked for reduced motion
 *   (gsap.matchMedia gate),
 * - creates its tweens inside a gsap.context scoped to a React ref, so
 *   selectors can never leak across components,
 * - reverts everything on unmount / dependency change — no orphan
 *   ScrollTriggers watching dead DOM.
 */

import * as React from "react";
import { gsap, useIsoLayoutEffect } from "./gsap-client";

type Ref = React.RefObject<HTMLElement | null>;

/**
 * Landing-page scroll reveals, driven by data attributes:
 *
 * - `[data-reveal]`        single element fades/slides up as it enters
 * - `[data-reveal-group]`  container whose `[data-reveal-item]` children
 *                          stagger in together
 *
 * Re-runs when `deps` change (e.g. returning from the workspace to the
 * landing page re-arms the triggers against the fresh DOM).
 */
export function useScrollReveal(rootRef: Ref, deps: unknown[] = []) {
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
          gsap.from(el, {
            scrollTrigger: { trigger: el, start: "top 88%", once: true },
            y: 26,
            autoAlpha: 0,
            duration: 0.9,
          });
        });

        root
          .querySelectorAll<HTMLElement>("[data-reveal-group]")
          .forEach((group) => {
            const items = group.querySelectorAll<HTMLElement>(
              ":scope [data-reveal-item]"
            );
            if (items.length === 0) return;
            gsap.from(items, {
              scrollTrigger: { trigger: group, start: "top 85%", once: true },
              y: 30,
              autoAlpha: 0,
              duration: 0.85,
              stagger: 0.07,
            });
          });
      }, root);
      return () => ctx.revert();
    });
    return () => mm.revert();
     
  }, deps);
}

/**
 * Hero entrance: the on-load timeline.
 * kicker → line-masked title slides → staggered fades → corner ticks pop
 * → data-strip numbers count up.
 */
export function useHeroIntro(rootRef: Ref) {
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        tl.from("[data-hero-kicker]", { autoAlpha: 0, y: 14, duration: 0.7 })
          .from(
            "[data-hero-line]",
            { yPercent: 115, duration: 1.15, stagger: 0.09 },
            "-=0.35"
          )
          .from(
            "[data-hero-fade]",
            { autoAlpha: 0, y: 20, duration: 0.9, stagger: 0.09 },
            "-=0.7"
          )
          .from(
            "[data-hero-tick]",
            { scale: 0, duration: 0.55, stagger: 0.05, ease: "back.out(2.2)" },
            "-=0.55"
          );

        // Stat count-ups (numeric values only; suffix kept literal).
        root.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
          const target = Number(el.dataset.count ?? "0");
          const suffix = el.dataset.suffix ?? "";
          const state = { v: 0 };
          gsap.to(state, {
            v: target,
            duration: 1.5,
            ease: "power2.out",
            delay: 1.0,
            onUpdate: () => {
              el.textContent = `${Math.round(state.v)}${suffix}`;
            },
          });
        });
      }, root);
      return () => ctx.revert();
    });
    return () => mm.revert();
  }, []);
}

/**
 * Header scroll-progress bar. A 1px emerald line scrubbed to total
 * scroll — pure ScrollTrigger, zero per-frame listeners.
 */
export function useScrollProgressBar(barRef: Ref) {
  useIsoLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        bar,
        { scaleX: 0 },
        {
          scaleX: 1,
          ease: "none",
          scrollTrigger: { start: 0, end: "max", scrub: 0.4 },
        }
      );
    });
    return () => mm.revert();
  }, []);
}

/**
 * Workspace entrance: panels slide in softly when the workspace view
 * mounts or the selected image changes. Fast and subtle — it must never
 * get between the user and their files.
 */
export function usePanelIntro(rootRef: Ref, deps: unknown[] = []) {
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from("[data-ws-reveal]", {
          y: 14,
          autoAlpha: 0,
          duration: 0.5,
          stagger: 0.06,
          clearProps: "transform,visibility,opacity",
        });
      }, root);
      return () => ctx.revert();
    });
    return () => mm.revert();
     
  }, deps);
}
