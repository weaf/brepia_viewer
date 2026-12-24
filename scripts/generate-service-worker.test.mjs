import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildPrecacheManifest,
  generateServiceWorker,
  isPrecacheable,
  renderServiceWorker,
  resolvePublicDir,
} from "./generate-service-worker.mjs";

async function fixturePublicDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "brepia-sw-"));
  await mkdir(path.join(dir, "assets"), { recursive: true });
  await mkdir(path.join(dir, "libraries"), { recursive: true });
  await mkdir(path.join(dir, "about"), { recursive: true });
  await writeFile(path.join(dir, "index.html"), "<html>shell</html>");
  await writeFile(path.join(dir, "about", "index.html"), "<html>about</html>");
  await writeFile(path.join(dir, "assets", "index-abc123.js"), "js");
  await writeFile(path.join(dir, "assets", "index-abc123.js.map"), "{}");
  await writeFile(path.join(dir, "assets", "openscad-def456.wasm"), "wasm");
  await writeFile(path.join(dir, "libraries", "BOSL2.zip"), "zip");
  await writeFile(path.join(dir, "site.webmanifest"), "{}");
  await writeFile(path.join(dir, "robots.txt"), "User-agent: *");
  await writeFile(path.join(dir, "sw.js"), "stale worker");
  return dir;
}

describe("isPrecacheable", () => {
  it("keeps app shell, assets, wasm and libraries", () => {
    expect(isPrecacheable("index.html")).toBe(true);
    expect(isPrecacheable("assets/openscad-def456.wasm")).toBe(true);
    expect(isPrecacheable("libraries/BOSL2.zip")).toBe(true);
    expect(isPrecacheable("city.hdr")).toBe(true);
  });

  it("excludes sourcemaps, crawler files and the worker itself", () => {
    expect(isPrecacheable("assets/index-abc123.js.map")).toBe(false);
    expect(isPrecacheable("robots.txt")).toBe(false);
    expect(isPrecacheable("sitemap.xml")).toBe(false);
    expect(isPrecacheable("sw.js")).toBe(false);
  });
});

describe("buildPrecacheManifest", () => {
  it("lists relative precache URLs sorted, without excluded files", async () => {
    const dir = await fixturePublicDir();
    const manifest = await buildPrecacheManifest(dir);
    expect(manifest.precacheUrls).toEqual([
      "about/index.html",
      "assets/index-abc123.js",
      "assets/openscad-def456.wasm",
      "index.html",
      "libraries/BOSL2.zip",
      "site.webmanifest",
    ]);
    expect(manifest.version).toMatch(/^[0-9a-f]{12}$/);
    expect(manifest.totalBytes).toBeGreaterThan(0);
  });

  it("changes version when any precached file changes", async () => {
    const dir = await fixturePublicDir();
    const before = await buildPrecacheManifest(dir);
    await writeFile(path.join(dir, "assets", "index-abc123.js"), "js v2");
    const after = await buildPrecacheManifest(dir);
    expect(after.version).not.toBe(before.version);
  });

  it("keeps the same version for identical output", async () => {
    const dir = await fixturePublicDir();
    const first = await buildPrecacheManifest(dir);
    const second = await buildPrecacheManifest(dir);
    expect(second.version).toBe(first.version);
  });
});

describe("renderServiceWorker", () => {
  const source = renderServiceWorker({
    version: "abc123def456",
    precacheUrls: ["index.html", "assets/openscad-def456.wasm"],
  });

  it("embeds the versioned cache names and precache list", () => {
    expect(source).toContain('const VERSION = "abc123def456"');
    expect(source).toContain('"brepia-precache-" + VERSION');
    expect(source).toContain('"assets/openscad-def456.wasm"');
  });

  it("does not skipWaiting on install, only via message", () => {
    const install = source.slice(
      source.indexOf('"install"'),
      source.indexOf('"activate"'),
    );
    expect(install).not.toContain("self.skipWaiting");
    expect(source).toContain('"SKIP_WAITING"');
  });

  it("cleans old caches on activate and handles navigations network-first", () => {
    expect(source).toContain("caches.delete(key)");
    expect(source).toContain('request.mode === "navigate"');
    expect(source).toContain("raw.githubusercontent.com");
  });
});

describe("generateServiceWorker", () => {
  it("writes sw.js into the public directory", async () => {
    const dir = await fixturePublicDir();
    const result = await generateServiceWorker(dir);
    const written = await readFile(path.join(dir, "sw.js"), "utf8");
    expect(written).toContain(result.version);
    expect(result.target).toBe(path.join(dir, "sw.js"));
  });
});

