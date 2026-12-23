import { describe, expect, it, vi } from "vitest";

// Only the pure filter helpers are under test; stub the hook's I/O modules
// so importing the file does not touch IndexedDB or the toast system.
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/builtInGalleryGroups", () => ({
  buildBuiltInGalleryCards: () => [],
}));
vi.mock("@/services/localModelLibrary", () => ({
  BUILT_IN_MODELS_REFRESH_INTERVAL_MS: 60_000,
  getBuiltInCatalog: vi.fn(),
  getLocalModels: vi.fn(),
}));

import {
  CATALOG_REVALIDATE_AFTER_MS,
  filterBuiltIns,
  filterUploads,
  shouldRevalidateCatalog,
} from "./useModelCatalog";
import type {
  BuiltInModel,
  LocalModelRecord,
} from "@/services/localModelLibrary";

const builtIn = (overrides: Partial<BuiltInModel>): BuiltInModel =>
  ({
    repositoryId: "repo-a",
    path: "boxes/box.scad",
    name: "Box",
    category: "Storage",
    size: 1,
    sha: "sha",
    url: "https://example.com/box.scad",
    ...overrides,
  }) as BuiltInModel;

const upload = (name: string, entrypointPath: string): LocalModelRecord =>
  ({
    id: `upload:${name}`,
    name,
    origin: "upload",
    project: { entrypointPath, files: [] },
  }) as unknown as LocalModelRecord;

const builtIns = [
  builtIn({ name: "Box" }),
  builtIn({
    repositoryId: "repo-b",
    path: "toys/car.scad",
    name: "Car",
    category: "Toys",
  }),
];
const uploads = [upload("My Box", "my-box.scad"), upload("Vase", "vase.scad")];

describe("filterBuiltIns", () => {
  it("returns everything for the all-libraries filter and empty search", () => {
    expect(filterBuiltIns(builtIns, "", "all")).toEqual(builtIns);
    expect(filterBuiltIns(builtIns, "  ", "all")).toEqual(builtIns);
  });

  it("filters by repository and matches name, category and path case-insensitively", () => {
    expect(filterBuiltIns(builtIns, "", "repo-b")).toEqual([builtIns[1]]);
    expect(filterBuiltIns(builtIns, "storage", "all")).toEqual([builtIns[0]]);
    expect(filterBuiltIns(builtIns, "TOYS/CAR", "all")).toEqual([builtIns[1]]);
    expect(filterBuiltIns(builtIns, "car", "repo-a")).toEqual([]);
  });
});

describe("filterUploads", () => {
  it("excludes uploads when a curated library is selected", () => {
    expect(filterUploads(uploads, "", "repo-a")).toEqual([]);
    expect(filterUploads(uploads, "", "uploads")).toEqual(uploads);
    expect(filterUploads(uploads, "", "all")).toEqual(uploads);
  });

  it("matches name and entrypoint path case-insensitively", () => {
    expect(filterUploads(uploads, "box", "all")).toEqual([uploads[0]]);
    expect(filterUploads(uploads, "VASE.SCAD", "uploads")).toEqual([uploads[1]]);
    expect(filterUploads(uploads, "missing", "all")).toEqual([]);
  });
});

describe("shouldRevalidateCatalog", () => {
  it("revalidates a cached catalog once it is a few minutes old", () => {
    const now = 1_000_000_000;
    expect(
      shouldRevalidateCatalog(
        { fromCache: true, updatedAt: now - CATALOG_REVALIDATE_AFTER_MS },
        now,
      ),
    ).toBe(true);
    expect(
      shouldRevalidateCatalog({ fromCache: true, updatedAt: now - 1000 }, now),
    ).toBe(false);
    // A catalog that just came from the API needs no revalidation.
    expect(
      shouldRevalidateCatalog(
        { fromCache: false, updatedAt: now - CATALOG_REVALIDATE_AFTER_MS * 10 },
        now,
      ),
    ).toBe(false);
  });
});
