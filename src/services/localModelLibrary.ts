import {
  OPENSCAD_PROJECT_MAX_ASSETS,
  OPENSCAD_PROJECT_MAX_ASSET_BYTES,
  OPENSCAD_PROJECT_MAX_FILES,
  OPENSCAD_PROJECT_MAX_TOTAL_ASSET_BYTES,
  OPENSCAD_PROJECT_MAX_TOTAL_BYTES,
  isOpenScadProjectAssetPathSupportedForKind,
  normalizeOpenScadProject,
  openScadProjectAssetMediaTypeForPath,
  type OpenScadProject,
  type OpenScadProjectAsset,
} from "@shared/openScadProject";
import {
  collectOpenScadProjectAssetReferences,
  collectOpenScadProjectSourceReferences,
  resolveOpenScadProjectReference,
  validateOpenScadProjectAssetReferences,
  validateOpenScadProjectSourceReferences,
} from "@shared/openScadProjectReferences";
import { OPENSCAD_MAX_SOURCE_BYTES } from "@/lib/openScadLimits";
import { createUuid } from "@/lib/uuid";
import { requestPersistentStorage } from "@/lib/storageStatus";
import { captureCustomizerValues, parseOpenScadPresetJson, type SavedVariants } from "@/lib/openScadPresets";
import {
  buildBuiltInModels,
  getCatalogSnapshot,
  type BuiltInModel,
} from "@/lib/builtInCatalog";
import {
  createProjectSnapshot,
  parseStoredProjectSnapshot,
  planSnapshotRetention,
  sortProjectSnapshots,
  validateSnapshotForRestore,
  type ProjectSnapshot,
  type ProjectSnapshotReason,
} from "@/lib/projectHistory";
import type { ScadFolderAssetInput } from "@/lib/scadImport";
import type { LocalProjectBackupEntry } from "@/lib/localProjectBackup";
import {
  getModelRepositories,
  getModelRepository,
  modelRepositoryApiTreeUrl,
  modelRepositoryCacheKey,
  modelRepositoryRawUrl,
  type ModelRepositoryConfig,
} from "@/lib/modelRepositories";

export const BUILT_IN_MODELS_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

const DEFAULT_REPOSITORY_ID = "parametric-designs";
const DEFAULT_CATALOG_KEY = "built-in-model-catalog-v2-customizer-json";
// Preview builds get their own IndexedDB database. Production retains the exact
// pre-existing name so no local models are migrated, reset or shared with tests.
const DATABASE_NAME =
  import.meta.env.VITE_PREVIEW_STORAGE_NAMESPACE === "pr10"
    ? "brepia-local-models-preview-pr10"
    : import.meta.env.VITE_PREVIEW_STORAGE_NAMESPACE === "orcaparts16"
      ? "brepia-local-models-preview-orcaparts16"
      : "brepia-local-models";
const DATABASE_VERSION = 1;
const MODEL_STORE = "models";
const CACHE_STORE = "cache";
const LAST_OPENED_MODEL_KEY = "last-opened-local-model";
const BUNDLED_LIBRARY_ROOTS = new Set(["BOSL", "BOSL2", "MCAD"]);

export type { BuiltInModel } from "@/lib/builtInCatalog";

export type LocalModelRecord = {
  id: string;
  name: string;
  origin: "upload" | "built-in";
  project: OpenScadProject;
  assetBlobs: Record<string, Blob>;
  updatedAt: string;
  sourcePath?: string;
  sourceRepositoryId?: string;
  sourceSha?: string;
  sourcePresetSha?: string;
  sourceRevision?: string;
  baseVariants?: SavedVariants;
  baseProject?: OpenScadProject;
  savedVariants?: SavedVariants;
};

type CatalogCache = {
  key: string;
  updatedAt: number;
  models: BuiltInModel[];
};

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("This browser does not support local model storage."),
    );
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(MODEL_STORE)) {
        database.createObjectStore(MODEL_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(CACHE_STORE)) {
        database.createObjectStore(CACHE_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open local model storage."));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let result: T;
    let settled = false;
    const fail = (error: DOMException | Error | null) => {
      if (settled) return;
      settled = true;
      database.close();
      reject(error ?? new Error("Local model storage transaction failed."));
    };

    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(storeName, mode);
      const request = run(transaction.objectStore(storeName));
      request.onsuccess = () => {
        result = request.result;
      };
      request.onerror = () => {
        fail(request.error ?? new Error("Local model storage failed."));
      };
    } catch (error) {
      database.close();
      reject(error);
      return;
    }

    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      database.close();
      resolve(result);
    };
    transaction.onabort = () => fail(transaction.error);
    transaction.onerror = () => fail(transaction.error);
  });
}

export async function getLocalModels(): Promise<LocalModelRecord[]> {
  const records = await withStore(MODEL_STORE, "readonly", (store) =>
    store.getAll(),
  );
  return (records as LocalModelRecord[])
    .filter((record) => record.origin === "upload")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

/** Includes saved working copies of built-in models as well as uploads. */
export async function getAllSavedModels(): Promise<LocalModelRecord[]> {
  const records = await withStore(MODEL_STORE, "readonly", (store) =>
    store.getAll(),
  );
  return (records as LocalModelRecord[]).sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt),
  );
}

