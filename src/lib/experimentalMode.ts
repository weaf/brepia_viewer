// Fail closed when a stored value is unknown or from an older experiment.
export function readExperimentalMode(value: string | null): boolean {
  return value === "true";
}

export const STICKY_VIEWER_EXPERIMENT_KEY = "brepia-experiment-sticky-viewer";
export const DIRECT_MANIPULATION_EXPERIMENT_KEY =
  "brepia-experiment-direct-manipulation";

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
