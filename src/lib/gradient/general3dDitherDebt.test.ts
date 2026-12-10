import {describe,it,expect} from 'vitest';
import {assignVolumeCells} from './general3dDitherDebt';
const recipe=(weights:Record<string,number>)=>({position:0,weights,estimatedRgb:[0,0,0] as [number,number,number]});
describe('occupied 3D dither volume debt',()=>{
 it('weights unequal occupied volumes rather than cell count',()=>{
  const cells=[{id:'large',zone:0,volume:9},...Array.from({length:9},(_,i)=>({id:String(i),zone:0,volume:1}))];
  const r=assignVolumeCells(cells,[recipe({A:.5,B:.5})]);
  expect(r.zones[0].volume).toBe(18);
  expect(r.zones[0].shares).toEqual({A:.5,B:.5});
  expect(r.cells.filter(c=>c.filamentId==='A')).toHaveLength(1);
 });
 it('keeps endpoint spools pure and independent',()=>{
  const r=assignVolumeCells([{id:'a',zone:0,volume:2},{id:'b',zone:1,volume:3}],[recipe({Z:1}),recipe({A:1})]);
  expect(r.cells.map(c=>c.filamentId)).toEqual(['Z','A']);
 });
 it('is deterministic on ties and excludes zero weights',()=>{
  const c=[{id:'a',zone:0,volume:1}];
  expect(assignVolumeCells(c,[recipe({Z:.5,B:.5,A:0})]).cells[0].filamentId).toBe('B');
 });
 it('rejects duplicate cells, nonfinite volume, invalid zone and invalid recipe',()=>{
  const c={id:'a',zone:0,volume:1},r=[recipe({A:1})];
  expect(()=>assignVolumeCells([c,c],r)).toThrow();
  expect(()=>assignVolumeCells([{...c,volume:NaN}],r)).toThrow();
  expect(()=>assignVolumeCells([{...c,zone:1}],r)).toThrow();
  expect(()=>assignVolumeCells([c],[recipe({A:.7})])).toThrow();
 });
});