describe("resolvePublicDir", () => {
  it("prefers an explicit directory", () => {
    expect(resolvePublicDir("/tmp/out", {})).toBe("/tmp/out");
  });

  it("mirrors the stable-artifact layout from vite.config.ts", () => {
    expect(
      resolvePublicDir(undefined, { BREPIA_PUBLIC_ARTIFACT_DIR: "/tmp/art" }),
    ).toBe("/tmp/art/nitro/public");
  });

  it("defaults to the Nitro public output", () => {
    expect(resolvePublicDir(undefined, {})).toBe(
      path.resolve(".output/public"),
    );
  });
});

// Execute the generated worker against fake Cache Storage / fetch so the
// fetch strategies are proven without a browser (CI also runs the real
// offline flow in tests/e2e/offline.spec.ts).
function makeWorker(fetchImpl, putImpl) {
  const scope = "https://viewer.example/";
  const stores = new Map();
  const keyOf = (request) =>
    new URL(typeof request === "string" ? request : request.url, scope).href;
  const openStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const entries = stores.get(name);
    return {
      entries,
      addAll: async (urls) => {
        for (const url of urls) {
          entries.set(keyOf(url), new Response(`precached ${url}`));
        }
      },
      add: async (url) => {
        entries.set(keyOf(url), new Response("shell"));
      },
      put: async (request, response) => {
        if (putImpl) await putImpl();
        entries.set(keyOf(request), response);
      },
      match: async (request) => entries.get(keyOf(request)),
      keys: async () =>
        [...entries.keys()].map((url) => ({ url })),
      delete: async (request) => entries.delete(keyOf(request)),
    };
  };
  const caches = {
    open: async (name) => openStore(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (request) => {
      for (const entries of stores.values()) {
        const hit = entries.get(keyOf(request));
        if (hit) return hit;
      }
      return undefined;
    },
  };
  const listeners = {};
  const self = {
    location: { origin: "https://viewer.example" },
    registration: { scope },
    clients: { claim: vi.fn(async () => {}) },
    skipWaiting: vi.fn(),
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
  };
  const source = renderServiceWorker({
    version: "testversion1",
    precacheUrls: ["index.html", "assets/openscad-x.wasm"],
  });
  new Function("self", "caches", "fetch", source)(self, caches, fetchImpl);
  const dispatch = async (type, event = {}) => {
    const waits = [];
    let response;
    listeners[type]({
      waitUntil: (promise) => waits.push(promise),
      respondWith: (promise) => {
        response = promise;
      },
      ...event,
    });
    await Promise.all(waits);
    return response ? await response : undefined;
  };
  // Like dispatch, but hands back the response promise without
  // waiting for waitUntil work, so tests can prove a response is not
  // blocked behind background cache writes.
  const dispatchRaw = (type, event = {}) => {
    const waits = [];
    let response;
    listeners[type]({
      waitUntil: (promise) => waits.push(promise),
      respondWith: (promise) => {
        response = promise;
      },
      ...event,
    });
    return { response, waits };
  };
  const request = (url, mode = "cors") => ({
    url,
    method: "GET",
    mode,
    headers: new Headers(),
  });
  return { self, stores, dispatch, dispatchRaw, request };
}

