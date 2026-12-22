import { describe, expect, it } from "vitest";
import type { ParsedOff } from "@/utils/offParser";
import { assessPrintReadiness } from "./printReadiness";

function cube(offsetX = 0, size = 10): ParsedOff {
  const v: [number, number, number][] = [
    [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
    [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
  ].map(([x, y, z]) => [offsetX + x * size, y * size, z * size]);
  const faces: [number, number, number][] = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6],
    [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5],
  ];
  return { vertices: v, faces: faces.map((vertices) => ({ vertices, color: null })) };
}

describe("assessPrintReadiness", () => {
  it("reports a closed cube with dimensions, volume and one body", () => {
    const result = assessPrintReadiness(cube());
    expect(result.dimensionsMm).toEqual([10, 10, 10]);
    expect(result.triangleCount).toBe(12);
    expect(result.volumeMm3).toBeCloseTo(1000);
    expect(result.closed).toBe(true);
    expect(result.bodyCount).toBe(1);
    expect(result.warnings).toEqual([]);
  });

  it("counts separate bodies", () => {
    const a = cube(0);
    const b = cube(30);
    const merged: ParsedOff = {
      vertices: [...a.vertices, ...b.vertices],
      faces: [
        ...a.faces,
        ...b.faces.map((face) => ({
          ...face,
          vertices: face.vertices.map((index) => index + 8) as [number, number, number],
        })),
      ],
    };
    const result = assessPrintReadiness(merged);
    expect(result.bodyCount).toBe(2);
    expect(result.dimensionsMm).toEqual([40, 10, 10]);
    expect(result.volumeMm3).toBeCloseTo(2000);
  });

  it("warns about an open mesh and withholds volume", () => {
    const open: ParsedOff = {
      vertices: [[0, 0, 0], [10, 0, 0], [0, 10, 0]],
      faces: [{ vertices: [0, 1, 2], color: null }],
    };
    const result = assessPrintReadiness(open);
    expect(result.closed).toBe(false);
    expect(result.volumeMm3).toBeNull();
    expect(result.openEdgeCount).toBe(3);
    expect(result.warnings.map((issue) => issue.title).join(" ")).toMatch(
      /surface is not closed/,
    );
    expect(result.warnings[0].severity).toBe("action");
    expect(result.warnings[0].detail).toMatch(/watertight/);
  });
});


describe("issue explanations", () => {
  it("marks degenerate triangles as a usually-harmless note, not an action", () => {
    const degenerate: ParsedOff = {
      vertices: [[0, 0, 0], [10, 0, 0], [20, 0, 0], [0, 10, 0], [0, 0, 10]],
      faces: [
        { vertices: [0, 1, 2], color: null },
        { vertices: [0, 3, 4], color: null },
        { vertices: [0, 4, 1], color: null },
        { vertices: [1, 4, 3], color: null },
        { vertices: [0, 1, 3], color: null },
      ],
    };
    const result = assessPrintReadiness(degenerate);
    const issue = result.warnings.find(
      (warning) => warning.id === "degenerate-triangles",
    );
    expect(issue?.severity).toBe("note");
    expect(issue?.title).toMatch(/degenerate triangle/);
    expect(issue?.detail).toMatch(/usually harmless/);
    expect(issue?.detail).toMatch(/Slicers normally ignore/);
  });
});
