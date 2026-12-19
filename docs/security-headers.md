# Security headers

Brepia Viewer is published as a static site (GitHub Pages behind
Cloudflare). Static hosting cannot set response headers, so protection is
split in two:

1. **In the app:** production builds include a
   `Content-Security-Policy` meta tag and a `referrer` meta tag
   (`src/routes/__root.tsx`). The Nitro server variant sends the same
   policy as headers (`vite.config.ts` routeRules). Keep the two in sync.
2. **At the CDN:** headers that meta tags cannot express must be added in
   Cloudflare (Rules → Transform Rules → Modify Response Header) for
   `viewer.notydesign.se`:

   | Header | Value |
   | --- | --- |
   | `X-Content-Type-Options` | `nosniff` |
   | `X-Frame-Options` | `DENY` |
   | `Referrer-Policy` | `strict-origin-when-cross-origin` |
   | `Permissions-Policy` | `camera=(), geolocation=(), microphone=(), payment=(), usb=()` |
   | `Content-Security-Policy` | same value as the meta tag, plus `frame-ancestors 'none'` |

## Why `connect-src` allows arbitrary HTTPS

URL import fetches user-chosen `.scad` files from arbitrary HTTPS hosts,
and the gallery reads the GitHub API and raw file hosts. Restricting
`connect-src` to a fixed list would break URL import. Scripts, workers,
styles and fonts stay same-origin, which is the part that protects the
locally stored projects from injected code.

## Verifying

```bash
node scripts/check-live-headers.mjs            # report only
node scripts/check-live-headers.mjs --strict   # fail when a header is missing
```

As of 2026-12-18 the live site sends none of the CDN headers above; the
CSP/referrer meta tags ship with the next deploy. Add the Cloudflare
rules, then run the strict check.
