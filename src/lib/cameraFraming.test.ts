import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  CAMERA_FIT_MARGIN,
  VIEWER_FIT_PADDING,
  clipPlanes,
  doubleClickResetsView,
  effectiveViewport,
  ensureOrthographicFitZoom,
  ensurePerspectiveFitDistance,
  fitViewOffset,
  framingActionForRadiusChange,
  framingActionForResize,
  modelRadius,
  orthographicFitDistance,
  orthographicFitZoom,
  perspectiveFitDistance,
  resizedOrthographicZoom,
  resizedPerspectiveDistance,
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
    // Expanded view: canvas height 450 -> 900 at the same width. The
    // zoom must not follow the height: doubling it halved the visible
    // width and clipped the model's sides.
    expect(
      resizedOrthographicZoom(7.5, { width: 800, height: 450 }, { width: 800, height: 900 }),
    ).toBeNull();
    // Expansion that grows both dimensions scales with the smaller ratio.
    expect(
      resizedOrthographicZoom(7.5, { width: 400, height: 450 }, { width: 800, height: 900 }),
    ).toBe(15);
  });

  it("ignores transient or negligible resizes", () => {
    expect(resizedOrthographicZoom(10, { width: 800, height: 0 }, { width: 800, height: 600 })).toBeNull();
    expect(resizedOrthographicZoom(10, { width: 800, height: 600 }, { width: 800, height: 603 })).toBeNull();
    expect(resizedOrthographicZoom(10, { width: 800, height: 600 }, { width: 800, height: 60 })).toBeNull();
  });
});

describe("fit padding (toolbar overlap)", () => {
  it("shrinks the effective viewport by the overlay padding", () => {
    expect(effectiveViewport({ width: 400, height: 500 }, { bottom: 72 })).toEqual({
      width: 400,
      height: 428,
    });
    expect(effectiveViewport({ width: 100, height: 50 }, { bottom: 72 })).toEqual({
      width: 100,
      height: 0,
    });
  });

  it("fits the sphere above the bottom toolbar, not under it", () => {
    const radius = modelRadius({ x: 90, y: 90, z: 90 });
    const viewport = { width: 600, height: 500 };
    const zoom = orthographicFitZoom(radius, viewport, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING);
    const unobscuredHeight = viewport.height - (VIEWER_FIT_PADDING.bottom ?? 0);
    // Sphere plus margin fits the unobscured height and the full width.
    expect(unobscuredHeight / zoom).toBeGreaterThanOrEqual(2 * radius * CAMERA_FIT_MARGIN - 1e-9);
    expect(viewport.width / zoom).toBeGreaterThanOrEqual(2 * radius * CAMERA_FIT_MARGIN - 1e-9);
    // And it is a smaller zoom than ignoring the toolbar.
    expect(zoom).toBeLessThan(orthographicFitZoom(radius, viewport));
  });

  it("moves the projected center up by half the bottom padding", () => {
    expect(fitViewOffset({ bottom: 72 })).toEqual({ x: 0, y: 36 });
    expect(fitViewOffset({ left: 40, right: 8, top: 10, bottom: 72 })).toEqual({
      x: -16,
      y: 31,
    });
    // Verify the signs against three's actual projection: with the
    // offset applied, the origin projects above screen center by
    // exactly half the bottom padding, in both projections.
    for (const camera of [
      new THREE.OrthographicCamera(-195, 195, 250, -250, 0.1, 1000),
      new THREE.PerspectiveCamera(45, 390 / 500, 0.1, 1000),
    ]) {
      camera.position.set(0, 0, 200);
      camera.lookAt(0, 0, 0);
      const offset = fitViewOffset(VIEWER_FIT_PADDING);
      camera.setViewOffset(390, 500, offset.x, offset.y, 390, 500);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const projected = new THREE.Vector3(0, 0, 0).project(camera);
      // NDC y of +36px in a 500px-tall canvas (positive is up).
      expect(projected.y).toBeCloseTo(36 / 250, 6);
      expect(projected.x).toBeCloseTo(0, 6);
    }
  });

  it("perspective fit moves back when the toolbar covers the bottom", () => {
    const plain = perspectiveFitDistance(40, { width: 800, height: 600 }, 45);
    const padded = perspectiveFitDistance(
      40,
      { width: 800, height: 600 },
      45,
      CAMERA_FIT_MARGIN,
      VIEWER_FIT_PADDING,
    );
    expect(padded).toBeGreaterThan(plain);
  });
});

describe("rotated model fit", () => {
  it("bounding-sphere radius is invariant under axis permutation", () => {
    const size = { x: 180, y: 30, z: 30 };
    expect(modelRadius(size)).toBeCloseTo(modelRadius({ x: 30, y: 180, z: 30 }));
    expect(modelRadius(size)).toBeCloseTo(modelRadius({ x: 30, y: 30, z: 180 }));
  });

  it("fit contains every rotated corner of a long thin model", () => {
    // 180 x 30 x 30 bar: fitting a single projected width would clip
    // it once rotated; the sphere fit must contain all corners at
    // any rotation, in a portrait viewport with toolbar padding.
    const size = { x: 180, y: 30, z: 30 };
    const radius = modelRadius(size);
    const viewport = { width: 390, height: 700 };
    const zoom = orthographicFitZoom(radius, viewport, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING);
    const visibleWidth = viewport.width / zoom;
    const visibleHeight =
      (viewport.height - (VIEWER_FIT_PADDING.bottom ?? 0)) / zoom;
    const corners: THREE.Vector3[] = [];
    for (const x of [-90, 90])
      for (const y of [-15, 15])
        for (const z of [-15, 15]) corners.push(new THREE.Vector3(x, y, z));
    for (const [rx, ry, rz] of [
      [0, 0, 0],
      [0.6, 0.4, 0.2],
      [Math.PI / 4, Math.PI / 3, 0.9],
      [1.2, -0.7, 2.1],
    ]) {
      const rotation = new THREE.Euler(rx, ry, rz);
      for (const corner of corners) {
        const rotated = corner.clone().applyEuler(rotation);
        expect(Math.abs(rotated.x) * 2).toBeLessThanOrEqual(visibleWidth);
        expect(Math.abs(rotated.y) * 2).toBeLessThanOrEqual(visibleHeight);
      }
    }
  });
});

