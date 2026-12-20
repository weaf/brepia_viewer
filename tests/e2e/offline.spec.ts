import { expect, test } from "@playwright/test";

// Offline/PWA: after the first visit the service worker precaches the app
// shell, hashed assets and the OpenSCAD WASM binary, so the gallery (and
// local projects in the editor) keep working without a network.
// Chromium only: the other projects block service workers in
// playwright.config.ts, and one engine is enough to prove the worker.
test.use({ serviceWorkers: "allow" });

test("app shell and WASM are precached and the gallery reloads offline", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "service worker proof runs in Chromium");

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Model gallery" }),
  ).toBeVisible();

  // Wait until the worker is active and controls the page, and the
  // versioned precache contains the WASM binary.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Model gallery" }),
  ).toBeVisible();
  const precached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const precacheName = keys.find((key) =>
      key.startsWith("brepia-precache-"),
    );
    if (!precacheName) return { controlled: false, urls: [] as string[] };
    const cache = await caches.open(precacheName);
    const requests = await cache.keys();
    return {
      controlled: Boolean(navigator.serviceWorker.controller),
      urls: requests.map((request) => new URL(request.url).pathname),
    };
  });
  expect(precached.controlled).toBe(true);
  expect(
    precached.urls.some((url) => /\/assets\/openscad-[^/]+\.wasm$/.test(url)),
  ).toBe(true);
  expect(precached.urls).toContain("/index.html");
  expect(precached.urls).toContain("/libraries/BOSL2.zip");

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Model gallery" }),
    ).toBeVisible();
    await expect(page.getByLabel("Search models")).toBeVisible();

    // Deep links fall back to the cached prerendered page offline.
    await page.goto("/about");
    await expect(page.locator("body")).toContainText(/Brepia/i);
  } finally {
    await context.setOffline(false);
  }
});
