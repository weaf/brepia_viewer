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
vi.mock("@/utils/snapmakerU1ThreeMf", () => ({
  adaptOrca3mfToSnapmakerU1: async (blob: Blob) => blob,
  matchesU1GradientProfile: () => true,
}));

import { useModelExport } from "./useModelExport";
import { getPrintServices } from "@/config/printServices";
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
    exportFormat: vi.fn(async (format: string) => new Blob([format])),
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

  it("names the actual downloaded file in the toast, per format", async () => {
    let api = render();
    api.handlePreviewExportStateChange(previewState());
    api = render();
    await api.exportModel("3mf");
    expect(downloadFile).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "Box.3mf" }),
    );
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "3MF exported",
        description: expect.stringContaining("Saved as Box.3mf"),
      }),
    );
    toast.mockClear();
    await api.exportModel("dxf");
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "DXF exported",
        description: expect.stringContaining("Saved as Box.dxf"),
      }),
    );
    toast.mockClear();
    await api.exportModel("orca3mf");
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining("Saved as Box.orca.3mf"),
      }),
    );
  });

  it("explains why a format is unavailable", () => {
    let api = render();
    expect(api.exportFormatUnavailableReason("stl")).toBe("Preview is not ready yet");
    api.handlePreviewExportStateChange(previewState({ isCompiling: true }));
    api = render();
    expect(api.exportFormatUnavailableReason("stl")).toBe("Updating the model — wait a moment");
    expect(api.exportFormatUnavailableReason("scad")).toBe("Updating the model — wait a moment");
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

  it("downloads every menu format with model name, extension and MIME type", async () => {
    let api = render();
    api.handlePreviewExportStateChange(previewState());
    api = render();
    const cases = [
      ["stl", "Box.stl", "model/stl"],
      ["3mf", "Box.3mf", "model/3mf"],
      ["orca3mf", "Box.orca.3mf", "model/3mf"],
      ["orcaparts3mf", "Box.orca-parts.3mf", "model/3mf"],
      ["off", "Box.off", "application/octet-stream"],
      ["dxf", "Box.dxf", "application/dxf"],
    ] as const;
    for (const [format, filename, mimeType] of cases) {
      downloadFile.mockClear();
      await api.exportModel(format);
      expect(downloadFile).toHaveBeenCalledOnce();
      const call = downloadFile.mock.calls[0][0];
      expect(call.filename).toBe(filename);
      expect(call.mimeType).toBe(mimeType);
    }
  });

  it("names the Snapmaker U1 and gradient archive downloads", async () => {
    const gradientThreeMf = {
      available: true,
      nozzle: 0.4,
      lineWidth: 0.42,
    };
    let api = render(true);
    api.handlePreviewExportStateChange(previewState({ gradientThreeMf }));
    api = render(true);
    await api.exportModel("3mf");
    expect(downloadFile.mock.calls[0][0].filename).toBe("Box.3mf");
    expect(downloadFile.mock.calls[0][0].mimeType).toBe("model/3mf");
    // No revokeDelayMs override: the helper enforces its safe minimum.
    expect(downloadFile.mock.calls[0][0].revokeDelayMs).toBeUndefined();

    downloadFile.mockClear();
    api = render();
    api.handlePreviewExportStateChange(previewState());
    api = render();
    await api.exportModel("orca3mf", "0.4");
    expect(downloadFile.mock.calls[0][0].filename).toBe("Box.u1-04-single.3mf");
    downloadFile.mockClear();
    await api.exportModel("orcaparts3mf", "0.4");
    expect(downloadFile.mock.calls[0][0].filename).toBe("Box.u1-04-parts.3mf");
  });

  it("order print falls back to a manual download when the popup is blocked", async () => {
    const open = vi.fn(() => null);
    vi.stubGlobal("window", { open });
    try {
      let api = render();
      api.handlePreviewExportStateChange(previewState());
      api = render();
      const [service] = getPrintServices();
      await api.orderPrint(service);
      expect(open).toHaveBeenCalledWith(service.url, "_blank");
      api = render();
      expect(api.printServiceFallback).toMatchObject({
        filename: "Box.3mf",
        mimeType: "model/3mf",
        reason: "popup-blocked",
      });
      await api.downloadPrintServiceFallback();
      expect(downloadFile).toHaveBeenCalledWith(
        expect.objectContaining({ filename: "Box.3mf", mimeType: "model/3mf" }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("order print fallback downloads the Orca Color file for a colored model", async () => {
    const open = vi.fn(() => null);
    vi.stubGlobal("window", { open });
    try {
      let api = render();
      const state = previewState({ modelColorCount: 3 });
      api.handlePreviewExportStateChange(state);
      api = render();
      const [service] = getPrintServices();
      await api.orderPrint(service);
      // Orca Color carries paint_color + filament colors (verified in
      // orcaThreeMfExport.test.ts); the generic .3MF rendered uncolored
      // in Orca-based tools.
      expect(state.exportFormat).toHaveBeenCalledWith("orca3mf");
      api = render();
      expect(api.printServiceFallback?.filename).toBe("Box.3mf");
      await api.downloadPrintServiceFallback();
      const downloaded = downloadFile.mock.calls[0][0].content as Blob;
      expect(await downloaded.text()).toBe("orca3mf");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("order print keeps the gradient archive and generic 3MF uncolored", async () => {
    const open = vi.fn(() => null);
    vi.stubGlobal("window", { open });
    try {
      const [service] = getPrintServices();
      // Uncolored: generic .3MF.
      let api = render();
      let state = previewState({ modelColorCount: 0 });
      api.handlePreviewExportStateChange(state);
      api = render();
      await api.orderPrint(service);
      expect(state.exportFormat).toHaveBeenCalledWith("3mf");
      // Gradient active: the physical gradient archive, even colored.
      api = render(true);
      state = previewState({
        modelColorCount: 3,
        gradientThreeMf: { available: true, nozzle: 0.4, lineWidth: 0.42 },
      });
      api.handlePreviewExportStateChange(state);
      api = render(true);
      await api.orderPrint(service);
      expect(state.exportFormat).toHaveBeenCalledWith("3mf");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("order print hands the 3MF to the service window after ready", async () => {
    const listeners = new Set<(event: unknown) => void>();
    const targetWindow = { postMessage: vi.fn() };
    vi.stubGlobal("window", {
      open: vi.fn(() => targetWindow),
      addEventListener: (_type: string, listener: (event: unknown) => void) =>
        listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: unknown) => void) =>
        listeners.delete(listener),
    });
    try {
      let api = render();
      const state = previewState({ modelColorCount: 2 });
      api.handlePreviewExportStateChange(state);
      api = render();
      const [service] = getPrintServices();
      const ordering = api.orderPrint(service);
      // The service announces itself, then acknowledges the file.
      for (const listener of [...listeners]) {
        listener({
          origin: service.origin,
          source: targetWindow,
          data: { type: "brepia:print-service-ready", version: 1 },
        });
      }
      await vi.waitFor(() =>
        expect(targetWindow.postMessage).toHaveBeenCalledOnce(),
      );
      const [message, targetOrigin] = targetWindow.postMessage.mock.calls[0];
      expect(targetOrigin).toBe(service.origin);
      expect(message).toMatchObject({
        type: "brepia:print-service-handoff",
        version: 1,
        file: { name: "Box.3mf", mimeType: "model/3mf" },
        model: { name: "Box" },
      });
      expect(message.file.data).toBeInstanceOf(ArrayBuffer);
      expect(state.exportFormat).toHaveBeenCalledWith("orca3mf");
      expect(new TextDecoder().decode(message.file.data)).toBe("orca3mf");
      for (const listener of [...listeners]) {
        listener({
          origin: service.origin,
          source: targetWindow,
          data: { type: "brepia:print-service-received", version: 1 },
        });
      }
      await ordering;
      api = render();
      expect(api.printServiceFallback).toBeNull();
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: `Model sent to ${service.name}` }),
      );
      expect(listeners.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