describe("ensure-fit (model grows under a manual camera)", () => {
  it("only zooms out, exactly enough to fit the larger model", () => {
    const viewport = { width: 800, height: 600 };
    const smallFit = orthographicFitZoom(25, viewport, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING);
    // History preview of a much larger version: clipped at the old zoom.
    const ensured = ensureOrthographicFitZoom(smallFit, 50, viewport, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING);
    expect(ensured).toBeLessThan(smallFit);
    expect(ensured).toBe(
      orthographicFitZoom(50, viewport, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING),
    );
    // A deliberate close-up of an unchanged model is left alone when
    // it already fits, and ensure-fit never zooms in.
    expect(ensureOrthographicFitZoom(smallFit / 2, 25, viewport)).toBe(smallFit / 2);
  });

  it("perspective ensure-fit only dollies out", () => {
    const viewport = { width: 390, height: 700 };
    const fit = perspectiveFitDistance(50, viewport, 45, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING);
    expect(ensurePerspectiveFitDistance(fit / 2, 50, viewport, 45, CAMERA_FIT_MARGIN, VIEWER_FIT_PADDING)).toBe(fit);
    expect(ensurePerspectiveFitDistance(fit * 2, 50, viewport, 45)).toBe(fit * 2);
  });
});

describe("aspect change on expansion", () => {
  it("portrait expansion never shrinks the visible width", () => {
    // Panel 390x350 expanded to a tall 390x844 canvas under a manual
    // framing: the old height-ratio scaling clipped the sides.
    const zoom = resizedOrthographicZoom(4, { width: 390, height: 350 }, { width: 390, height: 844 });
    const effectiveZoom = zoom ?? 4;
    expect(390 / effectiveZoom).toBeGreaterThanOrEqual(390 / 4);
  });

  it("landscape expansion scales by the limiting dimension", () => {
    // 800x450 -> 1600x700: height ratio 1.56 limits, not width ratio 2.
    const zoom = resizedOrthographicZoom(10, { width: 800, height: 450 }, { width: 1600, height: 700 });
    expect(zoom).toBeCloseTo(10 * (700 / 450));
    // Visible world extent grows or stays in both dimensions.
    expect(1600 / (zoom ?? 10)).toBeGreaterThanOrEqual(800 / 10);
    expect(700 / (zoom ?? 10)).toBeCloseTo(450 / 10);
  });

  it("perspective distance grows when the aspect narrows, never shrinks", () => {
    const narrowed = resizedPerspectiveDistance(
      100,
      { width: 1200, height: 600 },
      { width: 600, height: 900 },
    );
    expect(narrowed).toBeCloseTo(100 * (2 / (600 / 900)));
    expect(
      resizedPerspectiveDistance(100, { width: 600, height: 900 }, { width: 1200, height: 600 }),
    ).toBeNull();
  });
});

describe("framing decisions", () => {
  it("refits on size change while auto-fit is armed or only rotated", () => {
    expect(
      framingActionForRadiusChange({ autoFit: true, manuallyFramed: true, fittedRadius: 25, nextRadius: 26 }),
    ).toBe("refit");
    // Rotated but never zoomed/panned: reframing loses nothing.
    expect(
      framingActionForRadiusChange({ autoFit: false, manuallyFramed: false, fittedRadius: 25, nextRadius: 26 }),
    ).toBe("refit");
  });

  it("ensure-fits small changes under a manual zoom, refits large jumps", () => {
    const base = { autoFit: false, manuallyFramed: true, fittedRadius: 25 };
    expect(framingActionForRadiusChange({ ...base, nextRadius: 30 })).toBe("ensure-fit");
    // Larger history version / typed jump (e.g. diameter restored).
    expect(framingActionForRadiusChange({ ...base, nextRadius: 60 })).toBe("refit");
    expect(framingActionForRadiusChange({ ...base, nextRadius: 10 })).toBe("refit");
  });

  it("refits on resize unless the user zoomed or panned", () => {
    expect(framingActionForResize({ autoFit: true, manuallyFramed: true })).toBe("refit");
    expect(framingActionForResize({ autoFit: false, manuallyFramed: false })).toBe("refit");
    expect(framingActionForResize({ autoFit: false, manuallyFramed: true })).toBe("preserve");
  });
});

describe("doubleClickResetsView", () => {
  it("resets on the canvas, including while measuring", () => {
    expect(
      doubleClickResetsView({ gradientPicking: false, visualMoving: false, interactiveTarget: false }),
    ).toBe(true);
  });

  it("does not reset from toolbar controls or during pick/drag modes", () => {
    expect(
      doubleClickResetsView({ gradientPicking: false, visualMoving: false, interactiveTarget: true }),
    ).toBe(false);
    expect(
      doubleClickResetsView({ gradientPicking: true, visualMoving: false, interactiveTarget: false }),
    ).toBe(false);
    expect(
      doubleClickResetsView({ gradientPicking: false, visualMoving: true, interactiveTarget: false }),
    ).toBe(false);
  });
});
