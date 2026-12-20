import { describe, expect, it } from "vitest";
import type { OpenScadProject } from "@shared/openScadProject";
import {
  MAX_PROJECT_SNAPSHOTS,
  createProjectSnapshot,
  isSameSnapshotContent,
  parseStoredProjectSnapshot,
  planSnapshotRetention,
  projectSnapshotFingerprint,
  sortProjectSnapshots,
  validateSnapshotForRestore,
  type ProjectSnapshot,
} from "./projectHistory";
import type { SavedVariants } from "./openScadPresets";

function project(width: number, extra = ""): OpenScadProject {
  return {
    schemaVersion: 1,
    entrypointPath: "model.scad",
    files: [
      {
        path: "model.scad",
        content: `width = ${width}; // [1:100]\n${extra}cube(width);\n`,
      },
    ],
  };
}

let sequence = 0;
function snapshot(
  width: number,
  overrides: Partial<ProjectSnapshot> = {},
): ProjectSnapshot {
  sequence += 1;
  return {
    ...createProjectSnapshot({
      id: `snapshot-${sequence}`,
      modelId: "upload:test",
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, sequence)).toISOString(),
      reason: "save",
      project: project(width),
    }),
    ...overrides,
  };
}

describe("createProjectSnapshot", () => {
  it("captures source files and Customizer parameter values", () => {
    const entry = snapshot(42);
    expect(entry.project.files[0].content).toContain("width = 42");
    expect(entry.parameters).toEqual({ width: "42" });
    expect(entry.byteSize).toBeGreaterThan(0);
  });

  it("captures saved variants alongside the source", () => {
    const variants: SavedVariants = {
      originalParameters: { width: "10" },
      parameterSets: { Large: { width: "42" } },
      activeName: "Large",
    };
    const entry = createProjectSnapshot({
      id: "s1",
      modelId: "upload:test",
      createdAt: "2026-01-01T00:00:00.000Z",
      reason: "save",
      project: project(42),
      savedVariants: variants,
    });
    expect(entry.savedVariants).toEqual(variants);
  });
});

describe("snapshot deduplication", () => {
  it("treats identical source and parameters as duplicates", () => {
    const existing = [snapshot(10)];
    const plan = planSnapshotRetention(existing, snapshot(10));
    expect(plan.add).toBe(false);
    expect(plan.deleteIds).toEqual([]);
  });

  it("adds a snapshot when a parameter value changes", () => {
    const plan = planSnapshotRetention([snapshot(10)], snapshot(11));
    expect(plan.add).toBe(true);
  });

  it("adds a snapshot when only saved variants change", () => {
    const existing = [snapshot(10)];
    const candidate = snapshot(10, {
      savedVariants: {
        originalParameters: { width: "10" },
        parameterSets: { Large: { width: "42" } },
        activeName: null,
      },
    });
    expect(planSnapshotRetention(existing, candidate).add).toBe(true);
  });

  it("ignores file ordering when comparing content", () => {
    const multi: OpenScadProject = {
      schemaVersion: 1,
      entrypointPath: "model.scad",
      files: [
        { path: "model.scad", content: "width = 10;\ninclude <lib.scad>\n" },
        { path: "lib.scad", content: "module part() {}\n" },
      ],
    };
    const reordered: OpenScadProject = {
      ...multi,
      files: [...multi.files].reverse(),
    };
    expect(
      projectSnapshotFingerprint(multi),
    ).toBe(projectSnapshotFingerprint(reordered));
    expect(
      isSameSnapshotContent({ project: multi }, { project: reordered }),
    ).toBe(true);
  });

  it("only deduplicates against the newest snapshot", () => {
    const older = snapshot(10);
    const newer = snapshot(20);
    // Returning to an older state is a real new version.
    const plan = planSnapshotRetention([newer, older], snapshot(10));
    expect(plan.add).toBe(true);
  });
});

