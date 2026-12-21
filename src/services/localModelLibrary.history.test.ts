import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenScadProject } from "@shared/openScadProject";
import {
  clearLocalModelData,
  deleteProjectSnapshot,
  getLocalModels,
  getStoredModel,
  listProjectHistory,
  removeUploadedModel,
  restoreProjectSnapshot,
  saveLocalModel,
  saveLocalModelCopies,
  type LocalModelRecord,
} from "./localModelLibrary";
import {
  MAX_PROJECT_SNAPSHOTS,
  createProjectSnapshot,
} from "@/lib/projectHistory";

/**
 * Minimal in-memory IndexedDB fake covering exactly the operations
 * localModelLibrary uses: open with upgrade, single-store transactions,
 * put/add/get/getAll (with key range)/delete/clear. Values are
 * structured-cloned like real IndexedDB.
 */
type FakeStore = { keyPath: string; records: Map<string, unknown> };
type FakeDatabase = { version: number; stores: Map<string, FakeStore> };

function createFakeIndexedDb() {
  const databases = new Map<string, FakeDatabase>();
  let failHistoryPuts = false;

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
      const handle = {
        objectStoreNames: {
          contains: (store: string) => databaseRef.stores.has(store),
        },
        createObjectStore(store: string, options: { keyPath: string }) {
          databaseRef.stores.set(store, {
            keyPath: options.keyPath,
            records: new Map(),
          });
        },
        transaction(storeNames: string | string[]) {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          let pending = 0;
          let completed = false;
          const transaction: {
            error: Error | null;
            oncomplete: (() => void) | null;
            onerror: (() => void) | null;
            onabort: (() => void) | null;
            objectStore: (store: string) => unknown;
          } = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore(storeName: string) {
              if (!names.includes(storeName)) {
                throw new Error(`Store ${storeName} not in transaction`);
              }
              const store = databaseRef.stores.get(storeName);
              if (!store) throw new Error(`Unknown store ${storeName}`);
              const run = <T>(produce: () => T) => {
                pending += 1;
                const request: {
                  result?: T;
                  error: Error | null;
                  onsuccess: (() => void) | null;
                  onerror: (() => void) | null;
                } = { error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  try {
                    request.result = produce();
                  } catch (error) {
                    request.error = error as Error;
                    transaction.error = request.error;
                    request.onerror?.();
                    pending -= 1;
                    if (!completed) {
                      completed = true;
                      transaction.onabort?.();
                    }
                    return;
                  }
                  request.onsuccess?.();
                  pending -= 1;
                  maybeComplete();
                });
                return request;
              };
              const keyOf = (value: Record<string, unknown>) =>
                String(value[store.keyPath]);
              return {
                put: (value: Record<string, unknown>) =>
                  run(() => {
                    if (
                      failHistoryPuts &&
                      typeof value.key === "string" &&
                      value.key.startsWith("model-history:")
                    ) {
                      throw new DOMException("Quota exceeded", "QuotaExceededError");
                    }
                    store.records.set(keyOf(value), structuredClone(value));
                    return keyOf(value);
                  }),
                add: (value: Record<string, unknown>) =>
                  run(() => {
                    if (store.records.has(keyOf(value))) {
                      throw new DOMException("Key exists", "ConstraintError");
                    }
                    store.records.set(keyOf(value), structuredClone(value));
                    return keyOf(value);
                  }),
                get: (key: string) =>
                  run(() => structuredClone(store.records.get(key))),
                getAll: (range?: { lower: string; upper: string }) =>
                  run(() =>
                    [...store.records.entries()]
                      .filter(
                        ([key]) =>
                          !range || (key >= range.lower && key <= range.upper),
                      )
                      .map(([, value]) => structuredClone(value)),
                  ),
                delete: (key: string) =>
                  run(() => {
                    store.records.delete(key);
                    return undefined;
                  }),
                clear: () =>
                  run(() => {
                    store.records.clear();
                    return undefined;
                  }),
              };
            },
          };
          const maybeComplete = () => {
            setTimeout(() => {
              if (!completed && pending === 0) {
                completed = true;
                transaction.oncomplete?.();
              }
            }, 0);
          };
          maybeComplete();
          return transaction;
        },
        close() {},
      };
      request.result = handle;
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
    databases,
    setFailHistoryPuts(value: boolean) {
      failHistoryPuts = value;
    },
  };
}

function project(width: number): OpenScadProject {
  return {
    schemaVersion: 1,
    entrypointPath: "model.scad",
    files: [
      {
        path: "model.scad",
        content: `width = ${width}; // [1:100]\ncube(width);\n`,
      },
    ],
  };
}