export async function getStoredModel(
  id: string,
): Promise<LocalModelRecord | undefined> {
  return (await withStore(MODEL_STORE, "readonly", (store) =>
    store.get(id),
  )) as LocalModelRecord | undefined;
}

export interface CachedModelThumbnail {
  blob: Blob;
  revision: string;
}

/**
 * The stored thumbnail whatever revision it was rendered from. The
 * gallery shows a stale entry immediately while the current revision
 * renders, instead of dropping back to a placeholder for a model it
 * already has a picture of (renderer upgrades, repository updates).
 */
export async function getCachedModelThumbnailEntry(
  modelId: string,
): Promise<CachedModelThumbnail | undefined> {
  const cached = (await withStore(CACHE_STORE, "readonly", (store) =>
    store.get(`model-thumbnail:${modelId}`),
  )) as { revision?: unknown; blob?: unknown } | undefined;
  return typeof cached?.revision === "string" && cached.blob instanceof Blob
    ? { blob: cached.blob, revision: cached.revision }
    : undefined;
}

export async function getCachedModelThumbnail(
  modelId: string,
  revision: string,
): Promise<Blob | undefined> {
  const cached = await getCachedModelThumbnailEntry(modelId);
  return cached?.revision === revision ? cached.blob : undefined;
}

const THUMBNAIL_KEY_PREFIX = "model-thumbnail:";

/**
 * Every cached thumbnail in one IndexedDB read, keyed by model id.
 * The gallery preloads these when the catalog arrives so cards below
 * the fold already show their image when scrolled to, instead of
 * each card paying its own database open + read on intersection.
 */
export async function getAllCachedModelThumbnails(): Promise<
  Map<string, CachedModelThumbnail>
> {
  const entries = (await withStore(CACHE_STORE, "readonly", (store) =>
    store.getAll(
      IDBKeyRange.bound(
        THUMBNAIL_KEY_PREFIX,
        THUMBNAIL_KEY_PREFIX + "\uffff",
      ),
    ),
  )) as Array<{ key?: unknown; revision?: unknown; blob?: unknown }>;
  const thumbnails = new Map<string, CachedModelThumbnail>();
  for (const entry of entries) {
    if (
      typeof entry.key === "string" &&
      typeof entry.revision === "string" &&
      entry.blob instanceof Blob
    ) {
      thumbnails.set(entry.key.slice(THUMBNAIL_KEY_PREFIX.length), {
        blob: entry.blob,
        revision: entry.revision,
      });
    }
  }
  return thumbnails;
}
/** Bounds for the local thumbnail cache: one image per model, oldest
 * evicted first, so a large gallery cannot grow storage without limit. */
export const MAX_CACHED_THUMBNAILS = 120;
export const MAX_CACHED_THUMBNAIL_BYTES = 24 * 1024 * 1024;

const THUMBNAIL_INDEX_KEY = "thumbnail-cache-index";

interface ThumbnailIndexEntry {
  key: string;
  size: number;
  updatedAt: number;
}

/**
 * Saves are serialized through this chain: the metadata index below is
 * read-modify-write, and gallery renders finish one after another but
 * their saves must not interleave and lose index entries.
 */
let thumbnailSaveChain: Promise<void> = Promise.resolve();

export function saveCachedModelThumbnail(
  modelId: string,
  revision: string,
  blob: Blob,
): Promise<void> {
  const save = thumbnailSaveChain.then(async () => {
    const key = `${THUMBNAIL_KEY_PREFIX}${modelId}`;
    const updatedAt = Date.now();
    await withStore(CACHE_STORE, "readwrite", (store) =>
      store.put({ key, revision, blob, updatedAt }),
    );
    // Best-effort eviction; a pruning failure must not fail the save.
    try {
      await pruneCachedModelThumbnails(key, blob.size, updatedAt);
    } catch (error) {
      console.warn("Could not prune the thumbnail cache.", error);
    }
  });
  thumbnailSaveChain = save.then(
    () => undefined,
    () => undefined,
  );
  return save;
}

/**
 * Evict oldest-first beyond the count/byte caps using a small metadata
 * index (key, size, age) instead of reading every cached image back:
 * the previous getAll() deserialized the whole cache (megabytes of
 * PNGs) after every single save, so each finished thumbnail got
 * slower the fuller the cache was. The index is built from the stored
 * entries once, the first time a pre-index cache is pruned.
 */
