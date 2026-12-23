import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAllCachedModelThumbnails,
  getCachedModelThumbnail,
  getCachedModelThumbnailEntry,
  getCachedThumbnailRevision,
  MAX_CACHED_THUMBNAILS,
  saveCachedModelThumbnail,
  saveCachedThumbnailRevision,
} from "./localModelLibrary";

/**
 * Minimal in-memory IndexedDB fake for the thumbnail cache paths:
 * single-store get/put/delete/getAll(range) transactions.
 */
function createFakeIndexedDb() {
  const stores = new Map<string, Map<string, Record<string, unknown>>>([
    ["models", new Map()],
    ["cache", new Map()],
  ]);
  let opened = false;
  const keyPaths: Record<string, string> = { models: "id", cache: "key" };

  function open() {
    const request: {
      result?: unknown;
      error: Error | null;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
      onupgradeneeded: (() => void) | null;
    } = { error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      const fresh = !opened;
      opened = true;
      request.result = {
        objectStoreNames: { contains: (store: string) => stores.has(store) },
        createObjectStore() {},
        transaction(storeName: string) {
          const records = stores.get(storeName)!;
          const keyPath = keyPaths[storeName];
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
                get: (key: string) => run(() => records.get(key)),
                put: (value: Record<string, unknown>) =>
                  run(() => {
                    records.set(String(value[keyPath]), value);
                    return String(value[keyPath]);
                  }),
                delete: (key: string) =>
                  run(() => {
                    records.delete(key);
                    return undefined;
                  }),
                getAll: (range?: { lower: string; upper: string }) =>
                  run(() =>
                    [...records.values()].filter(
                      (value) =>
                        !range ||
                        (String(value[keyPath]) >= range.lower &&
                          String(value[keyPath]) <= range.upper),
                    ),
                  ),
              };
            },
          };
          return transaction;
        },
        close() {},
      };
      if (fresh) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }

  return { indexedDB: { open }, stores };
}

let fake: ReturnType<typeof createFakeIndexedDb>;

beforeEach(() => {
  fake = createFakeIndexedDb();
  vi.stubGlobal("indexedDB", fake.indexedDB);
  vi.stubGlobal("IDBKeyRange", {
    bound: (lower: string, upper: string) => ({ lower, upper }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const png = (bytes: number) =>
  new Blob([new Uint8Array(bytes)], { type: "image/png" });

describe("thumbnail cache", () => {
  it("serves the cached image only for the exact revision", async () => {
    await saveCachedModelThumbnail("built-in:box", "tree:v1", png(10));
    expect(
      await getCachedModelThumbnail("built-in:box", "tree:v1"),
    ).toBeInstanceOf(Blob);
    // A changed model has a new revision: no stale image is served,
    // the gallery re-renders once and saves under the new revision.
    expect(
      await getCachedModelThumbnail("built-in:box", "tree:v2"),
    ).toBeUndefined();
    await saveCachedModelThumbnail("built-in:box", "tree:v2", png(12));
    expect(
      (await getCachedModelThumbnail("built-in:box", "tree:v2"))?.size,
    ).toBe(12);
  });

  it("evicts the oldest thumbnails beyond the count cap", async () => {
    const cache = fake.stores.get("cache")!;
    // Seed directly with increasing ages to avoid 121 render saves.
    for (let index = 0; index < MAX_CACHED_THUMBNAILS; index += 1) {
      cache.set(`model-thumbnail:model-${index}`, {
        key: `model-thumbnail:model-${index}`,
        revision: "r",
        blob: png(4),
        updatedAt: index,
      });
    }
    await saveCachedModelThumbnail("model-new", "r", png(4));
    const keys = [...cache.keys()].filter((key) =>
      key.startsWith("model-thumbnail:"),
    );
    expect(keys).toHaveLength(MAX_CACHED_THUMBNAILS);
    expect(cache.has("model-thumbnail:model-0")).toBe(false);
    expect(cache.has("model-thumbnail:model-new")).toBe(true);
  });

  it("exposes stale entries and preloads all thumbnails in one read", async () => {
    await saveCachedModelThumbnail("built-in:box", "tree:v1", png(10));
    await saveCachedModelThumbnail("built-in:ball", "tree:v1", png(12));
    // A stale entry is still readable with its revision so the
    // gallery can show it while the current revision renders.
    const stale = await getCachedModelThumbnailEntry("built-in:box");
    expect(stale?.revision).toBe("tree:v1");
    expect(stale?.blob.size).toBe(10);
    const all = await getAllCachedModelThumbnails();
    expect([...all.keys()].sort()).toEqual(["built-in:ball", "built-in:box"]);
    expect(all.get("built-in:ball")?.blob.size).toBe(12);
  });

  it("prunes from the metadata index without reading image blobs back", async () => {
    const cache = fake.stores.get("cache")!;
    // Seed a full cache plus its index, as a returning visitor has.
    const entries = [];
    for (let index = 0; index < MAX_CACHED_THUMBNAILS; index += 1) {
      cache.set(`model-thumbnail:model-${index}`, {
        key: `model-thumbnail:model-${index}`,
        revision: "r",
        blob: png(4),
        updatedAt: index,
      });
      entries.push({
        key: `model-thumbnail:model-${index}`,
        size: 4,
        updatedAt: index,
      });
    }
    cache.set("thumbnail-cache-index", {
      key: "thumbnail-cache-index",
      entries,
    });
    await saveCachedModelThumbnail("model-new", "r", png(4));
    expect(cache.has("model-thumbnail:model-0")).toBe(false);
    expect(cache.has("model-thumbnail:model-new")).toBe(true);
    const index = cache.get("thumbnail-cache-index") as {
      entries: Array<{ key: string }>;
    };
    expect(index.entries).toHaveLength(MAX_CACHED_THUMBNAILS);
    expect(index.entries.some((entry) => entry.key.endsWith("model-new"))).toBe(true);
  });

  it("remembers a local model's content revision per updatedAt stamp", async () => {
    await saveCachedThumbnailRevision("upload:1", "2026-12-23T10:00:00Z", "abc");
    expect(
      await getCachedThumbnailRevision("upload:1", "2026-12-23T10:00:00Z"),
    ).toBe("abc");
    // After an edit the stamp changes and the revision is recomputed.
    expect(
      await getCachedThumbnailRevision("upload:1", "2026-12-23T11:00:00Z"),
    ).toBeUndefined();
  });
});
