import { Box3, Matrix4, Mesh, Object3D } from 'three';

/** Bounds in the OFF group's source coordinates, excluding its display transform.
 * R3F writes the centering position onto the primitive itself and retains it
 * after unmount. Neither that position nor a former Stage/Move parent belongs
 * to the authored mesh. Child transforms still belong to the source hierarchy.
 * Read local TRS without updating/reparenting any live scene object.
 */
export function sourceGroupBounds(group: Object3D): Box3 {
  const bounds = new Box3();
  const visit = (object: Object3D, matrix: Matrix4) => {
    if (object instanceof Mesh) {
      const geometry = object.geometry;
      const position = geometry.getAttribute('position');
      if (position) {
        const box = geometry.boundingBox?.clone() ?? new Box3().setFromBufferAttribute(position);
        bounds.union(box.applyMatrix4(matrix));
      }
    }
    for (const child of object.children) {
      const local = child.matrixAutoUpdate
        ? new Matrix4().compose(child.position, child.quaternion, child.scale)
        : child.matrix;
      visit(child, matrix.clone().multiply(local));
    }
  };
  visit(group, new Matrix4());
  return bounds;
}