async function pruneCachedModelThumbnails(
  keepKey: string,
  keepSize: number,
  keepUpdatedAt: number,
): Promise<void> {
  const storedIndex = (await withStore(CACHE_STORE, "readonly", (store) =>
    store.get(THUMBNAIL_INDEX_KEY),
  )) as { entries?: unknown } | undefined;
  let entries: ThumbnailIndexEntry[];
  if (Array.isArray(storedIndex?.entries)) {
    entries = storedIndex.entries.filter(
      (entry): entry is ThumbnailIndexEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as ThumbnailIndexEntry).key === "string" &&
        typeof (entry as ThumbnailIndexEntry).size === "number" &&
        typeof (entry as ThumbnailIndexEntry).updatedAt === "number",
    );
  } else {
    const stored = (await withStore(CACHE_STORE, "readonly", (store) =>
      store.getAll(
        IDBKeyRange.bound(
          THUMBNAIL_KEY_PREFIX,
          THUMBNAIL_KEY_PREFIX + "\uffff",
        ),
      ),
    )) as Array<{ key?: unknown; blob?: unknown; updatedAt?: unknown }>;
    entries = stored.flatMap((entry) =>
      typeof entry.key === "string" &&
      entry.blob instanceof Blob &&
      typeof entry.updatedAt === "number"
        ? [{ key: entry.key, size: entry.blob.size, updatedAt: entry.updatedAt }]
        : [],
    );
  }
  entries = entries.filter((entry) => entry.key !== keepKey);
  entries.push({ key: keepKey, size: keepSize, updatedAt: keepUpdatedAt });
  entries.sort((left, right) => left.updatedAt - right.updatedAt);
  let totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  const evicted: ThumbnailIndexEntry[] = [];
  for (const entry of entries) {
    if (
      entries.length - evicted.length <= MAX_CACHED_THUMBNAILS &&
      totalBytes <= MAX_CACHED_THUMBNAIL_BYTES
    ) {
      break;
    }
    if (entry.key === keepKey) continue;
    evicted.push(entry);
    totalBytes -= entry.size;
  }
  for (const entry of evicted) {
    await withStore(CACHE_STORE, "readwrite", (store) =>
      store.delete(entry.key),
    );
  }
  const evictedKeys = new Set(evicted.map((entry) => entry.key));
  await withStore(CACHE_STORE, "readwrite", (store) =>
    store.put({
      key: THUMBNAIL_INDEX_KEY,
      entries: entries.filter((entry) => !evictedKeys.has(entry.key)),
    }),
  );
}

/**
 * Remember which content revision a local model's thumbnail was rendered
 * from, keyed by the record's updatedAt stamp. While updatedAt is
 * unchanged the gallery can reuse the revision (and thus the cached
 * thumbnail) without re-hashing every source file and asset blob.
 */
export async function getCachedThumbnailRevision(
  modelId: string,
  updatedAt: string,
): Promise<string | undefined> {
  const cached = (await withStore(CACHE_STORE, "readonly", (store) =>
    store.get(`model-thumbnail-revision:${modelId}`),
  )) as { updatedAt?: unknown; revision?: unknown } | undefined;
  return cached?.updatedAt === updatedAt &&
    typeof cached.revision === "string"
    ? cached.revision
    : undefined;
}

export async function saveCachedThumbnailRevision(
  modelId: string,
  updatedAt: string,
  revision: string,
): Promise<void> {
  await withStore(CACHE_STORE, "readwrite", (store) =>
    store.put({
      key: `model-thumbnail-revision:${modelId}`,
      updatedAt,
      revision,
    }),
  );
}

// Reuse the existing model cache and database namespace; never rewrite model
// records or persist Experimental access. Serialize writes before subsequent reads.
let gradientSettingsWrites: Promise<unknown> = Promise.resolve();
let gradientSettingsClearing = false;
export async function getModelGradientSettings(modelId: string): Promise<unknown> {
  await gradientSettingsWrites;
  const cached = await withStore(CACHE_STORE, "readonly", store => store.get(`model-gradient:${modelId}`));
  return (cached as { settings?: unknown } | undefined)?.settings;
}
export function saveModelGradientSettings(modelId: string, settings: unknown): Promise<void> {
  if (gradientSettingsClearing) return Promise.resolve();
  const write = gradientSettingsWrites.then(() => withStore(CACHE_STORE, "readwrite", store => store.put({key:`model-gradient:${modelId}`,settings}))).then(() => undefined);
  gradientSettingsWrites = write.catch(() => undefined);
  return write;
}

// Version history snapshots live in the existing cache store under
// `model-history:<modelId>:<snapshotId>` keys, following the
// `model-gradient:` / `model-thumbnail:` pattern above. This needs no
// database version bump or migration: existing projects are untouched, older
// app versions keep working against the same database, and clearing local
// data removes history together with everything else in the cache store.
const HISTORY_KEY_PREFIX = "model-history:";

function historyKey(modelId: string, snapshotId: string): string {
  return `${HISTORY_KEY_PREFIX}${modelId}:${snapshotId}`;
}

type StoredHistoryEntry = ProjectSnapshot & { key: string };

export async function listProjectHistory(
  modelId: string,
): Promise<ProjectSnapshot[]> {
  const prefix = `${HISTORY_KEY_PREFIX}${modelId}:`;
  const entries = (await withStore(CACHE_STORE, "readonly", (store) =>
    store.getAll(IDBKeyRange.bound(prefix, prefix + "\uffff")),
  )) as StoredHistoryEntry[];
  return sortProjectSnapshots(
    entries.flatMap((entry) => {
      const snapshot = parseStoredProjectSnapshot(entry, modelId);
      return snapshot ? [snapshot] : [];
    }),
  );
}

