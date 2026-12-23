import { describe, expect, it } from "vitest";
import {
  DIRECT_MANIPULATION_EXPERIMENT_KEY,
  STICKY_VIEWER_EXPERIMENT_KEY,
  loadExperiment,
  loadNoDragHandlesNoticeDismissed,
  readExperimentalMode,
  saveExperiment,
  saveNoDragHandlesNoticeDismissed,
} from "./experimentalMode";

describe("experimental mode preference", () => {
  it("is opt-in and defaults off for missing or unknown values", () => {
    expect(readExperimentalMode(null)).toBe(false);
    expect(readExperimentalMode("")).toBe(false);
    expect(readExperimentalMode("false")).toBe(false);
    expect(readExperimentalMode("TRUE")).toBe(false);
    expect(readExperimentalMode("1")).toBe(false);
  });
  it("restores only an explicitly enabled mode", () => {
    expect(readExperimentalMode("true")).toBe(true);
  });
});

describe("persisted experiment toggles", () => {
  it("default off and round-trip per device", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    expect(loadExperiment(STICKY_VIEWER_EXPERIMENT_KEY, storage)).toBe(false);
    expect(loadExperiment(DIRECT_MANIPULATION_EXPERIMENT_KEY, storage)).toBe(false);
    saveExperiment(STICKY_VIEWER_EXPERIMENT_KEY, true, storage);
    expect(loadExperiment(STICKY_VIEWER_EXPERIMENT_KEY, storage)).toBe(true);
    expect(loadExperiment(DIRECT_MANIPULATION_EXPERIMENT_KEY, storage)).toBe(false);
    saveExperiment(STICKY_VIEWER_EXPERIMENT_KEY, false, storage);
    expect(loadExperiment(STICKY_VIEWER_EXPERIMENT_KEY, storage)).toBe(false);
  });

  it("fails closed when storage throws", () => {
    const storage = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
    };
    expect(loadExperiment(STICKY_VIEWER_EXPERIMENT_KEY, storage)).toBe(false);
    expect(() => saveExperiment(STICKY_VIEWER_EXPERIMENT_KEY, true, storage)).not.toThrow();
  });
});

describe("no-drag-handles notice dismissal", () => {
  it("is remembered per model, not for other models", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    expect(loadNoDragHandlesNoticeDismissed("megabot", storage)).toBe(false);
    saveNoDragHandlesNoticeDismissed("megabot", storage);
    expect(loadNoDragHandlesNoticeDismissed("megabot", storage)).toBe(true);
    expect(loadNoDragHandlesNoticeDismissed("snowflake", storage)).toBe(false);
    expect(loadNoDragHandlesNoticeDismissed(undefined, storage)).toBe(false);
  });

  it("tolerates corrupt storage and storage that throws", () => {
    const corrupt = {
      getItem: () => "not json",
      setItem: () => undefined,
    };
    expect(loadNoDragHandlesNoticeDismissed("megabot", corrupt)).toBe(false);
    const denied = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
    };
    expect(loadNoDragHandlesNoticeDismissed("megabot", denied)).toBe(false);
    expect(() => saveNoDragHandlesNoticeDismissed("megabot", denied)).not.toThrow();
  });
});
