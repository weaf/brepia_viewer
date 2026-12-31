import { describe, expect, it } from "vitest";
import {
  buildBuiltInModels,
  getCatalogSnapshot,
  orderPreviewImages,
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

  it("leads the carousel with the photo closest to the 16/9 card frame", () => {
    const models = buildBuiltInModels(source, [
      { path: "Snake/snake.scad", type: "blob", size: 10, sha },
      // Smallest file, but a narrow portrait strip (the Snake case).
      { path: "Snake/narrow.jpg", type: "blob", size: 10_000, sha: "1".repeat(40), width: 416, height: 1874 },
      { path: "Snake/square.jpg", type: "blob", size: 20_000, sha: "2".repeat(40), width: 1000, height: 1000 },
      // Landscape, closest to 16/9: must lead despite the larger file.
      { path: "Snake/wide.jpg", type: "blob", size: 900_000, sha: "3".repeat(40), width: 2483, height: 1339 },
    ]);
    const snake = models.find((m) => m.path === "Snake/snake.scad")!;
    // Rest keeps the previous size order after the chosen first photo.
    expect(snake.previewImages?.map((i) => i.path)).toEqual([
      "Snake/wide.jpg",
      "Snake/narrow.jpg",
      "Snake/square.jpg",
    ]);
  });

  it("keeps size order when no dimensions are known", () => {
    const images: { path: string; width?: number; height?: number }[] = [
      { path: "a" },
      { path: "b" },
    ];
    expect(orderPreviewImages(images)).toEqual(images);
    // An unmeasured photo never leads over a measured one.
    expect(
      orderPreviewImages([
        { path: "unknown" },
        { path: "wide", width: 1600, height: 900 },
      ]).map((i) => i.path),
    ).toEqual(["wide", "unknown"]);
  });

  it("reads image dimensions from snapshot entries", () => {
    const snapshot = parseCatalogSnapshot(
      {
        generatedAt: "2026-12-31T00:00:00.000Z",
        repositories: {
          "test-library": {
            treeSha: sha,
            entries: [
              ["Snake/snake.scad", 10, sha],
              ["Snake/narrow.jpg", 10_000, "1".repeat(40), 416, 1874],
              ["Snake/wide.jpg", 900_000, "3".repeat(40), 2483, 1339],
            ],
          },
        },
      },
      source,
    );
    expect(snapshot?.models[0].previewImages?.map((i) => i.path)).toEqual([
      "Snake/wide.jpg",
      "Snake/narrow.jpg",
    ]);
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
