/**
 * Deterministic camera framing for the 3D viewer.
 *
 * The model is always rendered centered on the origin, so framing only
 * needs the model's bounding-sphere radius and the viewport size. Using
 * the bounding sphere (not the largest box dimension) guarantees the
 * whole model fits from any viewing direction, and the margin keeps it
 * clear of the viewport edges and the overlay toolbars.
 *
 * This replaces the previous implicit fit behaviour, where entering or
 * leaving a mode (measure, move, expanded view) could re-run an animated
 * fit with an exact-fit margin and leave the model cropped, tiny, or
 * with the camera inside it.
 */

export interface ModelSize {
  x: number;
  y: number;
  z: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

/** Padding around the fitted model: 1.15 = model fills at most ~87% of
 *  the smaller viewport dimension. */
export const CAMERA_FIT_MARGIN = 1.15;

/** Smallest radius we frame; guards empty/degenerate geometry. */
export const MIN_MODEL_RADIUS = 0.5;

export function modelRadius(size: ModelSize): number {
  const radius = 0.5 * Math.hypot(size.x, size.y, size.z);
  return Number.isFinite(radius) && radius > 0
    ? Math.max(radius, MIN_MODEL_RADIUS)
    : MIN_MODEL_RADIUS;
}

/**
 * Orthographic zoom that fits the bounding sphere in the viewport.
 * In this viewer the ortho frustum height in world units is
 * `viewport.height / zoom`, so the visible world height and width are
 * `height / zoom` and `width / zoom`.
 */
export function orthographicFitZoom(
  radius: number,
  viewport: ViewportSize,
  margin: number = CAMERA_FIT_MARGIN,
): number {
  const limiting = Math.min(viewport.width, viewport.height);
  if (!(limiting > 0) || !(radius > 0)) return 1;
  return limiting / (2 * radius * margin);
}

/**
 * Perspective camera distance from the model center that fits the
 * bounding sphere, taking the narrower of the vertical/horizontal
 * field of view into account. Always outside the sphere.
 */
export function perspectiveFitDistance(
  radius: number,
  viewport: ViewportSize,
  fovDegrees: number,
  margin: number = CAMERA_FIT_MARGIN,
): number {
  const safeRadius = radius > 0 ? radius : MIN_MODEL_RADIUS;
  const aspect =
    viewport.width > 0 && viewport.height > 0
      ? viewport.width / viewport.height
      : 1;
  const verticalFov = (fovDegrees * Math.PI) / 180;
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
  const limitingFov = Math.min(verticalFov, horizontalFov);
  const distance = (safeRadius * margin) / Math.sin(limitingFov / 2);
  return Math.max(distance, safeRadius * 1.05);
}

/** Camera distance used for orthographic framing. Zoom does the actual
 *  fitting; the distance only needs to keep the camera well outside the
 *  model so orbiting never puts it inside the geometry. */
export function orthographicFitDistance(radius: number): number {
  return Math.max(radius, MIN_MODEL_RADIUS) * 4;
}

/**
 * Near/far planes for a camera `distance` from its target. Derived from
 * the live distance so dollying in or out never clips the model away,
 * while keeping the far/near ratio bounded for depth precision.
 */
export function clipPlanes(
  distance: number,
  radius: number,
): { near: number; far: number } {
  const safeDistance = Math.max(distance, MIN_MODEL_RADIUS);
  const safeRadius = Math.max(radius, MIN_MODEL_RADIUS);
  return {
    near: Math.max(0.01, safeDistance / 100),
    far: safeDistance * 20 + safeRadius * 10,
  };
}

/**
 * Zoom limits relative to the fit zoom, so the user can neither zoom
 * out until the model vanishes nor zoom in without bound, whatever the
 * model's absolute size is.
 */
export function zoomLimits(fitZoom: number): { minZoom: number; maxZoom: number } {
  const safe = fitZoom > 0 && Number.isFinite(fitZoom) ? fitZoom : 1;
  return { minZoom: safe / 20, maxZoom: safe * 100 };
}

/**
 * When the viewport is resized (expanded view, measure panel, rotation)
 * and the user has framed the model manually, scale the ortho zoom with
 * the viewport height so the same world height stays visible instead of
 * the model suddenly cropping or shrinking. Returns null when the
 * resize is too extreme to trust (e.g. a transient 0-size layout).
 */
export function resizedOrthographicZoom(
  zoom: number,
  previous: ViewportSize,
  next: ViewportSize,
): number | null {
  if (!(zoom > 0) || previous.height < 50 || next.height < 50) return null;
  const ratio = next.height / previous.height;
  if (ratio < 0.25 || ratio > 4 || Math.abs(ratio - 1) < 0.01) return null;
  return zoom * ratio;
}
