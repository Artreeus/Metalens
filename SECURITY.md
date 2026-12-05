# Security Model

MetaLens is a static, client-only web application. This document describes
its actual security posture — what is enforced, and what is explicitly out
of scope. No claim here exceeds what the architecture guarantees.

## Architecture

- **No backend.** There are no API routes, no forms, no cookies, no
  sessions, and no database. The server serves static files only.
- **No uploads.** Images are read with the browser File API and processed
  entirely on the visitor's device. No image bytes, file names, or
  metadata ever reach the server or any third party.
- **No persistence.** Nothing is stored server-side; closing the tab
  discards everything.

## Transport and isolation headers

All responses include:

| Header | Value |
| --- | --- |
| Content-Security-Policy | `default-src 'self'` with no external origins; `connect-src 'self' blob:` blocks all outbound fetch/XHR/WebSocket exfiltration; `object-src 'none'`; `form-action 'none'`; `frame-ancestors 'none'` |
| X-Frame-Options | `DENY` (anti-clickjacking) |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | camera, microphone, geolocation, payment, usb, bluetooth, FLoC — all denied |
| Cross-Origin-Opener-Policy | `same-origin` |
| Cross-Origin-Resource-Policy | `same-origin` |
| Strict-Transport-Security | 2 years, includeSubDomains (effective over HTTPS) |

Script sources are limited to `'self' 'unsafe-inline'` (Next.js hydration
requires inline bootstrap; dev-mode adds `'unsafe-eval'` for HMR). Since
the application performs zero network requests and `connect-src` forbids
new ones, inline script execution is not an exfiltration channel.

## Client-side hardening

- Files are validated by **binary signature**, not extension or MIME type.
- Hard input limits: 50 MB per file, 20 files per workspace.
- Parsers (ExifReader, custom block walkers) run on defensive, bounds-checked
  readers; malformed or hostile files fail closed with an error, never a
  crash or a partially-parsed "success".
- Metadata values are sanitized before rendering (React escaping; no
  `dangerouslySetInnerHTML` is used with user-derived content).
- Object URLs are revoked when images are removed or the workspace clears.
- Every write operation (clean, edit, re-encode) is **re-parsed and verified
  against intent before download**; failed verification produces no download.

## Why there is no CAPTCHA

CAPTCHA protects server-side verbs (form posts, logins, uploads) from
automation. MetaLens has no server-side verbs to protect. Adding a
third-party CAPTCHA would introduce outbound third-party requests, which
contradicts the privacy architecture. Bot management, if ever needed at
deployment time, belongs at the CDN/reverse-proxy layer (e.g. Cloudflare
Turnstile + rate limiting) and requires no code changes here.

## Hidden ownership mark (pixel tripwater) — implemented, honest limits

MetaLens embeds an optional invisible ownership mark into the
least-significant bits of the RGB pixel data (PNG output). The mark is
round-trip verified in-browser before download, and detection is built into
the inspector: re-importing a marked copy reveals the embedded message.

This is a **tripwire, not forensics**:

- Survives: exact re-upload, lossless re-encoding, metadata stripping
  (including MetaLens's own Clean), renaming.
- Destroyed by: resizing, lossy re-compression, screenshots, social-media
  processing, or a determined attacker re-encoding with quality changes.
- The mark is not cryptographically secure against a sophisticated adversary
  who knows the scheme; it proves possession of a secret message, which is
  strong evidence for takedown requests, not courtroom-grade forensics.

## Out of scope (honest limits)

- Forensic-grade perceptual watermarks (Digimarc, SynthID-class) that
  survive aggressive re-compression require trained embedding/detection
  models and a detector service; a client-only tool cannot honestly provide
  them.
- Client-side code runs on the visitor's device — a fully compromised
  browser extension or compromised host is outside any web app's threat
  model.
- Availability (DDoS) is the responsibility of the hosting/CDN layer.

## Reporting

If you believe you found a security issue, open an issue in the project
repository describing the affected behavior and reproduction steps.
