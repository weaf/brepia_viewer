import {describe,expect,it} from 'vitest';
import {partsFormFlatXyExtrusion} from './flatExtrusion';
import type {ParsedOff} from '../../utils/offParser';

type V=[number,number,number];
const box=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number):ParsedOff=>{
 const c:V[]=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
 const f=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[2,3,7],[2,7,6],[0,4,7],[0,7,3],[1,2,6],[1,6,5]];
 return {vertices:c,faces:f.map(t=>({vertices:t as V,color:null}))};
};
// Low but curved: height passes the span rule, walls/top are not flat.
const dome=():ParsedOff=>{
 const base=box(-12,12,-12,12,0,2);
 base.vertices.push([0,0,4]);
 const apex=base.vertices.length-1;
 base.faces=base.faces.filter((_,i)=>i!==2&&i!==3);
 for(const [a,b] of [[4,5],[5,6],[6,7],[7,4]] as const){
  base.faces.push({vertices:[a,b,apex],color:null});
 }
 return base;
};

describe('partsFormFlatXyExtrusion',()=>{
 it('accepts a flat plate and same-height flat parts',()=>{
  expect(partsFormFlatXyExtrusion([{mesh:box(-12,12,-12,12,0,2)}])).toBe(true);
  expect(partsFormFlatXyExtrusion([
   {mesh:box(-16,-4,-6,6,0,2)},
   {mesh:box(4,16,-6,6,0,2)},
  ])).toBe(true);
 });
 it('rejects tall, curved and mixed-height geometry like the worker does',()=>{
  expect(partsFormFlatXyExtrusion([{mesh:box(-8,8,-8,8,0,30)}])).toBe(false);
  expect(partsFormFlatXyExtrusion([{mesh:dome()}])).toBe(false);
  expect(partsFormFlatXyExtrusion([
   {mesh:box(-16,-4,-6,6,0,2)},
   {mesh:box(4,16,-6,6,0,5)},
  ])).toBe(false);
 });
 it('returns null while geometry is unknown instead of guessing',()=>{
  expect(partsFormFlatXyExtrusion([])).toBeNull();
  expect(partsFormFlatXyExtrusion([{}])).toBeNull();
  expect(partsFormFlatXyExtrusion([
   {mesh:box(-12,12,-12,12,0,2)},
   {},
  ])).toBeNull();
 });
});
