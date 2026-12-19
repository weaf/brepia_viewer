import {describe,it,expect} from 'vitest';
import {correspondingPhysicalOff,physicalSourceMesh,sixDigitCoordinate} from './precisionTransport';
import type {ParsedOff} from '../../utils/offParser';
import {gradientPartCatalog} from './perPart';
function stl(vertices:number[][],faces:number[][]){return ['solid OpenSCAD_Model',...faces.flatMap(f=>['facet normal 0 0 1','outer loop',...f.map(i=>'vertex '+vertices[i].join(' ')),'endloop','endfacet']),'endsolid OpenSCAD_Model'].join('\n');}
const vertices=[[123456.5,0,-0],[0,1e-8,0],[0,0,2.345678901234567]],faces=[[0,1,2]];
function off(v=vertices,f=faces){return ['OFF '+v.length+' '+f.length+' 0',...v.map(p=>p.map(sixDigitCoordinate).join(' ')),...f.map(ids=>'3 '+ids.join(' ')+' 1 27 255 128')].join('\n');}
describe('same-render full precision transport',()=>{
 it('maps uniquely, retains OFF index/face order and color suffix semantics with exponent/negative zero',()=>{
  const r=correspondingPhysicalOff(off(),stl(vertices,[[1,2,0]]));
  expect(r.vertices).toEqual(vertices.map(p=>p.map(x=>x===0?0:x)));expect(Object.is(r.vertices[0][2],-0)).toBe(false); // STL test serialization writes zero
  expect(r.faces).toEqual([{vertices:[0,1,2],color:[1/255,27/255,1,128/255]}]);
  expect(correspondingPhysicalOff(off(),stl(vertices,faces).replace('123456.5','+1.234565e+05').replace('0 0\nendloop','0 -0\nendloop')).faces).toEqual(r.faces);
 });
 it('retains raw source component identity while providing full precision geometry and original colors',async()=>{
  const text=off(),mesh=correspondingPhysicalOff(text,stl(vertices,faces));
  const original=await gradientPartCatalog(text),precise=await gradientPartCatalog(text,mesh);
  expect(precise.sourceKey).toBe(original.sourceKey);expect(precise.parts[0].id).toBe(original.parts[0].id);
  expect(precise.parts[0].mesh.vertices).toEqual(mesh.vertices);expect(precise.parts[0].originalColors).toEqual(original.parts[0].originalColors);
  for(const suffix of ['', ' 1 27 255', ' 1 27 255 128']){
   const src=text.replace(' 1 27 255 128',suffix),result=correspondingPhysicalOff(src,stl(vertices,faces));
   expect(result.faces).toEqual((await physicalSourceMesh(new Blob([src]),undefined)).faces);
  }
 });
 it('implements exact C++ ties-to-even and exponent boundary rounding',()=>{
  expect(sixDigitCoordinate(123456.5)).toBe(123456);expect(sixDigitCoordinate(123457.5)).toBe(123458);
  expect(sixDigitCoordinate(-123456.5)).toBe(-123456);expect(sixDigitCoordinate(999999.5)).toBe(1e6);
  expect(sixDigitCoordinate(1e-8)).toBe(1e-8);expect(sixDigitCoordinate(-0)).toBe(0);
 });
 it('folds duplicate OFF vertices when the same-render STL has one point there',()=>{
  // OpenSCAD keeps two mesh vertices at one position but writes identical OFF
  // text for both; the STL then names that position once.
  const dup=[[0,0,0],[0,0,0],[1,0,0],[0,1,0]],precision=[[0,0,0],[1,0,0],[0,1,0]];
  const folded=correspondingPhysicalOff(off(dup,[[2,3,0],[1,3,2]]),stl(precision,[[0,2,1],[0,1,2]]));
  expect(folded.vertices[0]).toEqual([0,0,0]);expect(folded.vertices[1]).toEqual([0,0,0]);
  expect(folded.faces.map(f=>f.vertices)).toEqual([[2,3,0],[0,3,2]]);
 });
 it('resolves duplicate rounded OFF keys through the matching face',()=>{
  // Two source vertices round to the same OFF text. The same-render face order
  // keeps each exact binary64 point on its own vertex.
  const v=[[1.0000001,0,0],[1.0000002,0,0],[0,1,0],[0,0,1]];
  const resolved=correspondingPhysicalOff(off(v,[[0,2,3],[1,3,2]]),stl(v,[[0,2,3],[1,3,2]]));
  expect(resolved.vertices[0]).toEqual(v[0]);expect(resolved.vertices[1]).toEqual(v[1]);
  expect(resolved.faces.map(f=>f.vertices)).toEqual([[0,2,3],[1,3,2]]);
  expect(()=>correspondingPhysicalOff(off(vertices,[...faces,...faces]),stl(vertices,[[0,1,2],[0,1,2]]).replace(/123456.5(?=[\s\S]*endsolid)/,'123456.4'))).toThrow(/correspondence/);
 });
 it('requires identical oriented multiset with multiplicities; preserves face order',()=>{
  const v=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]],f=[[0,1,2],[0,3,1]];
  expect(correspondingPhysicalOff(off(v,f),stl(v,[[1,0,3],[2,0,1]])).faces.map(f=>f.vertices)).toEqual(f);
  expect(()=>correspondingPhysicalOff(off(v,f),stl(v,[[0,2,1],f[1]]))).toThrow();
  expect(()=>correspondingPhysicalOff(off(v,f),stl(v,[f[0],f[0]]))).toThrow();
 });
 it('drops exact zero-area STL facets that OpenSCAD omits from the OFF',()=>{
  const v=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]],f=[[0,1,2],[0,3,1]],zero=[[0,0,0],[1,0,0],[2,0,0]];
  const facet=(pts:number[][])=>['facet normal 0 0 1','outer loop',...pts.map(p=>'vertex '+p.join(' ')),'endloop','endfacet'];
  const raw=['solid OpenSCAD_Model',...facet(f[0].map(i=>v[i])),...facet(zero),...facet(f[1].map(i=>v[i])),'endsolid OpenSCAD_Model'].join('\n');
  expect(correspondingPhysicalOff(off(v,f),raw).faces.map(x=>x.vertices)).toEqual(f);
 });
 it('proves paired polygon OFF while retaining genuine standalone polygon parsing',async()=>{
  const quad='OFF 4 1 0\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n4 0 1 2 3 12 34 56';
  expect(correspondingPhysicalOff(quad,stl([[0,0,0],[1,0,0],[1,1,0],[0,1,0]],[[0,1,2],[0,2,3]])).faces.map(f=>f.vertices)).toEqual([[0,1,2],[0,2,3]]);
  expect((await physicalSourceMesh(new Blob([quad]),undefined)).faces).toHaveLength(2);
 });
 it('strictly rejects nonfinite, malformed, binary/unsupported, degenerate, missing and excessive input',async()=>{
  for(const s of ['binary',stl(vertices,faces).replace('outer loop','loop'),stl(vertices,faces).replace('123456.5','Infinity'),stl(vertices,faces).replace('123456.5','1e-999'),stl(vertices,faces)+'\nfacet normal 0 0 1'])expect(()=>correspondingPhysicalOff(off(),s)).toThrow();
  expect(()=>correspondingPhysicalOff(off().replace('3 0 1 2','3 0 0 2'),stl(vertices,faces))).toThrow();
  expect(()=>correspondingPhysicalOff(off().replace('123456 0 0','0x1 0 0'),stl(vertices,faces))).toThrow();
  expect(()=>correspondingPhysicalOff(off(),stl([[0,0,0],[1,1,1],[2,2,2]],faces))).toThrow();
  await expect(physicalSourceMesh(new Blob([off()]),null)).rejects.toThrow(/precision/);
  const legacy=await physicalSourceMesh(new Blob([off()]),undefined) as ParsedOff;expect(legacy.vertices[0][0]).toBe(123456);
 });
});
