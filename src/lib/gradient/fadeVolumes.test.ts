import {describe,it,expect} from 'vitest';
import {ExtrudeGeometry,Shape,Mesh} from 'three';
import {unzipSync,strFromU8} from 'fflate';
import {planFadeVolumes,buildFadeVolumeAssignment,proveVolumeBoundary} from './fadeVolumes';
import {parseFadeStl} from './fadeVolumeRenderer';
import {assignPhysicalLines} from './physicalLines';
import {assignHierarchicalRings} from './hierarchicalPaint/rings';
import {exportPhysicalVolumeThreeMf} from '../../utils/orcaThreeMfExport';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import type {PhysicalRingsOptions} from './physicalRings';
import type {ParsedOff} from '../../utils/offParser';
const box=(x0:number,x1:number,y0=-10,y1=10):ParsedOff=>{
 const s=new Shape();s.moveTo(x0,y0);s.lineTo(x1,y0);s.lineTo(x1,y1);s.lineTo(x0,y1);s.closePath();
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position'),vertices:ParsedOff['vertices']=[],faces:ParsedOff['faces']=[];
 for(let i=0;i<p.count;i++)vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return {vertices,faces};
};
const join=(ms:ParsedOff[]):ParsedOff=>{
 const r:ParsedOff={vertices:[],faces:[]};
 for(const m of ms){const offset=r.vertices.length;r.vertices.push(...m.vertices);r.faces.push(...m.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+offset) as [number,number,number]})));}return r;
};
const options:PhysicalRingsOptions={kind:'linear',pattern:'lines',mode:'smooth',axis:[1,0,0],centerOffset:[0,0,0],filaments:[{id:'a',color:'#1C71D8'},{id:'b',color:'#F0FFF7'}],stops:[{filamentId:'a',position:0},{filamentId:'b',position:1}],reverse:false,profile:{nozzle:.4,lineWidth:.5,layerHeight:.2},steps:2,fadeSettings:{thickness:2,fade:500}};
describe('through-volume Fade',()=>{
 it('preserves the approved band plan for Lines and Rings with Reverse and range',()=>{
  const m=box(-20,20);
  for(const reverse of [false,true]){
   const o={...options,reverse,ringRange:{start:.1,end:.8}};
   expect(planFadeVolumes(m,o).bands).toEqual(assignPhysicalLines(m,o).bands);
   const r:PhysicalRingsOptions={...o,kind:'radial',pattern:'rings',axis:[0,0,1],preciseRings:true,ringSpacing:'progressive'};
   expect(planFadeVolumes(m,r).bands).toEqual(assignHierarchicalRings(m,r).bands);
  }
 });
 it('constructs closed components, exactly two selected slots, and identical preview and archive geometry',async()=>{
  const m=box(-20,20),before=JSON.stringify(m),p=planFadeVolumes(m,options);
  const r=await buildFadeVolumeAssignment(p,async(_,id)=>join(p.localBands.filter(b=>b.filamentId===id).map(b=>box(b.lo,b.hi))));
  expect(JSON.stringify(m)).toBe(before);expect(r.materialVolumes).toHaveLength(2);expect(r.volumeProof.relativeVolumeError).toBeLessThan(2e-5);
  const z=unzipSync(new Uint8Array(await exportPhysicalVolumeThreeMf(r,'test').arrayBuffer())),xml=strFromU8(z['3D/3dmodel.model']),cfg=strFromU8(z['Metadata/model_settings.config']);
  expect(xml).not.toContain('paint_color');expect(xml.match(/<component /g)).toHaveLength(2);expect(xml.match(/<item /g)).toHaveLength(1);expect(cfg.match(/subtype="normal_part"/g)).toHaveLength(2);
  expect(JSON.parse(strFromU8(z['Metadata/project_settings.config'])).filament_colour).toEqual(options.filaments.map(f=>f.color));
  const group=buildPhysicalPreview(r);
  for(const c of group.children){const actual:number[]=[];c.traverse(o=>{if(o instanceof Mesh){const a=o.geometry.getAttribute('position');for(let i=0;i<a.count;i++)actual.push(a.getX(i),a.getY(i),a.getZ(i));}});
   expect(actual).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===c.userData.filamentId).flatMap(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));
  }disposeColoredGroup(group);
 });
 it('fails closed on incorrect material geometry and incomplete boundary',async()=>{
  const p=planFadeVolumes(box(-20,20),options);
  await expect(buildFadeVolumeAssignment(p,async()=>box(-20,20))).rejects.toThrow(/incompatible material band/);
  expect(()=>proveVolumeBoundary([[[0,0],[1,0]]],[],.0001,1)).toThrow(/boundaries/);
 });
 it('rejects malformed or partial generated STL',()=>expect(()=>parseFadeStl('solid test\nendsolid test')).toThrow(/invalid/));
});