describe("generated service worker runtime", () => {
  it("precaches on install without skipWaiting, cleans old caches on activate", async () => {
    const worker = makeWorker(vi.fn(async () => new Response("net")));
    worker.stores.set("brepia-precache-old", new Map());
    worker.stores.set("brepia-models-v1", new Map());
    await worker.dispatch("install");
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
    const precache = worker.stores.get("brepia-precache-testversion1");
    expect([...precache.keys()]).toContain(
      "https://viewer.example/assets/openscad-x.wasm",
    );
    await worker.dispatch("activate");
    expect(worker.stores.has("brepia-precache-old")).toBe(false);
    expect(worker.stores.has("brepia-models-v1")).toBe(true);
    expect(worker.self.clients.claim).toHaveBeenCalled();
  });

  it("serves the cached shell for offline navigations", async () => {
    const worker = makeWorker(
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    await worker.dispatch("install");
    const response = await worker.dispatch("fetch", {
      request: worker.request("https://viewer.example/editor", "navigate"),
    });
    expect(await response.text()).toBe("shell");
  });

  it("is cache-first for same-origin assets", async () => {
    const fetchImpl = vi.fn(async () => new Response("from network"));
    const worker = makeWorker(fetchImpl);
    await worker.dispatch("install");
    const response = await worker.dispatch("fetch", {
      request: worker.request(
        "https://viewer.example/assets/openscad-x.wasm",
      ),
    });
    expect(await response.text()).toBe(
      "precached assets/openscad-x.wasm",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("caches built-in model data but never intercepts user URL imports", async () => {
    const fetchImpl = vi.fn(async () => new Response("scad source"));
    const worker = makeWorker(fetchImpl);
    const model = await worker.dispatch("fetch", {
      request: worker.request(
        "https://raw.githubusercontent.com/Noty-design/Parametric-designs/main/a.scad",
      ),
    });
    expect(await model.text()).toBe("scad source");
    expect(worker.stores.get("brepia-models-v1").size).toBe(1);

    let intercepted = false;
    const other = makeWorker(fetchImpl);
    await other.dispatch("fetch", {
      request: other.request("https://example.com/user-model.scad"),
      respondWith: () => {
        intercepted = true;
      },
    });
    expect(intercepted).toBe(false);
  });

  it("serves updated model data from the network, cache only offline", async () => {
    // Regression: stale-while-revalidate answered Reload with the old
    // tree/source while the fresh copy only landed in the cache, so
    // repository updates stayed invisible until local data was cleared.
    let online = true;
    let version = 1;
    const fetchImpl = vi.fn(async () => {
      if (!online) throw new Error("offline");
      return new Response(`model v${version}`);
    });
    const worker = makeWorker(fetchImpl);
    const raw =
      "https://raw.githubusercontent.com/Noty-design/Parametric-designs/main/a.scad";
    const tree =
      "https://api.github.com/repos/Noty-design/Parametric-designs/git/trees/main?recursive=1";

    const first = await worker.dispatch("fetch", {
      request: worker.request(raw),
    });
    expect(await first.text()).toBe("model v1");
    await worker.dispatch("fetch", { request: worker.request(tree) });

    // The repository updates; the very next fetch (Reload, reopening
    // the model) must see v2, not the cached v1.
    version = 2;
    const reloaded = await worker.dispatch("fetch", {
      request: worker.request(raw),
    });
    expect(await reloaded.text()).toBe("model v2");
    const reloadedTree = await worker.dispatch("fetch", {
      request: worker.request(tree),
    });
    expect(await reloadedTree.text()).toBe("model v2");

    // Offline, the last fetched copy is served instead of failing.
    online = false;
    const offline = await worker.dispatch("fetch", {
      request: worker.request(raw),
    });
    expect(await offline.text()).toBe("model v2");
  });

  it("answers model data before the background cache write finishes", async () => {
    let releasePut;
    const putGate = new Promise((resolve) => {
      releasePut = resolve;
    });
    const worker = makeWorker(
      vi.fn(async () => new Response("scad source")),
      () => putGate,
    );
    const { response, waits } = worker.dispatchRaw("fetch", {
      request: worker.request(
        "https://raw.githubusercontent.com/Noty-design/Parametric-designs/main/a.scad",
      ),
    });
    // The response resolves while cache.put is still pending; the
    // copy lands via waitUntil once released.
    const answered = await response;
    expect(await answered.text()).toBe("scad source");
    expect(worker.stores.get("brepia-models-v1").size).toBe(0);
    releasePut();
    await Promise.all(waits);
    expect(worker.stores.get("brepia-models-v1").size).toBe(1);
  });

  it("serves staged downloads with their filename, even as navigations", async () => {
    // Regression: mobile browsers that ignore the anchor download
    // attribute for blob: URLs saved exports as a bare UUID with no
    // extension. The page stages the file under a same-origin URL
    // ending in the real filename; the worker must answer it (the
    // click can arrive as a navigation, possibly with Range)
    // instead of the app shell or the network.
    const fetchImpl = vi.fn(async () => new Response("from network"));
    const worker = makeWorker(fetchImpl);
    const url =
      "https://viewer.example/__brepia-download/abc-123/pokemon_ball.3mf";
    worker.stores.set(
      "brepia-downloads-v1",
      new Map([
        [
          url,
          new Response("3mf-bytes", {
            headers: {
              "Content-Type": "model/3mf",
              "Content-Disposition":
                'attachment; filename="pokemon_ball.3mf"',
            },
          }),
        ],
      ]),
    );
    const request = worker.request(url, "navigate");
    request.headers = new Headers({ range: "bytes=0-" });
    const response = await worker.dispatch("fetch", { request });
    expect(await response.text()).toBe("3mf-bytes");
    expect(response.headers.get("content-disposition")).toContain(
      'filename="pokemon_ball.3mf"',
    );
    expect(fetchImpl).not.toHaveBeenCalled();

    // Activation cleanup must not delete a pending download.
    await worker.dispatch("activate");
    expect(worker.stores.has("brepia-downloads-v1")).toBe(true);

    // An expired staging answers 404, never the app shell.
    const expired = await worker.dispatch("fetch", {
      request: worker.request(
        "https://viewer.example/__brepia-download/gone/box.stl",
        "navigate",
      ),
    });
    expect(expired.status).toBe(404);
  });

  it("skipWaiting only when the page asks for the update", async () => {
    const worker = makeWorker(vi.fn(async () => new Response("net")));
    await worker.dispatch("message", { data: { type: "OTHER" } });
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
    await worker.dispatch("message", { data: { type: "SKIP_WAITING" } });
    expect(worker.self.skipWaiting).toHaveBeenCalledTimes(1);
  });
});
