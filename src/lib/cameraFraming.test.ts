import { describe, expect, it } from "vitest";
import {
  CAMERA_FIT_MARGIN,
  clipPlanes,
  modelRadius,
  orthographicFitDistance,
  orthographicFitZoom,
  perspectiveFitDistance,
  resizedOrthographicZoom,
  zoomLimits,
} from "@/lib/cameraFraming";

describe("modelRadius", () => {
  it("is half the bounding-box diagonal", () => {
    expect(modelRadius({ x: 30, y: 40, z: 0 })).toBe(25);
    expect(modelRadius({ x: 10, y: 10, z: 10 })).toBeCloseTo(8.66, 2);
  });

  it("guards empty and degenerate geometry", () => {
    expect(modelRadius({ x: 0, y: 0, z: 0 })).toBeGreaterThan(0);
    expect(modelRadius({ x: Number.NaN, y: 1, z: 1 })).toBeGreaterThan(0);
  });
});

describe("orthographicFitZoom", () => {
  it("fits a wide flat model (snowflake-like) with margin, not cropped", () => {
    // 120 x 120 x 4 mm plate in a 390 x 500 mobile viewport.
    const radius = modelRadius({ x: 120, y: 120, z: 4 });
    const zoom = orthographicFitZoom(radius, { width: 390, height: 500 });
    const visibleWidth = 390 / zoom;
    const visibleHeight = 500 / zoom;
    // The whole bounding sphere, plus margin, is inside both dimensions.
    expect(visibleWidth).toBeGreaterThanOrEqual(2 * radius * CAMERA_FIT_MARGIN - 1e-9);
    expect(visibleHeight).toBeGreaterThan(2 * radius);
    // And it is not framed tiny: it fills most of the limiting dimension.
    expect(visibleWidth).toBeLessThan(2 * radius * 1.3);
  });

  it("uses the limiting viewport dimension in landscape and portrait", () => {
    const radius = 25;
    const landscape = orthographicFitZoom(radius, { width: 1200, height: 600 });
    const portrait = orthographicFitZoom(radius, { width: 600, height: 1200 });
    expect(landscape).toBe(portrait);
  });

  it("scales inversely with model size", () => {
    const small = orthographicFitZoom(5, { width: 800, height: 600 });
    const large = orthographicFitZoom(50, { width: 800, height: 600 });
    expect(small / large).toBeCloseTo(10);
  });

  it("survives a zero-size viewport", () => {
    expect(orthographicFitZoom(25, { width: 0, height: 0 })).toBe(1);
  });
});

describe("perspectiveFitDistance", () => {
  it("keeps the camera outside the bounding sphere", () => {
    for (const radius of [0.5, 5, 50, 500]) {
      const distance = perspectiveFitDistance(radius, { width: 800, height: 600 }, 45);
      expect(distance).toBeGreaterThan(radius);
    }
  });

  it("moves back for narrow portrait viewports", () => {
    const radius = 25;
    const landscape = perspectiveFitDistance(radius, { width: 1200, height: 600 }, 45);
    const portrait = perspectiveFitDistance(radius, { width: 390, height: 844 }, 45);
    expect(portrait).toBeGreaterThan(landscape);
  });

  it("fits the sphere within the vertical field of view", () => {
    const radius = 25;
    const distance = perspectiveFitDistance(radius, { width: 800, height: 800 }, 45);
    const halfAngle = Math.asin(radius / distance);
    expect(halfAngle).toBeLessThanOrEqual((45 * Math.PI) / 360 / CAMERA_FIT_MARGIN + 0.02);
  });
});

describe("orthographicFitDistance and clipPlanes", () => {
  it("places the ortho camera well outside the model", () => {
    expect(orthographicFitDistance(25)).toBe(100);
    expect(orthographicFitDistance(0)).toBeGreaterThan(0);
  });

  it("near/far bracket the model at fit distance and when dollied", () => {
    const radius = 25;
    for (const distance of [10, 100, 1000]) {
      const { near, far } = clipPlanes(distance, radius);
      expect(near).toBeLessThan(distance);
      expect(far).toBeGreaterThan(distance + radius);
      expect(far / near).toBeLessThanOrEqual(10000);
    }
  });
});

describe("zoomLimits", () => {
  it("are relative to the fit zoom for any model size", () => {
    expect(zoomLimits(40)).toEqual({ minZoom: 2, maxZoom: 4000 });
    expect(zoomLimits(0.4)).toEqual({ minZoom: 0.02, maxZoom: 40 });
    expect(zoomLimits(0).minZoom).toBeGreaterThan(0);
  });
});

describe("resizedOrthographicZoom", () => {
  it("keeps the same world height visible across a resize", () => {
    // Measure panel opens: canvas height 600 -> 450.
    const zoom = resizedOrthographicZoom(10, { width: 800, height: 600 }, { width: 800, height: 450 });
    expect(zoom).toBe(7.5);
    // Expanded view: canvas height 450 -> 900.
    expect(
      resizedOrthographicZoom(7.5, { width: 800, height: 450 }, { width: 800, height: 900 }),
    ).toBe(15);
  });

  it("ignores transient or negligible resizes", () => {
    expect(resizedOrthographicZoom(10, { width: 800, height: 0 }, { width: 800, height: 600 })).toBeNull();
    expect(resizedOrthographicZoom(10, { width: 800, height: 600 }, { width: 800, height: 603 })).toBeNull();
    expect(resizedOrthographicZoom(10, { width: 800, height: 600 }, { width: 800, height: 60 })).toBeNull();
  });
});
