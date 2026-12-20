/**
 * Defensive service worker registration for offline/PWA support.
 *
 * The worker itself is generated at build time by
 * scripts/generate-service-worker.mjs and served as `${BASE_URL}sw.js`.
 * Registration must never break the app: it only runs in production on
 * secure origins (https or localhost), and every failure is swallowed
 * with a console warning.
 *
 * Updates never interrupt work. When a new worker is installed and
 * waiting while an old one controls the page, `onUpdateAvailable` is
 * called with an `applyUpdate` callback; the update only activates
 * when the user accepts (or on a later visit). Accepting posts
 * SKIP_WAITING and reloads once the new worker takes control.
 */

export interface ServiceWorkerRegistrationLike {
  waiting: { postMessage: (message: unknown) => void } | null;
  installing: {
    state: string;
    addEventListener: (type: string, listener: () => void) => void;
  } | null;
  addEventListener: (type: string, listener: () => void) => void;
  update: () => Promise<unknown>;
}

export interface ServiceWorkerContainerLike {
  controller: unknown;
  register: (
    scriptUrl: string,
    options?: { scope?: string },
  ) => Promise<ServiceWorkerRegistrationLike>;
  addEventListener: (type: string, listener: () => void) => void;
}

export interface RegisterServiceWorkerOptions {
  /** Called once when a new version is ready; invoke the callback to apply it. */
  onUpdateAvailable?: (applyUpdate: () => void) => void;
  /** Injectable for tests; defaults to the real browser globals. */
  serviceWorker?: ServiceWorkerContainerLike | null;
  location?: { protocol: string; hostname: string; reload: () => void };
  baseUrl?: string;
  isProduction?: boolean;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isSecureOrigin(location: {
  protocol: string;
  hostname: string;
}): boolean {
  return (
    location.protocol === "https:" || LOCAL_HOSTNAMES.has(location.hostname)
  );
}

export async function registerServiceWorker(
  options: RegisterServiceWorkerOptions = {},
): Promise<boolean> {
  const isProduction = options.isProduction ?? import.meta.env.PROD;
  if (!isProduction) return false;

  const serviceWorker =
    options.serviceWorker ??
    (typeof navigator !== "undefined" && "serviceWorker" in navigator
      ? (navigator.serviceWorker as unknown as ServiceWorkerContainerLike)
      : null);
  if (!serviceWorker) return false;

  const location =
    options.location ??
    (typeof window !== "undefined"
      ? {
          protocol: window.location.protocol,
          hostname: window.location.hostname,
          reload: () => window.location.reload(),
        }
      : null);
  if (!location || !isSecureOrigin(location)) return false;

  const baseUrl = options.baseUrl ?? import.meta.env.BASE_URL;
  const scriptUrl = `${baseUrl.replace(/\/?$/, "/")}sw.js`;

  try {
    const registration = await serviceWorker.register(scriptUrl, {
      scope: baseUrl,
    });

    let updateNotified = false;
    let reloading = false;
    const notifyUpdate = () => {
      if (updateNotified || !registration.waiting) return;
      // No controller means this is the first install, not an update.
      if (!serviceWorker.controller) return;
      updateNotified = true;
      options.onUpdateAvailable?.(() => {
        serviceWorker.addEventListener("controllerchange", () => {
          if (reloading) return;
          reloading = true;
          location.reload();
        });
        registration.waiting?.postMessage({ type: "SKIP_WAITING" });
      });
    };

    notifyUpdate();
    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed") notifyUpdate();
      });
    });

    // Long-lived editor sessions should still learn about deploys.
    if (typeof window !== "undefined" && options.serviceWorker === undefined) {
      window.setInterval(
        () => {
          registration.update().catch(() => {});
        },
        60 * 60 * 1000,
      );
    }
    return true;
  } catch (error) {
    console.warn("Service worker registration failed; continuing online-only.", error);
    return false;
  }
}

/**
 * Register after the page has loaded so precaching (including the
 * OpenSCAD WASM binary) does not compete with first paint or the
 * initial model render.
 */
export function registerServiceWorkerWhenIdle(
  options: RegisterServiceWorkerOptions = {},
): void {
  if (typeof window === "undefined") return;
  const start = () => {
    void registerServiceWorker(options);
  };
  if (document.readyState === "complete") {
    start();
  } else {
    window.addEventListener("load", start, { once: true });
  }
}
