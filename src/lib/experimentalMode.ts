// Fail closed when a stored value is unknown or from an older experiment.
export function readExperimentalMode(value: string | null): boolean {
  return value === "true";
}

export const STICKY_VIEWER_EXPERIMENT_KEY = "brepia-experiment-sticky-viewer";
export const DIRECT_MANIPULATION_EXPERIMENT_KEY =
  "brepia-experiment-direct-manipulation";
export const NO_DRAG_HANDLES_NOTICE_DISMISSED_KEY =
  "brepia-no-drag-handles-notice-dismissed";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

/** Load a persisted experiment toggle; off unless explicitly enabled. */
export function loadExperiment(
  key: string,
  storage: StorageLike | undefined = defaultStorage(),
): boolean {
  try {
    return readExperimentalMode(storage?.getItem(key) ?? null);
  } catch {
    return false;
  }
}

/** Persist an experiment toggle per device. */
export function saveExperiment(
  key: string,
  enabled: boolean,
  storage: StorageLike | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(key, enabled ? "true" : "false");
  } catch {
    // Private mode / quota: the toggle still works for this session.
  }
}

function readDismissedModelIds(
  storage: StorageLike | undefined,
): string[] {
  try {
    const parsed: unknown = JSON.parse(
      storage?.getItem(NO_DRAG_HANDLES_NOTICE_DISMISSED_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

/**
 * Whether the "no drag handles for this model" notice was dismissed
 * for this model on this device. Per model, so a different model
 * without handles still gets the explanation once.
 */
export function loadNoDragHandlesNoticeDismissed(
  modelId: string | undefined,
  storage: StorageLike | undefined = defaultStorage(),
): boolean {
  if (!modelId) return false;
  return readDismissedModelIds(storage).includes(modelId);
}

/** Remember the dismissal for this model (bounded, newest last). */
export function saveNoDragHandlesNoticeDismissed(
  modelId: string | undefined,
  storage: StorageLike | undefined = defaultStorage(),
): void {
  if (!modelId) return;
  try {
    const ids = readDismissedModelIds(storage).filter((id) => id !== modelId);
    ids.push(modelId);
    storage?.setItem(
      NO_DRAG_HANDLES_NOTICE_DISMISSED_KEY,
      JSON.stringify(ids.slice(-200)),
    );
  } catch {
    // Private mode / quota: dismissal still holds for this session.
  }
}