// Serialize snapshot read-modify-write cycles (list, deduplicate, add, prune)
// so rapid parameter saves cannot race each other, mirroring the gradient
// settings write queue above.
let historyWrites: Promise<unknown> = Promise.resolve();
let historyClearing = false;

/**
 * Store a snapshot of the record's current source, parameters and variants,
 * unless it duplicates the newest snapshot. Older snapshots are pruned to
 * the per-project count and byte caps. Resolves true when a snapshot was
 * added. Throws on storage failure; callers decide whether that is fatal.
 */
export function recordProjectSnapshot(
  record: LocalModelRecord,
  reason: ProjectSnapshotReason = "save",
): Promise<boolean> {
  if (historyClearing) return Promise.resolve(false);
  const write = historyWrites
    .catch(() => undefined)
    .then(async () => {
      const existing = await listProjectHistory(record.id);
      const candidate = createProjectSnapshot({
        id: createUuid(),
        modelId: record.id,
        createdAt: new Date().toISOString(),
        reason,
        project: record.project,
        savedVariants: record.savedVariants,
      });
      const plan = planSnapshotRetention(existing, candidate);
      if (plan.add) {
        const entry: StoredHistoryEntry = {
          ...candidate,
          key: historyKey(record.id, candidate.id),
        };
        await withStore(CACHE_STORE, "readwrite", (store) => store.put(entry));
      }
      for (const deleteId of plan.deleteIds) {
        await withStore(CACHE_STORE, "readwrite", (store) =>
          store.delete(historyKey(record.id, deleteId)),
        );
      }
      return plan.add;
    });
  historyWrites = write.catch(() => undefined);
  return write;
}

/**
 * Delete one history snapshot. Serialized with snapshot writes so a delete
 * cannot race a save/restore of the same project. Resolves false when the
 * snapshot was already gone. The project itself is never touched.
 */
export function deleteProjectSnapshot(
  modelId: string,
  snapshotId: string,
): Promise<boolean> {
  if (historyClearing) return Promise.resolve(false);
  const write = historyWrites
    .catch(() => undefined)
    .then(async () => {
      const existing = await listProjectHistory(modelId);
      if (!existing.some((snapshot) => snapshot.id === snapshotId)) {
        return false;
      }
      await withStore(CACHE_STORE, "readwrite", (store) =>
        store.delete(historyKey(modelId, snapshotId)),
      );
      return true;
    });
  historyWrites = write.catch(() => undefined);
  return write;
}

async function deleteProjectHistory(modelId: string): Promise<void> {
  const snapshots = await listProjectHistory(modelId);
  for (const snapshot of snapshots) {
    await withStore(CACHE_STORE, "readwrite", (store) =>
      store.delete(historyKey(modelId, snapshot.id)),
    );
  }
}

/**
 * Restore a snapshot onto its project. The current state is snapshotted
 * first (reason "before-restore"); if that snapshot cannot be stored, the
 * restore is aborted so no state is lost. The restored state is then
 * snapshotted as the newest version. Asset blobs, name, origin and the
 * built-in baseline stay as they are on the current record.
 */
export async function restoreProjectSnapshot(
  modelId: string,
  snapshotId: string,
): Promise<LocalModelRecord> {
  const record = await getStoredModel(modelId);
  if (!record) {
    throw new Error("This project is no longer stored in this browser.");
  }
  const snapshot = (await listProjectHistory(modelId)).find(
    (entry) => entry.id === snapshotId,
  );
  if (!snapshot) {
    throw new Error("This version is no longer available.");
  }
  const project = validateSnapshotForRestore(snapshot, record.assetBlobs);
  await recordProjectSnapshot(record, "before-restore");
  const restored: LocalModelRecord = {
    ...record,
    project,
    savedVariants: snapshot.savedVariants,
    updatedAt: new Date().toISOString(),
  };
  await withStore(MODEL_STORE, "readwrite", (store) => store.put(restored));
  try {
    await recordProjectSnapshot(restored, "restore");
  } catch (error) {
    // The restore itself succeeded and the pre-restore snapshot is kept;
    // only the "restored version" history entry may be missing.
    console.warn("Could not snapshot the restored version.", error);
  }
  return restored;
}

export async function setLastOpenedLocalModel(id: string): Promise<void> {
  await withStore(CACHE_STORE, "readwrite", (store) =>
    store.put({ key: LAST_OPENED_MODEL_KEY, modelId: id }),
  );
}

export async function clearLocalModelData(): Promise<void> {
  gradientSettingsClearing = true;
  historyClearing = true;
  try {
    await gradientSettingsWrites;
    await historyWrites;
    await clearLocalModelStores();
  } finally {
    gradientSettingsClearing = false;
    historyClearing = false;
  }
}

async function clearLocalModelStores(): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(
        [MODEL_STORE, CACHE_STORE],
        "readwrite",
      );
      transaction.objectStore(MODEL_STORE).clear();
      transaction.objectStore(CACHE_STORE).clear();
    } catch (error) {
      database.close();
      reject(error);
      return;
    }
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(
        transaction.error ?? new Error("Could not clear local model data."),
      );
    };
    transaction.onabort = () => {
      database.close();
      reject(
        transaction.error ?? new Error("Could not clear local model data."),
      );
    };
  });
}

