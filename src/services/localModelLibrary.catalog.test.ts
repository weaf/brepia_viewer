import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBuiltInCatalog, loadBuiltInProject, type BuiltInModel } from "./localModelLibrary";

/**
 * Minimal in-memory IndexedDB fake covering the catalog paths:
 * open with upgrade and single-store get/put transactions.
 */
type FakeStore = { keyPath: string; records: Map<string, unknown> };

function createFakeIndexedDb() {
  const databases = new Map<string, { version: number; stores: Map<string, FakeStore> }>();

  function open(name: string, version = 1) {
    const request: {
      result?: unknown;
      error: Error | null;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
      onupgradeneeded: (() => void) | null;
    } = { error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      let database = databases.get(name);
      const needsUpgrade = !database || version > database.version;
      if (!database) {
        database = { version, stores: new Map() };
        databases.set(name, database);
      }
      const databaseRef = database;
      request.result = {
        objectStoreNames: {
          contains: (store: string) => databaseRef.stores.has(store),
        },
        createObjectStore(store: string, options: { keyPath: string }) {
          databaseRef.stores.set(store, {
            keyPath: options.keyPath,
            records: new Map(),
          });
        },
        transaction(storeName: string) {
          const store = databaseRef.stores.get(storeName);
          if (!store) throw new Error(`Unknown store ${storeName}`);
          let pending = 0;
          const transaction: {
            error: Error | null;
            oncomplete: (() => void) | null;
            onerror: (() => void) | null;
            onabort: (() => void) | null;
            objectStore: () => unknown;
          } = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore() {
              const run = <T>(produce: () => T) => {
                pending += 1;
                const inner: {
                  result?: T;
                  error: Error | null;
                  onsuccess: (() => void) | null;
                  onerror: (() => void) | null;
                } = { error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  inner.result = produce();
                  inner.onsuccess?.();
                  pending -= 1;
                  if (pending === 0) {
                    setTimeout(() => transaction.oncomplete?.(), 0);
                  }
                });
                return inner;
              };
              return {
                get: (key: string) =>
                  run(() => structuredClone(store.records.get(key))),
                put: (value: Record<string, unknown>) =>
                  run(() => {
                    store.records.set(
                      String(value[store.keyPath]),
                      structuredClone(value),
                    );
                    return String(value[store.keyPath]);
                  }),
              };
            },
          };
          return transaction;
        },
        close() {},
      };
      if (needsUpgrade) {
        database.version = version;
        request.onupgradeneeded?.();
      }
      request.onsuccess?.();
    });
    return request;
  }

  return {
    indexedDB: { open },
    seedCatalogCache(updatedAt: number, models: BuiltInModel[]) {
      const stores = new Map<string, FakeStore>([
        ["models", { keyPath: "id", records: new Map() }],
        ["cache", { keyPath: "key", records: new Map() }],
      ]);
      stores.get("cache")!.records.set("built-in-model-catalog-v2-customizer-json", {
        key: "built-in-model-catalog-v2-customizer-json",
        updatedAt,
        models,
      });
      databases.set("brepia-local-models", { version: 1, stores });
    },
  };
}

const cachedModel: BuiltInModel = {
  repositoryId: "parametric-designs",
  path: "Cached/cached.scad",
  name: "cached",
  category: "Parametric designs / Cached",
  size: 1,
  sha: "c".repeat(40),
  url: "https://example.com/cached.scad",
};

let fake: ReturnType<typeof createFakeIndexedDb>;

