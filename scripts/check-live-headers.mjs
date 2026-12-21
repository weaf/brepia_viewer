// Report (or with --strict, enforce) security headers on the live site.
// GitHub Pages cannot set response headers; the app ships a CSP meta tag,
// and the remaining headers must be added at the hosting provider.
// See docs/security-headers.md.
const url = process.argv.find((arg) => arg.startsWith("https://")) ??
  "https://viewer.notydesign.se/";
const strict = process.argv.includes("--strict");

const response = await fetch(url, { redirect: "follow" });
const html = await response.text();
const checks = [
  {
    name: "Content-Security-Policy (header or meta)",
    ok:
      response.headers.has("content-security-policy") ||
      /http-equiv=["']Content-Security-Policy["']/i.test(html),
  },
  {
    name: "X-Content-Type-Options: nosniff",
    ok: response.headers.get("x-content-type-options") === "nosniff",
  },
  {
    name: "Referrer-Policy",
    ok:
      response.headers.has("referrer-policy") ||
      /name=["']referrer["']/i.test(html),
  },
  {
    name: "Frame protection (X-Frame-Options or CSP frame-ancestors)",
    ok:
      response.headers.has("x-frame-options") ||
      (response.headers.get("content-security-policy") ?? "").includes("frame-ancestors"),
  },
  {
    name: "Permissions-Policy",
    ok: response.headers.has("permissions-policy"),
  },
];

let failed = false;
for (const check of checks) {
  console.log(`${check.ok ? "ok     " : "MISSING"} ${check.name}`);
  if (!check.ok) failed = true;
}
if (failed) {
  console.log(
    "\nMissing headers must be added at the hosting provider; see docs/security-headers.md.",
  );
  if (strict) process.exit(1);
}
