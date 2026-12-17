import {describe,it,expect} from 'vitest';
import {triangleContactClassifier} from './triangleContact';
import {exactPredicateContext,type Point3} from './exactPredicates';
import fixture from './contactPrecision.fixture.json';
const classifier=(vertices:Point3[],a:number[],b:number[])=>triangleContactClassifier({vertices,faces:[a,b].map(vertices=>({vertices:vertices as Point3,color:null}))});
const classify=(vertices:Point3[],a:number[],b:number[])=>classifier(vertices,a,b).badContact(0,1);
const pierce=(vertices:Point3[],a:number[],b:number[])=>classifier(vertices,a,b).penetrates(0,1);
describe('exact binary64 triangle contacts',()=>{
 it('retains the actual rounded contact, resolves exact retained high precision pairs',()=>{
  for(const f of fixture.cases){
   const faces=f.faces as {vertices:Point3;color:null}[];
   expect(triangleContactClassifier({vertices:f.precise as Point3[],faces}).badContact(0,1),f.pair.join('/')).toBe(false);
   if(f.pair[0]===17568)expect(triangleContactClassifier({vertices:f.rounded as Point3[],faces}).badContact(0,1)).toBe(true);
  }
 });
 it('permits only the actual shared indexed vertex/edge, including noncoplanar adjacency',()=>{
  const v:Point3[]=[[0,0,0],[2,0,0],[0,2,0],[-1,0,0],[0,-1,0],[1,-1,0],[0,0,1],[1,.5,0],[3,0,0]];
  expect(classify(v,[0,1,2],[0,3,4])).toBe(false);
  expect(classify(v,[0,1,2],[1,0,5])).toBe(false);
  expect(classify(v,[0,1,2],[1,0,6])).toBe(false);
  expect(classify(v,[0,1,2],[0,1,7])).toBe(true); // coplanar overlap beyond shared edge
  expect(classify(v,[0,1,2],[0,8,7])).toBe(true); // collinear edge overlap, shared vertex only
  expect(classify([...v,[0,0,0]],[0,1,2],[9,3,4])).toBe(true); // unindexed endpoint
  expect(classify(v,[0,1,2],[0,2,1])).toBe(true); // duplicate oriented or reverse face
 });
 it('rejects true crossings, T junctions, contained faces and edge-only unshared contacts',()=>{
  const base:Point3[]=[[0,0,0],[4,0,0],[0,4,0]];
  for(const extra of [ [[1,1,-1],[1,1,1],[3,1,0]], [[1,1,0],[2,1,0],[1,2,0]], [[0,0,0],[-1,0,0],[0,-1,0]], [[1,0,0],[2,0,0],[2,-1,0]], [[1,0,0],[1,-1,1],[1,-1,-1]] ] as Point3[][])
   expect(classify([...base,...extra],[0,1,2],[3,4,5])).toBe(true);
  expect(classify([...base,[1,1,Number.MIN_VALUE],[2,1,Number.MIN_VALUE],[1,2,Number.MIN_VALUE]],[0,1,2],[3,4,5])).toBe(false);
 });
 it('rejects only real overlap, so touching contacts and duplicates are permitted',()=>{
  const v:Point3[]=[[0,0,0],[2,0,0],[0,2,0],[-1,0,0],[0,-1,0],[1,-1,0],[0,0,1],[1,.5,0]];
  expect(pierce(v,[0,1,2],[0,3,4])).toBe(false); // shared vertex only
  expect(pierce(v,[0,1,2],[1,0,6])).toBe(false); // shared edge, noncoplanar
  expect(pierce(v,[0,1,2],[0,2,1])).toBe(false); // duplicate reverse face
  expect(pierce(v,[0,1,2],[0,1,7])).toBe(true); // coplanar area overlap
  const base:Point3[]=[[0,0,0],[4,0,0],[0,4,0]];
  for(const extra of [ [[1,1,-1],[1,1,1],[3,1,0]], [[1,1,0],[2,1,0],[1,2,0]] ] as Point3[][])
   expect(pierce([...base,...extra],[0,1,2],[3,4,5])).toBe(true);
  for(const extra of [ [[0,0,0],[-1,0,0],[0,-1,0]], [[1,0,0],[2,0,0],[2,-1,0]], [[1,0,0],[1,-1,1],[1,-1,-1]] ] as Point3[][])
   expect(pierce([...base,...extra],[0,1,2],[3,4,5]),JSON.stringify(extra)).toBe(false);
 });
 it('permits four faces sharing one edge, the multi-part contact case',()=>{
  const v:Point3[]=[[0,0,0],[0,0,1],[1,0,0],[0,1,0],[-1,0,0],[0,-1,0]];
  const f=[[0,1,2],[1,0,3],[0,1,4],[1,0,5]];
  for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)expect(pierce(v,f[i],f[j]),i+'/'+j).toBe(false);
 });
 it('uses exact dyadics across ties, cancellation, subnormal and huge magnitudes; fails closed on budget',()=>{
  const p=exactPredicateContext();
  expect(p.orient2([0,0],[1,1],[2,2+Number.EPSILON*2])).toBe(1);
  expect(p.orient2([0,0],[Number.MIN_VALUE,0],[0,Number.MIN_VALUE])).toBe(1);
  expect(p.orient2([0,0],[1e300,0],[0,1e300])).toBe(1);
  expect(p.orient3([0,0,0],[Number.MIN_VALUE,0,0],[0,Number.MIN_VALUE,0],[0,0,Number.MIN_VALUE])).toBe(-1);
  expect(p.orient3([0,0,0],[1e300,0,0],[0,1e300,0],[0,0,1e300])).toBe(-1);
  expect(()=>exactPredicateContext(0).orient2([0,0],[1,1],[2,2])).toThrow(/budget/);
  expect(()=>classify([[0,0,0],[1,1,1],[2,2,2],[3,0,0],[0,3,0]],[0,1,2],[0,3,4])).toThrow(/Degenerate/);
 });
});
