import { describe, expect, it } from "vitest";
import { parameterHash, type PrintEstimatesFile } from "@shared/printEstimate";
import { loadPreSlicedEstimate } from "./preSlicedEstimate";
import type { LocalModelRecord } from "@/services/localModelLibrary";

const baseSource = [
  "/* [Size] */",
  "width = 10; // [1:50]",
  'label = "hi";',
  "cube([width, width, width]);",
].join("\n");

function recordWith(source: string, overrides: Partial<LocalModelRecord> = {}) {
  const project = {
    schemaVersion: 1,
    entrypointPath: "Box/box.scad",
    files: [{ path: "Box/box.scad", content: source }],
  } as LocalModelRecord["project"];
  const baseProject = {
    schemaVersion: 1,
    entrypointPath: "Box/box.scad",
    files: [{ path: "Box/box.scad", content: baseSource }],
  } as LocalModelRecord["project"];
  return {
    id: "built-in:Box/box.scad",
    name: "box",
    origin: "built-in",
    project,
    baseProject,
    assetBlobs: {},
    updatedAt: "2026-12-28T00:00:00.000Z",
    sourcePath: "Box/box.scad",
    sourceRepositoryId: "parametric-designs",
    sourceRevision: "tree:folder:1",
    ...overrides,
  } as LocalModelRecord;
}

async function estimatesFile(
  values: Record<string, string>,
  presetName?: string,
): Promise<PrintEstimatesFile> {
  return {
    version: 1,
    generatedAt: "2026-12-28T20:00:00.000Z",
    catalogTreeSha: "abc",
    profile: { printer: "Snapmaker U1 (0.4 nozzle)", material: "PLA" },
    models: {
      "parametric-designs:Box/box.scad": {
        sourceSha: "sha",
        sourceRevision: "tree:folder:1",
        estimates: [
          {
            ...(presetName ? { presetName } : {}),
            parameterHash: await parameterHash(values, { width: "number", label: "string" }),
            dimensionsMm: { x: 10, y: 10, z: 10 },
            printTimeSeconds: 600,
            filaments: [{ colorHex: "#FFCC05", grams: 2.5 }],
          },
        ],
      },
    },
    failures: [],
  };
}

describe("loadPreSlicedEstimate", () => {
  it("hits at default parameters", async () => {
    const file = await estimatesFile({ width: "10", label: "hi" });
    const estimate = await loadPreSlicedEstimate(recordWith(baseSource), file);
    expect(estimate?.source).toBe("pre-sliced");
    expect(estimate?.presetName).toBeUndefined();
    expect(estimate?.filaments).toEqual([{ colorHex: "#FFCC05", grams: 2.5 }]);
  });

  it("hits at a preset's values however the source spells them", async () => {
    const file = await estimatesFile({ width: "20", label: "hi" }, "Big");
    const source = baseSource.replace("width = 10;", "width = 20.0;");
    const estimate = await loadPreSlicedEstimate(recordWith(source), file);
    expect(estimate?.presetName).toBe("Big");
  });

  it("misses when parameters were changed", async () => {
    const file = await estimatesFile({ width: "10", label: "hi" });
    const source = baseSource.replace("width = 10;", "width = 11;");
    expect(await loadPreSlicedEstimate(recordWith(source), file)).toBeNull();
  });

  it("misses when the code was hand-edited beyond parameters", async () => {
    const file = await estimatesFile({ width: "10", label: "hi" });
    const source = baseSource.replace("cube([width, width, width]);", "sphere(width);");
    expect(await loadPreSlicedEstimate(recordWith(source), file)).toBeNull();
  });

  it("misses for uploads and stale revisions", async () => {
    const file = await estimatesFile({ width: "10", label: "hi" });
    expect(
      await loadPreSlicedEstimate(
        recordWith(baseSource, { origin: "upload" }),
        file,
      ),
    ).toBeNull();
    expect(
      await loadPreSlicedEstimate(
        recordWith(baseSource, { sourceRevision: "tree:folder:2" }),
        file,
      ),
    ).toBeNull();
  });
});
