import {describe,it,expect} from 'vitest';
import {assertEmbeddedSurface} from './surfaceIntersections';
import {triangleContactClassifier} from './triangleContact';
import {exactPredicateContext} from './exactPredicates';
import {correspondingPhysicalOff} from './precisionTransport';
import fixture from './generatedTopology.fixture.json';
import precision from './contactPrecision.fixture.json';
import type {ParsedOff} from '../../utils/offParser';
type V=[number,number,number];
const cube=()=>correspondingPhysicalOff(fixture.cube.off,fixture.cube.stl);
const combine=(a:ParsedOff,b:ParsedOff):ParsedOff=>({vertices:[...a.vertices,...b.vertices],faces:[...a.faces,...b.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+a.vertices.length) as V}))]});
const reverse=(m:ParsedOff):ParsedOff=>({...m,faces:m.faces.map(f=>({...f,vertices:[f.vertices[0],f.vertices[2],f.vertices[1]]}))});
describe('bounded emitted surface safety',()=>{
 it('reuses identical exact signs without resetting or extending the fallback allowance',()=>{
  const p=exactPredicateContext(1),a=[0,0],b=[1,1],c=[2,2];
  expect(p.orient2(a,b,c)).toBe(0);expect(p.fallbacks).toBe(1);
  for(let i=0;i<100;i++)expect(p.orient2(a,b,c)).toBe(0);
  expect(p.fallbacks).toBe(1);expect(()=>p.orient2(a,b,[3,3])).toThrow(/budget/);
 });
 it('proves repeated rows exactly zero at every position, including extreme binary64 values',()=>{
  const points:V[]=[[Number.MAX_VALUE,Number.MIN_VALUE,1],[1,-1,Number.MIN_VALUE],[0,2,1],[3,4,0]];
  for(let i=0;i<4;i++)for(let j=i+1;j<4;j++){
   const ps=points.map(p=>[...p] as V);ps[j]=ps[i];expect(exactPredicateContext(0).orient3(ps[0],ps[1],ps[2],ps[3])).toBe(0);
  }
 });
 it('does not cull true crossings or planar area overlap',()=>{
  const base:V[]=[[0,0,0],[4,0,0],[0,4,0]];
  const cases:V[][]=[[[1,1,-1],[1,1,1],[3,1,0]],[[1,1,0],[2,1,0],[1,2,0]]];
  for(const extra of cases){const m:ParsedOff={vertices:[...base,...extra],faces:[{vertices:[0,1,2],color:null},{vertices:[3,4,5],color:null}]};expect(()=>assertEmbeddedSurface(m)).toThrow(/self-intersects/);}
 });
 it('retains the real rounded snowflake overlap as a negative, without tolerance merging',()=>{
  const pair=precision.cases.find(c=>c.pair[0]===17568)!;
  const m={vertices:pair.rounded as V[],faces:pair.faces as ParsedOff['faces']};
  // Rounding produces real area overlap here, so both rules stay negative.
  expect(triangleContactClassifier(m).badContact(0,1)).toBe(true);
  expect(triangleContactClassifier(m).penetrates(0,1)).toBe(true);
  expect(()=>assertEmbeddedSurface(m)).toThrow(/self-intersects/);
 });
 it('retains shared simplexes, disconnected solids, cavity orientation and nesting checks',()=>{
  const a=cube(),center:V=[123457.5,-123455.5,1.00000001];
  const inner:ParsedOff={...a,vertices:a.vertices.map(v=>v.map((x,k)=>center[k]+.5*(x-center[k])) as V)};
  expect(()=>assertEmbeddedSurface(a)).not.toThrow();
  expect(()=>assertEmbeddedSurface(combine(a,{...a,vertices:a.vertices.map(v=>[v[0]+10,v[1],v[2]])}))).not.toThrow();
  expect(()=>assertEmbeddedSurface(combine(a,reverse(inner)))).not.toThrow();
  expect(()=>assertEmbeddedSurface(combine(a,inner))).toThrow(/orientation/);
  expect(()=>assertEmbeddedSurface(reverse(a))).toThrow(/orientation/);
  expect(()=>assertEmbeddedSurface(combine(a,{...a,vertices:a.vertices.map(v=>[v[0]+1,v[1]+.5,v[2]])}))).toThrow(/contact|self-intersects/);
 });
});
