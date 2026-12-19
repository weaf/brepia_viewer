import { beforeEach, describe, expect, it, vi } from "vitest";

// Deterministic hook harness, same approach as useModelExport.test.ts:
// the real hook logic runs, only React state/ref slots are simulated and
// effects (the one-shot deep-link bootstrap) do not run.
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
  useRef: (initial: unknown) => {
    const i = hooks.index++;
    if (!(i in hooks.values)) hooks.values[i] = { current: initial };
    return hooks.values[i];
  },
  useEffect: () => {
    hooks.index++;
  },
}));
const toast = vi.hoisted(() => vi.fn(() => ({ dismiss: vi.fn() })));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
const fetchScadSourceFromUrl = vi.hoisted(() => vi.fn());
vi.mock("@/lib/scadUrlImport", () => ({ fetchScadSourceFromUrl }));
const inspectGithubScadUrl = vi.hoisted(() => vi.fn());
const downloadGithubScadProject = vi.hoisted(() => vi.fn());
vi.mock("@/lib/githubScadImport", () => ({
  inspectGithubScadUrl,
  downloadGithubScadProject,
  isGithubRepositoryUrl: (url: string) => url.startsWith("https://github.com/"),
  getGithubScadSelection: () => ({
    sources: [],
    assets: [],
    skipped: 0,
    entrypoints: ["main.scad"],
  }),
}));
vi.mock("@/lib/scadImport", () => ({
  readScadImportFile: vi.fn(async () => "cube(1);"),
}));
const createUploadedModel = vi.hoisted(() => vi.fn());
vi.mock("@/services/localModelLibrary", () => ({ createUploadedModel }));

import { useSourceImport } from "./useSourceImport";
import type { LocalModelRecord } from "@/services/localModelLibrary";

const record = { id: "upload:1", name: "box" } as LocalModelRecord;
const refreshLocalModels = vi.fn(async () => undefined);
const openUploadedModel = vi.fn();
const setErrorMessage = vi.fn();
const setSavedVariantsVisible = vi.fn();

function render() {
  hooks.index = 0;
  return useSourceImport({
    refreshLocalModels,
    openUploadedModel,
    applySharedParameters: async (value) => value,
    setErrorMessage,
    setSavedVariantsVisible,
  });
}

describe("useSourceImport", () => {
  beforeEach(() => {
    hooks.values = [];
    vi.clearAllMocks();
    createUploadedModel.mockResolvedValue(record);
  });

  it("imports a direct .scad URL and opens the saved model", async () => {
    fetchScadSourceFromUrl.mockResolvedValue({
      filename: "box.scad",
      bytes: new TextEncoder().encode("cube(1);"),
    });
    let api = render();
    api.setUrlToImport("https://example.com/box.scad");
    api.setShowUrlImport(true);
    api = render();
    await api.importSourceUrl();
    expect(createUploadedModel).toHaveBeenCalledWith(
      expect.objectContaining({ name: "box" }),
    );
    expect(refreshLocalModels).toHaveBeenCalledOnce();
    expect(openUploadedModel).toHaveBeenCalledWith(record);
    expect(toast).toHaveBeenCalledWith({
      title: "Model uploaded",
      description: "box is saved in this browser.",
    });
    api = render();
    expect(api.isUploading).toBe(false);
    expect(api.showUrlImport).toBe(false);
    expect(api.urlToImport).toBe("");
  });

  it("inspects a GitHub repository first, then imports the selection", async () => {
    inspectGithubScadUrl.mockResolvedValue({
      owner: "owner",
      repository: "repo",
      branch: "main",
      commitSha: "sha",
      files: [],
      scopes: [""],
      suggestedScope: "",
      suggestedEntrypoint: "main.scad",
      skippedFiles: 2,
    });
    downloadGithubScadProject.mockResolvedValue({
      title: "Repo",
      project: { entrypointPath: "main.scad", files: [] },
      assets: [],
      importedFiles: 3,
      skippedFiles: 2,
    });
    let api = render();
    api.setUrlToImport("https://github.com/owner/repo");
    api = render();
    await api.importSourceUrl();
    api = render();
    expect(api.githubInspection?.repository).toBe("repo");
    expect(api.githubEntrypoint).toBe("main.scad");
    expect(api.showUrlImport).toBe(true);
    expect(downloadGithubScadProject).not.toHaveBeenCalled();

    await api.importSourceUrl();
    expect(downloadGithubScadProject).toHaveBeenCalledWith(
      expect.objectContaining({ repository: "repo" }),
      "",
      "main.scad",
      expect.any(Function),
    );
    expect(openUploadedModel).toHaveBeenCalledWith(record);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "GitHub project imported" }),
    );
    api = render();
    expect(api.githubInspection).toBeNull();
    expect(api.showUrlImport).toBe(false);
  });

  it("reports import failures inline and clears the busy state", async () => {
    fetchScadSourceFromUrl.mockRejectedValue(new Error("Download failed."));
    let api = render();
    api.setUrlToImport("https://example.com/box.scad");
    api = render();
    await api.importSourceUrl();
    expect(setErrorMessage).toHaveBeenCalledWith("Download failed.");
    expect(openUploadedModel).not.toHaveBeenCalled();
    api = render();
    expect(api.isUploading).toBe(false);
    expect(api.urlImportProgress).toBeNull();
  });

  it("resetGithubSelection clears the inspection and error", async () => {
    inspectGithubScadUrl.mockResolvedValue({
      owner: "owner",
      repository: "repo",
      branch: "main",
      commitSha: "sha",
      files: [],
      scopes: [""],
      suggestedScope: "",
      suggestedEntrypoint: "main.scad",
      skippedFiles: 0,
    });
    let api = render();
    api.setUrlToImport("https://github.com/owner/repo");
    api = render();
    await api.importSourceUrl();
    api = render();
    expect(api.githubInspection).not.toBeNull();
    api.resetGithubSelection();
    api = render();
    expect(api.githubInspection).toBeNull();
    expect(api.githubScope).toBe("");
    expect(api.githubEntrypoint).toBe("");
    expect(setErrorMessage).toHaveBeenLastCalledWith(null);
  });
});
