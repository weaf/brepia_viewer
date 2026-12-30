/**
 * Geometry for the dimension box around the model in the 3D view: a
 * wireframe bounding box with a millimetre label on one edge per axis,
 * in the style of the box Thingiverse draws around a model.
 *
 * Sizes are the model's own dimensions in OpenSCAD axes (x = width,
 * y = depth, z = height) — the same numbers the info tab / Print
 * check shows. Nothing here judges fit on any printer; scale and
 * placement are adjusted in the slicer.
 *
 * The model is rendered centred on the origin, rotated so OpenSCAD
 * z is viewer up: scad (x, y, z) maps to viewer (x, z, -y). The
 * helpers below return viewer-space coordinates for that rendering.
 */

export const DIMENSION_BOX_STORAGE_KEY = "brepia-dimension-box";

/** Visible by default; only an explicit "false" turns the box off. */
export function readDimensionBoxPreference(
  stored: string | null,
): boolean {
  return stored !== "false";
}

/** Same formatting as the Print check size line. */
export function formatDimensionMm(value: number): string {
  return value >= 100 ? value.toFixed(1) : value.toFixed(2);
}

export type ModelSizeMm = readonly [number, number, number];
export type ViewerPoint = [number, number, number];

/** Half extents in viewer axes for a model size in OpenSCAD axes. */
export function dimensionBoxHalfExtents(
  sizeMm: ModelSizeMm,
): ViewerPoint {
  return [sizeMm[0] / 2, sizeMm[2] / 2, sizeMm[1] / 2];
}

/** The 12 edges of the box as segment endpoint pairs, viewer space. */
export function dimensionBoxEdges(
  sizeMm: ModelSizeMm,
): [ViewerPoint, ViewerPoint][] {
  const [hx, hy, hz] = dimensionBoxHalfExtents(sizeMm);
  const corners: ViewerPoint[] = [];
  for (const x of [-hx, hx])
    for (const y of [-hy, hy])
      for (const z of [-hz, hz]) corners.push([x, y, z]);
  const edges: [ViewerPoint, ViewerPoint][] = [];
  for (let a = 0; a < corners.length; a++) {
    for (let b = a + 1; b < corners.length; b++) {
      const differing = [0, 1, 2].filter(
        (axis) => corners[a][axis] !== corners[b][axis],
      );
      if (differing.length === 1) edges.push([corners[a], corners[b]]);
    }
  }
  return edges;
}

export interface DimensionLabel {
  /** OpenSCAD axis the label measures. */
  axis: "x" | "y" | "z";
  text: string;
  /** Label centre in viewer space, just outside its edge. */
  position: ViewerPoint;
}

/**
 * One label per axis, centred on an edge that faces the default
 * camera (front-bottom for width, front-right for height, right-
 * bottom for depth) and nudged outward so it clears the model.
 */
export function dimensionLabels(sizeMm: ModelSizeMm): DimensionLabel[] {
  const [hx, hy, hz] = dimensionBoxHalfExtents(sizeMm);
  const pad = Math.max(1.5, Math.max(...sizeMm) * 0.06);
  // On a flat model the depth label (bottom edge) and the height label
  // (centred on a short vertical edge) would sit on top of each other,
  // so the depth label drops below its edge and the height label rises
  // above centre by at least a label height, in model units.
  const labelClearance = Math.max(pad, Math.max(...sizeMm) * 0.09);
  return [
    {
      axis: "x",
      text: `Width ${formatDimensionMm(sizeMm[0])} mm`,
      position: [0, -hy - pad, hz],
    },
    {
      axis: "y",
      text: `Depth ${formatDimensionMm(sizeMm[1])} mm`,
      position: [hx + pad / 2, -hy - labelClearance / 2, 0],
    },
    {
      axis: "z",
      text: `Height ${formatDimensionMm(sizeMm[2])} mm`,
      position: [hx + pad / 2, Math.max(0, labelClearance / 2 - hy / 2), hz],
    },
  ];
}
