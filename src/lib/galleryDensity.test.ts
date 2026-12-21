import { describe, expect, it } from "vitest";
import {
  DEFAULT_GALLERY_DENSITY,
  GALLERY_DENSITY_STORAGE_KEY,
  LEGACY_GUI_EXPERIMENTS_STORAGE_KEY,
  loadGalleryDensity,
  parseGalleryDensity,
  saveGalleryDensity,
  toggleGalleryDensity,
} from "./galleryDensity";

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

describe("gallery density", () => {
  it("defaults to the compact grid", () => {
    expect(DEFAULT_GALLERY_DENSITY).toBe("compact");
    expect(loadGalleryDensity(memoryStorage())).toBe("compact");
    expect(loadGalleryDensity(undefined)).toBe("compact");
  });

  it("falls back to compact for missing, malformed or unknown values", () => {
    for (const value of [null, "", "COMPACT", "roomy", "true", "[]", "{}"]) {
      expect(parseGalleryDensity(value)).toBe("compact");
    }
    expect(parseGalleryDensity("compact")).toBe("compact");
    expect(parseGalleryDensity("comfortable")).toBe("comfortable");
  });

  it("toggles between compact and the previous roomier layout", () => {
    expect(toggleGalleryDensity("compact")).toBe("comfortable");
    expect(toggleGalleryDensity("comfortable")).toBe("compact");
  });

  it("persists the choice per device and survives unavailable storage", () => {
    const storage = memoryStorage();
    saveGalleryDensity("comfortable", storage);
    expect(storage.store.get(GALLERY_DENSITY_STORAGE_KEY)).toBe("comfortable");
    expect(loadGalleryDensity(storage)).toBe("comfortable");
    saveGalleryDensity("compact", storage);
    expect(loadGalleryDensity(storage)).toBe("compact");

    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadGalleryDensity(broken)).toBe("compact");
    expect(() => saveGalleryDensity("comfortable", broken)).not.toThrow();
  });

  it("ignores and cleans up stored choices from the removed GUI experiments", () => {
    const legacy = JSON.stringify({
      parametersFirst: true,
      viewerFirst: true,
      compactGallery: false,
      compactHeader: true,
    });
    const storage = memoryStorage({
      [LEGACY_GUI_EXPERIMENTS_STORAGE_KEY]: legacy,
    });
    // Old experiment choices neither crash nor override the new standard.
    expect(loadGalleryDensity(storage)).toBe("compact");
    expect(storage.store.has(LEGACY_GUI_EXPERIMENTS_STORAGE_KEY)).toBe(false);

    const malformed = memoryStorage({
      [LEGACY_GUI_EXPERIMENTS_STORAGE_KEY]: "not json",
      [GALLERY_DENSITY_STORAGE_KEY]: "comfortable",
    });
    expect(loadGalleryDensity(malformed)).toBe("comfortable");
    expect(malformed.store.has(LEGACY_GUI_EXPERIMENTS_STORAGE_KEY)).toBe(false);
  });
});
