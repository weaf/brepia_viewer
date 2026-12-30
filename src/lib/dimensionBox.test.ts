import { describe, expect, it } from "vitest";
import {
  dimensionBoxEdges,
  dimensionBoxHalfExtents,
  dimensionLabels,
  formatDimensionMm,
  readDimensionBoxPreference,
} from "@/lib/dimensionBox";

describe("dimension box preference", () => {
  it("is visible by default and only an explicit false hides it", () => {
    expect(readDimensionBoxPreference(null)).toBe(true);
    expect(readDimensionBoxPreference("true")).toBe(true);
    expect(readDimensionBoxPreference("garbage")).toBe(true);
    expect(readDimensionBoxPreference("false")).toBe(false);
  });
});

describe("dimension box geometry", () => {
  // OpenSCAD size: width 40 (x), depth 20 (y), height 10 (z).
  const size = [40, 20, 10] as const;

  it("maps OpenSCAD axes to viewer axes (z up)", () => {
    expect(dimensionBoxHalfExtents(size)).toEqual([20, 5, 10]);
  });

  it("draws the 12 edges of the bounding box", () => {
    const edges = dimensionBoxEdges(size);
    expect(edges).toHaveLength(12);
    // Every endpoint is a box corner and every edge runs along one
    // axis for exactly that axis's full extent.
    const extents = [40, 10, 20];
    for (const [a, b] of edges) {
      const differing = [0, 1, 2].filter((axis) => a[axis] !== b[axis]);
      expect(differing).toHaveLength(1);
      const axis = differing[0];
      expect(Math.abs(a[axis] - b[axis])).toBe(extents[axis]);
      for (const point of [a, b]) {
        expect(Math.abs(point[0])).toBe(20);
        expect(Math.abs(point[1])).toBe(5);
        expect(Math.abs(point[2])).toBe(10);
      }
    }
  });

  it("labels width, depth and height in mm outside their edges", () => {
    const labels = dimensionLabels(size);
    expect(labels.map((label) => [label.axis, label.text])).toEqual([
      ["x", "Width 40.00 mm"],
      ["y", "Depth 20.00 mm"],
      ["z", "Height 10.00 mm"],
    ]);
    const [width, depth, height] = labels;
    // Width label below the front-bottom edge, centred on x.
    expect(width.position[0]).toBe(0);
    expect(width.position[1]).toBeLessThan(-5);
    expect(width.position[2]).toBe(10);
    // Depth label beside the right-bottom edge, dropped below it so it
    // cannot sit on top of the height label on flat models.
    expect(depth.position[0]).toBeGreaterThan(20);
    expect(depth.position[1]).toBeLessThan(-5);
    expect(depth.position[2]).toBe(0);
    // Height label beside the front-right vertical edge, centred on y.
    expect(height.position[0]).toBeGreaterThan(20);
    expect(height.position[1]).toBe(0);
    expect(height.position[2]).toBe(10);
  });

  it("keeps depth and height labels apart on a flat model", () => {
    const [, depth, height] = dimensionLabels([100, 100, 2]);
    // At least ~9% of the model's largest dimension apart vertically,
    // roughly a label pill at the fitted camera distance.
    expect(height.position[1] - depth.position[1]).toBeGreaterThan(8);
  });

  it("updates with the model size (parameter changes)", () => {
    const bigger = dimensionLabels([80, 20, 10]);
    expect(bigger[0].text).toBe("Width 80.00 mm");
    expect(dimensionBoxHalfExtents([80, 20, 10])[0]).toBe(40);
  });

  it("formats like the Print check size line", () => {
    expect(formatDimensionMm(9.5)).toBe("9.50");
    expect(formatDimensionMm(99.99)).toBe("99.99");
    expect(formatDimensionMm(100)).toBe("100.0");
    expect(formatDimensionMm(222.74)).toBe("222.7");
  });
});
