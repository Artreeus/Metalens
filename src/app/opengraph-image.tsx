import { ImageResponse } from "next/og";
import { OgGraphic } from "@/components/brand/og-graphic";

export const alt = "MetaLens — See. Edit. Protect. Photo metadata inspector, editor and privacy cleaner that runs entirely in your browser.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(<OgGraphic />, size);
}
