/**
 * Gallery card density: the compact grid is the standard layout, and the
 * gallery toolbar icon switches to the previous, roomier cards. The choice
 * persists per device; anything missing or malformed falls back to compact.
 *
 * This replaces the short-lived GUI experiments (PR #91). Their stored
 * choices under the legacy key are ignored — compact gallery and the compact
 * editor header became standard, the other two experiments were removed —
 * and the legacy key is cleaned up on load so stale values cannot linger.
 */
export type GalleryDensity = "compact" | "comfortable";

export const DEFAULT_GALLERY_DENSITY: GalleryDensity = "compact";

export const GALLERY_DENSITY_STORAGE_KEY = "brepia-gallery-density";

/** Storage key of the removed GUI experiments; only used for cleanup. */
export const LEGACY_GUI_EXPERIMENTS_STORAGE_KEY = "brepia-gui-experiments";

/** Only an explicitly stored "comfortable" opts out of the compact standard. */
export function parseGalleryDensity(value: string | null): GalleryDensity {
  return value === "comfortable" ? "comfortable" : DEFAULT_GALLERY_DENSITY;
}

type DensityStorage = Pick<Storage, "getItem" | "removeItem">;
type DensityWriter = Pick<Storage, "setItem">;

function defaultStorage(): Storage | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

export function loadGalleryDensity(
  storage: DensityStorage | undefined = defaultStorage(),
): GalleryDensity {
  try {
    // Best-effort cleanup of the removed experiments' choices. Their values
    // are never read, so an old stored choice cannot break or alter the UI.
    storage?.removeItem(LEGACY_GUI_EXPERIMENTS_STORAGE_KEY);
    return parseGalleryDensity(
      storage?.getItem(GALLERY_DENSITY_STORAGE_KEY) ?? null,
    );
  } catch {
    // Storage may be unavailable (private mode); the standard applies.
    return DEFAULT_GALLERY_DENSITY;
  }
}

export function saveGalleryDensity(
  density: GalleryDensity,
  storage: DensityWriter | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(GALLERY_DENSITY_STORAGE_KEY, density);
  } catch {
    // Best-effort: the choice still applies for this session via state.
  }
}

export function toggleGalleryDensity(current: GalleryDensity): GalleryDensity {
  return current === "compact" ? "comfortable" : "compact";
}
