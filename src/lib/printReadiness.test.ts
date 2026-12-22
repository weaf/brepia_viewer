import { describe, expect, it } from "vitest";
import type { ParsedOff } from "@/utils/offParser";
import { assessBedFit, assessPrintReadiness, printBedById } from "./printReadiness";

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
    expect(result.warnings.join(" ")).toMatch(/not closed/);
  });
});


describe("assessBedFit", () => {
  const bed = printBedById("bed-256");
  it("accepts a model that fits the bed", () => {
    const fit = assessBedFit([200, 180, 100], bed);
    expect(fit.fits).toBe(true);
    expect(fit.message).toMatch(/Fits the 256/);
  });
  it("warns honestly when a 414 mm model exceeds a 256 mm bed", () => {
    const fit = assessBedFit([414, 200, 143], bed);
    expect(fit.fits).toBe(false);
    expect(fit.fitsRotated).toBe(false);
    expect(fit.message).toMatch(/Too large for the 256 × 256 × 256 mm print bed/);
    expect(fit.message).toMatch(/X 414 mm exceeds 256 mm/);
  });
  it("suggests rotating on the plate when that makes it fit", () => {
    const fit = assessBedFit([240, 200, 50], printBedById("bed-220"));
    // 240 > 220 on X, but rotated footprint is 200 × 240 — still too deep.
    expect(fit.fits).toBe(false);
    const rotated = assessBedFit([250, 210, 50], {
      id: "rect", label: "220 × 260 × 250 mm", widthMm: 220, depthMm: 260, heightMm: 250,
    });
    expect(rotated.fits).toBe(false);
    expect(rotated.fitsRotated).toBe(true);
    expect(rotated.message).toMatch(/rotated 90°/);
  });
  it("warns about height and falls back to the default bed", () => {
    expect(assessBedFit([10, 10, 300], bed).message).toMatch(/height 300 mm exceeds 256 mm/);
    expect(printBedById("nope").id).toBe("bed-256");
    expect(printBedById(null).id).toBe("bed-256");
  });
});
