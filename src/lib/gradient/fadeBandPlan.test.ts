import {describe,it,expect} from 'vitest';
import {fadeBandPlan,validFadeSettings} from './fadeBandPlan';
import {assignHierarchicalRings} from './hierarchicalPaint/rings';
import {assignPhysicalLines} from './physicalLines';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
import type {PhysicalRingsOptions} from './physicalRings';
import type {ParsedOff} from './offParser';
import {ExtrudeGeometry,Shape,Mesh} from 'three';
import {unzipSync} from 'fflate';
const stops=[{position:0,filamentId:'a'},{position:1,filamentId:'b'}];
const plan=(thickness:number,fade:number,width=.42)=>fadeBandPlan(0,45,stops,width,{thickness,fade});
describe('physical-mm Fade planner',()=>{
 it('uses the approved exact widths and arithmetic gap sequence',()=>{
  const r=plan(1,500);
  expect(r.lineThickness).toBe(.42);
  r.cycles.slice(0,5).forEach((c,i)=>{expect(c.end-c.start).toBeCloseTo(.42,10);expect(c.gap).toBeCloseTo(.42*(1+i),10);});
  const thick=plan(2,500);expect(thick.lineThickness).toBe(.84);
  thick.cycles.slice(0,5).forEach((c,i)=>expect(c.gap).toBeCloseTo(.84*(1+i),10));
 });
 it('derives count from real size, thickness, nozzle width and Fade; no 30-step cap',()=>{
  expect(plan(1,0).cycles.length).toBe(53);
  expect(plan(1,0).cycles.length).toBeGreaterThan(plan(1,100).cycles.length);
  expect(plan(1,100).cycles.length).toBeGreaterThan(plan(1,500).cycles.length);
  expect(plan(1,500).cycles.length).toBeGreaterThan(plan(2,500).cycles.length);
  expect(plan(1,0,.21).cycles.length).toBeGreaterThan(plan(1,0,.42).cycles.length);
  expect(plan(1,0,.84).cycles.length).toBeLessThan(plan(1,0,.42).cycles.length);
 });
 it('covers signed linear extents and partial multi-color ranges without gaps or thin tails',()=>{
  const r=fadeBandPlan(-30,60,[stops[0],{position:.5,filamentId:'c'},stops[1]],.42,{thickness:1,fade:100},{start:.2,end:.8});
  expect(r.bands[0].lo).toBe(-30);expect(r.bands.at(-1)!.hi).toBe(60);
  expect(r.bands[0].filamentId).toBe('a');expect(r.bands.at(-1)!.filamentId).toBe('b');
  r.bands.forEach((v,i)=>{expect(v.hi-v.lo).toBeGreaterThanOrEqual(.42-1e-9);if(i)expect(v.lo).toBe(r.bands[i-1].hi);});
  expect(new Set(r.bands.map(b=>b.filamentId)).size).toBe(3);
 });
 it('fails closed on impossible range, invalid settings and extreme density',()=>{
  expect(validFadeSettings({thickness:1,fade:501})).toBe(false);
  expect(validFadeSettings({thickness:0,fade:0})).toBe(false);
  expect(()=>fadeBandPlan(0,.5,stops,.42,{thickness:1,fade:0})).toThrow(/too short/);
  expect(()=>fadeBandPlan(0,10000,stops,.21,{thickness:1,fade:0})).toThrow(/1024/);
 });
});
const fixture=():ParsedOff=>{
 const s=new Shape();s.moveTo(-20,-20);s.lineTo(20,-20);s.lineTo(20,20);s.lineTo(-20,20);s.closePath();
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position'),vertices:ParsedOff['vertices']=[],faces:ParsedOff['faces']=[];
 for(let i=0;i<p.count;i++)vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return {vertices,faces};
};
const opts:PhysicalRingsOptions={kind:'radial',pattern:'rings',mode:'smooth',axis:[0,0,1],centerOffset:[0,0,0],filaments:[{id:'a',color:'#1c71d8'},{id:'b',color:'#f0fff7'}],stops,steps:2,reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2},preciseRings:true,ringSpacing:'progressive',ringRange:{start:0,end:1},fadeSettings:{thickness:1,fade:500}};
it('shares Fade Rings paint with physical preview and exported archive, preserving original triangles',async()=>{
 const input=fixture(),before=JSON.stringify(input),r=assignHierarchicalRings(input,opts);
 expect(JSON.stringify(input)).toBe(before);expect(r.mesh.faces.length).toBe(input.faces.length);expect(r.fadeLineCount).toBeGreaterThan(1);expect(r.minimumNominalWidth).toBe(.42);expect(r.stats.maxRadialExcursion).toBeLessThanOrEqual(.05+1e-8);
 expect(r.filaments).toHaveLength(2);expect(r.recipes).toHaveLength(2);
 const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'fade rings',r);
 const files=unzipSync(new Uint8Array(await blob.arrayBuffer())),xml=new TextDecoder().decode(files['3D/3dmodel.model']);
 expect((xml.match(/<triangle /g)??[]).length).toBe(input.faces.length);expect(xml).toContain('paint_color');
 const preview=buildPhysicalPreview(r);expect(preview.children.map(c=>c.userData.filamentId)).toEqual(['a','b']);disposeColoredGroup(preview);
},30000);
it('uses exact Fade Lines clipping, independent of legacy recipe steps, and two physical slot identities',async()=>{
 const input=fixture(),before=JSON.stringify(input),o:PhysicalRingsOptions={...opts,kind:'linear',pattern:'lines',axis:[1,0,0],preciseRings:undefined,ringSpacing:undefined};
 const r=assignPhysicalLines(input,o);expect(JSON.stringify(input)).toBe(before);expect(r.fadeLineCount).toBeGreaterThan(1);expect(r.minimumNominalWidth).toBe(.42);expect(r.filaments).toHaveLength(2);
 expect(assignPhysicalLines(input,{...o,steps:29})).toEqual(r);
 const preview=buildPhysicalPreview(r);const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'fade lines',r),files=unzipSync(new Uint8Array(await blob.arrayBuffer())),xml=new TextDecoder().decode(files['3D/3dmodel.model']);
 const faces=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];
 expect(faces.length).toBe(r.mesh.faces.length);
 faces.forEach((f,i)=>{expect(f.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(f[4])).toBe(o.filaments.findIndex(s=>s.id===r.faceFilamentIds[i]));});
 for(const c of preview.children){const actual:number[][]=[];c.traverse(obj=>{if(obj instanceof Mesh){const p=obj.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3)actual.push([p.getX(i),p.getY(i),p.getZ(i),p.getX(i+1),p.getY(i+1),p.getZ(i+1),p.getX(i+2),p.getY(i+2),p.getZ(i+2)]);}});expect(actual).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===c.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}
 disposeColoredGroup(preview);
},30000);
