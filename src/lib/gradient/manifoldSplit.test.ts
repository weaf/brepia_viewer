import {describe,it,expect} from 'vitest';
import {splitTouchingSheets,pinchedEdges} from './manifoldSplit';
import {assertEmbeddedParts,closedSurface} from './physicalLinear3d';
import type {ParsedOff} from '../../utils/offParser';
type Vec=[number,number,number];
const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
/** Outward-oriented tetrahedron so the volume test is meaningful. */
function tetra(p:Vec[]){
 const faces=[[0,1,2],[0,2,3],[0,3,1],[1,3,2]];
 return faces.map(f=>{
  const n=cross(p[f[1]].map((x,k)=>x-p[f[0]][k]) as Vec,p[f[2]].map((x,k)=>x-p[f[0]][k]) as Vec);
  const other=[0,1,2,3].find(i=>!f.includes(i))!;
  const side=p[other].reduce((s,x,k)=>s+(x-p[f[0]][k])*n[k],0);
  return side>0?[f[0],f[2],f[1]]:f;
 });
}
/** Two tetrahedra that share exactly the edge between vertex 0 and vertex 1. */
function pinched(){
 const vertices:Vec[]=[[0,0,0],[1,0,0],[0,1,0],[0,0,1],[0,-1,0],[0,0,-1]];
 const second=tetra([vertices[0],vertices[1],vertices[4],vertices[5]]),toGlobal=[0,1,4,5];
 const faces=[...tetra([vertices[0],vertices[1],vertices[2],vertices[3]]),...second.map(f=>f.map(i=>toGlobal[i]))];
 return {vertices,faces:faces.map(f=>({vertices:f as [number,number,number],color:[1,0,0,1] as [number,number,number,number]}))} as ParsedOff;
}
describe('touching sheets on one edge',()=>{
 it('counts the shared edge and separates the two sheets without moving geometry',()=>{
  const mesh=pinched();
  expect(pinchedEdges(mesh)).toBe(1);
  const {mesh:split,splitVertices,unresolved}=splitTouchingSheets(mesh);
  expect(splitVertices).toBe(2);expect(unresolved).toBe(0);
  expect(split.faces).toHaveLength(mesh.faces.length);
  expect(split.vertices).toHaveLength(mesh.vertices.length+2);
  expect(pinchedEdges(split)).toBe(0);
  split.faces.forEach((f,i)=>f.vertices.forEach(v=>expect(split.vertices[v]).toEqual(mesh.vertices[mesh.faces[i].vertices[f.vertices.indexOf(v)]])));
 });
 it('accepts the model as two closed shells and keeps one body unchanged',()=>{
  const mesh=pinched();
  expect(()=>assertEmbeddedParts(mesh)).not.toThrow();
  expect(closedSurface(splitTouchingSheets(mesh).mesh,250000,false).mesh.faces).toHaveLength(mesh.faces.length);
 });
 it('leaves a closed single body exactly as it was',()=>{
  const vertices:Vec[]=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]];
  const mesh={vertices,faces:tetra(vertices).map(f=>({vertices:f as [number,number,number],color:[0,0,0,1] as [number,number,number,number]}))} as ParsedOff;
  const result=splitTouchingSheets(mesh);
  expect(result.splitVertices).toBe(0);expect(result.unresolved).toBe(0);
  expect(result.mesh).toEqual(mesh);
 });
});