export async function saveLocalModel(record: LocalModelRecord): Promise<void> {
  await withStore(MODEL_STORE, "readwrite", (store) => store.put(record));
  // The user's own projects should survive browser storage eviction.
  if (record.origin === "upload") void requestPersistentStorage();
  // Automatic version-history snapshot on every save (source edits, parameter
  // changes, variant changes and the Save button all funnel through here).
  // Best effort by design: the project itself is already saved, and a
  // history failure (for example a full storage quota) must never turn a
  // successful save into an error. Identical saves are deduplicated.
  try {
    await recordProjectSnapshot(record, "save");
  } catch (error) {
    console.warn("Could not store a version-history snapshot.", error);
  }
}

/**
 * Add all restored projects and their version histories atomically, never
 * replace an existing ID. History is written only under the imported
 * copy's new identity, so existing projects and their histories are never
 * overwritten or merged into by a restore; a duplicate key anywhere
 * aborts the whole batch, history included.
 */
export async function saveLocalModelCopies(
  entries: readonly LocalProjectBackupEntry[],
): Promise<void> {
  if (!entries.length) return;
  if (entries.some(({ record, history }) =>
    record.origin !== "upload" || !record.id.startsWith("upload:") ||
    history.some((snapshot) => snapshot.modelId !== record.id))) {
    throw new Error("Restored projects must use new upload identities.");
  }
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (error: DOMException | Error | null) => {
      if (settled) return;
      settled = true;
      database.close();
      reject(error ?? new Error("Project backup restore transaction failed."));
    };
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction([MODEL_STORE, CACHE_STORE], "readwrite");
      const store = transaction.objectStore(MODEL_STORE);
      const cache = transaction.objectStore(CACHE_STORE);
      for (const { record, history } of entries) {
        store.add(record); // add, never put: duplicate key aborts entire batch.
        for (const snapshot of history) {
          const entry: StoredHistoryEntry = {
            ...snapshot,
            key: historyKey(record.id, snapshot.id),
          };
          cache.add(entry);
        }
      }
    } catch (error) {
      database.close();
      reject(error);
      return;
    }
    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      database.close();
      resolve();
    };
    transaction.onabort = () => fail(transaction.error);
    transaction.onerror = () => fail(transaction.error);
  });
}

export async function removeUploadedModel(id: string): Promise<void> {
  const record = await getStoredModel(id);
  if (!record || record.origin !== "upload") {
    throw new Error("Only uploaded models can be removed from this gallery.");
  }
  await withStore(MODEL_STORE, "readwrite", (store) => store.delete(id));
  // The project's version history goes with it; a cleanup failure must not
  // report the already-deleted model as still present.
  try {
    await deleteProjectHistory(id);
  } catch (error) {
    console.warn("Could not delete the project's version history.", error);
  }
}

export type BuiltInCatalogResult = {
  models: BuiltInModel[];
  updatedAt: number;
  /** Every repository came from the local 24-hour cache. */
  fromCache: boolean;
  /** At least one repository fell back to the bundled catalog snapshot. */
  fromSnapshot: boolean;
};

/**
 * Built-in catalog with three sources, in order: a fresh local cache
 * (under 24 hours) is served as-is, otherwise the GitHub API is asked and
 * a successful answer always wins and refreshes the cache. When the API
 * cannot be used — rate limit, network failure, incomplete or empty
 * answer — the newest of the local cache and the catalog snapshot baked
 * into the bundle is served instead, flagged so the gallery can say the
 * list may not be current. A first-time visitor on a rate-limited IP
 * therefore still gets the full gallery; the model files themselves are
 * fetched from raw.githubusercontent.com when opened either way.
 */
export function getBuiltInCatalog(forceRefresh = false): Promise<BuiltInCatalogResult> {
  if (!forceRefresh) return readCatalog(false);
  // Share concurrent refreshes (including React StrictMode mounts), never settled results.
  return refreshing ??= readCatalog(true).finally(() => { refreshing = undefined; });
}

let refreshing: Promise<BuiltInCatalogResult> | undefined;

async function readCatalog(forceRefresh: boolean): Promise<BuiltInCatalogResult> {
  const repositories = getModelRepositories();
  if (repositories.length === 0) {
    throw new Error("No GitHub model repositories are configured.");
  }

  const results = await Promise.allSettled(
    repositories.map((source) => getRepositoryCatalog(source, forceRefresh)),
  );
  const successful = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  if (successful.length === 0) {
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
    throw new Error("Could not load any configured GitHub model repository.");
  }

  return {
    models: successful.flatMap((result) => result.models),
    updatedAt: Math.max(...successful.map((result) => result.updatedAt)),
    fromCache: successful.every((result) => result.fromCache),
    fromSnapshot: successful.some((result) => result.fromSnapshot),
  };
}

