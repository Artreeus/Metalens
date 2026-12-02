import type { NextConfig } from "next";

/**
 * Security headers.
 *
 * MetaLens is a static, client-only application: no forms, no uploads,
 * no cookies, no third-party scripts. The CSP below locks the page down
 * to first-party resources only — any injected script or exfiltration
 * attempt to an external origin would be blocked by the browser.
 *
 * Notes on the choices:
 * - 'unsafe-inline'/'unsafe-eval' for scripts: required by Next.js
 *   hydration and dev-mode HMR; there is no dynamic content to protect
 *   against beyond that, and connect-src 'self' blocks any outbound
 *   data exfiltration via fetch/XHR/WebSocket regardless.
 * - img-src blob: data: : previews and downloads use object URLs.
 * - form-action 'none' + object-src 'none': no forms exist; plugins are
 *   an ancient attack vector.
 * - frame-ancestors 'none': the tool is an interactive workspace and
 *   must not be embedded/clickjacked.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' blob:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The tool needs none of these capabilities; deny them explicitly so
  // a compromised dependency cannot silently use them either.
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), interest-cohort=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
