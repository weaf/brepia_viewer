import { describe, expect, it } from "vitest";
import {
  DEFAULT_GUI_EXPERIMENTS,
  GUI_EXPERIMENT_DEFINITIONS,
  GUI_EXPERIMENTS_STORAGE_KEY,
  anyGuiExperimentEnabled,
  loadGuiExperiments,
  parseGuiExperiments,
  saveGuiExperiments,
  withGuiExperiment,
} from "./guiExperiments";

describe("GUI experiments", () => {
  it("defines each experiment once with a name and description, all off by default", () => {
    const ids = GUI_EXPERIMENT_DEFINITIONS.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    for (const definition of GUI_EXPERIMENT_DEFINITIONS) {
      expect(definition.name.length).toBeGreaterThan(0);
      expect(definition.description.length).toBeGreaterThan(0);
      expect(DEFAULT_GUI_EXPERIMENTS[definition.id]).toBe(false);
    }
    expect(anyGuiExperimentEnabled(DEFAULT_GUI_EXPERIMENTS)).toBe(false);
  });

  it("defaults off for missing, malformed or non-object stored values", () => {
    for (const value of [null, "", "not json", "true", "[]", "42", '"parametersFirst"']) {
      expect(parseGuiExperiments(value)).toEqual(DEFAULT_GUI_EXPERIMENTS);
    }
  });

  it("restores only explicitly true experiments and ignores unknown keys", () => {
    const parsed = parseGuiExperiments(
      JSON.stringify({
        parametersFirst: true,
        viewerFirst: "true",
        compactGallery: 1,
        compactHeader: false,
        removedExperiment: true,
      }),
    );
    expect(parsed).toEqual({ ...DEFAULT_GUI_EXPERIMENTS, parametersFirst: true });
    expect(anyGuiExperimentEnabled(parsed)).toBe(true);
  });

  it("toggles one experiment without touching the others or the input", () => {
    const on = withGuiExperiment(DEFAULT_GUI_EXPERIMENTS, "compactGallery", true);
    expect(on).toEqual({ ...DEFAULT_GUI_EXPERIMENTS, compactGallery: true });
    expect(DEFAULT_GUI_EXPERIMENTS.compactGallery).toBe(false);
    const both = withGuiExperiment(on, "viewerFirst", true);
    expect(withGuiExperiment(both, "compactGallery", false)).toEqual({
      ...DEFAULT_GUI_EXPERIMENTS,
      viewerFirst: true,
    });
  });

  it("persists choices through storage and survives unavailable storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    const chosen = withGuiExperiment(DEFAULT_GUI_EXPERIMENTS, "compactHeader", true);
    saveGuiExperiments(chosen, storage);
    expect(store.has(GUI_EXPERIMENTS_STORAGE_KEY)).toBe(true);
    expect(loadGuiExperiments(storage)).toEqual(chosen);

    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadGuiExperiments(broken)).toEqual(DEFAULT_GUI_EXPERIMENTS);
    expect(() => saveGuiExperiments(chosen, broken)).not.toThrow();
    expect(loadGuiExperiments(undefined)).toEqual(DEFAULT_GUI_EXPERIMENTS);
  });
});