describe("snapshot pruning", () => {
  it(`keeps at most ${MAX_PROJECT_SNAPSHOTS} snapshots, newest first`, () => {
    const existing = Array.from({ length: MAX_PROJECT_SNAPSHOTS }, (_, index) =>
      snapshot(index + 1),
    );
    const candidate = snapshot(999);
    const plan = planSnapshotRetention(existing, candidate);
    expect(plan.add).toBe(true);
    expect(plan.deleteIds).toEqual([sortProjectSnapshots(existing).at(-1)!.id]);
  });

  it("prunes oldest snapshots until the byte cap holds", () => {
    const existing = [snapshot(1), snapshot(2), snapshot(3)];
    const candidate = snapshot(4);
    const size = candidate.byteSize;
    const plan = planSnapshotRetention(existing, candidate, {
      maxSnapshots: 20,
      maxBytes: size * 2,
    });
    expect(plan.add).toBe(true);
    // Candidate plus the newest existing fit; the two oldest are pruned.
    expect(plan.deleteIds).toHaveLength(2);
    expect(plan.deleteIds).not.toContain(candidate.id);
  });

  it("always keeps the newest snapshot even if it exceeds the byte cap", () => {
    const candidate = snapshot(5);
    const plan = planSnapshotRetention([snapshot(4)], candidate, {
      maxBytes: 1,
    });
    expect(plan.add).toBe(true);
    expect(plan.deleteIds).toHaveLength(1);
    expect(plan.deleteIds).not.toContain(candidate.id);
  });

  it("prunes an over-limit history even when the candidate is a duplicate", () => {
    const existing = Array.from(
      { length: MAX_PROJECT_SNAPSHOTS + 5 },
      (_, index) => snapshot(index + 1),
    );
    const newest = sortProjectSnapshots(existing)[0];
    const duplicate = snapshot(0, { project: newest.project });
    const plan = planSnapshotRetention(existing, duplicate);
    expect(plan.add).toBe(false);
    expect(plan.deleteIds).toHaveLength(5);
  });
});

describe("parseStoredProjectSnapshot", () => {
  it("round-trips a stored snapshot", () => {
    const entry = snapshot(42);
    expect(parseStoredProjectSnapshot(entry, "upload:test")).toEqual(entry);
  });

  it("rejects corrupt entries and entries for other models", () => {
    const entry = snapshot(42);
    expect(parseStoredProjectSnapshot(entry, "upload:other")).toBeUndefined();
    expect(parseStoredProjectSnapshot(null, "upload:test")).toBeUndefined();
    expect(
      parseStoredProjectSnapshot({ ...entry, reason: "bogus" }, "upload:test"),
    ).toBeUndefined();
    expect(
      parseStoredProjectSnapshot(
        { ...entry, project: { schemaVersion: 1, files: [] } },
        "upload:test",
      ),
    ).toBeUndefined();
  });

  it("drops invalid saved variants but keeps the source snapshot", () => {
    const entry = snapshot(42, {
      savedVariants: {
        originalParameters: { width: "10" },
        parameterSets: { Large: { width: "42" } },
        activeName: "Missing",
      },
    });
    const parsed = parseStoredProjectSnapshot(entry, "upload:test");
    expect(parsed?.project.files[0].content).toContain("width = 42");
    expect(parsed?.savedVariants).toBeUndefined();
  });
});

describe("validateSnapshotForRestore", () => {
  it("accepts a source-only snapshot", () => {
    expect(validateSnapshotForRestore(snapshot(10), {})).toEqual(
      project(10),
    );
  });

  it("rejects a snapshot whose assets are no longer stored", () => {
    const withAsset = snapshot(10, {
      project: {
        ...project(10, 'import("part.stl");\n'),
        assets: [
          {
            path: "part.stl",
            storagePath: "local-models/upload:test/part.stl",
            mediaType: "model/stl",
            byteLength: 4,
            sha256: "a".repeat(64),
          },
        ],
      },
    });
    expect(() => validateSnapshotForRestore(withAsset, {})).toThrow(
      /part\.stl/,
    );
    expect(
      validateSnapshotForRestore(withAsset, {
        "part.stl": new Blob(["1234"]),
      }).assets,
    ).toHaveLength(1);
  });
});
