import { describe, expect, it } from "vitest";
import {
  buildBuiltInModels,
  getCatalogSnapshot,
  parseCatalogSnapshot,
} from "./builtInCatalog";
import {
  getModelRepository,
  modelRepositoryRawUrl,
  type ModelRepositoryConfig,
} from "./modelRepositories";

const source: ModelRepositoryConfig = {
  id: "test-library",
  label: "Test designs",
  owner: "someone",
  repository: "designs",
  branch: "main",
  path: "",
};
const sha = "a".repeat(40);

describe("buildBuiltInModels", () => {
  it("builds models with categories and sibling preset pairing", () => {
    const models = buildBuiltInModels(source, [
      { path: "Box/lada_v4.scad", type: "blob", size: 10, sha },
      { path: "Box/lada_v4.json", type: "blob", size: 5, sha: "b".repeat(40) },
      { path: "README.md", type: "blob", size: 1, sha },
      { path: "Box", type: "tree", sha },
    ]);
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      repositoryId: "test-library",
      path: "Box/lada_v4.scad",
      name: "lada v4",
      category: "Test designs / Box",
      presetPath: "Box/lada_v4.json",
      presetSize: 5,
    });
  });

  it("fingerprints thumbnails from the model folder, not other folders", () => {
    const tree = [
      { path: "Box/box.scad", type: "blob", size: 10, sha },
      { path: "Box/box.json", type: "blob", size: 5, sha: "b".repeat(40) },
      { path: "Box/helper.scad", type: "blob", size: 5, sha: "c".repeat(40) },
      { path: "Other/other.scad", type: "blob", size: 5, sha: "d".repeat(40) },
      { path: "shared.scad", type: "blob", size: 5, sha: "e".repeat(40) },
    ];
    const boxRevision = (entries: typeof tree) =>
      buildBuiltInModels(source, entries).find(
        (model) => model.path === "Box/box.scad",
      )?.thumbnailRevision;
    const revision = boxRevision(tree);
    expect(revision).toBeTruthy();
    // An unrelated folder changing must not invalidate the thumbnail.
    const otherChanged = tree.map((entry) =>
      entry.path === "Other/other.scad"
        ? { ...entry, sha: "f".repeat(40) }
        : entry,
    );
    expect(boxRevision(otherChanged)).toBe(
      revision,
    );
    // A dependency, preset or shared root file changing must.
    for (const path of ["Box/box.scad", "Box/box.json", "Box/helper.scad", "shared.scad"]) {
      const changed = tree.map((entry) =>
        entry.path === path ? { ...entry, sha: "f".repeat(40) } : entry,
      );
      expect(boxRevision(changed), path).not.toBe(revision);
    }
  });

  it("honours the configured library folder and rejects parent paths", () => {
    const models = buildBuiltInModels({ ...source, path: "models" }, [
      { path: "models/inside.scad", type: "blob", size: 1, sha },
      { path: "outside.scad", type: "blob", size: 1, sha },
      { path: "models/../escape.scad", type: "blob", size: 1, sha },
    ]);
    expect(models.map((model) => model.path)).toEqual(["inside.scad"]);
  });
});

describe("parseCatalogSnapshot", () => {
  const valid = {
    generatedAt: "2026-12-22T08:25:20.611Z",
    repositories: {
      "test-library": {
        treeSha: sha,
        entries: [
          ["Box/box.scad", 10, sha],
          ["Box/box.json", 5, "b".repeat(40)],
        ],
      },
    },
  };

  it("builds models from a valid snapshot", () => {
    const snapshot = parseCatalogSnapshot(valid, source);
    expect(snapshot?.generatedAt).toBe(Date.parse(valid.generatedAt));
    expect(snapshot?.models).toHaveLength(1);
    expect(snapshot?.models[0].presetPath).toBe("Box/box.json");
  });

  it("rejects malformed snapshots instead of serving an empty gallery", () => {
    expect(parseCatalogSnapshot(null, source)).toBeNull();
    expect(parseCatalogSnapshot({}, source)).toBeNull();
    expect(parseCatalogSnapshot({ ...valid, generatedAt: "soon" }, source)).toBeNull();
    expect(parseCatalogSnapshot(valid, { ...source, id: "other" })).toBeNull();
    const badEntry = structuredClone(valid);
    badEntry.repositories["test-library"].entries = [["../escape.scad", 1, sha]];
    expect(parseCatalogSnapshot(badEntry, source)).toBeNull();
    const noModels = structuredClone(valid);
    noModels.repositories["test-library"].entries = [["Box/box.json", 5, sha]];
    expect(parseCatalogSnapshot(noModels, source)).toBeNull();
  });
});

describe("preview images and mesh", () => {
  it("prefers repository images, then a small STL, then nothing", () => {
    const models = buildBuiltInModels(source, [
      { path: "Box/box.scad", type: "blob", size: 10, sha },
      { path: "Box/photos/big.jpg", type: "blob", size: 7_000_000, sha },
      { path: "Box/Galleri.webp", type: "blob", size: 40_000, sha },
      { path: "Box/stl/box.stl", type: "blob", size: 100_000, sha },
      { path: "Gear/gear.scad", type: "blob", size: 10, sha },
      { path: "Gear/stl/gear.stl", type: "blob", size: 60_000_000, sha },
      { path: "Gear/stl/gear_small.stl", type: "blob", size: 200_000, sha },
      { path: "Sign/sign.scad", type: "blob", size: 10, sha },
    ]);
    const box = models.find((m) => m.path === "Box/box.scad")!;
    expect(box.previewImages?.map((i) => i.path)).toEqual([
      "Box/Galleri.webp",
      "Box/photos/big.jpg",
    ]);
    expect(box.previewMesh).toBeUndefined();
    const gear = models.find((m) => m.path === "Gear/gear.scad")!;
    expect(gear.previewImages).toBeUndefined();
    expect(gear.previewMesh?.path).toBe("Gear/stl/gear_small.stl");
    const sign = models.find((m) => m.path === "Sign/sign.scad")!;
    expect(sign.previewImages).toBeUndefined();
    expect(sign.previewMesh).toBeUndefined();
  });
});

describe("bundled catalog snapshot", () => {
  it("covers the curated library with openable model paths", () => {
    const parametric = getModelRepository("parametric-designs");
    const snapshot = getCatalogSnapshot(parametric);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.models.length).toBeGreaterThan(20);
    for (const model of snapshot!.models) {
      expect(model.path).toMatch(/\.scad$/i);
      expect(model.sha).toMatch(/^[a-f0-9]{40}$/);
      // Models open through raw.githubusercontent.com, independent of the
      // API quota that made the snapshot necessary.
      expect(modelRepositoryRawUrl(parametric, model.path)).toMatch(
        /^https:\/\/raw\.githubusercontent\.com\/Noty-design\/Parametric-designs\/main\//,
      );
    }
    expect(
      snapshot!.models.some((model) => model.path === "snowflake/snowflake.scad"),
    ).toBe(true);
  });
});
