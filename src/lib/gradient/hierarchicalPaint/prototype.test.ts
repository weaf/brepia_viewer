import {describe,it,expect} from 'vitest';
import {decodePaint,encodePaint,visitPaint,splitPaintTriangle,type Tri,type PaintTree} from './paintTree';
import {paintRadial,radialRange} from './radial';
const tri:Tri=[[-8,-5,2],[9,-4,2],[1,10,2]];
const a={state:1},b={state:2};
const area=(t:Tri)=>Math.abs((t[1][0]-t[0][0])*(t[2][1]-t[0][1])-(t[1][1]-t[0][1])*(t[2][0]-t[0][0]))/2;
describe('Orca facet-paint wire format prototype',()=>{
 it('round-trips the inherited state and all sixteen explicit slots',()=>{
  for(let s=0;s<=16;s++)expect(decodePaint(encodePaint({state:s}))).toEqual({state:s});
  expect(encodePaint({state:0})).toBe('0');
  expect(encodePaint({state:1})).toBe('4');
  expect(encodePaint({state:2})).toBe('8');
  expect(encodePaint({state:3})).toBe('0C');
  expect(encodePaint({state:16})).toBe('DC');
 });
 it('encodes the split tag last and preserves indexed child order',()=>{
  const examples:[PaintTree,string][]=[
   [{side:0,children:[a,b]},'481'],
   [{side:1,children:[a,b,a]},'4846'],
   [{side:0,children:[a,b,a,b]},'48483'],
   [{side:2,children:[{side:0,children:[a,b]},b]},'48189'],
  ];
  for(const [tree,code] of examples){expect(encodePaint(tree)).toBe(code);expect(decodePaint(code)).toEqual(tree);}
 });
 it('rejects invalid codes, trailing data and out-of-contract states',()=>{
  for(const code of ['','G','3','44','C','FC','F','D'])expect(()=>decodePaint(code)).toThrow();
  for(const state of [-1,1.5,17,Infinity])expect(()=>encodePaint({state})).toThrow();
 });
 it('preserves area for every valid split topology',()=>{
  for(const n of [1,2,3])for(const side of n===3?[0]:[0,1,2]){
   const pieces=splitPaintTriangle(tri,n,side);
   expect(pieces.length).toBe(n+1);expect(pieces.reduce((v,t)=>v+area(t),0)).toBeCloseTo(area(tri),10);
  }
  expect(splitPaintTriangle([[0,0,0],[4,0,0],[0,4,0]],1,0)).toEqual([[[0,0,0],[4,0,0],[2,2,0]],[[2,2,0],[0,4,0],[0,0,0]]]);
 });
});
describe('mathematical radial color boundaries prototype',()=>{
 it('uses the entire projected triangle, not only its vertices',()=>{
  expect(radialRange(tri,[0,0])[0]).toBe(0);
  expect(radialRange([[2,0,0],[2,0,2],[2,4,0]],[0,0])).toEqual([2,Math.sqrt(20)]);
 });
 it.each([0.05,0.025,0.01])('bounds leaf assignment by %s mm on a small synthetic triangle',(tol)=>{
  const bands=[{hi:2,state:1},{hi:5,state:2},{hi:7,state:1},{hi:Infinity,state:2}];
  const snapshot=JSON.stringify(tri),tree=paintRadial(tri,[0,0],bands,tol,{remaining:2_000_000});
  const code=encodePaint(tree),decoded=decodePaint(code);
  let sum=0;const states=new Set<number>();
  visitPaint(decoded,tri,(s,t)=>{
   const [lo,hi]=radialRange(t,[0,0]);
   const r=Math.hypot((t[0][0]+t[1][0]+t[2][0])/3,(t[0][1]+t[1][1]+t[2][1])/3);
   const j=bands.findIndex(b=>r<=b.hi);expect(s).toBe(bands[j].state);
   expect(Math.max(0,(j?bands[j-1].hi:0)-lo,hi-bands[j].hi)).toBeLessThanOrEqual(tol+1e-9);
   sum+=area(t);states.add(s);
  });
  expect(sum).toBeCloseTo(area(tri),8);expect(states.size).toBe(2);expect(JSON.stringify(tri)).toBe(snapshot);
 },300000);
 it('fails closed at the complexity limit',()=>{
  expect(()=>paintRadial(tri,[0,0],[{hi:3,state:1},{hi:Infinity,state:2}],.01,{remaining:1})).toThrow(/complexity budget/);
 });
});
