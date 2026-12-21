import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { createLocalProjectBackup, readLocalProjectBackup } from './localProjectBackup';
import type { LocalModelRecord } from '@/services/localModelLibrary';
import { normalizeOpenScadProject, type OpenScadProject } from '@shared/openScadProject';
import {
  MAX_PROJECT_SNAPSHOTS,
  createProjectSnapshot,
  type ProjectSnapshot,
} from './projectHistory';

const encoder = new TextEncoder();

async function makeFixture(): Promise<LocalModelRecord> {
  const assetData = encoder.encode('solid simple\nendsolid simple\n');
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', assetData.buffer)),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
  const project: OpenScadProject = {
    schemaVersion: 1,
    entrypointPath: 'main.scad',
    files: [
      { path: 'main.scad', content: 'include <lib/helper.scad>;\nimport("mesh.stl");\nwidth=12;\n' },
      { path: 'lib/helper.scad', content: 'module helper(){cube(2);}\n' },
    ],
    assets: [{
      path: 'mesh.stl',
      storagePath: 'saved/assets/mesh.stl',
      mediaType: 'model/stl',
      byteLength: assetData.byteLength,
      sha256: digest,
    }],
  };
  return {
    id: 'upload:fixture-original',
    name: 'Multi-file example',
    origin: 'upload',
    project,
    assetBlobs: { 'mesh.stl': new Blob([assetData], { type: 'model/stl' }) },
    updatedAt: '2026-11-08T20:00:00.000Z',
  };
}

