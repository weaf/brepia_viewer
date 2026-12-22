import { beforeEach, describe, expect, it, vi } from "vitest";

// Deterministic hook harness, same approach as GradientPanel.test.tsx:
// the real hook logic runs, only React state slots are simulated.
const hooks = vi.hoisted(() => ({
  values: [] as unknown[],
  index: 0,
}));
vi.mock("react", () => ({
  useState: (initial: unknown) => {
    const i = hooks.index++;
    if (!(i in hooks.values)) hooks.values[i] = initial;
    return [
      hooks.values[i],
      (v: unknown) => {
        hooks.values[i] =
          typeof v === "function"
            ? (v as (old: unknown) => unknown)(hooks.values[i])
            : v;
      },
    ];
  },
  useCallback: (fn: unknown) => {
    hooks.index++;
    return fn;
  },
}));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock("@/utils/downloadUtils", () => ({ downloadFile }));

import { useModelExport } from "./useModelExport";
import type { LocalModelRecord } from "@/services/localModelLibrary";
import type { LocalOpenScadPreviewExportState } from "@/components/viewer/LocalOpenScadPreview";

const project = {
  entrypointPath: "box.scad",
  files: [{ path: "box.scad", content: "cube(10);" }],
} as LocalModelRecord["project"];
const activeRecord = {
  id: "model-1",
  name: "Box",
  project,
} as LocalModelRecord;

function render(gradientEnabled = false) {
  hooks.index = 0;
  return useModelExport({ activeRecord, gradientEnabled });
}

function previewState(
  overrides: Partial<LocalOpenScadPreviewExportState> = {},
): LocalOpenScadPreviewExportState {
  return {
    project,
    output: new Blob(["stl"]),
    isCompiling: false,
    exportDxf: vi.fn(async () => new Blob(["dxf"])),
    exportFormat: vi.fn(async () => new Blob(["3mf"])),
    gradientThreeMf: null,
    ...overrides,
  } as LocalOpenScadPreviewExportState;
}

describe("useModelExport", () => {
  beforeEach(() => {
    hooks.values = [];
    toast.mockClear();
    downloadFile.mockClear();
  });

  it("keeps every format unavailable until the preview reports state", () => {
    const api = render();
    expect(api.exportFormatAvailable("scad")).toBe(false);
    expect(api.exportFormatAvailable("3mf")).toBe(false);
    expect(api.gradientThreeMf).toBeNull();
  });

  it("enables menu formats from preview state and downloads SCAD source", async () => {
    let api = render();
    api.handlePreviewExportStateChange(previewState());
    api = render();
    expect(api.exportFormatAvailable("scad")).toBe(true);
    expect(api.exportFormatAvailable("3mf")).toBe(true);
    expect(api.exportFormatAvailable("orca3mf")).toBe(true);
    await api.exportModel("scad");
    expect(downloadFile).toHaveBeenCalledWith({
      content: "cube(10);",
      filename: "Box.scad",
      mimeType: "text/plain",
    });
    expect(render().exportingFormat).toBeNull();
  });

  it("explains why a format is unavailable", () => {
    let api = render();
    expect(api.exportFormatUnavailableReason("stl")).toBe("Preview is not ready yet");
    api.handlePreviewExportStateChange(previewState({ isCompiling: true }));
    api = render();
    expect(api.exportFormatUnavailableReason("stl")).toBe("Compiling preview…");
    expect(api.exportFormatUnavailableReason("scad")).toBe("Compiling preview…");
    api.handlePreviewExportStateChange(previewState({ output: undefined }));
    api = render();
    expect(api.exportFormatUnavailableReason("stl")).toContain("No compiled model yet");
    expect(api.exportFormatUnavailableReason("scad")).toBeNull();
    api.handlePreviewExportStateChange(previewState());
    api = render();
    expect(api.exportFormatUnavailableReason("stl")).toBeNull();
    expect(api.exportFormatUnavailableReason("3mf")).toBeNull();
  });

  it("explains an unavailable gradient export", () => {
    const gradientThreeMf = { available: false, nozzle: 0.4, lineWidth: 0.42 };
    let api = render(true);
    api.handlePreviewExportStateChange(previewState({ gradientThreeMf }));
    api = render(true);
    expect(api.exportFormatAvailable("3mf")).toBe(false);
    expect(api.exportFormatUnavailableReason("3mf")).toContain("Gradient export is not ready");
    expect(api.exportFormatUnavailableReason("stl")).toBeNull();
  });

  it("only exposes the gradient archive while gradient is enabled", () => {
    const gradientThreeMf = {
      available: true,
      nozzle: 0.4,
      lineWidth: 0.42,
    };
    let api = render(false);
    api.handlePreviewExportStateChange(previewState({ gradientThreeMf }));
    api = render(false);
    expect(api.gradientThreeMf).toBeNull();
    api = render(true);
    expect(api.gradientThreeMf).toEqual(gradientThreeMf);
    expect(api.exportFormatAvailable("3mf")).toBe(true);
  });
});
