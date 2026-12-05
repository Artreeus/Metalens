/**
 * Shared Open Graph / Twitter card artwork (1200x630).
 * Rendered by Next's ImageResponse into real PNGs served at
 * /opengraph-image and /twitter-image.
 */

import React from "react";

const EMERALD = "#10b981";
const DARK = "#0c1210";

export function OgGraphic() {
  const rings = [220, 150, 80];

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        background: `linear-gradient(135deg, ${DARK} 0%, #101c17 55%, #0d2118 100%)`,
        padding: "72px 88px",
        fontFamily: "sans-serif",
      }}
    >
      {/* Left: brand + copy */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 28,
          maxWidth: 700,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
        >
          {/* Aperture glyph */}
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              border: `3px solid ${EMERALD}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: EMERALD,
              fontSize: 34,
              fontWeight: 700,
            }}
          >
            ◉
          </div>
          <span
            style={{
              color: "#e7f6ef",
              fontSize: 44,
              fontWeight: 700,
              letterSpacing: -1,
            }}
          >
            MetaLens
          </span>
        </div>

        <div
          style={{
            color: "#ffffff",
            fontSize: 72,
            fontWeight: 700,
            lineHeight: 1.05,
            letterSpacing: -3,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <span>See. Edit. Protect.</span>
        </div>

        <div
          style={{
            color: "#9db8ab",
            fontSize: 28,
            lineHeight: 1.4,
            display: "flex",
          }}
        >
          Photo metadata inspector, editor &amp; privacy cleaner — 100% in
          your browser. No uploads, ever.
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          {["EXIF", "GPS", "XMP", "IPTC", "C2PA"].map((chip) => (
            <span
              key={chip}
              style={{
                display: "flex",
                color: EMERALD,
                border: `1.5px solid ${EMERALD}55`,
                background: `${EMERALD}14`,
                borderRadius: 999,
                padding: "8px 20px",
                fontSize: 20,
                fontWeight: 600,
              }}
            >
              {chip}
            </span>
          ))}
        </div>
      </div>

      {/* Right: lens rings */}
      <div
        style={{
          position: "relative",
          width: 460,
          height: 460,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {rings.map((size, i) => (
          <div
            key={size}
            style={{
              position: "absolute",
              width: size,
              height: size,
              borderRadius: 999,
              border: `${2 + i}px solid ${EMERALD}${i === 0 ? "66" : i === 1 ? "44" : "ff"}`,
              display: "flex",
            }}
          />
        ))}
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 999,
            background: EMERALD,
            display: "flex",
          }}
        />
      </div>
    </div>
  );
}
