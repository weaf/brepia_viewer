import type { ParsedOff } from "@/utils/offParser";

export type PrintReadiness = {
  dimensionsMm: [number, number, number];
  triangleCount: number;
  /** Enclosed volume; null when the mesh is not closed. */
  volumeMm3: number | null;
  closed: boolean;
  /** Separate face-connected bodies. */
  bodyCount: number;
  openEdgeCount: number;
  nonManifoldEdgeCount: number;
  degenerateTriangleCount: number;
  inconsistentWinding: boolean;
  warnings: string[];
};

/**
 * Pre-export mesh summary shown next to the viewer. This is a geometry
 * check, not a slicer: it cannot promise printable toolpaths.
 */
export function assessPrintReadiness(mesh: ParsedOff): PrintReadiness {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const vertex of mesh.vertices) {
    for (let axis = 0; axis < 3; axis++) {
      lo[axis] = Math.min(lo[axis], vertex[axis]);
      hi[axis] = Math.max(hi[axis], vertex[axis]);
    }
  }
  const dimensionsMm = hi.map((value, axis) =>
    Number.isFinite(value) ? value - lo[axis] : 0,
  ) as [number, number, number];

  const edgeUse = new Map<string, number>();
  const directedUse = new Map<string, number>();
  const parent = mesh.faces.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootA] = rootB;
  };
  const edgeFaces = new Map<string, number>();

  let signedVolume = 0;
  let degenerateTriangleCount = 0;
  mesh.faces.forEach((face, faceIndex) => {
    const [a, b, c] = face.vertices.map((index) => mesh.vertices[index]);
    if (!a || !b || !c) {
      degenerateTriangleCount++;
      return;
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const crossX = uy * vz - uz * vy;
    const crossY = uz * vx - ux * vz;
    const crossZ = ux * vy - uy * vx;
    if (crossX * crossX + crossY * crossY + crossZ * crossZ < 1e-24) {
      degenerateTriangleCount++;
    }
    signedVolume +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) +
        a[1] * (b[2] * c[0] - b[0] * c[2]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
    for (let edge = 0; edge < 3; edge++) {
      const from = face.vertices[edge];
      const to = face.vertices[(edge + 1) % 3];
      const undirected = from < to ? `${from}:${to}` : `${to}:${from}`;
      edgeUse.set(undirected, (edgeUse.get(undirected) ?? 0) + 1);
      const directed = `${from}:${to}`;
      directedUse.set(directed, (directedUse.get(directed) ?? 0) + 1);
      const other = edgeFaces.get(undirected);
      if (other === undefined) edgeFaces.set(undirected, faceIndex);
      else union(faceIndex, other);
    }
  });

  let openEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  for (const count of edgeUse.values()) {
    if (count === 1) openEdgeCount++;
    else if (count > 2) nonManifoldEdgeCount++;
  }
  const inconsistentWinding = [...directedUse.values()].some((count) => count > 1);
  const closed =
    mesh.faces.length > 0 && openEdgeCount === 0 && nonManifoldEdgeCount === 0;
  const bodyCount = new Set(mesh.faces.map((_, index) => find(index))).size;

  const warnings: string[] = [];
  if (!mesh.faces.length) warnings.push("The model produced no triangles.");
  if (openEdgeCount > 0) {
    warnings.push(
      `Mesh is not closed (${openEdgeCount} open edge${openEdgeCount === 1 ? "" : "s"}); the slicer may need repair.`,
    );
  }
  if (nonManifoldEdgeCount > 0) {
    warnings.push(
      `${nonManifoldEdgeCount} non-manifold edge${nonManifoldEdgeCount === 1 ? "" : "s"} shared by more than two faces.`,
    );
  }
  if (inconsistentWinding) {
    warnings.push("Some faces have inconsistent winding (inside-out surfaces).");
  }
  if (degenerateTriangleCount > 0) {
    warnings.push(
      `${degenerateTriangleCount} degenerate triangle${degenerateTriangleCount === 1 ? "" : "s"} with no area.`,
    );
  }
  if (dimensionsMm.some((dimension) => dimension <= 0) && mesh.faces.length) {
    warnings.push("The model is flat in at least one dimension.");
  }

  return {
    dimensionsMm,
    triangleCount: mesh.faces.length,
    volumeMm3: closed ? Math.abs(signedVolume) : null,
    closed,
    bodyCount,
    openEdgeCount,
    nonManifoldEdgeCount,
    degenerateTriangleCount,
    inconsistentWinding,
    warnings,
  };
}

