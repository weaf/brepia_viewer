import {describe,it,expect} from 'vitest';
import {unzipSync,strFromU8} from 'fflate';
import {Mesh} from 'three';
import {readFileSync,writeFileSync} from 'node:fs';
import {assignHierarchicalRings,type HierarchicalRingsAssignment} from './rings';
import {buildHierarchicalRingsPreview} from './preview';
import {decodePaint,visitPaint,type Tri} from './paintTree';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../../utils/orcaThreeMfExport';
import {disposeColoredGroup} from '../../../utils/coloredOffMesh';
import {correspondingPhysicalOff} from '../precisionTransport';
import type {PhysicalRingsOptions} from '../physicalRings';
import type {ParsedOff} from '../../../utils/offParser';

const options:PhysicalRingsOptions={filaments:[{id:'f1',color:'#1c71d8'},{id:'f2',color:'#f0fff7'}],stops:[{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}],steps:7,kind:'radial',pattern:'rings',mode:'smooth',centerOffset:[0,0,0],reverse:false,profile:{nozzle:0.4,lineWidth:0.42,layerHeight:0.2}};
function fixture():ParsedOff{
 const vertices:ParsedOff['vertices']=[[-20,-20,0],[20,-20,0],[20,20,0],[-20,20,0],[-20,-20,2],[20,-20,2],[20,20,2],[-20,20,2]];
 const faces:ParsedOff['faces']=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]].map(v=>({vertices:v as [number,number,number],color:null}));
 return {vertices,faces};
}
async function archiveAndPreview(result:HierarchicalRingsAssignment,base:ParsedOff){
 const {mesh,filaments,faceFilamentIds,facePaintCodes}=result;
 expect(mesh.vertices).toEqual(base.vertices);expect(mesh.faces.map(f=>f.vertices)).toEqual(base.faces.map(f=>f.vertices));
 const blob=exportPhysicalMeshAsOrcaThreeMf(mesh,'hierarchical-rings',{filaments,faceFilamentIds,facePaintCodes});
 const bytes=new Uint8Array(await blob.arrayBuffer()),zip=unzipSync(bytes);
 const xml=strFromU8(zip['3D/3dmodel.model']);
 const vertices=Array.from(xml.matchAll(/<vertex x="([0-9eE+.-]+)" y="([0-9eE+.-]+)" z="([0-9eE+.-]+)"\/>/g),m=>m.slice(1).map(Number));
 const triangles=Array.from(xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"[^>]*paint_color="([0-9A-F]+)"\/>/g));
 expect(vertices).toEqual(mesh.vertices);expect(triangles.map(m=>m.slice(1,4).map(Number))).toEqual(mesh.faces.map(f=>f.vertices));
 expect(triangles.map(m=>m[4])).toEqual(facePaintCodes);
 const settings=JSON.parse(strFromU8(zip['Metadata/project_settings.config']));
 expect(settings.filament_colour).toEqual(filaments.map(f=>f.color.toUpperCase()));
 const slots=JSON.parse(strFromU8(zip['Metadata/brepia_physical_filaments.json'])).slots;
 expect(slots.map((s:{filamentId:string})=>s.filamentId)).toEqual(filaments.map(f=>f.id));
 const group=buildHierarchicalRingsPreview(result);
 const buffers=filaments.map(f=>{const m=group.children.find(c=>c.name===f.id) as Mesh|undefined;return m?.geometry.getAttribute('position').array??new Float32Array();});
 const offsets=filaments.map(()=>0);let mismatch=0;
 for(let i=0;i<triangles.length;i++){
  const t=mesh.faces[i].vertices.map(j=>mesh.vertices[j]) as unknown as Tri;
  visitPaint(decodePaint(triangles[i][4]),t,(s,tri)=>{
   const k=s-1;for(const v of tri)for(const x of v)if(buffers[k][offsets[k]++]!==Math.fround(x))mismatch++;
  });
 }
 expect(mismatch).toBe(0);expect(offsets).toEqual(buffers.map(b=>b.length));
 expect(offsets).toEqual(result.leafCounts.map(n=>n*9));
 disposeColoredGroup(group);
 return bytes;
}
describe('Hierarchical Rings candidate',()=>{
 it('generates exact-geometry two-slot export and leaf-identical preview',async()=>{
  const base=fixture(),before=JSON.stringify(base),result=assignHierarchicalRings(base,options);
  expect(JSON.stringify(base)).toBe(before);
  expect(result.stats.maxRadialExcursion).toBeLessThanOrEqual(0.05+1e-8);
  expect(result.facePaintCodes.some(c=>c.length>1)).toBe(true);
  expect(result.leafCounts.every(n=>n>0)).toBe(true);
  expect(result.recipes).toHaveLength(7);
  expect(result.minimumNominalWidth).toBe(.84);
  await archiveAndPreview(result,base);
 },300000);
 it('uses the same high precision paint and archive for a progressive partial range',async()=>{
  const base=fixture(),before=JSON.stringify(base);
  const result=assignHierarchicalRings(base,{...options,steps:9,preciseRings:true,ringSpacing:'progressive',ringRange:{start:.1,end:.9}});
  expect(JSON.stringify(base)).toBe(before);
  expect(result.stats.maxRadialExcursion).toBeLessThanOrEqual(.05+1e-8);
  expect(result.leafCounts.every(n=>n>0)).toBe(true);
  expect(result.filaments).toHaveLength(2);expect(result.recipes).toHaveLength(9);
  expect(result.bands[0].filamentId).toBe('f1');expect(result.bands.at(-1)!.filamentId).toBe('f2');
  await archiveAndPreview(result,base);
 },300000);
 it('rejects an invalid progressive range or a range without progressive mode',()=>{
  expect(()=>assignHierarchicalRings(fixture(),{...options,ringSpacing:'progressive',ringRange:{start:.7,end:.2}})).toThrow(/invalid/);
  expect(()=>assignHierarchicalRings(fixture(),{...options,ringRange:{start:.1,end:.9}})).toThrow(/progressive/);
 });
 it.runIf(Boolean(process.env.G55_OFF&&process.env.G55_STL&&process.env.G55_EVIDENCE))('exports progressive Rings for the retained exact 90mm snowflake',async()=>{
  const e=process.env.G55_EVIDENCE!,base=correspondingPhysicalOff(readFileSync(process.env.G55_OFF!,'utf8'),readFileSync(process.env.G55_STL!,'utf8'));
  const started=performance.now();
  const result=assignHierarchicalRings(base,{...options,steps:15,preciseRings:true,ringSpacing:'progressive',ringRange:{start:0,end:1}});
  const bytes=await archiveAndPreview(result,base);
  writeFileSync(e+'/snowflake-progressive-rings.3mf',bytes);
  const report={inputFaces:base.faces.length,exportFaces:result.mesh.faces.length,inputVertices:base.vertices.length,exportVertices:result.mesh.vertices.length,spools:result.filaments.length,recipes:result.recipes.length,bands:result.bands,minimumNominalWidth:result.minimumNominalWidth,leafCounts:result.leafCounts,archiveBytes:bytes.length,totalSeconds:(performance.now()-started)/1000,stats:result.stats,warnings:result.warnings,baseGeometryExact:true,archiveAndPreviewExact:true};
  writeFileSync(e+'/progressive-native-result.json',JSON.stringify(report,null,2));
  console.log('G55_NATIVE_GEOMETRY',JSON.stringify({...report,bands:report.bands.length}));
 },300000);
 it('rejects invalid format, unsupported tolerances and overly narrow zones',()=>{
  expect(()=>assignHierarchicalRings(fixture(),{...options,kind:'linear'})).toThrow();
  expect(()=>assignHierarchicalRings(fixture(),options,.01)).toThrow();
  expect(()=>assignHierarchicalRings(fixture(),{...options,steps:30})).toThrow(/zone/);
 });
 it('rejects hidden or invalid paint states, bad lengths and representative mismatch',()=>{
  const mesh=fixture(),filaments=options.filaments,faceFilamentIds=mesh.faces.map(()=> 'f1'),facePaintCodes=mesh.faces.map(()=> '4');
  const go=(codes:string[])=>exportPhysicalMeshAsOrcaThreeMf(mesh,'bad',{filaments,faceFilamentIds,facePaintCodes:codes});
  expect(()=>go(facePaintCodes.slice(1))).toThrow();
  for(const code of ['0','0C','3','8','4444'])expect(()=>go([code,...facePaintCodes.slice(1)])).toThrow();
 });
 it.runIf(Boolean(process.env.HIERARCHICAL_OFF&&process.env.HIERARCHICAL_STL&&process.env.HIERARCHICAL_EVIDENCE))('compares on the retained exact 90mm snowflake',async()=>{
  const e=process.env.HIERARCHICAL_EVIDENCE!,base=correspondingPhysicalOff(readFileSync(process.env.HIERARCHICAL_OFF!,'utf8'),readFileSync(process.env.HIERARCHICAL_STL!,'utf8'));
  const started=performance.now(),result=assignHierarchicalRings(base,{...options,steps:17});
  const generationSeconds=(performance.now()-started)/1000;
  const bytes=await archiveAndPreview(result,base);
  writeFileSync(e+'/snowflake-hierarchical-005.3mf',bytes);
  const report={inputFaces:base.faces.length,exportFaces:result.mesh.faces.length,inputVertices:base.vertices.length,exportVertices:result.mesh.vertices.length,spools:result.filaments.length,recipes:result.recipes.length,bands:result.bands.length,minimumNominalWidth:result.minimumNominalWidth,leafCounts:result.leafCounts,archiveBytes:bytes.length,generationSeconds,totalSeconds:(performance.now()-started)/1000,stats:result.stats,warnings:result.warnings,baseGeometryExact:true,archiveAndPreviewExact:true};
  writeFileSync(e+'/native-result.json',JSON.stringify(report,null,2));console.log('HIERARCHICAL_NATIVE',JSON.stringify(report));
 },300000);
});
