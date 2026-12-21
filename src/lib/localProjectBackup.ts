import { zipSync } from 'fflate';
import { BlobReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { normalizeOpenScadProject, type OpenScadProject } from '@shared/openScadProject';
import {
  validateOpenScadProjectAssetReferences,
  validateOpenScadProjectSourceReferences,
} from '@shared/openScadProjectReferences';
import { createUuid } from '@/lib/uuid';
import type { LocalModelRecord } from '@/services/localModelLibrary';
import { parseOpenScadPresetJson, serializeOpenScadPresetJson, type SavedVariants } from '@/lib/openScadPresets';
import {
  MAX_PROJECT_SNAPSHOTS,
  parseStoredProjectSnapshot,
  sortProjectSnapshots,
  type ProjectSnapshot,
} from '@/lib/projectHistory';

const BACKUP_KIND = 'brepia-viewer-local-projects';
const BACKUP_VERSION = 1;
const MAX_MODELS = 200;
const MAX_ARCHIVE_BYTES = 96 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 96 * 1024 * 1024;
// Manifest + per model: up to 31 asset entries and one history entry.
const MAX_ENTRIES = 1 + MAX_MODELS * 32;
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
// One project's history is capped at 10 MiB of snapshots in local storage;
// leave room for JSON structure around them. The total uncompressed cap
// above still bounds the whole archive.
const MAX_HISTORY_BYTES = 16 * 1024 * 1024;

/**
 * One project in a backup: the record plus its version-history snapshots.
 * Restore always creates a new local copy, and the history is attached to
 * that copy only — importing a backup never overwrites or merges into the
 * history of an existing project, so no local version can be lost by a
 * restore. Backups written before history support simply have no history
 * entry and restore with an empty history.
 */
export type LocalProjectBackupEntry = {
  record: LocalModelRecord;
  history: ProjectSnapshot[];
};

type BackupModel = {
  name: string;
  originalOrigin: 'upload' | 'built-in';
  project: OpenScadProject;
  baseProject?: OpenScadProject;
  savedVariants?: SavedVariants;
};

type BackupManifest = {
  kind: typeof BACKUP_KIND;
  version: typeof BACKUP_VERSION;
  models: BackupModel[];
};

type ReadableZipEntry = {
  getData: (writer: Uint8ArrayWriter) => Promise<Uint8Array>;
};

function hasEntryData(entry: unknown): entry is ReadableZipEntry {
  return typeof entry === 'object' && entry !== null &&
    'getData' in entry &&
    typeof (entry as { getData?: unknown }).getData === 'function';
}

function assetFileName(modelIndex: number, assetIndex: number): string {
  // Content names are positional, never based on untrusted model paths.
  return 'assets/' + modelIndex + '/' + assetIndex;
}

function historyFileName(modelIndex: number): string {
  return 'history/' + modelIndex + '.json';
}

/** Strict Saved Variants validation shared by records and snapshots. */
function validateSavedVariants(raw: SavedVariants): SavedVariants {
  if (!raw || typeof raw !== 'object' ||
      !raw.originalParameters || typeof raw.originalParameters !== 'object' ||
      !raw.parameterSets || typeof raw.parameterSets !== 'object' ||
      (raw.activeName !== null && typeof raw.activeName !== 'string')) {
    throw new Error('Backup contains invalid Saved Variants.');
  }
  const validated = parseOpenScadPresetJson(
    serializeOpenScadPresetJson({ ...raw.parameterSets, '__brepia_original__': raw.originalParameters }),
  );
  const originalParameters = validated['__brepia_original__'];
  delete validated['__brepia_original__'];
  if (raw.activeName && !Object.prototype.hasOwnProperty.call(validated, raw.activeName)) {
    throw new Error('Backup refers to a missing active variant.');
  }
  return { originalParameters, parameterSets: validated, activeName: raw.activeName };
}

/**
 * Validate snapshots about to be written to a backup. Only the newest
 * MAX_PROJECT_SNAPSHOTS are kept, mirroring local retention, so a backup
 * can never resurrect versions local storage had already pruned.
 */
function prepareHistoryForBackup(
  record: LocalModelRecord,
  snapshots: readonly ProjectSnapshot[],
): ProjectSnapshot[] {
  const seen = new Set<string>();
  const validated = snapshots.map((snapshot) => {
    const parsed = parseStoredProjectSnapshot(snapshot, record.id);
    if (!parsed || seen.has(parsed.id)) {
      throw new Error('Saved version history is invalid for project: ' + record.name);
    }
    seen.add(parsed.id);
    validateOpenScadProjectSourceReferences(parsed.project);
    validateOpenScadProjectAssetReferences(parsed.project);
    return {
      ...parsed,
      savedVariants: parsed.savedVariants
        ? validateSavedVariants(parsed.savedVariants)
        : undefined,
    };
  });
  return sortProjectSnapshots(validated).slice(0, MAX_PROJECT_SNAPSHOTS);
}

/**
 * Validate history read from a backup and re-home it onto the imported
 * copy: fresh snapshot ids, the copy's model id, and a recomputed byte
 * size, so nothing in the file can collide with or inflate local history.
 */
function readBackupHistory(
  raw: unknown,
  modelId: string,
): ProjectSnapshot[] {
  if (!Array.isArray(raw) || raw.length > MAX_PROJECT_SNAPSHOTS) {
    throw new Error('Backup contains invalid version history.');
  }
  const seen = new Set<string>();
  const snapshots = raw.map((entry) => {
    if (!entry || typeof entry !== 'object' ||
        typeof (entry as { id?: unknown }).id !== 'string' ||
        seen.has((entry as { id: string }).id)) {
      throw new Error('Backup contains invalid version history.');
    }
    seen.add((entry as { id: string }).id);
    const candidate = {
      ...(entry as Record<string, unknown>),
      id: createUuid(),
      modelId,
      byteSize: 0, // Recomputed by the parser; never trust the file.
    };
    const parsed = parseStoredProjectSnapshot(candidate, modelId);
    if (!parsed) {
      throw new Error('Backup contains invalid version history.');
    }
    validateOpenScadProjectSourceReferences(parsed.project);
    validateOpenScadProjectAssetReferences(parsed.project);
    // Saved variants are validated strictly here, unlike local storage
    // reads which drop corrupt variants to keep the snapshot usable.
    const rawVariants = (entry as { savedVariants?: SavedVariants }).savedVariants;
    return {
      ...parsed,
      savedVariants: rawVariants !== undefined
        ? validateSavedVariants(rawVariants)
        : undefined,
    };
  });
  return sortProjectSnapshots(snapshots);
}

function assertSize(currentBytes: number): void {
  if (currentBytes > MAX_UNCOMPRESSED_BYTES) {
    throw new Error('Project backup exceeds the safe browser memory limit.');
  }
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const stable = new Uint8Array(bytes);
  const digest = await crypto.subtle.digest('SHA-256', stable.buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/**
 * Serialize browser-local projects, including each project's version
 * history when provided, without writing or changing local storage.
 * History lives in its own `history/<index>.json` entry per project so a
 * long history cannot push the manifest past its size cap; projects
 * without history get no entry, exactly like backups from older versions.
 */
export async function createLocalProjectBackup(
  records: readonly LocalModelRecord[],
  histories?: ReadonlyMap<string, readonly ProjectSnapshot[]>,
): Promise<Blob> {
  if (records.length < 1 || records.length > MAX_MODELS) {
    throw new Error('Select between 1 and ' + MAX_MODELS + ' saved projects for backup.');
  }

  const files: Record<string, Uint8Array> = {};
  const models: BackupModel[] = [];
  let bytesTotal = 0;

  for (const [modelIndex, record] of records.entries()) {
    if (typeof record.name !== 'string' || !record.name.trim() || record.name.length > 200) {
      throw new Error('Saved project has an invalid name.');
    }
    const project = normalizeOpenScadProject(record.project);
    validateOpenScadProjectSourceReferences(project);
    validateOpenScadProjectAssetReferences(project);
    for (const [assetIndex, asset] of (project.assets ?? []).entries()) {
      const blob = record.assetBlobs[asset.path];
      if (!(blob instanceof Blob) || blob.size !== asset.byteLength) {
        throw new Error('Saved asset missing or has wrong size: ' + asset.path);
      }
      const data = new Uint8Array(await blob.arrayBuffer());
      if (await sha256(data) !== asset.sha256) {
        throw new Error('Saved asset checksum mismatch: ' + asset.path);
      }
      files[assetFileName(modelIndex, assetIndex)] = data;
      bytesTotal += data.byteLength;
      assertSize(bytesTotal);
    }
    models.push({
      name: record.name,
      originalOrigin: record.origin,
      project,
      baseProject: record.baseProject ? normalizeOpenScadProject(record.baseProject) : undefined,
      savedVariants: record.savedVariants,
    });
    const history = prepareHistoryForBackup(record, histories?.get(record.id) ?? []);
    if (history.length) {
      // modelId and byteSize are local-storage details; the importer
      // re-homes snapshots onto the restored copy and recomputes sizes.
      const serialized = history.map(({ modelId: _modelId, byteSize: _byteSize, ...snapshot }) => snapshot);
      const historyBytes = new TextEncoder().encode(JSON.stringify(serialized));
      if (historyBytes.byteLength > MAX_HISTORY_BYTES) {
        throw new Error('Version history is too large to back up for project: ' + record.name);
      }
      files[historyFileName(modelIndex)] = historyBytes;
      bytesTotal += historyBytes.byteLength;
      assertSize(bytesTotal);
    }
  }

  const manifest: BackupManifest = {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    models,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  if (manifestBytes.byteLength > MAX_MANIFEST_BYTES) {
    throw new Error('Project backup manifest is too large.');
  }
  bytesTotal += manifestBytes.byteLength;
  assertSize(bytesTotal);
  files['manifest.json'] = manifestBytes;
  const archive = zipSync(files, { level: 4 });
  if (archive.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error('Project backup ZIP is too large.');
  }
  return new Blob([new Uint8Array(archive)], { type: 'application/zip' });
}

/**
 * Validate every file before offering copies to the caller.
 * This function never mutates IndexedDB: callers must confirm and persist.
 */
export async function readLocalProjectBackup(
  archive: Blob,
): Promise<LocalProjectBackupEntry[]> {
  if (!(archive instanceof Blob) || archive.size < 10 || archive.size > MAX_ARCHIVE_BYTES) {
    throw new Error('Invalid or oversized Brepia backup ZIP.');
  }
  const reader = new ZipReader(new BlobReader(archive));
  try {
    const entries = await reader.getEntries();
    if (!entries.length || entries.length > MAX_ENTRIES) {
      throw new Error('Backup ZIP contains an invalid number of entries.');
    }

    const byName = new Map<string, (typeof entries)[number]>();
    let totalBytes = 0;
    for (const entry of entries) {
      if (entry.directory || byName.has(entry.filename) ||
          !/^(manifest\.json|assets\/[0-9]+\/[0-9]+|history\/[0-9]+\.json)$/.test(entry.filename)) {
        throw new Error('Backup ZIP contains a duplicate or unsafe entry.');
      }
      if (!Number.isSafeInteger(entry.uncompressedSize) ||
          entry.uncompressedSize < 0) {
        throw new Error('Backup ZIP contains an invalid uncompressed size.');
      }
      totalBytes += entry.uncompressedSize;
      assertSize(totalBytes);
      byName.set(entry.filename, entry);
    }

    const manifestEntry = byName.get('manifest.json');
    if (!hasEntryData(manifestEntry) || manifestEntry.uncompressedSize > MAX_MANIFEST_BYTES) {
      throw new Error('Backup ZIP is missing a valid manifest.');
    }
    const manifestBytes = await manifestEntry.getData(new Uint8ArrayWriter());
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes)) as BackupManifest;
    if (!parsed || parsed.kind !== BACKUP_KIND ||
        parsed.version !== BACKUP_VERSION ||
        !Array.isArray(parsed.models) ||
        parsed.models.length < 1 ||
        parsed.models.length > MAX_MODELS) {
      throw new Error('Unsupported Brepia backup format or version.');
    }

    const expected = new Set<string>(['manifest.json']);
    const copies: LocalProjectBackupEntry[] = [];
    for (const [modelIndex, saved] of parsed.models.entries()) {
      if (!saved || typeof saved.name !== 'string' ||
          !saved.name.trim() || saved.name.length > 200 ||
          (saved.originalOrigin !== 'upload' && saved.originalOrigin !== 'built-in')) {
        throw new Error('Backup manifest contains an invalid model.');
      }
      const project = normalizeOpenScadProject(saved.project);
      validateOpenScadProjectSourceReferences(project);
      validateOpenScadProjectAssetReferences(project);

      const assetBlobs: Record<string, Blob> = {};
      for (const [assetIndex, asset] of (project.assets ?? []).entries()) {
        const name = assetFileName(modelIndex, assetIndex);
        expected.add(name);
        const entry = byName.get(name);
        if (!hasEntryData(entry) || entry.uncompressedSize !== asset.byteLength) {
          throw new Error('Backup is missing an expected asset: ' + asset.path);
        }
        const raw = await entry.getData(new Uint8ArrayWriter());
        const data = new Uint8Array(raw);
        if (data.byteLength !== asset.byteLength || await sha256(data) !== asset.sha256) {
          throw new Error('Backup asset checksum mismatch: ' + asset.path);
        }
        assetBlobs[asset.path] = new Blob([data], { type: asset.mediaType });
      }
      const savedVariants = saved.savedVariants !== undefined
        ? validateSavedVariants(saved.savedVariants)
        : undefined;
      const record: LocalModelRecord = {
        id: 'upload:' + createUuid(),
        name: saved.name,
        origin: 'upload', // Never overwrite a built-in or existing local record.
        project,
        baseProject: saved.baseProject ? normalizeOpenScadProject(saved.baseProject) : undefined,
        savedVariants,
        assetBlobs,
        updatedAt: new Date().toISOString(),
      };
      // History is optional: backups from before history support have no
      // history entry and restore with an empty history.
      let history: ProjectSnapshot[] = [];
      const historyName = historyFileName(modelIndex);
      const historyEntry = byName.get(historyName);
      if (historyEntry !== undefined) {
        expected.add(historyName);
        if (!hasEntryData(historyEntry) || historyEntry.uncompressedSize > MAX_HISTORY_BYTES) {
          throw new Error('Backup contains invalid version history.');
        }
        const historyBytes = await historyEntry.getData(new Uint8ArrayWriter());
        const rawHistory = JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(historyBytes),
        ) as unknown;
        history = readBackupHistory(rawHistory, record.id);
      }
      copies.push({ record, history });
    }
    if (expected.size !== byName.size ||
        [...byName.keys()].some((name) => !expected.has(name))) {
      throw new Error('Backup ZIP contains unexpected content.');
    }
    return copies;
  } finally {
    await reader.close();
  }
}