async function getRepositoryCatalog(
  source: ModelRepositoryConfig,
  forceRefresh: boolean,
): Promise<BuiltInCatalogResult> {
  const cacheKey =
    source.id === DEFAULT_REPOSITORY_ID
      ? DEFAULT_CATALOG_KEY
      : modelRepositoryCacheKey(source) + ":customizer-json-v1";
  const cached = (await withStore(CACHE_STORE, "readonly", (store) =>
    store.get(cacheKey),
  )) as CatalogCache | undefined;
  const cachedResult = (): BuiltInCatalogResult => ({
    models: (cached?.models ?? []).map((model) => ({
      ...model,
      repositoryId: model.repositoryId ?? source.id,
    })),
    updatedAt: cached?.updatedAt ?? 0,
    fromCache: true,
    fromSnapshot: false,
  });

  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.updatedAt < BUILT_IN_MODELS_REFRESH_INTERVAL_MS
  ) {
    return cachedResult();
  }

  try {
    const url = new URL(modelRepositoryApiTreeUrl(source));
    if (forceRefresh) url.searchParams.set("refresh", String(Date.now()));
    const response = await fetch(url.href, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/vnd.github+json" },
      // A forced reload must reach GitHub, not a browser/service-worker
      // cache: stale-while-revalidate here is exactly why updated repo
      // models used to stay invisible until local data was cleared.
      // Normal refreshes revalidate instead of trusting a stored copy.
      cache: forceRefresh ? "no-store" : "no-cache",
    });
    if (!response.ok) {
      throw new Error(
        response.status === 403 || response.status === 429
          ? `GitHub rate limit reached while loading ${source.label}.`
          : `GitHub could not load ${source.label} (HTTP ${response.status}).`,
      );
    }
    const payload = (await response.json()) as {
      sha?: unknown;
      truncated?: boolean;
      tree?: Array<{
        path?: unknown;
        type?: unknown;
        size?: unknown;
        sha?: unknown;
      }>;
    };
    if (payload.truncated || !Array.isArray(payload.tree)) {
      throw new Error(
        `GitHub returned an incomplete model list for ${source.label}.`,
      );
    }

    const models = buildBuiltInModels(source, payload.tree);
    if (typeof payload.sha === "string" && /^[a-f0-9]{40}$/i.test(payload.sha)) {
      for (const model of models) model.treeSha = payload.sha;
    }
    if (models.length === 0) {
      // An empty answer must not replace a working gallery (or the cache)
      // with nothing; treat it like any other unusable API response.
      throw new Error(
        `GitHub returned an empty model list for ${source.label}.`,
      );
    }

    const updatedAt = Date.now();
    await withStore(CACHE_STORE, "readwrite", (store) =>
      store.put({ key: cacheKey, updatedAt, models } satisfies CatalogCache),
    );
    return { models, updatedAt, fromCache: false, fromSnapshot: false };
  } catch (error) {
    // The API could not be used. Serve the newest fallback we have: the
    // local cache when it is at least as new as the bundled snapshot,
    // otherwise the snapshot. This also covers a forced reload while
    // rate-limited — the gallery keeps its models and the snapshot flag
    // lets the UI say the list may not be current.
    const snapshot = getCatalogSnapshot(source);
    if (cached && cached.models.length > 0 &&
      (!snapshot || cached.updatedAt >= snapshot.generatedAt)) {
      return cachedResult();
    }
    if (snapshot) {
      return {
        models: snapshot.models,
        updatedAt: snapshot.generatedAt,
        fromCache: false,
        fromSnapshot: true,
      };
    }
    if (cached && cached.models.length > 0) return cachedResult();
    throw error;
  }
}

