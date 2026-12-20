import {describe,it,expect} from 'vitest';
import {planDitherCells,measureDitherCells} from './general3dDitherCells';
import {filamentRecipes} from './filamentRecipes';
import type {ParsedOff} from '../../utils/offParser';
type V=[number,number,number];
const box=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number):ParsedOff=>{
 const c:V[]=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
 const f=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[2,3,7],[2,7,6],[0,4,7],[0,7,3],[1,2,6],[1,6,5]];
 return {vertices:c,faces:f.map(v=>({vertices:v as V,color:null}))};
};
const combine=(a:ParsedOff,b:ParsedOff):ParsedOff=>({vertices:[...a.vertices,...b.vertices],faces:[...a.faces,...b.faces.map(f=>({vertices:f.vertices.map(i=>i+a.vertices.length) as V,color:null}))]});
const recipes=filamentRecipes(
 [{id:'f1',color:'#ff3050'},{id:'f2',color:'#3060ff'}],
 [{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}],8);
/** Analytic stand-in for the CSG render: the source is a union of axis-aligned
 * boxes given in centered coordinates, so each cell intersection is a box
 * clip. Returns the sentinel cube plus the clipped boxes, like the real
 * render script does. */
function fakeRender(sourceBoxes:{lo:V;hi:V}[]){
 return async(script:string)=>{
  const translates=[...script.matchAll(/translate\((\[[^\]]+\])\) cube\((\[[^\]]+\]|1)\)/g)];
  const sentinel=JSON.parse(translates[0][1]) as V;
  const cellLo=JSON.parse(translates[1][1]) as V;
  const size=JSON.parse(translates[1][2]) as V;
  const cellHi=cellLo.map((x,k)=>x+size[k]) as V;
  let mesh=box(sentinel[0],sentinel[0]+1,sentinel[1],sentinel[1]+1,sentinel[2],sentinel[2]+1);
  for(const b of sourceBoxes){
   const lo=cellLo.map((x,k)=>Math.max(x,b.lo[k])) as V;
   const hi=cellHi.map((x,k)=>Math.min(x,b.hi[k])) as V;
   if(lo.every((x,k)=>hi[k]>x))mesh=combine(mesh,box(lo[0],hi[0],lo[1],hi[1],lo[2],hi[2]));
  }
  return mesh;
 };
}
describe('General 3D Dither cell measurement',()=>{
 it('does not skip occupied cells when the model sits on z=0 (origin offset)',async()=>{
  // Regression: the empty-cell prefilter compared source-coordinate triangle
  // boxes against origin-centered cells, so upper-layer cells of a plate on
  // z=0 were skipped as empty and measurement failed volume conservation.
  const plan=planDitherCells(box(-10,10,-10,10,0,2),recipes,1.68);
  const result=await measureDitherCells(plan,fakeRender([{lo:[-10,-10,-1],hi:[10,10,1]}]));
  expect(result.skippedEmptyCells).toBe(0);
  expect(result.emptyCells).toBe(0);
  expect(result.totalVolume).toBeCloseTo(800,6);
  expect(result.sourceVolume).toBeCloseTo(800,6);
 });
 it('bails out as a cell budget error when the measurement deadline passes',async()=>{
  const plan=planDitherCells(box(-10,10,-10,10,0,2),recipes,1.68);
  await expect(measureDitherCells(plan,fakeRender([{lo:[-10,-10,-1],hi:[10,10,1]}]),-1))
   .rejects.toThrow(/cell budget: measurement deadline/);
 });
 it('still skips truly empty cells of a two-body model offset from origin',async()=>{
  const source=combine(box(0,10,0,10,0,10),box(30,40,0,10,0,10));
  const plan=planDitherCells(source,recipes,2);
  // Centered frame: origin is (20,5,5).
  const result=await measureDitherCells(plan,fakeRender([
   {lo:[-20,-5,-5],hi:[-10,5,5]},
   {lo:[10,-5,-5],hi:[20,5,5]},
  ]));
  expect(result.skippedEmptyCells).toBeGreaterThan(0);
  expect(result.totalVolume).toBeCloseTo(2000,6);
 });
});
