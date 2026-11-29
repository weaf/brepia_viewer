import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Group, Matrix4, Mesh, Vector3 } from 'three';
import { sourceGroupBounds } from './sourceGroupBounds';
import { buildColoredGroupFromOff, disposeColoredGroup } from '../../utils/coloredOffMesh';

function fixture() {
  const group = new Group();
  for (const [x,y,z,w,h,d] of [[0,0,0,24,20,18],[38,5,2,16,12,10],[65,0,0,8,8,6]]) {
    const mesh = new Mesh(new BoxGeometry(w,h,d));
    mesh.position.set(x+w/2,y+h/2,z+d/2);
    group.add(mesh);
  }
  return group;
}
const offset = (box: Box3) => box.getCenter(new Vector3()).negate().toArray();

describe('source bounds when restoring a reused OFF group', () => {
  it('restores the actual retained three-component OFF through the original colored builder', () => {
    // Retained G5.3 fixture OFF, unchanged; no generated camera or worker state.
    const off = `OFF
24 36 0
0 0 0
24 0 0
0 20 0
24 20 0
0 0 18
24 0 18
0 20 18
24 20 18
38 5 2
54 5 2
38 17 2
54 17 2
38 5 12
54 5 12
38 17 12
54 17 12
65 0 0
73 0 0
65 8 0
73 8 0
65 0 6
73 0 6
65 8 6
73 8 6
3 4 5 7
3 4 7 6
3 2 3 1
3 2 1 0
3 0 1 5
3 0 5 4
3 1 3 7
3 1 7 5
3 3 2 6
3 3 6 7
3 2 0 4
3 2 4 6
3 12 13 15
3 12 15 14
3 10 11 9
3 10 9 8
3 8 9 13
3 8 13 12
3 9 11 15
3 9 15 13
3 11 10 14
3 11 14 15
3 10 8 12
3 10 12 14
3 20 21 23
3 20 23 22
3 18 19 17
3 18 17 16
3 16 17 21
3 16 21 20
3 17 19 23
3 17 23 21
3 19 18 22
3 19 22 23
3 18 16 20
3 18 20 22`;
    const group = buildColoredGroupFromOff(off, 0x00a6ff)!;
    expect(group).not.toBeNull();
    const expected = [-36.5,-10,-9];
    expect(offset(sourceGroupBounds(group))).toEqual(expected);
    const positions = group.children.map(child => Array.from((child as Mesh).geometry.getAttribute('position').array));
    group.position.fromArray(expected);
    expect(offset(new Box3().setFromObject(group)).map(v=>v || 0)).toEqual([0,0,0]);
    expect(offset(sourceGroupBounds(group))).toEqual(expected);
    expect(group.children.map(child => Array.from((child as Mesh).geometry.getAttribute('position').array))).toEqual(positions);
    expect(group.position.toArray()).toEqual(expected);
    disposeColoredGroup(group);
  });
  it('reproduces the old double-centering defect and retains the original datum across remounts', () => {
    const group = fixture();
    const expected = [-36.5,-10,-9];
    expect(offset(sourceGroupBounds(group))).toEqual(expected);
    group.position.fromArray(expected); // R3F primitive position prop
    const stage = new Group();
    stage.rotation.x = -Math.PI/2;
    stage.add(group);
    stage.updateMatrixWorld(true);
    stage.remove(group); // gradient replacement leaves primitive TRS intact
    expect(offset(new Box3().setFromObject(group)).map(v=>v || 0)).toEqual([0,0,0]);
    for (let i=0;i<4;i++) {
      expect(offset(sourceGroupBounds(group))).toEqual(expected);
      stage.add(group); stage.updateMatrixWorld(true); stage.remove(group);
    }
  });

  it('ignores live Stage/Move ancestors and root display TRS without mutating scene or geometry', () => {
    const group = fixture();
    const move = new Group(); move.position.set(17,-23,5); move.rotation.set(.2,.4,.1); move.scale.setScalar(2);
    move.add(group); group.position.set(-36.5,-10,-9); group.rotation.set(.1,.2,.3);
    move.updateMatrixWorld(true);
    const objects = [move,group,...group.children];
    const snapshot = () => objects.map(o=>({parent:o.parent?.uuid,trs:[...o.position,...o.quaternion,...o.scale],matrix:o.matrix.toArray(),world:o.matrixWorld.toArray(),children:o.children.map(c=>c.uuid),positions:o instanceof Mesh ? Array.from(o.geometry.getAttribute('position').array) : null,bbox:o instanceof Mesh ? o.geometry.boundingBox : null}));
    const before = snapshot();
    expect(sourceGroupBounds(group).min.toArray()).toEqual([0,0,0]);
    expect(sourceGroupBounds(group).max.toArray()).toEqual([73,20,18]);
    expect(snapshot()).toEqual(before);
  });

  it('keeps nested authored transforms, including explicit matrices, and empty bounds', () => {
    const group = new Group(), child = new Group(), mesh = new Mesh(new BoxGeometry(2,4,6));
    child.position.set(10,20,30); mesh.matrixAutoUpdate=false;
    mesh.matrix=new Matrix4().makeTranslation(2,3,4); child.add(mesh); group.add(child);
    expect(sourceGroupBounds(group).min.toArray()).toEqual([11,21,31]);
    expect(sourceGroupBounds(group).max.toArray()).toEqual([13,25,37]);
    expect(sourceGroupBounds(new Group()).isEmpty()).toBe(true);
  });
});
