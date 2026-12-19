import {describe,it,expect} from 'vitest';
import type {ParsedOff} from '../../utils/offParser';
import {progressiveRingIdealField} from './progressiveRingIdeal';
import type {SmoothField} from './smoothField';
const fixture=():ParsedOff=>({vertices:[[-20,-20,0],[20,-20,0],[20,20,0],[-20,20,0],[-20,-20,2],[20,-20,2],[20,20,2],[-20,20,2]],faces:[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]].map(v=>({vertices:v as [number,number,number],color:null}))});
const stops:SmoothField['stops']=[{position:0,color:[0,0,1,1]},{position:.3,color:[0,1,0,1]},{position:1,color:[1,1,1,1]}];
describe('Progressive Rings ideal reference',()=>{
 it('uses the flat XY surface extent and keeps intermediate stops relative to the selected interval',()=>{
  const input=fixture(),before=JSON.stringify(input),full=progressiveRingIdealField(input,[0,0,0],stops,false,{start:0,end:1});
  expect(full.field.lo).toBeCloseTo(0);expect(full.field.span).toBeCloseTo(Math.hypot(20,20));expect(full.field.radialMetric).toBe('cylindrical');expect(full.field.axis).toEqual([0,0,1]);
  const partial=progressiveRingIdealField(input,[0,0,0],stops,true,{start:.2,end:.8});
  expect(partial.field.lo).toBeCloseTo(full.field.span*.2);expect(partial.field.span).toBeCloseTo(full.field.span*.6);expect(partial.field.reverse).toBe(true);expect(partial.field.stops).toEqual(stops);expect(JSON.stringify(input)).toBe(before);
  const normalized=(r:number)=>1-Math.max(0,Math.min(1,(r-partial.field.lo)/partial.field.span));
  expect(normalized(0)).toBe(1);expect(normalized(full.field.span)).toBe(0);
 });
 it('rejects reversed range and unsupported Z center',()=>{
  expect(()=>progressiveRingIdealField(fixture(),[0,0,0],stops,false,{start:.8,end:.2})).toThrow();
  expect(()=>progressiveRingIdealField(fixture(),[0,0,1],stops,false,{start:0,end:1})).toThrow();
 });
});
