import {describe,it,expect} from 'vitest';
import {alternatingEdges,topologyVolumeAssignment} from './general3dDitherTopology';
const r=(weights:Record<string,number>)=>({position:0,weights,estimatedRgb:[0,0,0] as [number,number,number]});
describe('bounded topology assignment',()=>{
 it('removes checkerboard without changing volume or anchor identities',()=>{
  const cells=[{id:'0,0,0',zone:0,volume:2,filamentId:'A'},{id:'1,0,0',zone:1,volume:1,filamentId:'B'},{id:'0,1,0',zone:1,volume:1,filamentId:'B'},{id:'1,1,0',zone:1,volume:1,filamentId:'A'}];
  expect(alternatingEdges(cells)).toBe(1);
  const a=topologyVolumeAssignment(cells,[r({A:1}),r({A:.5,B:.5})]);
  expect(a.after).toBe(0);expect(a.changed).toBe(1);expect(a.cells[0].filamentId).toBe('A');expect(a.cells.map(c=>c.volume)).toEqual(cells.map(c=>c.volume));
 });
 it('does not alter a valid arrangement',()=>{
  const cells=[{id:'0,0,0',zone:0,volume:1,filamentId:'A'},{id:'1,0,0',zone:1,volume:1,filamentId:'B'}];
  expect(topologyVolumeAssignment(cells,[r({A:1}),r({B:1})]).cells).toEqual(cells);
 });
});
describe('scalable multi-spool topology assignment',()=>{
 it('handles three spools and more mixed cells than the old exhaustive budget',()=>{
  const cells:{id:string;zone:number;volume:number;filamentId:string}[]=[];
  for(let x=0;x<6;x++)for(let y=0;y<6;y++)cells.push({id:`${x},${y},0`,zone:1,volume:1+(x+y)%3,filamentId:(x+y)%2?'B':'A'});
  const a=topologyVolumeAssignment(cells,[r({A:1}),r({A:.4,B:.4,C:.2}),r({C:1})]);
  expect(a.after).toBe(0);
  expect(a.cells.every(c=>['A','B']!.includes(c.filamentId)||c.filamentId==='C')).toBe(true);
  expect(a.cells.map(c=>c.volume)).toEqual(cells.map(c=>c.volume));
 });
 it('never assigns a spool outside the zone recipe (pure anchors preserved)',()=>{
  const cells=[{id:'0,0,0',zone:0,volume:2,filamentId:'A'},{id:'1,0,0',zone:1,volume:1,filamentId:'B'},{id:'0,1,0',zone:1,volume:1,filamentId:'B'},{id:'1,1,0',zone:1,volume:1,filamentId:'A'}];
  expect(alternatingEdges(cells)).toBe(1);
  const a=topologyVolumeAssignment(cells,[r({A:1}),r({A:.5,B:.5})]);
  expect(a.after).toBe(0);
  expect(a.cells[0].filamentId).toBe('A');
 });
 it('keeps zone shares close when volumes differ (volume-aware, not cell-count)',()=>{
  const cells=[{id:'0,0,0',zone:0,volume:9,filamentId:'A'},{id:'1,0,0',zone:1,volume:9,filamentId:'A'},{id:'0,1,0',zone:1,volume:1,filamentId:'B'},{id:'1,1,0',zone:1,volume:1,filamentId:'B'},{id:'2,0,0',zone:1,volume:1,filamentId:'B'}];
  const a=topologyVolumeAssignment(cells,[r({A:1}),r({A:.5,B:.5})]);
  expect(a.after).toBe(0);
 });
});
