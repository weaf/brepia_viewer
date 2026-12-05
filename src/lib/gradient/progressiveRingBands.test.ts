import {describe,it,expect} from 'vitest';
import {filamentRecipes,type FilamentStop} from './filamentRecipes';
import {progressiveRingBands,validRingRange} from './progressiveRingBands';
const filaments=[{id:'a',color:'#004df2'},{id:'b',color:'#ffffff'},{id:'c',color:'#ff3050'}];
const pair:FilamentStop[]=[{position:0,filamentId:'a'},{position:1,filamentId:'b'}];
const minimum=.84;
const plan=(lo=0,hi=45,stops=pair,count=15,range={start:0,end:1})=>progressiveRingBands(lo,hi,stops,filamentRecipes(filaments,stops,count),minimum,range);
function assertPartition(result:ReturnType<typeof plan>,lo:number,hi:number){
 expect(result.bands[0].lo).toBe(lo);expect(result.bands.at(-1)!.hi).toBe(hi);
 for(const [i,b] of result.bands.entries()){
  expect(b.hi-b.lo).toBeGreaterThanOrEqual(minimum-1e-9);
  if(i)expect(b.lo).toBe(result.bands[i-1].hi);
 }
}
function assertProgression(cycles:ReturnType<typeof plan>['cycles']){
 expect(cycles.length).toBeGreaterThan(1);
 for(let i=1;i<cycles.length;i++){
  expect(cycles[i].firstWidth).toBeLessThan(cycles[i-1].firstWidth);
  expect(cycles[i].gapWidth).toBeGreaterThan(cycles[i-1].gapWidth);
  expect(cycles[i].pitch).toBeGreaterThan(cycles[i-1].pitch);
  expect(cycles[i].start).toBe(cycles[i-1].end);
 }
}
describe('Progressive physical ring geometry',()=>{
 it('uses decreasing ring widths and increasing gaps and pitch over the full radial extent',()=>{
  const result=plan();
  assertPartition(result,0,45);assertProgression(result.cycles);
  expect(result.cycles).toHaveLength(14);expect(result.warnings).toEqual([]);
  expect(plan()).toEqual(result);
 });
 it('compresses the transition into the requested range and retains pure endpoint colors',()=>{
  const result=plan(5,55,pair,12,{start:.2,end:.8});
  assertPartition(result,5,55);assertProgression(result.cycles);
  expect(result.cycles[0].start).toBe(15);expect(result.cycles.at(-1)!.end).toBe(45);
  expect(result.bands[0].filamentId).toBe('a');expect(result.bands[0].hi).toBeGreaterThan(15);
  expect(result.bands.at(-1)!.filamentId).toBe('b');expect(result.bands.at(-1)!.lo).toBeLessThan(45);
 });
 it('retains three real colors and progressive spacing in each adjacent stop interval',()=>{
  const stops=[{position:0,filamentId:'a'},{position:.4,filamentId:'b'},{position:1,filamentId:'c'}];
  const result=plan(0,60,stops,15,{start:.05,end:.95});
  assertPartition(result,0,60);
  expect(new Set(result.bands.map(b=>b.filamentId))).toEqual(new Set(['a','b','c']));
  for(const i of [0,1])assertProgression(result.cycles.filter(c=>c.transition===i));
  expect(result.cycles.filter(c=>c.transition===0).at(-1)!.end).toBe(result.cycles.find(c=>c.transition===1)!.start);
 });
 it('preserves reverse color order and adapts density to a bounded nominal width',()=>{
  const reversed=pair.map((s,i)=>({...s,filamentId:pair[1-i].filamentId}));
  const result=plan(0,8,reversed,30);
  assertPartition(result,0,8);assertProgression(result.cycles);
  expect(result.cycles.length).toBeLessThan(29);expect(result.warnings).toHaveLength(1);
  expect(result.bands[0].filamentId).toBe('b');expect(result.bands.at(-1)!.filamentId).toBe('a');
 });
 it('rejects invalid extent and insufficient space rather than creating undersized rings',()=>{
  expect(()=>plan(0,45,pair,15,{start:.5,end:.51})).toThrow(/too short/);
  expect(()=>plan(0,45,pair,15,{start:.9,end:.1})).toThrow(/invalid radial/);
  expect(()=>plan(0,NaN)).toThrow(/invalid radial/);
  for(const x of [undefined,null,{}, {start:0,end:0},{start:-.1,end:1},{start:0,end:1.1},{start:NaN,end:1}])expect(validRingRange(x)).toBe(false);
  expect(validRingRange({start:0,end:1})).toBe(true);
 });
 it('merges adjacent equal-color intervals without adding extra colors or slivers',()=>{
  const stops=[{position:0,filamentId:'a'},{position:.01,filamentId:'a'},{position:1,filamentId:'b'}];
  const result=plan(0,45,stops,15);
  assertPartition(result,0,45);expect(result.bands[0].filamentId).toBe('a');
  expect(result.bands.every((b,i)=>i===0||b.filamentId!==result.bands[i-1].filamentId)).toBe(true);
 });
});