function record(width: number, id = "upload:test"): LocalModelRecord {
  return {
    id,
    name: "Test model",
    origin: "upload",
    project: project(width),
    assetBlobs: {},
    updatedAt: new Date().toISOString(),
  };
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

describe("version history in local model storage", () => {
  it("snapshots automatically on save and deduplicates identical saves", async () => {
    await saveLocalModel(record(10));
    await saveLocalModel(record(10)); // Save pressed without changes.
    await saveLocalModel(record(20));

    const history = await listProjectHistory("upload:test");
    expect(history).toHaveLength(2);
    expect(history[0].parameters).toEqual({ width: "20" });
    expect(history[0].reason).toBe("save");
    expect(history[1].parameters).toEqual({ width: "10" });
  });

  it(`prunes history to ${MAX_PROJECT_SNAPSHOTS} snapshots per project`, async () => {
    for (let width = 1; width <= MAX_PROJECT_SNAPSHOTS + 5; width += 1) {
      await saveLocalModel(record(width));
    }
    const history = await listProjectHistory("upload:test");
    expect(history).toHaveLength(MAX_PROJECT_SNAPSHOTS);
    expect(history[0].parameters.width).toBe(String(MAX_PROJECT_SNAPSHOTS + 5));
    expect(history.at(-1)!.parameters.width).toBe("6");
  });

  it("keeps histories of different projects separate", async () => {
    await saveLocalModel(record(10, "upload:one"));
    await saveLocalModel(record(20, "upload:two"));
    expect(await listProjectHistory("upload:one")).toHaveLength(1);
    expect((await listProjectHistory("upload:two"))[0].parameters.width).toBe(
      "20",
    );
  });

  it("restores a version and snapshots the pre-restore state first", async () => {
    await saveLocalModel(record(10));
    await saveLocalModel({
      ...record(20),
      savedVariants: {
        originalParameters: { width: "10" },
        parameterSets: { Large: { width: "20" } },
        activeName: "Large",
      },
    });
    const history = await listProjectHistory("upload:test");
    const firstVersion = history.at(-1)!;

    const restored = await restoreProjectSnapshot(
      "upload:test",
      firstVersion.id,
    );
    expect(restored.project.files[0].content).toContain("width = 10");
    expect(restored.savedVariants).toBeUndefined();
    expect((await getStoredModel("upload:test"))!.project).toEqual(
      restored.project,
    );

    const after = await listProjectHistory("upload:test");
    // Newest is the restored state. The pre-restore state (width 20) was
    // already the newest snapshot, so deduplication kept that entry instead
    // of adding a copy; either way the restore can be undone from history.
    expect(after[0].reason).toBe("restore");
    expect(after[0].parameters.width).toBe("10");
    expect(after[1].parameters.width).toBe("20");
    expect(after[1].savedVariants?.activeName).toBe("Large");
  });

  it("adds a before-restore snapshot when current state is not in history", async () => {
    await saveLocalModel(record(10));
    await saveLocalModel(record(20));
    // Current state moves to width 30 without a snapshot (history write
    // failed during that save), so it is not yet in the history.
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fake.setFailHistoryPuts(true);
    await saveLocalModel(record(30));
    fake.setFailHistoryPuts(false);

    const firstVersion = (await listProjectHistory("upload:test")).at(-1)!;
    await restoreProjectSnapshot("upload:test", firstVersion.id);

    const after = await listProjectHistory("upload:test");
    expect(after[0].reason).toBe("restore");
    expect(after[0].parameters.width).toBe("10");
    expect(after[1].reason).toBe("before-restore");
    expect(after[1].parameters.width).toBe("30");
  });

  it("aborts the restore when the pre-restore snapshot cannot be stored", async () => {
    await saveLocalModel(record(10));
    await saveLocalModel(record(20));
    const firstVersion = (await listProjectHistory("upload:test")).at(-1)!;
    // Make the current state differ from the newest snapshot so the
    // pre-restore snapshot is a real write: save width 30 while history
    // writes fail (the project save itself still succeeds).
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fake.setFailHistoryPuts(true);
    await saveLocalModel(record(30));
    const current = await getStoredModel("upload:test");
    await expect(
      restoreProjectSnapshot("upload:test", firstVersion.id),
    ).rejects.toThrow();
    fake.setFailHistoryPuts(false);
    // Nothing was restored.
    expect((await getStoredModel("upload:test"))!.project).toEqual(
      current!.project,
    );
  });

  it("still saves the project when the snapshot write fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fake.setFailHistoryPuts(true);
    await expect(saveLocalModel(record(10))).resolves.toBeUndefined();
    fake.setFailHistoryPuts(false);
    expect(await getLocalModels()).toHaveLength(1);
    expect(await listProjectHistory("upload:test")).toHaveLength(0);
  });

  it("deletes a single history entry without touching the project", async () => {
    await saveLocalModel(record(10));
    await saveLocalModel(record(20));
    await saveLocalModel(record(30, "upload:other"));
    const history = await listProjectHistory("upload:test");
    expect(history).toHaveLength(2);
    const oldest = history.at(-1)!;

    await expect(
      deleteProjectSnapshot("upload:test", oldest.id),
    ).resolves.toBe(true);
    const after = await listProjectHistory("upload:test");
    expect(after).toHaveLength(1);
    expect(after[0].parameters.width).toBe("20");
    // The current project and other projects' histories are untouched.
    expect((await getStoredModel("upload:test"))!.project).toEqual(
      project(20),
    );
    expect(await listProjectHistory("upload:other")).toHaveLength(1);

    // Deleting again (or an unknown id) is a reported no-op, not an error.
    await expect(
      deleteProjectSnapshot("upload:test", oldest.id),
    ).resolves.toBe(false);
    await expect(
      deleteProjectSnapshot("upload:test", "no-such-snapshot"),
    ).resolves.toBe(false);
    expect(await listProjectHistory("upload:test")).toHaveLength(1);
  });

  it("deletes history with the model and on clear local data", async () => {
    await saveLocalModel(record(10));
    await removeUploadedModel("upload:test");
    expect(await listProjectHistory("upload:test")).toHaveLength(0);

    await saveLocalModel(record(30));
    expect(await listProjectHistory("upload:test")).toHaveLength(1);
    await clearLocalModelData();
    expect(await listProjectHistory("upload:test")).toHaveLength(0);
    expect(await getLocalModels()).toHaveLength(0);
  });

  it("works against a pre-existing version 1 database without migration", async () => {
    // Simulate a database created by the previous app version: models and
    // cache stores only, with an existing project and cache entries.
    fake.databases.set("brepia-local-models", {
      version: 1,
      stores: new Map([
        [
          "models",
          {
            keyPath: "id",
            records: new Map([["upload:old", record(7, "upload:old")]]),
          },
        ],
        [
          "cache",
          {
            keyPath: "key",
            records: new Map([
              ["last-opened-local-model", { key: "last-opened-local-model", modelId: "upload:old" }],
            ]),
          },
        ],
      ]),
    });

    expect((await getLocalModels()).map((model) => model.id)).toEqual([
      "upload:old",
    ]);
    await saveLocalModel(record(8, "upload:old"));
    expect(await listProjectHistory("upload:old")).toHaveLength(1);
    // No version bump: the database is still version 1 with the same stores.
    const database = fake.databases.get("brepia-local-models")!;
    expect(database.version).toBe(1);
    expect([...database.stores.keys()].sort()).toEqual(["cache", "models"]);
  });

  it("restores backup copies with their history without touching existing history", async () => {
    await saveLocalModel(record(10));
    const existingBefore = await listProjectHistory("upload:test");
    expect(existingBefore).toHaveLength(1);

    const copy = record(20, "upload:restored-copy");
    const snapshot = createProjectSnapshot({
      id: "restored-snapshot",
      modelId: copy.id,
      createdAt: "2026-01-01T00:00:00.000Z",
      reason: "save",
      project: project(15),
    });
    await saveLocalModelCopies([{ record: copy, history: [snapshot] }]);

    const restoredHistory = await listProjectHistory("upload:restored-copy");
    expect(restoredHistory).toHaveLength(1);
    expect(restoredHistory[0].parameters).toEqual({ width: "15" });
    // The pre-existing project's history is exactly as before the restore.
    expect(await listProjectHistory("upload:test")).toEqual(existingBefore);
    // Restored history is restorable onto the copy.
    const restored = await restoreProjectSnapshot(
      "upload:restored-copy",
      "restored-snapshot",
    );
    expect(restored.project.files[0].content).toContain("width = 15");

    // Re-importing the same copy identity aborts instead of overwriting,
    // and history addressed to another model is refused outright.
    await expect(
      saveLocalModelCopies([{ record: copy, history: [snapshot] }]),
    ).rejects.toThrow();
    await expect(
      saveLocalModelCopies([{
        record: record(30, "upload:another-copy"),
        history: [{ ...snapshot, modelId: "upload:test" }],
      }]),
    ).rejects.toThrow(/new upload identities/);
    expect(await getStoredModel("upload:another-copy")).toBeUndefined();
    expect(await listProjectHistory("upload:test")).toEqual(existingBefore);
  });
});
