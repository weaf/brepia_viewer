/**
 * Deterministic camera framing for the 3D viewer.
 *
 * The model is always rendered centered on the origin, so framing only
 * needs the model's bounding-sphere radius and the viewport size. Using
 * the bounding sphere (half the bounding-box diagonal, not the largest
 * box dimension or a single axis-aligned projection) guarantees the
 * whole model fits from any viewing direction, however it is rotated,
 * and the margin keeps it clear of the viewport edges. Overlay padding
 * additionally keeps it clear of the toolbars floating over the canvas.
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

/**
 * Canvas pixels covered by overlay UI (toolbars) on each side. Fitting
 * uses the unobscured remainder and shifts the projected center into
 * it, so e.g. the bottom toolbar never overlaps the fitted model.
 */
export interface FitPadding {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/** Padding around the fitted model: 1.15 = model fills at most ~87% of
 *  the smaller unobscured viewport dimension. */
export const CAMERA_FIT_MARGIN = 1.15;

/** Smallest radius we frame; guards empty/degenerate geometry. */
export const MIN_MODEL_RADIUS = 0.5;

/**
 * Overlay clearance for the viewer's own toolbars: the bottom row
 * (background slider + tool buttons, which can wrap to two rows on
 * narrow viewports) sits inside the canvas, so opening framing must
 * reserve space above it instead of centering under it.
 */
export const VIEWER_FIT_PADDING: FitPadding = { bottom: 72 };

/**
 * Bounding-sphere radius of a model with the given axis-aligned size:
 * half the box diagonal. Rotation-invariant, so a fit based on it
 * contains the model from every direction, including after the user
 * rotates it — unlike fitting one projected width/height pair.
 */
export function modelRadius(size: ModelSize): number {
  const radius = 0.5 * Math.hypot(size.x, size.y, size.z);
  return Number.isFinite(radius) && radius > 0
    ? Math.max(radius, MIN_MODEL_RADIUS)
    : MIN_MODEL_RADIUS;
}

/** Viewport size left after removing overlay padding (never negative). */
export function effectiveViewport(
  viewport: ViewportSize,
  padding: FitPadding = {},
): ViewportSize {
  const horizontal = Math.max(0, padding.left ?? 0) + Math.max(0, padding.right ?? 0);
  const vertical = Math.max(0, padding.top ?? 0) + Math.max(0, padding.bottom ?? 0);
  return {
    width: Math.max(0, viewport.width - horizontal),
    height: Math.max(0, viewport.height - vertical),
  };
}

/**
 * `setViewOffset` offsets that move the projected model center into
 * the middle of the unobscured area. With bottom padding the center
 * shifts up by half the padding; the camera target stays at the model
 * center, so orbiting still pivots around the model.
 *
 * Signs follow THREE.Camera.setViewOffset: a positive y offset moves
 * the projection up, a positive x offset moves it left (verified
 * against three's projection in the tests).
 */
export function fitViewOffset(padding: FitPadding = {}): { x: number; y: number } {
  return {
    x: ((padding.right ?? 0) - (padding.left ?? 0)) / 2,
    y: ((padding.bottom ?? 0) - (padding.top ?? 0)) / 2,
  };
}

/**
 * Orthographic zoom that fits the bounding sphere in the unobscured
 * viewport. In this viewer the ortho frustum height in world units is
 * `viewport.height / zoom`, so the visible world height and width are
 * `height / zoom` and `width / zoom`.
 */
export function orthographicFitZoom(
  radius: number,
  viewport: ViewportSize,
  margin: number = CAMERA_FIT_MARGIN,
  padding: FitPadding = {},
): number {
  const effective = effectiveViewport(viewport, padding);
  const limiting = Math.min(effective.width, effective.height);
  if (!(limiting > 0) || !(radius > 0)) return 1;
  return limiting / (2 * radius * margin);
}

/**
 * Perspective camera distance from the model center that fits the
 * bounding sphere in the unobscured viewport, taking the narrower of
 * the effective vertical/horizontal field of view into account.
 * Always outside the sphere.
 */
export function perspectiveFitDistance(
  radius: number,
  viewport: ViewportSize,
  fovDegrees: number,
  margin: number = CAMERA_FIT_MARGIN,
  padding: FitPadding = {},
): number {
  const safeRadius = radius > 0 ? radius : MIN_MODEL_RADIUS;
  if (!(viewport.width > 0) || !(viewport.height > 0)) {
    return safeRadius * 4;
  }
  const effective = effectiveViewport(viewport, padding);
  const halfTan = Math.tan((fovDegrees * Math.PI) / 360);
  // Effective half-angle tangents: the unobscured fraction of each
  // frustum dimension. Without padding these reduce to the usual
  // vertical/horizontal half-FOV tangents.
  const verticalHalfTan = halfTan * (effective.height / viewport.height);
  const horizontalHalfTan = halfTan * (effective.width / viewport.height);
  const limitingHalfAngle = Math.atan(
    Math.min(verticalHalfTan, horizontalHalfTan),
  );
  if (!(limitingHalfAngle > 0)) return safeRadius * 4;
  const distance = (safeRadius * margin) / Math.sin(limitingHalfAngle);
  return Math.max(distance, safeRadius * 1.05);
}

/** Camera distance used for orthographic framing. Zoom does the actual
 *  fitting; the distance only needs to keep the camera well outside the
 *  model so orbiting never puts it inside the geometry. */
export function orthographicFitDistance(radius: number): number {
  return Math.max(radius, MIN_MODEL_RADIUS) * 4;
}

/**
 * Zoom out (never in) just enough that the whole bounding sphere fits
 * the current viewport. Used when the model grows under a manually
 * framed camera — e.g. a larger history version is previewed — so the
 * preview is never clipped, while a deliberate close-up of a smaller
 * or unchanged model is left alone.
 */
export function ensureOrthographicFitZoom(
  currentZoom: number,
  radius: number,
  viewport: ViewportSize,
  margin: number = CAMERA_FIT_MARGIN,
  padding: FitPadding = {},
): number {
  if (!(currentZoom > 0)) {
    return orthographicFitZoom(radius, viewport, margin, padding);
  }
  return Math.min(
    currentZoom,
    orthographicFitZoom(radius, viewport, margin, padding),
  );
}

/** Perspective counterpart of {@link ensureOrthographicFitZoom}:
 *  dolly out (never in) until the bounding sphere fits. */
export function ensurePerspectiveFitDistance(
  currentDistance: number,
  radius: number,
  viewport: ViewportSize,
  fovDegrees: number,
  margin: number = CAMERA_FIT_MARGIN,
  padding: FitPadding = {},
): number {
  const fit = perspectiveFitDistance(radius, viewport, fovDegrees, margin, padding);
  return currentDistance > 0 ? Math.max(currentDistance, fit) : fit;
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
  // Zooming out stops well before the model becomes a speck: at a
  // quarter of the fit zoom it is still clearly visible and Reset
  // view is one tap away. Scrolling over the viewer must never lose it.
  return { minZoom: safe / 4, maxZoom: safe * 100 };
}

/**
 * When the viewport is resized (expanded view, measure panel, rotation)
 * and the user has framed the model manually, scale the ortho zoom so
 * the visible world extent does not shrink in either dimension: the
 * zoom follows the smaller of the width/height ratios. Scaling by the
 * height ratio alone clipped the model's sides when expansion changed
 * the aspect ratio (e.g. a short wide panel becoming a tall portrait
 * canvas: height doubled, width unchanged, zoom doubled, sides gone).
 * Returns null when the resize is too extreme to trust (e.g. a
 * transient 0-size layout).
 */
export function resizedOrthographicZoom(
  zoom: number,
  previous: ViewportSize,
  next: ViewportSize,
): number | null {
  if (
    !(zoom > 0) ||
    previous.width < 50 ||
    previous.height < 50 ||
    next.width < 50 ||
    next.height < 50
  ) {
    return null;
  }
  const ratio = Math.min(next.width / previous.width, next.height / previous.height);
  if (ratio < 0.25 || ratio > 4 || Math.abs(ratio - 1) < 0.01) return null;
  return zoom * ratio;
}

/**
 * Perspective counterpart for a manual framing across a resize: keep
 * the same horizontal extent visible when the aspect ratio narrows
 * (which would otherwise clip the sides), never dolly in when it
 * widens. Returns null for untrustworthy resizes.
 */
export function resizedPerspectiveDistance(
  distance: number,
  previous: ViewportSize,
  next: ViewportSize,
): number | null {
  if (
    !(distance > 0) ||
    previous.width < 50 ||
    previous.height < 50 ||
    next.width < 50 ||
    next.height < 50
  ) {
    return null;
  }
  const previousAspect = previous.width / previous.height;
  const nextAspect = next.width / next.height;
  if (!(nextAspect < previousAspect * 0.99)) return null;
  const ratio = previousAspect / nextAspect;
  if (ratio > 4) return null;
  return distance * ratio;
}

/**
 * How far the model radius may drift from the radius at the last full
 * fit before a size change counts as a new framing context (history
 * preview of a much larger/smaller version, a typed parameter jump)
 * that is reframed even under a manual camera. Small parameter tweaks
 * stay under the user's framing, protected only by ensure-fit.
 */
export const RADIUS_REFIT_RATIO = 1.4;

export type FramingAction = "refit" | "ensure-fit" | "preserve";

/**
 * Decide what a model-size change does to the camera.
 *
 * - `refit`: fit the whole model again, preserving viewing direction.
 *   Happens while auto-fit is armed, when the user has only rotated
 *   since the last fit (zoom/distance and target untouched, so nothing
 *   manual is lost by reframing on expansion or a preview switch), or
 *   when the size jump is large enough to be a new context.
 * - `ensure-fit`: the user zoomed/panned deliberately and the change
 *   is small; only zoom/dolly out if the sphere would now clip.
 */
export function framingActionForRadiusChange({
  autoFit,
  manuallyFramed,
  fittedRadius,
  nextRadius,
}: {
  autoFit: boolean;
  manuallyFramed: boolean;
  fittedRadius: number | null;
  nextRadius: number;
}): FramingAction {
  if (autoFit || !manuallyFramed) return "refit";
  if (fittedRadius !== null && fittedRadius > 0 && nextRadius > 0) {
    const ratio = nextRadius / fittedRadius;
    if (ratio > RADIUS_REFIT_RATIO || ratio < 1 / RADIUS_REFIT_RATIO) {
      return "refit";
    }
  }
  return "ensure-fit";
}

/**
 * Decide what a canvas resize (expanded view, panel, rotation) does.
 * Refit — preserving direction — unless the user has zoomed or panned
 * since the last fit, in which case their framing is preserved and
 * only rescaled so nothing new is clipped.
 */
export function framingActionForResize({
  autoFit,
  manuallyFramed,
}: {
  autoFit: boolean;
  manuallyFramed: boolean;
}): FramingAction {
  return autoFit || !manuallyFramed ? "refit" : "preserve";
}

/**
 * Whether a double-click on the viewer resets the framing. It must
 * work even while measuring (the Fit button's title promises it, and
 * silently ignoring it reads as broken), but not while picking
 * gradient points or dragging the model, and never from a toolbar
 * control that happens to sit over the canvas.
 */
export function doubleClickResetsView({
  gradientPicking,
  visualMoving,
  interactiveTarget,
}: {
  gradientPicking: boolean;
  visualMoving: boolean;
  interactiveTarget: boolean;
}): boolean {
  return !gradientPicking && !visualMoving && !interactiveTarget;
}
