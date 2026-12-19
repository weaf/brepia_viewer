import {describe,it,expect} from 'vitest';
import {correspondingPhysicalOff,sixDigitCoordinate} from './precisionTransport';
import {provePolygonRegions,polygonProofContext} from './polygonRegionProof';
import {parsePhysicalOff} from './physicalOff';
import {exactPredicateContext} from './exactPredicates';
import type {ParsedOff} from '../../utils/offParser';
type V=[number,number,number];type T=[number,number,number];
const quad:V[]=[[0,0,0],[4,0,0],[4,4,0],[0,4,0]];
const ring=[0,1,2,3],fan:T[]=[[0,1,2],[0,2,3]],other:T[]=[[1,2,3],[1,3,0]];
const stl=(v:V[],ts:T[])=>['solid OpenSCAD_Model',...ts.flatMap(t=>['facet normal 0 0 1','outer loop',...t.map(id=>'vertex '+v[id].join(' ')),'endloop','endfacet']),'endsolid OpenSCAD_Model'].join('\n');
const off=(v:V[],rings:number[][],colors=[' 10 20 30 40'])=>['OFF '+v.length+' '+rings.length+' 0',...v.map(p=>p.map(sixDigitCoordinate).join(' ')),...rings.map((ids,i)=>ids.length+' '+ids.join(' ')+(colors[i]??''))].join('\n');
const paired=(v=quad,rings=[ring],ts=other)=>correspondingPhysicalOff(off(v,rings),stl(v,ts));
function proof(v:V[],rings:number[][],retained:T[],witness:T[],work=4000000,exact=1000000){const mesh:ParsedOff={vertices:v,faces:retained.map(vertices=>({vertices,color:null}))};provePolygonRegions(mesh,rings,witness,polygonProofContext(work,exact));}
describe('exact single-ring polygon equivalence',()=>{
 it.each(['',' 10 20 30',' 10 20 30 40'])('retains OFF triangulation/order and parent suffix %s across either native diagonal',color=>{
  const src=off(quad,[ring],[color]),expected=parsePhysicalOff(src);
  for(const ts of [fan,other,[other[1],other[0]]])expect(correspondingPhysicalOff(src,stl(quad,ts))).toEqual(expected);
 });
 it('retains deterministic concave triangulation and rejects a notch-crossing chord with endpoints on the ring',()=>{
  const v:V[]=[[0,0,0],[4,0,0],[4,1,0],[1,1,0],[1,4,0],[0,4,0]],ids=v.map((_,i)=>i),src=off(v,[ids]),m=parsePhysicalOff(src);
  expect(correspondingPhysicalOff(src,stl(v,m.faces.map(f=>f.vertices)))).toEqual(m);
  expect(()=>paired(v,[ids],[[0,1,2],[0,2,4],[0,4,5],[2,3,4]])).toThrow();
 });
 it('accepts a >512 character convex ring with the original fan and a different witness fan',()=>{
  const v:V[]=Array.from({length:180},(_,i)=>[i,i*i,0]),ids=v.map((_,i)=>i),src=off(v,[ids]),ts:T[]=Array.from({length:v.length-2},(_,i)=>[179,i,i+1]);
  expect(src.split('\n').at(-1)!.length).toBeGreaterThan(512);
  expect(correspondingPhysicalOff(src,stl(v,ts)).faces).toEqual(parsePhysicalOff(src).faces);
 });
 it('supports thin oblique exact planes at high magnitude using actual binary64 coordinates',()=>{
  const v:V[]=[[100000,0,0],[100004,0,4],[100004,2**-20,4+2**-20],[100000,2**-20,2**-20]];
  expect(paired(v).vertices).toEqual(v);
 });
 it('validates planarity after lifting, including precise-planar / rounded-nonplanar',()=>{
  const v:V[]=[[1234.125,2345.25,5924.625],[1234.1328125,2345.25,5924.6328125],[1234.1328125,2345.2578125,5924.6484375],[1234.125,2345.2578125,5924.640625]];
  const rounded=v.map(p=>p.map(sixDigitCoordinate) as V);
  expect(exactPredicateContext().orient3(...rounded as [V,V,V,V])).not.toBe(0);
  expect(paired(v).vertices).toEqual(v);
 });
 it.each([Number.MIN_VALUE,Number.EPSILON])('rejects a rounded-planar quad with exact nonplanarity %s',ulp=>{
  const v=quad.map(p=>[...p] as V);v[2][2]=ulp;expect(()=>paired(v)).toThrow();
 });
 it('rejects an exact one-ULP displacement at a nonzero coordinate',()=>{
  const v=quad.map(p=>[p[0],p[1],1] as V);v[2][2]=1+Number.EPSILON;expect(()=>paired(v)).toThrow();
 });
 it('keeps adjacent red/blue region ownership and refuses boundary-straddling witness triangles',()=>{
  const v:V[]=[[0,0,0],[2,0,0],[4,0,0],[4,2,0],[2,2,0],[0,2,0]],rings=[[0,1,4,5],[1,2,3,4]],src=off(v,rings,[' 255 0 0',' 0 0 255']),ts:T[]=[[1,4,5],[1,5,0],[2,3,4],[2,4,1]];
  const m=correspondingPhysicalOff(src,stl(v,ts));expect(m.faces).toEqual(parsePhysicalOff(src).faces);
  expect(()=>correspondingPhysicalOff(src,stl(v,[[0,2,3],[0,3,5],[0,1,4],[1,2,4]]))).toThrow();
 });
 it.each(['same RGB','different RGB'])('rejects overlapping parent interiors even with %s and distinct boundaries',mode=>{
  const v:V[]=[...quad,[2,-1,0],[6,-1,0],[6,3,0],[2,3,0]],rings=[ring,[4,5,6,7]],colors=[' 255 0 0',mode==='same RGB'?' 255 0 0':' 0 0 255'];
  expect(()=>correspondingPhysicalOff(off(v,rings,colors),stl(v,[...other,[5,6,7],[5,7,4]]))).toThrow();
 });
 it('rejects wholly duplicated parent regions irrespective of RGB',()=>{
  for(const c of [' 255 0 0',' 0 0 255'])expect(()=>correspondingPhysicalOff(off(quad,[ring,ring],[' 255 0 0',c]),stl(quad,[...fan,...fan]))).toThrow();
 });
 it.each([
  ['missing triangle',[other[0]]],['duplicate plus omission',[other[0],other[0]]],['reversed triangle',[other[0],[1,0,3]]],
  ['opposite sheets',[...other,[3,2,1],[0,3,1]]],['same area and bounds wrong topology',[[0,1,2],[1,2,3]]],
 ] as [string,T[]][])('rejects %s',(_,ts)=>expect(()=>paired(quad,[ring],ts)).toThrow());
 it('rejects self-crossing, backtracking and repeated-ID rings',()=>{
  for(const ids of [[0,2,1,3],[0,1,2,1,3],[0,1,0,3]])expect(()=>paired(quad,[ids])).toThrow();
  const v:V[]=[[0,0,0],[4,0,0],[2,0,0],[4,4,0],[0,4,0]];expect(()=>paired(v,[[0,1,2,3,4]],[[0,1,3],[0,3,4],[1,2,3]])).toThrow();
 });
 it('rejects repeated positions under distinct IDs, zero-length edges and unindexed contact',()=>{
  const v:V[]=[...quad,[0,0,0]];expect(()=>paired(v,[[0,4,1,2,3]],[[0,1,2],[0,2,3],[0,4,1]])).toThrow();
 });
 it('rejects T junctions, internal loops, overlap with compensating holes and degenerate proposals directly',()=>{
  const v:V[]=[...quad,[2,0,0],[2,2,0],[1,1,0],[3,1,0],[2,3,0]];
  const bad:T[][]=[[[0,1,2],[0,2,4]],[[0,1,2],[1,2,3]],[[0,1,2],[0,1,2]],[[0,1,2],[0,2,3],[6,7,8]],[[0,1,4],[0,2,3]]];
  for(const ts of bad)expect(()=>proof(v,[ring],ts,fan)).toThrow();
  expect(()=>proof(v,[ring],fan,[[0,1,5],[1,2,5],[2,3,5],[3,0,5]] as T[])).toThrow();
 });
 it('rejects malformed counts, suffixes, underflow, oversized rings, unused and unknown vertices',()=>{
  const src=off(quad,[ring]),s=stl(quad,other);
  for(const bad of [src.replace('4 1 0','4 2 0'),src.replace('4 0 1 2 3','4 0 1 2'),src+' 0',src.replace('10 20 30 40','NaN 20 30 40'),src.replace('10 20 30 40','10 20 30 Infinity'),src.replace('0 0 0','1e-999 0 0'),src.replace('4 0 1 2 3','4097 0 1 2 3'),src.replace('4 0 1 2 3','4 0 1 2 3 2 0 1')])expect(()=>correspondingPhysicalOff(bad,s)).toThrow();
  expect(()=>paired([...quad,[10,10,10]])).toThrow();
  expect(()=>correspondingPhysicalOff(src,s.replace('vertex 4 0 0','vertex 5 0 0'))).toThrow();
  expect(()=>correspondingPhysicalOff(src,s.replace('vertex 4 0 0','vertex 4.000001 0 0'))).toThrow();
 });
 it('rejects rounded key collisions and inconsistent precise occurrences for polygons',()=>{
  const v:V[]=[[1.0000001,0,0],[1.0000002,0,0],[4,4,0],[0,4,0]];expect(()=>paired(v)).toThrow();
  expect(()=>correspondingPhysicalOff(off(quad,[ring]),stl(quad,other).replace('vertex 4 0 0','vertex 4.0000001 0 0'))).toThrow();
 });
 it('has one shared ownership/contact work budget and a shared exact fallback budget',()=>{
  expect(()=>proof(quad,[ring],fan,other,0)).toThrow(/budget/);
  expect(()=>proof(quad,[ring],fan,other,100)).toThrow(/budget/);
  // Collinear non-identical points force the exact determinant fallback.
  const v:V[]=[[0,0,0],[2,2,0],[4,4,0],[0,8,0],[-4,4,0]];
  expect(()=>proof(v,[[0,1,2,3,4]],[[0,1,4],[1,2,3],[1,3,4]],[[0,1,4],[1,2,3],[1,3,4]],4000000,0)).toThrow(/budget/);
 });
 it('refuses a triangle bridging a through-hole bounded by separate planar parent regions',()=>{
  const v:V[]=[[0,0,0],[6,0,0],[6,6,0],[0,6,0],[2,2,0],[4,2,0],[4,4,0],[2,4,0]],rings=[[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];
  const ts:T[]=rings.flatMap(r=>[[r[0],r[1],r[2]],[r[0],r[2],r[3]]] as T[]);
  expect(paired(v,rings,ts).faces).toHaveLength(8);
  expect(()=>paired(v,rings,[[0,1,2],...ts.slice(1)])).toThrow();
  expect(()=>paired(v,rings,[...ts,[4,5,6],[4,6,7]])).toThrow();
 });
 it('bounds actual oversized arity and aggregate triangle count independently of STL count',()=>{
  const v:V[]=Array.from({length:4097},(_,i)=>[i,i*i,0]);
  expect(()=>paired(v,[v.map((_,i)=>i)],[[0,1,2]])).toThrow();
  const src=off(quad,Array.from({length:50001},()=>ring));
  expect(()=>correspondingPhysicalOff(src,stl(quad,other))).toThrow();
 });

});
