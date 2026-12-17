import {describe,it,expect} from 'vitest';
import {planGeneral3dVolumes,buildGeneral3dPrototype} from './general3dVolumes';
import type {PhysicalRingsOptions} from './physicalRings';
import type {ParsedOff} from './offParser';
type V=[number,number,number];
const cube=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number):ParsedOff=>({
 vertices:[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],
 faces:[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[2,3,7],[2,7,6],[0,4,7],[0,7,3],[1,2,6],[1,6,5]].map(v=>({vertices:v as V,color:null})),
});
const combine=(a:ParsedOff,b:ParsedOff):ParsedOff=>({vertices:[...a.vertices,...b.vertices],faces:[...a.faces,...b.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+a.vertices.length) as V}))]});
const options:PhysicalRingsOptions={kind:'linear',pattern:'lines',mode:'smooth',axis:[1,0,0],centerOffset:[0,0,0],filaments:[{id:'red',color:'#FF0000'},{id:'blue',color:'#0000FF'}],stops:[{position:0,filamentId:'red'},{position:1,filamentId:'blue'}],steps:2,reverse:false,profile:{nozzle:.4,lineWidth:.5,layerHeight:.2},fadeSettings:{thickness:1,fade:100}};
const renderVolumes=(boxes:Record<string,ParsedOff>)=>(async(_script:string,id:string)=>{
 const box=boxes[id];if(!box)throw Error('Unexpected render '+id);return box;
});
describe('general 3D volume check with separate printed bodies',()=>{
 it('uses union volume and shell sum as bounds when separate bodies overlap',async()=>{
  // Two separate cubes overlap by 5x5x5: union 1875, shell sum 2000.
  const plan=planGeneral3dVolumes(combine(cube(0,10,0,10,0,10),cube(5,15,5,15,5,15)),options);
  expect(plan.sourceUnionScript).toContain('module body0()');
  expect(plan.sourceUnionScript).toContain('module body1()');
  expect(plan.sourceUnionScript).toContain('union(){body0();body1();}');
  expect(plan.scripts.map(s=>s.filamentId)).toEqual(['red','blue']);
  const union=cube(-7.5,7.5,-6.25,6.25,-5,5);   // 1875
  const half=cube(-5,5,-4.75,4.75,-5,5);        // 950 each
  const result=await buildGeneral3dPrototype(plan,renderVolumes({'source-union':union,red:half,blue:half}));
  expect(result.volumeProof.sourceVolume).toBeCloseTo(2000,6);
  expect(result.volumeProof.totalVolume).toBeCloseTo(1900,6);
  expect(result.volumeProof.sourceVolumeRange?.lo).toBeCloseTo(1875,6);
  expect(result.volumeProof.sourceVolumeRange?.hi).toBeCloseTo(2000,6);
  expect(result.volumeProof.relativeVolumeError).toBe(0);
 });
 it('rejects overlap output below the union volume or above the shell sum',async()=>{
  const plan=planGeneral3dVolumes(combine(cube(0,10,0,10,0,10),cube(5,15,5,15,5,15)),options);
  const union=cube(-7.5,7.5,-6.25,6.25,-5,5);   // 1875
  const low=cube(-5,5,-4.625,4.625,-5,5);       // 925 each -> 1850
  const high=cube(-5,5,-5.125,5.125,-5,5);      // 1025 each -> 2050
  await expect(buildGeneral3dPrototype(plan,renderVolumes({'source-union':union,red:low,blue:low}))).rejects.toThrow(/volume conservation/);
  await expect(buildGeneral3dPrototype(plan,renderVolumes({'source-union':union,red:high,blue:high}))).rejects.toThrow(/volume conservation/);
 });
 it('keeps strict conservation for bodies without overlapping bounds',async()=>{
  const plan=planGeneral3dVolumes(combine(cube(0,10,0,10,0,10),cube(20,30,0,10,0,10)),options);
  expect(plan.sourceUnionScript).toBeUndefined();
  const full=cube(-5,5,-5,5,-5,5);              // 1000 each -> 2000
  const short=cube(-5,5,-4.75,4.75,-5,5);       // 950 each -> 1900
  const ok=await buildGeneral3dPrototype(plan,renderVolumes({red:full,blue:full}));
  expect(ok.volumeProof.totalVolume).toBeCloseTo(2000,6);
  await expect(buildGeneral3dPrototype(plan,renderVolumes({red:short,blue:short}))).rejects.toThrow(/volume conservation/);
 });
});