describe('private local project ZIP backup', () => {
  it('round-trips a multi-file project and validates its binary asset', async () => {
    const original = await makeFixture();
    const backup = await createLocalProjectBackup([original]);
    expect(backup.size).toBeGreaterThan(0);
    const copies = await readLocalProjectBackup(backup);
    expect(copies).toHaveLength(1);
    expect(copies[0].record.id).not.toBe(original.id);
    expect(copies[0].record.origin).toBe('upload');
    expect(copies[0].record.project).toEqual(normalizeOpenScadProject(original.project));
    expect(await copies[0].record.assetBlobs['mesh.stl'].text())
      .toBe(await original.assetBlobs['mesh.stl'].text());
  });
  it('rejects a tampered ZIP asset instead of silently restoring it', async () => {
    const backup = await createLocalProjectBackup([await makeFixture()]);
    const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    files['assets/0/0'][0] = 88;
    const tampered = new Blob([new Uint8Array(zipSync(files))]);
    await expect(readLocalProjectBackup(tampered)).rejects.toThrow(/checksum/);
  });
  it('rejects unrecognized extra entries and invalid ZIP input', async () => {
    const backup = await createLocalProjectBackup([await makeFixture()]);
    const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    files['outside.txt'] = encoder.encode('unexpected');
    const injected = new Blob([new Uint8Array(zipSync(files))]);
    await expect(readLocalProjectBackup(injected)).rejects.toThrow(/unsafe entry/);
    await expect(readLocalProjectBackup(new Blob(['not zip']))).rejects.toThrow();
  });
  it('creates distinct copies when two projects are restored', async () => {
    const original = await makeFixture();
    const second: LocalModelRecord = {
      ...original,
      id: 'built-in:example',
      origin: 'built-in',
      name: 'Edited built-in',
    };
    const copies = await readLocalProjectBackup(await createLocalProjectBackup([original, second]));
    expect(copies).toHaveLength(2);
    expect(new Set(copies.map((item) => item.record.id)).size).toBe(2);
    expect(copies[1].record.origin).toBe('upload');
    expect(copies[1].record.name).toBe('Edited built-in');
  });

  function makeHistory(record: LocalModelRecord, widths: number[]): ProjectSnapshot[] {
    return widths.map((width, index) => createProjectSnapshot({
      id: 'snapshot-' + index,
      modelId: record.id,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      reason: index === 0 ? 'save' : 'before-restore',
      project: {
        ...record.project,
        files: record.project.files.map((file) =>
          file.path === 'main.scad'
            ? { ...file, content: file.content.replace('width=12', 'width=' + width) }
            : file),
      },
      savedVariants: {
        originalParameters: { width: '12' },
        parameterSets: { Wide: { width: String(width) } },
        activeName: 'Wide',
      },
    }));
  }

  it('round-trips version history onto the restored copy with fresh ids', async () => {
    const original = await makeFixture();
    const history = makeHistory(original, [10, 20]);
    const backup = await createLocalProjectBackup(
      [original],
      new Map([[original.id, history]]),
    );
    const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(
      ['assets/0/0', 'history/0.json', 'manifest.json'],
    );
    const copies = await readLocalProjectBackup(backup);
    expect(copies).toHaveLength(1);
    const restored = copies[0].history;
    expect(restored).toHaveLength(2);
    // Newest first, re-homed onto the copy, content preserved.
    expect(restored[0].createdAt).toBe(history[1].createdAt);
    expect(restored[0].reason).toBe('before-restore');
    expect(restored[0].project).toEqual(normalizeOpenScadProject(history[1].project));
    expect(restored[0].savedVariants).toEqual(history[1].savedVariants);
    expect(restored[1].project.files.find((f) => f.path === 'main.scad')?.content)
      .toContain('width=10');
    for (const snapshot of restored) {
      expect(snapshot.modelId).toBe(copies[0].record.id);
      expect(snapshot.modelId).not.toBe(original.id);
      expect(history.map((entry) => entry.id)).not.toContain(snapshot.id);
      expect(snapshot.byteSize).toBeGreaterThan(0);
    }
    expect(new Set(restored.map((entry) => entry.id)).size).toBe(2);
  });

  it('imports backups without history entries (older format) with empty history', async () => {
    const original = await makeFixture();
    // Exactly what older versions wrote: manifest + assets, no history entry.
    const backup = await createLocalProjectBackup([original]);
    const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['assets/0/0', 'manifest.json']);
    const copies = await readLocalProjectBackup(backup);
    expect(copies[0].history).toEqual([]);
    expect(copies[0].record.project).toEqual(normalizeOpenScadProject(original.project));
  });

  it('keeps histories of several projects separate and caps at the local limit', async () => {
    const original = await makeFixture();
    const second: LocalModelRecord = {
      ...original,
      id: 'upload:second',
      name: 'Second',
    };
    const many = makeHistory(
      original,
      Array.from({ length: MAX_PROJECT_SNAPSHOTS + 3 }, (_, i) => i + 1),
    );
    const copies = await readLocalProjectBackup(await createLocalProjectBackup(
      [original, second],
      new Map([
        [original.id, many],
        [second.id, makeHistory(second, [7])],
      ]),
    ));
    expect(copies[0].history).toHaveLength(MAX_PROJECT_SNAPSHOTS);
    // The oldest snapshots are the ones dropped, like local retention.
    expect(copies[0].history.at(-1)?.createdAt)
      .toBe(many[3].createdAt);
    expect(copies[1].history).toHaveLength(1);
    expect(copies[1].history[0].modelId).toBe(copies[1].record.id);
  });

  it('rejects tampered or malformed history instead of restoring it', async () => {
    const original = await makeFixture();
    const backup = await createLocalProjectBackup(
      [original],
      new Map([[original.id, makeHistory(original, [10])]]),
    );
    const tamper = async (mutate: (history: unknown[]) => void) => {
      const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
      const history = JSON.parse(new TextDecoder().decode(files['history/0.json'])) as unknown[];
      mutate(history);
      files['history/0.json'] = encoder.encode(JSON.stringify(history));
      return new Blob([new Uint8Array(zipSync(files))]);
    };
    await expect(readLocalProjectBackup(await tamper((history) => {
      (history[0] as { reason: string }).reason = 'bogus';
    }))).rejects.toThrow(/version history/);
    await expect(readLocalProjectBackup(await tamper((history) => {
      history.push(history[0]); // Duplicate snapshot id.
    }))).rejects.toThrow(/version history/);
    await expect(readLocalProjectBackup(await tamper((history) => {
      (history[0] as { savedVariants: unknown }).savedVariants = {
        originalParameters: {},
        parameterSets: {},
        activeName: 'Missing',
      };
    }))).rejects.toThrow(/missing active variant/);
    const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    files['history/9.json'] = files['history/0.json']; // No such model.
    await expect(readLocalProjectBackup(
      new Blob([new Uint8Array(zipSync(files))]),
    )).rejects.toThrow(/unexpected content/);
  });

  it('refuses to back up history that belongs to another project', async () => {
    const original = await makeFixture();
    const foreign = makeHistory({ ...original, id: 'upload:other' }, [10]);
    await expect(createLocalProjectBackup(
      [original],
      new Map([[original.id, foreign]]),
    )).rejects.toThrow(/version history is invalid/);
  });
});