beforeEach(() => {
  fake = createFakeIndexedDb();
  vi.stubGlobal("indexedDB", fake.indexedDB);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const rateLimited = () =>
  vi.fn(async () => new Response("API rate limit exceeded", { status: 403 }));

describe("getBuiltInCatalog fallback", () => {
  it("serves the bundled snapshot when GitHub rate-limits a first visit", async () => {
    vi.stubGlobal("fetch", rateLimited());
    const result = await getBuiltInCatalog();
    expect(result.fromSnapshot).toBe(true);
    expect(result.fromCache).toBe(false);
    expect(result.models.length).toBeGreaterThan(20);
    expect(
      result.models.some((model) => model.path === "snowflake/snowflake.scad"),
    ).toBe(true);
  });

  it("serves the snapshot on network failure and on an empty answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect((await getBuiltInCatalog()).fromSnapshot).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ truncated: false, tree: [] }),
      ),
    );
    const empty = await getBuiltInCatalog();
    expect(empty.fromSnapshot).toBe(true);
    expect(empty.models.length).toBeGreaterThan(20);
  });

  it("serves the snapshot on a forced reload while rate-limited", async () => {
    vi.stubGlobal("fetch", rateLimited());
    const result = await getBuiltInCatalog(true);
    expect(result.fromSnapshot).toBe(true);
    expect(result.models.length).toBeGreaterThan(20);
  });

  it("lets a fresh API catalog win over the snapshot and caches it", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        truncated: false,
        tree: [
          {
            path: "New/brand_new.scad",
            type: "blob",
            size: 3,
            sha: "d".repeat(40),
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const fresh = await getBuiltInCatalog();
    expect(fresh.fromSnapshot).toBe(false);
    expect(fresh.fromCache).toBe(false);
    expect(fresh.models.map((model) => model.path)).toEqual([
      "New/brand_new.scad",
    ]);

    // The fresh catalog is now the local cache and is served without
    // another API call while it is under 24 hours old.
    const cached = await getBuiltInCatalog();
    expect(cached.fromCache).toBe(true);
    expect(cached.fromSnapshot).toBe(false);
    expect(cached.models.map((model) => model.path)).toEqual([
      "New/brand_new.scad",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("serves a fresh local cache without calling the API", async () => {
    fake.seedCatalogCache(Date.now(), [cachedModel]);
    const fetchMock = rateLimited();
    vi.stubGlobal("fetch", fetchMock);
    const result = await getBuiltInCatalog();
    expect(result.fromCache).toBe(true);
    expect(result.fromSnapshot).toBe(false);
    expect(result.models).toEqual([cachedModel]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forced reload bypasses caches and sees a model updated in the repo", async () => {
    // Yesterday's catalog is cached locally and still fresh (<24 h).
    fake.seedCatalogCache(Date.now(), [cachedModel]);
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        truncated: false,
        tree: [
          {
            path: "Cached/cached.scad",
            type: "blob",
            size: 2,
            sha: "e".repeat(40),
          },
          {
            path: "New/brand_new.scad",
            type: "blob",
            size: 3,
            sha: "d".repeat(40),
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    // Normal load serves the fresh cache without an API call…
    const before = await getBuiltInCatalog();
    expect(before.models.map((model) => model.sha)).toEqual([
      cachedModel.sha,
    ]);
    expect(fetchMock).not.toHaveBeenCalled();

    // …but Reload forces a network fetch (no-store, so neither the
    // browser nor the service worker can answer with the old tree)
    // and the updated + new models appear without clearing local data.
    const after = await getBuiltInCatalog(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store" });
    expect(after.fromCache).toBe(false);
    expect(after.models.map((model) => model.path).sort()).toEqual([
      "Cached/cached.scad",
      "New/brand_new.scad",
    ]);
    expect(
      after.models.find((model) => model.path === "Cached/cached.scad")?.sha,
    ).toBe("e".repeat(40));
  });


  it("shares only in-flight catalog checks and versions sources, includes and presets", async () => {
    const tree = "a".repeat(40);
    const scad = "b".repeat(40);
    const preset = "c".repeat(40);
    const fetchMock = vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      if (path.includes("/git/trees/")) return Response.json({
        sha: tree,
        tree: [
          { type: "blob", path: "A/sample.scad", sha: scad, size: 100 },
          { type: "blob", path: "A/sample.json", sha: preset, size: 100 },
        ],
      });
      if (path.endsWith(".json")) return Response.json({
        fileFormatVersion: "1", parameterSets: { Standard: { width: "9" } },
      });
      if (path.endsWith("part.scad")) return new Response("module part() { cube(1); }");
      return new Response("width = 4;\ninclude <part.scad>\npart();");
    });
    vi.stubGlobal("fetch", fetchMock);
    const [result] = await Promise.all([getBuiltInCatalog(true), getBuiltInCatalog(true)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.has("refresh")).toBe(true);
    await getBuiltInCatalog(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const loaded = await loadBuiltInProject(result.models[0]);
    expect(loaded.savedVariants?.parameterSets.Standard.width).toBe("9");
    expect(fetchMock.mock.calls.slice(2).map(([url]) => {
      const parsed = new URL(url);
      return [parsed.pathname.split("/").pop(), parsed.searchParams.get("rev")];
    })).toEqual([["sample.scad", scad], ["part.scad", tree], ["sample.json", preset]]);
  });

  it("prefers a stale cache that is newer than the snapshot", async () => {
    // Far-future clock: the cache is stale (>24 h) but still newer than
    // the snapshot baked into this build.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2030-01-02T00:00:00Z"));
    fake.seedCatalogCache(Date.now() - 25 * 60 * 60 * 1000, [cachedModel]);
    vi.stubGlobal("fetch", rateLimited());
    const result = await getBuiltInCatalog();
    expect(result.fromCache).toBe(true);
    expect(result.fromSnapshot).toBe(false);
    expect(result.models).toEqual([cachedModel]);
  });
});
