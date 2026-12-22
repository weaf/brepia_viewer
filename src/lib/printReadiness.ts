import type { ParsedOff } from "@/utils/offParser";

/**
 * One finding from the geometry check, written for the person printing:
 * what was found, what it means for the print, and what to do about it.
 * "action" findings need attention before printing and drive the warning
 * badge; "note" findings are usually harmless and only explain themselves.
 */
export type PrintReadinessIssue = {
  id: string;
  severity: "action" | "note";
  title: string;
  detail: string;
};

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
  warnings: PrintReadinessIssue[];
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

  const warnings: PrintReadinessIssue[] = [];
  if (!mesh.faces.length) {
    warnings.push({
      id: "no-triangles",
      severity: "action",
      title: "The model produced no geometry",
      detail:
        "There is nothing to print. Check the parameters and the OpenSCAD messages below for what went wrong.",
    });
  }
  if (openEdgeCount > 0) {
    warnings.push({
      id: "open-mesh",
      severity: "action",
      title: `The surface is not closed (${openEdgeCount} open edge${openEdgeCount === 1 ? "" : "s"})`,
      detail:
        "A printable model needs a watertight surface so the slicer can tell inside from outside. With gaps it may repair the model, guess wrong, or leave holes in the print. Check the slice preview carefully; if it looks wrong, the model itself needs fixing (overlapping or missing surfaces are the usual cause).",
    });
  }
  if (nonManifoldEdgeCount > 0) {
    warnings.push({
      id: "non-manifold",
      severity: "action",
      title: `${nonManifoldEdgeCount} edge${nonManifoldEdgeCount === 1 ? "" : "s"} shared by more than two faces`,
      detail:
        "Surfaces meet in a way that has no clear inside and outside, often where parts touch or overlap exactly. The slicer may repair it or produce a broken slice, so check the slice preview before printing.",
    });
  }
  if (inconsistentWinding) {
    warnings.push({
      id: "winding",
      severity: "action",
      title: "Some surfaces face the wrong way",
      detail:
        "Parts of the surface are inside-out, which can confuse the slicer about what is solid. Check the slice preview; if walls are missing, the model needs fixing.",
    });
  }
  if (degenerateTriangleCount > 0) {
    warnings.push({
      id: "degenerate-triangles",
      severity: "note",
      title: `${degenerateTriangleCount} degenerate triangle${degenerateTriangleCount === 1 ? "" : "s"} with no area`,
      detail:
        "These are collapsed slivers with zero surface, a common by-product of how the model was generated. Slicers normally ignore them, so this is usually harmless and needs no action. Only if the slice preview shows missing surfaces is it worth fixing the model geometry.",
    });
  }
  if (dimensionsMm.some((dimension) => dimension <= 0) && mesh.faces.length) {
    warnings.push({
      id: "flat",
      severity: "action",
      title: "The model is flat in at least one dimension",
      detail:
        "It has no thickness, so it cannot print as a solid. Check the parameters for a size or height set to zero.",
    });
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