export type PrintBedPreset = {
  id: string;
  label: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
};

/** Common print-bed sizes; the user picks the one matching their printer. */
export const PRINT_BED_PRESETS: PrintBedPreset[] = [
  { id: "bed-180", label: "180 × 180 × 180 mm", widthMm: 180, depthMm: 180, heightMm: 180 },
  { id: "bed-220", label: "220 × 220 × 250 mm", widthMm: 220, depthMm: 220, heightMm: 250 },
  { id: "bed-256", label: "256 × 256 × 256 mm", widthMm: 256, depthMm: 256, heightMm: 256 },
  { id: "bed-300", label: "300 × 300 × 300 mm", widthMm: 300, depthMm: 300, heightMm: 300 },
  { id: "bed-350", label: "350 × 350 × 350 mm", widthMm: 350, depthMm: 350, heightMm: 350 },
];

export const DEFAULT_PRINT_BED_ID = "bed-256";

export function printBedById(id: string | null | undefined): PrintBedPreset {
  return (
    PRINT_BED_PRESETS.find((bed) => bed.id === id) ??
    PRINT_BED_PRESETS.find((bed) => bed.id === DEFAULT_PRINT_BED_ID) ??
    PRINT_BED_PRESETS[0]
  );
}

export type BedFit = {
  /** Fits as oriented. */
  fits: boolean;
  /** Fits when rotated 90° on the plate (X/Y swapped). */
  fitsRotated: boolean;
  /** Human-readable verdict naming the oversize axes when it does not fit. */
  message: string;
};

function formatBedMm(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * Honest bed-fit check from the model's bounding box: a 414 mm model on
 * a 256 mm bed must warn, not get a calm summary. Rotation on the plate
 * is considered; diagonal placement and brims/supports are not, which
 * the message does not promise.
 */
export function assessBedFit(
  dimensionsMm: [number, number, number],
  bed: PrintBedPreset,
): BedFit {
  const [x, y, z] = dimensionsMm;
  const fits = x <= bed.widthMm && y <= bed.depthMm && z <= bed.heightMm;
  const fitsRotated =
    !fits && y <= bed.widthMm && x <= bed.depthMm && z <= bed.heightMm;
  if (fits) {
    return { fits, fitsRotated, message: `Fits the ${bed.label} print bed.` };
  }
  if (fitsRotated) {
    return {
      fits,
      fitsRotated,
      message: `Does not fit the ${bed.label} print bed as oriented, but fits rotated 90° on the plate.`,
    };
  }
  const oversize: string[] = [];
  if (x > bed.widthMm && x > bed.depthMm) {
    oversize.push(`X ${formatBedMm(x)} mm exceeds ${formatBedMm(Math.max(bed.widthMm, bed.depthMm))} mm`);
  }
  if (y > bed.depthMm && y > bed.widthMm) {
    oversize.push(`Y ${formatBedMm(y)} mm exceeds ${formatBedMm(Math.max(bed.widthMm, bed.depthMm))} mm`);
  }
  if (oversize.length === 0 && (x > bed.widthMm || y > bed.depthMm)) {
    oversize.push(
      `footprint ${formatBedMm(x)} × ${formatBedMm(y)} mm exceeds ${formatBedMm(bed.widthMm)} × ${formatBedMm(bed.depthMm)} mm`,
    );
  }
  if (z > bed.heightMm) {
    oversize.push(`height ${formatBedMm(z)} mm exceeds ${formatBedMm(bed.heightMm)} mm`);
  }
  return {
    fits,
    fitsRotated,
    message: `Too large for the ${bed.label} print bed: ${oversize.join("; ")}. Scale it down or split it before printing.`,
  };
}