async function fetchRepoBytes(
  entry: BuiltInModel,
  path: string,
  maxBytes: number,
): Promise<Uint8Array> {
  const source = getModelRepository(entry.repositoryId);
  // A mutable branch URL can still return old bytes from the raw CDN.
  // Distinguish blob revisions, including JSON-only changes. Dependencies
  // have no individual entry here, so use the enclosing tree for those.
  const revision = path === entry.path ? entry.sha
    : path === entry.presetPath ? entry.presetSha : entry.treeSha;
  const url = new URL(modelRepositoryRawUrl(source, path));
  if (revision) url.searchParams.set("rev", revision);
  const response = await fetch(url.href, {
    cache: "no-cache",
  });
  if (!response.ok) {
    throw new Error(
      `Could not load ${path} from ${source.label} (HTTP ${response.status}).`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) {
    throw new Error(
      `${path} is larger than the supported ${maxBytes.toLocaleString()} byte limit.`,
    );
  }
  return bytes;
}

function decodeSource(path: string, bytes: Uint8Array): string {
  if (bytes.byteLength > OPENSCAD_MAX_SOURCE_BYTES) {
    throw new Error(
      `${path} is larger than the supported OpenSCAD source limit.`,
    );
  }
  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${path} is not valid UTF-8 OpenSCAD source.`);
  }
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  if (source.includes("\0")) {
    throw new Error(`${path} contains binary data, not OpenSCAD source.`);
  }
  return source;
}

function repoProjectPath(sourcePath: string, target: string): string {
  const root = target.replace(/\\/g, "/").split("/", 1)[0];
  if (BUNDLED_LIBRARY_ROOTS.has(root)) {
    throw new Error("Bundled OpenSCAD libraries are resolved by the viewer.");
  }
  return resolveOpenScadProjectReference(sourcePath, target);
}

export async function loadBuiltInProject(
  entry: BuiltInModel,
  options: { includePreset?: boolean } = {},
): Promise<{
  project: OpenScadProject;
  assetBlobs: Record<string, Blob>;
  savedVariants?: SavedVariants;
  presetFile?: string;
  presetWarning?: string;
}> {
  const files = new Map<string, string>();
  let pending = [entry.path];
  let totalSourceBytes = 0;

  // Fetch each dependency level in parallel: dependencies are only
  // known once their parent file has been read, but siblings at the
  // same level never need to wait for each other. Sequential fetching
  // made multi-file models (and their thumbnails) pay one network
  // round trip per file.
  while (pending.length > 0) {
    const batch = [...new Set(pending)].filter((path) => !files.has(path));
    pending = [];
    if (batch.length === 0) break;
    if (files.size + batch.length > OPENSCAD_PROJECT_MAX_FILES) {
      throw new Error(
        `This model uses more than ${OPENSCAD_PROJECT_MAX_FILES} OpenSCAD source files.`,
      );
    }
    const fetched = await Promise.all(
      batch.map(async (path) => ({
        path,
        bytes: await fetchRepoBytes(
          entry,
          path,
          OPENSCAD_MAX_SOURCE_BYTES,
        ),
      })),
    );
    for (const { path, bytes } of fetched) {
      totalSourceBytes += bytes.byteLength;
      if (totalSourceBytes > OPENSCAD_PROJECT_MAX_TOTAL_BYTES) {
        throw new Error(
          "This model exceeds the total OpenSCAD project size limit.",
        );
      }
      files.set(path, decodeSource(path, bytes));
    }
    const project = normalizeOpenScadProject({
      schemaVersion: 1,
      entrypointPath: entry.path,
      files: [...files].map(([filePath, fileContent]) => ({
        path: filePath,
        content: fileContent,
      })),
    });
    const batchPaths = new Set(batch);
    const references = collectOpenScadProjectSourceReferences(project).filter(
      (reference) =>
        batchPaths.has(reference.sourcePath) && !reference.bundledLibrary,
    );
    for (const reference of references) {
      const dependencyPath = repoProjectPath(
        reference.sourcePath,
        reference.target,
      );
      if (/\.(?:bakscad|txt)$/i.test(dependencyPath)) {
        throw new Error(
          `Unsupported OpenSCAD dependency in ${reference.sourcePath}.`,
        );
      }
      if (!files.has(dependencyPath) && !pending.includes(dependencyPath)) {
        pending.push(dependencyPath);
      }
    }
  }

  let project = normalizeOpenScadProject({
    schemaVersion: 1,
    entrypointPath: entry.path,
    files: [...files].map(([path, content]) => ({ path, content })),
  });
  validateOpenScadProjectSourceReferences(project);

  const references = collectOpenScadProjectAssetReferences(project);
  const uniqueAssets = new Set<string>();
  for (const reference of references) {
    if (reference.dynamic || !reference.target || !reference.resolvedPath) {
      throw new Error(
        `${reference.kind}(...) in ${reference.sourcePath} needs a literal file path to load in the browser.`,
      );
    }
    if (
      !isOpenScadProjectAssetPathSupportedForKind(
        reference.resolvedPath,
        reference.kind,
      )
    ) {
      throw new Error(
        `${reference.kind}("${reference.target}") in ${reference.sourcePath} uses an unsupported asset type.`,
      );
    }
    uniqueAssets.add(reference.resolvedPath);
  }
  if (uniqueAssets.size > OPENSCAD_PROJECT_MAX_ASSETS) {
    throw new Error(
      `This model uses more than ${OPENSCAD_PROJECT_MAX_ASSETS} external assets.`,
    );
  }

  const fetchedAssets = await Promise.all(
    [...uniqueAssets].map(async (path) => ({
      path,
      bytes: await fetchRepoBytes(
        entry,
        path,
        OPENSCAD_PROJECT_MAX_ASSET_BYTES,
      ),
    })),
  );
  const assetBlobs: Record<string, Blob> = {};
  const descriptors: OpenScadProjectAsset[] = [];
  let totalAssetBytes = 0;
  for (const { path, bytes } of fetchedAssets) {
    if (bytes.byteLength === 0) {
      throw new Error(`The built-in asset ${path} is empty.`);
    }
    totalAssetBytes += bytes.byteLength;
    if (totalAssetBytes > OPENSCAD_PROJECT_MAX_TOTAL_ASSET_BYTES) {
      throw new Error(
        "This model exceeds the total external asset size limit.",
      );
    }
    const blob = new Blob([bytes]);
    assetBlobs[path] = blob;
    descriptors.push(
      await createLocalAssetDescriptor({
        path,
        storagePath: `local-models/built-in/${entry.repositoryId}/${entry.path}/${path}`,
        blob,
      }),
    );
  }

  if (descriptors.length > 0) {
    project = normalizeOpenScadProject({ ...project, assets: descriptors });
    validateOpenScadProjectAssetReferences(project);
  }
  let savedVariants: SavedVariants | undefined;
  let presetFile: string | undefined;
  let presetWarning: string | undefined;
  if (entry.presetPath && options.includePreset !== false) {
    try {
      if (!entry.presetSize || entry.presetSize > 2 * 1024 * 1024) {
        throw new Error("JSON exceeds the 2 MiB Customizer preset limit.");
      }
      const jsonBytes = await fetchRepoBytes(entry, entry.presetPath, 2 * 1024 * 1024);
      const sets = parseOpenScadPresetJson(new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes));
      if (!Object.keys(sets).length) throw new Error("JSON contains no Customizer variants.");
      const source = project.files.find(file => file.path === project.entrypointPath);
      if (!source) throw new Error("OpenSCAD entrypoint is missing.");
      savedVariants = {
        originalParameters: captureCustomizerValues(source.content),
        parameterSets: sets,
        activeName: null,
      };
      presetFile = entry.presetPath;
    } catch (error) {
      presetWarning = entry.presetPath + ": " +
        (error instanceof Error ? error.message : "Could not read Customizer JSON.");
    }
  }
  return { project, assetBlobs, savedVariants, presetFile, presetWarning };
}

export async function createUploadedModel(input: {
  name: string;
  project: OpenScadProject;
  assets?: readonly ScadFolderAssetInput[];
  savedVariants?: SavedVariants;
}): Promise<LocalModelRecord> {
  const id = `upload:${createUuid()}`;
  const assetBlobs: Record<string, Blob> = {};
  const descriptors: OpenScadProjectAsset[] = [];
  let totalAssetBytes = 0;

  for (const asset of input.assets ?? []) {
    const blob = new Blob([asset.bytes]);
    totalAssetBytes += blob.size;
    if (totalAssetBytes > OPENSCAD_PROJECT_MAX_TOTAL_ASSET_BYTES) {
      throw new Error(
        "The uploaded project exceeds the total asset size limit.",
      );
    }
    assetBlobs[asset.path] = blob;
    descriptors.push(
      await createLocalAssetDescriptor({
        path: asset.path,
        storagePath: `local-models/${id}/${asset.path}`,
        blob,
      }),
    );
  }

  let project = normalizeOpenScadProject(input.project);
  if (descriptors.length > 0) {
    project = normalizeOpenScadProject({ ...project, assets: descriptors });
  }
  validateOpenScadProjectSourceReferences(project);
  if (project.assets?.length) validateOpenScadProjectAssetReferences(project);

  const record: LocalModelRecord = {
    id,
    name: input.name.trim() || "Uploaded model",
    origin: "upload",
    project,
    baseProject: project,
    assetBlobs,
    savedVariants: input.savedVariants,
    updatedAt: new Date().toISOString(),
  };
  await saveLocalModel(record);
  return record;
}

async function createLocalAssetDescriptor(input: {
  path: string;
  storagePath: string;
  blob: Blob;
}): Promise<OpenScadProjectAsset> {
  const mediaType = openScadProjectAssetMediaTypeForPath(input.path);
  if (
    !mediaType ||
    input.blob.size <= 0 ||
    input.blob.size > OPENSCAD_PROJECT_MAX_ASSET_BYTES
  ) {
    throw new Error(`Unsupported or oversized OpenSCAD asset: ${input.path}`);
  }
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await input.blob.arrayBuffer(),
  );
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return {
    path: input.path,
    storagePath: input.storagePath,
    mediaType,
    byteLength: input.blob.size,
    sha256,
  };
}

export function builtInModelRecordId(
  path: string,
  repositoryId = DEFAULT_REPOSITORY_ID,
): string {
  const encodedPath = encodeURIComponent(path);
  return repositoryId === DEFAULT_REPOSITORY_ID
    ? `built-in:${encodedPath}`
    : `built-in:${encodeURIComponent(repositoryId)}:${encodedPath}`;
}

export async function saveBuiltInWorkingCopy(input: {
  entry: BuiltInModel;
  project: OpenScadProject;
  assetBlobs: Record<string, Blob>;
  baseProject: OpenScadProject;
  baseVariants?: SavedVariants;
  savedVariants?: SavedVariants;
}): Promise<LocalModelRecord> {
  const id = builtInModelRecordId(input.entry.path, input.entry.repositoryId);
  const record: LocalModelRecord = {
    id,
    name: input.entry.name,
    origin: "built-in",
    sourcePath: input.entry.path,
    sourceRepositoryId: input.entry.repositoryId,
    project: input.project,
    assetBlobs: input.assetBlobs,
    baseProject: input.baseProject,
    savedVariants: input.savedVariants,
    sourceSha: input.entry.sha,
    sourcePresetSha: input.entry.presetSha,
    sourceRevision: input.entry.thumbnailRevision,
    baseVariants: input.baseVariants,
    updatedAt: new Date().toISOString(),
  };
  await saveLocalModel(record);
  return record;
}
