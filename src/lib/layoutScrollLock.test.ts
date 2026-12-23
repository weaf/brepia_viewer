import { describe, expect, it } from "vitest";
import {
  LAYOUT_SCROLL_LOCK_KEY,
  effectiveLayoutLocked,
  loadLayoutScrollLockPreference,
  saveLayoutScrollLockPreference,
} from "./layoutScrollLock";

function fakeStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    storage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  };
}

describe("layout scroll lock", () => {
  it("is locked by default on mobile and unlocked on desktop", () => {
    expect(effectiveLayoutLocked(null, true)).toBe(true);
    expect(effectiveLayoutLocked(null, false)).toBe(false);
  });

  it("an explicit choice wins over the viewport default", () => {
    expect(effectiveLayoutLocked(false, true)).toBe(false);
    expect(effectiveLayoutLocked(true, false)).toBe(true);
  });

  it("persists the explicit choice per device", () => {
    const { storage } = fakeStorage();
    expect(loadLayoutScrollLockPreference(storage)).toBeNull();
    saveLayoutScrollLockPreference(false, storage);
    expect(loadLayoutScrollLockPreference(storage)).toBe(false);
    saveLayoutScrollLockPreference(true, storage);
    expect(loadLayoutScrollLockPreference(storage)).toBe(true);
  });

  it("clears stored choices from the removed experiments", () => {
    const { store, storage } = fakeStorage({
      "brepia-experiment-sticky-viewer": "true",
      "brepia-experiment-direct-manipulation": "true",
      "brepia-no-drag-handles-notice-dismissed": '["megabot"]',
      [LAYOUT_SCROLL_LOCK_KEY]: "false",
    });
    expect(loadLayoutScrollLockPreference(storage)).toBe(false);
    expect([...store.keys()]).toEqual([LAYOUT_SCROLL_LOCK_KEY]);
  });

  it("tolerates corrupt values and storage that throws", () => {
    const { storage } = fakeStorage({ [LAYOUT_SCROLL_LOCK_KEY]: "yes" });
    expect(loadLayoutScrollLockPreference(storage)).toBeNull();
    const denied = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
      removeItem: () => { throw new Error("denied"); },
    };
    expect(loadLayoutScrollLockPreference(denied)).toBeNull();
    expect(() => saveLayoutScrollLockPreference(true, denied)).not.toThrow();
  });
});
