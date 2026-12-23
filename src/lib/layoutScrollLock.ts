export const LAYOUT_SCROLL_LOCK_KEY = "brepia-layout-scroll-locked";

/** Stored choices from the removed sticky/handles experiments. */
const LEGACY_EXPERIMENT_KEYS = [
  "brepia-experiment-sticky-viewer",
  "brepia-experiment-direct-manipulation",
  "brepia-no-drag-handles-notice-dismissed",
] as const;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

/** Remove stored choices for experiments that no longer exist. */
export function clearLegacyExperimentStorage(
  storage: StorageLike | undefined = defaultStorage(),
): void {
  try {
    for (const key of LEGACY_EXPERIMENT_KEYS) storage?.removeItem(key);
  } catch {
    // Private mode / quota: stale keys are harmless if they stay.
  }
}

/**
 * The user's explicit scroll-lock choice, or null when they have not
 * made one yet. Loading also clears the removed experiments' keys.
 */
export function loadLayoutScrollLockPreference(
  storage: StorageLike | undefined = defaultStorage(),
): boolean | null {
  clearLegacyExperimentStorage(storage);
  try {
    const value = storage?.getItem(LAYOUT_SCROLL_LOCK_KEY);
    return value === "true" ? true : value === "false" ? false : null;
  } catch {
    return null;
  }
}

/** Persist the explicit scroll-lock choice per device. */
export function saveLayoutScrollLockPreference(
  locked: boolean,
  storage: StorageLike | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(LAYOUT_SCROLL_LOCK_KEY, locked ? "true" : "false");
  } catch {
    // Private mode / quota: the choice still holds for this session.
  }
}

/**
 * Scroll lock is on by default on mobile, so the 3D viewer stays at
 * the top while the panels scroll below it. Desktop keeps normal
 * page scrolling by default. An explicit choice wins on both.
 */
export function effectiveLayoutLocked(
  preference: boolean | null,
  isMobile: boolean,
): boolean {
  return preference ?? isMobile;
}
