// Download helpers for browser-local OpenSCAD files.
// No AI conversation, STEP, Rhino or BREP export paths are supported.

export type DxfExporter = () => Promise<Blob>;

/**
 * Cache shared with the generated service worker
 * (scripts/generate-service-worker.mjs). Keep the name in sync: the
 * worker serves `__brepia-download/<id>/<filename>` from this cache
 * with a Content-Disposition header, and its activate cleanup must
 * not delete pending downloads.
 */
export const DOWNLOAD_CACHE_NAME = "brepia-downloads-v1";
export const DOWNLOAD_PATH_SEGMENT = "__brepia-download";

/**
 * How long a generated download stays available after the click.
 * Browsers that ask before saving (a confirmation sheet the user may
 * sit on) resolve the URL only when the user confirms, so revoking
 * immediately — the old behaviour — can leave them with a dead blob
 * URL or a bare UUID filename. A minute is long enough for the
 * prompt and short enough to bound memory/cache use.
 */
const DEFAULT_REVOKE_DELAY_MS = 60_000;

interface DownloadOptions {
  content: Blob | string;
  filename: string;
  mimeType?: string;
  revokeDelayMs?: number;
}

function clickAnchor(href: string, filename: string): void {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function contentDisposition(filename: string): string {
  // ASCII fallback for older parsers plus the RFC 5987 form so
  // non-ASCII model names survive.
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Only browsers known to ignore the anchor `download` attribute for
 * blob: URLs need the staged service-worker route. DuckDuckGo saves
 * the blob's UUID with no extension there. Everywhere else the blob
 * anchor is the primary route: it is what desktop browsers have
 * always handled, while a staged same-origin click depends on the
 * controlling worker already being the new build — with an older
 * worker still in control (update not yet activated) the staged URL
 * is just an unknown path and the download silently dies, which is
 * exactly what broke desktop export when staging was used for all.
 */
function needsStagedDownload(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /DuckDuckGo/i.test(navigator.userAgent ?? "")
  );
}

/**
 * Stage the file in Cache Storage under a same-origin URL whose last
 * path segment is the real filename, and let the service worker
 * answer it with Content-Disposition. A real URL ending in e.g.
 * `pokemon_ball.3mf` plus the header keeps the name where the blob
 * download attribute is ignored. The staged URL is fetched back
 * before clicking: if the controlling worker predates staged
 * downloads it answers 404 (or the network does), and the caller
 * falls back to a blob URL instead of clicking a dead link.
 * Returns false when the route is unavailable (no controlling
 * worker yet, no Cache Storage, preflight failed) so the caller
 * can fall back to a blob URL.
 */
async function downloadViaServiceWorker(
  blob: Blob,
  filename: string,
  revokeDelayMs: number,
): Promise<boolean> {
  try {
    if (
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator) ||
      !navigator.serviceWorker.controller ||
      typeof caches === "undefined"
    ) {
      return false;
    }
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const url = new URL(
      `${DOWNLOAD_PATH_SEGMENT}/${id}/${encodeURIComponent(filename)}`,
      registration.scope,
    ).href;
    const cache = await caches.open(DOWNLOAD_CACHE_NAME);
    // Drop stale staged downloads from earlier exports so the cache
    // cannot grow without bound if a cleanup timer never fired.
    for (const key of await cache.keys()) {
      await cache.delete(key);
    }
    await cache.put(
      url,
      new Response(blob, {
        headers: {
          "Content-Type": blob.type || "application/octet-stream",
          "Content-Disposition": contentDisposition(filename),
          "Content-Length": String(blob.size),
        },
      }),
    );
    // Preflight: prove the controlling worker actually serves the
    // staged download before clicking it. An older worker (update
    // downloaded but not yet activated) treats the URL as an
    // unknown same-origin path and answers 404; clicking that
    // loses the export silently, while a blob anchor at least
    // downloads. The staged copy stays in the cache for the click.
    const probe = await fetch(url, { cache: "no-store" });
    if (!probe.ok) {
      await probe.body?.cancel().catch(() => {});
      await cache.delete(url).catch(() => {});
      return false;
    }
    await probe.body?.cancel().catch(() => {});
    clickAnchor(url, filename);
    setTimeout(() => {
      void cache.delete(url).catch(() => {});
    }, revokeDelayMs);
    return true;
  } catch {
    return false;
  }
}

export async function downloadFile({
  content,
  filename,
  mimeType = "application/octet-stream",
  revokeDelayMs: requestedRevokeDelayMs = DEFAULT_REVOKE_DELAY_MS,
}: DownloadOptions): Promise<void> {
  // A caller passing 0 must not reintroduce immediate revocation:
  // revoking a blob URL synchronously after the click can cancel
  // the download before the browser has read it (the export then
  // silently produces no file, while the UI already said success).
  const revokeDelayMs = Math.max(
    requestedRevokeDelayMs,
    DEFAULT_REVOKE_DELAY_MS,
  );
  // Always stamp the declared MIME type, even when the exporter
  // handed us a Blob: exporters build blobs with empty or generic
  // types, and the type is what lets a browser that loses the
  // filename at least guess the right extension.
  const blob =
    typeof content === "string"
      ? new Blob([content], { type: mimeType })
      : content.type === mimeType
        ? content
        : new Blob([content], { type: mimeType });

  if (
    needsStagedDownload() &&
    (await downloadViaServiceWorker(blob, filename, revokeDelayMs))
  ) {
    return;
  }

  const url = URL.createObjectURL(blob);
  clickAnchor(url, filename);
  // Never revoke synchronously: confirmation prompts resolve the
  // URL after the user answers, and an already-revoked blob URL
  // saves as a bare UUID or fails outright.
  setTimeout(() => URL.revokeObjectURL(url), revokeDelayMs);
}
