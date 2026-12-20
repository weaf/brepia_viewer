import {
  normalizeOpenScadProject,
  type OpenScadProject,
} from "@shared/openScadProject";
import {
  captureCustomizerValues,
  parseOpenScadPresetJson,
  serializeOpenScadPresetJson,
  type OpenScadParameterSet,
  type SavedVariants,
} from "@/lib/openScadPresets";

/**
 * Version history for browser-local projects.
 *
 * A snapshot captures the full project source (all files, with the current
 * Customizer parameter values already written into the entrypoint), the
 * captured parameter values, and the saved variants, so restoring a version
 * brings back source and parameters together. Asset blobs are deliberately
 * not copied: they can be tens of megabytes, they never change for an
 * existing local record, and the project manifest in the snapshot references
 * them by checksum. Restore validates that the referenced assets are still
 * present before changing anything.
 */

export type ProjectSnapshotReason = "save" | "before-restore" | "restore";

export type ProjectSnapshot = {
  id: string;
  modelId: string;
  /** ISO timestamp of when the snapshot was taken. */
  createdAt: string;
  reason: ProjectSnapshotReason;
  project: OpenScadProject;
  /** Customizer parameter values captured from the entrypoint source. */
  parameters: OpenScadParameterSet;
  savedVariants?: SavedVariants;
  /** Approximate stored size, used for the per-project history byte cap. */
  byteSize: number;
};

/** Keep at most this many snapshots per project. */
export const MAX_PROJECT_SNAPSHOTS = 20;
/**
 * Additional per-project cap so a large multi-file project cannot fill the
 * browser storage quota with history alone (20 x 1 MiB of source). The
 * newest snapshot is always kept, even if it alone exceeds the cap.
 */
export const MAX_PROJECT_HISTORY_BYTES = 10 * 1024 * 1024;

export function projectSnapshotReasonLabel(
  reason: ProjectSnapshotReason,
): string {
  switch (reason) {
    case "before-restore":
      return "Saved before restore";
    case "restore":
      return "Restored version";
    default:
      return "Saved";
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return (
    "{" +
    entries
      .map(([key, entry]) => JSON.stringify(key) + ":" + canonicalJson(entry))
      .join(",") +
    "}"
  );
}

/**
 * Exact content identity for deduplication. The project is normalized first
 * (files and assets sorted), so only real source, parameter or variant
 * changes produce a different fingerprint.
 */
export function projectSnapshotFingerprint(
  project: OpenScadProject,
  savedVariants?: SavedVariants,
): string {
  return canonicalJson({
    project: normalizeOpenScadProject(project),
    savedVariants: savedVariants ?? null,
  });
}

export function isSameSnapshotContent(
  left: Pick<ProjectSnapshot, "project" | "savedVariants">,
  right: Pick<ProjectSnapshot, "project" | "savedVariants">,
): boolean {
  return (
    projectSnapshotFingerprint(left.project, left.savedVariants) ===
    projectSnapshotFingerprint(right.project, right.savedVariants)
  );
}

function captureParameters(project: OpenScadProject): OpenScadParameterSet {
  const entrypoint = project.files.find(
    (file) => file.path === project.entrypointPath,
  );
  if (!entrypoint) return {};
  try {
    return captureCustomizerValues(entrypoint.content);
  } catch {
    // Parameter capture is descriptive; never let it break a snapshot.
    return {};
  }
}

export function createProjectSnapshot(input: {
  id: string;
  modelId: string;
  createdAt: string;
  reason: ProjectSnapshotReason;
  project: OpenScadProject;
  savedVariants?: SavedVariants;
}): ProjectSnapshot {
  const project = normalizeOpenScadProject(input.project);
  const snapshot: ProjectSnapshot = {
    id: input.id,
    modelId: input.modelId,
    createdAt: input.createdAt,
    reason: input.reason,
    project,
    parameters: captureParameters(project),
    savedVariants: input.savedVariants,
    byteSize: 0,
  };
  snapshot.byteSize = estimateSnapshotByteSize(snapshot);
  return snapshot;
}

export function estimateSnapshotByteSize(
  snapshot: Pick<ProjectSnapshot, "project" | "parameters" | "savedVariants">,
): number {
  return new TextEncoder().encode(
    JSON.stringify({
      project: snapshot.project,
      parameters: snapshot.parameters,
      savedVariants: snapshot.savedVariants ?? null,
    }),
  ).byteLength;
}

/** Newest first; ties broken by id so ordering is stable. */
export function sortProjectSnapshots(
  snapshots: readonly ProjectSnapshot[],
): ProjectSnapshot[] {
  return [...snapshots].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) ||
      right.id.localeCompare(left.id),
  );
}

export type SnapshotRetentionPlan = {
  /** False when the candidate duplicates the newest snapshot. */
  add: boolean;
  /** Existing snapshot ids to delete so the limits hold after adding. */
  deleteIds: string[];
};

