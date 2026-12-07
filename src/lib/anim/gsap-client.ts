"use client";

/**
 * GSAP setup, loaded once per client bundle.
 *
 * - Registers ScrollTrigger exactly once.
 * - Sets the house easing (expo.out) as the default — the "GSAP feel".
 * - Exposes an isomorphic layout effect so entrance timelines apply
 *   before first paint (no flash of visible-then-hidden content).
 */

import * as React from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ ease: "expo.out" });
}

export { gsap, ScrollTrigger };

/** useLayoutEffect on the client, useEffect during SSR — silences the warning. */
export const useIsoLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
