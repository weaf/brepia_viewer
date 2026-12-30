import { describe, expect, it } from "vitest";
import {
  canonicalParameterEntries,
  findStoredPrintEstimate,
  parameterHash,
  parsePrintEstimatesFile,
  toPrintEstimate,
  type PrintEstimatesFile,
} from "./printEstimate";

const estimate = {
  presetName: "01 Pac-Man",
  parameterHash: "a".repeat(64),
  dimensionsMm: { x: 148.33, y: 102.48, z: 140.53 },
  printTimeSeconds: 72960,
  filaments: [
    { colorHex: "#FFCC05", grams: 87.2 },
    { colorHex: "#151521", grams: 44.7 },
  ],
  primeTowerGrams: 19.8,
};

const file: PrintEstimatesFile = {
  version: 1,
  generatedAt: "2026-12-28T20:00:00.000Z",
  catalogTreeSha: "3d662e4db03bb58c1debf6c16bb53c5b69345ace",
  profile: { printer: "Snapmaker U1 (0.4 nozzle)", material: "PLA" },
  models: {
    "parametric-designs:Ball_Buddies/ball_buddies.scad": {
      sourceSha: "abc",
      sourceRevision: "tree:folder:1",
      estimates: [estimate],
    },
  },
  failures: [],
};

describe("parameterHash", () => {
  it("is order-independent and normalises numeric spelling", async () => {
    const left = await parameterHash({ width: "100.0", label: "hi", size: "[1, 2]" });
    const right = await parameterHash({ size: "[1,2]", label: "hi", width: "100" });
    expect(left).toBe(right);
    expect(left).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes when a value changes", async () => {
    expect(await parameterHash({ width: "100" })).not.toBe(
      await parameterHash({ width: "101" }),
    );
  });

  it("canonicalises entries sorted by name", async () => {
    expect(
      canonicalParameterEntries({ b: "2.50", a: "x" }, { b: "number", a: "string" }),
    ).toEqual([
      ["a", "string", "x"],
      ["b", "number", "2.5"],
    ]);
    // A string parameter's text is not a number: "100.0" ≠ "100".
    expect(
      await parameterHash({ label: "100.0" }, { label: "string" }),
    ).not.toBe(await parameterHash({ label: "100" }, { label: "string" }));
  });
});

describe("parsePrintEstimatesFile", () => {
  it("accepts a well-formed file", () => {
    expect(parsePrintEstimatesFile(file)).toEqual(file);
  });

  it("rejects a wrong version or shape", () => {
    expect(parsePrintEstimatesFile(null)).toBeNull();
    expect(parsePrintEstimatesFile({ ...file, version: 2 })).toBeNull();
    expect(parsePrintEstimatesFile({ ...file, models: [] })).toBeNull();
  });

  it("drops malformed entries but keeps valid ones", () => {
    const parsed = parsePrintEstimatesFile({
      ...file,
      models: {
        "parametric-designs:Ball_Buddies/ball_buddies.scad": {
          sourceSha: "abc",
          sourceRevision: "tree:folder:1",
          estimates: [
            estimate,
            { ...estimate, parameterHash: "not-a-hash" },
            { ...estimate, filaments: [{ colorHex: "red", grams: 1 }] },
            { ...estimate, printTimeSeconds: -5 },
          ],
        },
        "parametric-designs:broken.scad": { estimates: "nope" },
      },
    });
    expect(Object.keys(parsed?.models ?? {})).toEqual([
      "parametric-designs:Ball_Buddies/ball_buddies.scad",
    ]);
    expect(
      parsed?.models["parametric-designs:Ball_Buddies/ball_buddies.scad"]
        .estimates,
    ).toEqual([estimate]);
  });
});

describe("findStoredPrintEstimate", () => {
  const modelId = "parametric-designs:Ball_Buddies/ball_buddies.scad";

  it("hits only on exact revision and hash", () => {
    expect(
      findStoredPrintEstimate(file, modelId, "tree:folder:1", "a".repeat(64)),
    ).toEqual(estimate);
    expect(
      findStoredPrintEstimate(file, modelId, "tree:folder:2", "a".repeat(64)),
    ).toBeNull();
    expect(
      findStoredPrintEstimate(file, modelId, "tree:folder:1", "b".repeat(64)),
    ).toBeNull();
    expect(findStoredPrintEstimate(file, modelId, undefined, "a".repeat(64))).toBeNull();
    expect(
      findStoredPrintEstimate(file, "parametric-designs:other.scad", "tree:folder:1", "a".repeat(64)),
    ).toBeNull();
  });

  it("builds the protocol object", () => {
    expect(toPrintEstimate(file, modelId, estimate)).toEqual({
      version: 1,
      source: "pre-sliced",
      modelId,
      presetName: "01 Pac-Man",
      parameterHash: "a".repeat(64),
      dimensionsMm: estimate.dimensionsMm,
      printTimeSeconds: 72960,
      filaments: estimate.filaments,
      primeTowerGrams: 19.8,
      profile: { printer: "Snapmaker U1 (0.4 nozzle)", material: "PLA" },
    });
  });
});