/**
 * Decide whether a candidate snapshot is stored and which older snapshots
 * are pruned. Identical consecutive saves (for example pressing Save without
 * changes) never create a duplicate entry.
 */
export function planSnapshotRetention(
  existing: readonly ProjectSnapshot[],
  candidate: ProjectSnapshot,
  limits: { maxSnapshots?: number; maxBytes?: number } = {},
): SnapshotRetentionPlan {
  const maxSnapshots = limits.maxSnapshots ?? MAX_PROJECT_SNAPSHOTS;
  const maxBytes = limits.maxBytes ?? MAX_PROJECT_HISTORY_BYTES;
  const sorted = sortProjectSnapshots(existing);
  const newest = sorted[0];
  const add = !newest || !isSameSnapshotContent(newest, candidate);
  const retained = add ? [candidate, ...sorted] : sorted;

  const deleteIds: string[] = [];
  let keptCount = 0;
  let keptBytes = 0;
  for (const snapshot of retained) {
    const size =
      typeof snapshot.byteSize === "number" && snapshot.byteSize > 0
        ? snapshot.byteSize
        : estimateSnapshotByteSize(snapshot);
    const keep =
      keptCount === 0 ||
      (keptCount < maxSnapshots && keptBytes + size <= maxBytes);
    if (keep) {
      keptCount += 1;
      keptBytes += size;
    } else if (snapshot.id !== candidate.id) {
      deleteIds.push(snapshot.id);
    }
  }
  return { add, deleteIds };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStoredSavedVariants(value: unknown): SavedVariants | undefined {
  if (!isRecord(value)) return undefined;
  const { originalParameters, parameterSets, activeName } = value;
  if (
    !isRecord(originalParameters) ||
    !isRecord(parameterSets) ||
    (activeName !== null && typeof activeName !== "string")
  ) {
    return undefined;
  }
  try {
    // Same round-trip validation as project backup restore.
    const validated = parseOpenScadPresetJson(
      serializeOpenScadPresetJson({
        ...(parameterSets as SavedVariants["parameterSets"]),
        __brepia_original__: originalParameters as OpenScadParameterSet,
      }),
    );
    const original = validated.__brepia_original__;
    delete validated.__brepia_original__;
    if (
      activeName &&
      !Object.prototype.hasOwnProperty.call(validated, activeName)
    ) {
      return undefined;
    }
    return {
      originalParameters: original,
      parameterSets: validated,
      activeName: activeName as string | null,
    };
  } catch {
    return undefined;
  }
}

/**
 * Validate a snapshot read back from storage. Returns undefined for entries
 * that are corrupt or belong to another model, so one bad entry can never
 * break the history list or a restore. Invalid saved variants are dropped
 * while keeping the source snapshot itself.
 */
export function parseStoredProjectSnapshot(
  value: unknown,
  modelId: string,
): ProjectSnapshot | undefined {
  if (!isRecord(value)) return undefined;
  const { id, createdAt, reason } = value;
  if (
    typeof id !== "string" ||
    !id ||
    value.modelId !== modelId ||
    typeof createdAt !== "string" ||
    Number.isNaN(Date.parse(createdAt)) ||
    (reason !== "save" && reason !== "before-restore" && reason !== "restore")
  ) {
    return undefined;
  }
  let project: OpenScadProject;
  try {
    project = normalizeOpenScadProject(value.project as OpenScadProject);
  } catch {
    return undefined;
  }
  const parameters = isRecord(value.parameters)
    ? Object.fromEntries(
        Object.entries(value.parameters).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : captureParameters(project);
  const snapshot: ProjectSnapshot = {
    id,
    modelId,
    createdAt,
    reason,
    project,
    parameters,
    savedVariants: parseStoredSavedVariants(value.savedVariants),
    byteSize:
      typeof value.byteSize === "number" &&
      Number.isFinite(value.byteSize) &&
      value.byteSize > 0
        ? value.byteSize
        : 0,
  };
  if (!snapshot.byteSize) {
    snapshot.byteSize = estimateSnapshotByteSize(snapshot);
  }
  return snapshot;
}

/**
 * Check that a snapshot can be restored onto the current record. Assets are
 * not copied into snapshots, so every asset the snapshot references must
 * still exist locally with the recorded size. Throws with a user-facing
 * message and changes nothing when it cannot be restored.
 */
export function validateSnapshotForRestore(
  snapshot: ProjectSnapshot,
  assetBlobs: Record<string, Blob>,
): OpenScadProject {
  const project = normalizeOpenScadProject(snapshot.project);
  for (const asset of project.assets ?? []) {
    const blob = assetBlobs[asset.path];
    if (!(blob instanceof Blob) || blob.size !== asset.byteLength) {
      throw new Error(
        `This version needs the asset ${asset.path}, which is no longer ` +
          "stored with the project, so it cannot be restored.",
      );
    }
  }
  return project;
}
