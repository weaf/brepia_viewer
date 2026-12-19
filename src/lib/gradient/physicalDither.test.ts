import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';
import {it,expect,vi} from 'vitest';
import {Shape,Path,ExtrudeGeometry,Mesh} from 'three';
import {readFileSync,writeFileSync} from 'node:fs';
import {unzipSync} from 'fflate';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import type {ParsedOff} from '../../utils/offParser';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
function save(name:string,data:string|Uint8Array){if(process.env.G52_DITHER_EVIDENCE_DIR)writeFileSync(process.env.G52_DITHER_EVIDENCE_DIR+'/'+name,data);}
function fixture(hole=false):ParsedOff{
 const s=new Shape();s.moveTo(0,0);s.lineTo(40,0);s.lineTo(40,24);s.lineTo(0,24);s.closePath();
 if(hole){const p=new Path();p.moveTo(8,5);p.lineTo(8,13);p.lineTo(17,13);p.lineTo(17,5);p.closePath();s.holes.push(p);}
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};
 for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return m;
}
const options=():DitherOptions=>({kind:'linear',pattern:'dither',mode:'smooth',axis:[2,1,0],filaments:[{id:'a',color:'#FF0000'},{id:'b',color:'#FFFFFF'},{id:'c',color:'#0000FF'}],stops:[{position:0,filamentId:'a'},{position:.5,filamentId:'b'},{position:1,filamentId:'c'}],steps:7,reverse:false,centerOffset:[0,0,0],profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
function volume(m:ParsedOff){return m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);}
for(const hole of [false,true])it(`conforming occupied cells, area recipes, deterministic geometry hole=${hole}`,()=>{
 const m=fixture(hole),before=JSON.stringify(m),o=options(),r=assignPhysicalDither(m,o);
 expect(JSON.stringify(m)).toBe(before);expect(assignPhysicalDither(m,o)).toEqual(r);expect(volume(r.mesh)).toBeCloseTo(hole?1776:1920,8);expect(r.mesh.faces.length).toBeLessThan(250000);
 expect(r.pitch).toBe(1.68);expect(r.minimumNominalWidth).toBe(.84);expect(r.warnings.some(w=>w.includes('slivers'))).toBe(true);
 expect(r.cells.reduce((s,c)=>s+c.area,0)).toBeCloseTo(hole?888:960,8);
 for(let zone=0;zone<r.recipes.length;zone++){
  const cells=r.cells.filter(c=>c.zone===zone),total=cells.reduce((s,c)=>s+c.area,0),max=Math.max(...cells.map(c=>c.area));
  for(const [id,w] of Object.entries(r.recipes[zone].weights)){const actual=cells.filter(c=>c.filamentId===id).reduce((s,c)=>s+c.area,0);expect(Math.abs(actual-total*w)).toBeLessThanOrEqual(max+1e-8);}
 }
 expect(r.cells.every(c=>c.area>0)).toBe(true);
 const axis=o.axis!,len=Math.hypot(...axis),values=m.vertices.map(v=>v.reduce((s,x,k)=>s+x*axis[k]/len,0)),lo=Math.min(...values),span=Math.max(...values)-lo,cuts=r.recipes.slice(1).map((rec,i)=>lo+span*(rec.position+r.recipes[i].position)/2);
 const actual=Array.from({length:r.recipes.length},()=>new Map<string,number>());
 r.mesh.faces.forEach((f,i)=>{const vs=f.vertices.map(j=>r.mesh.vertices[j]);if(!vs.every(v=>v[2]===2))return;const [a,b,c]=vs,t=vs.reduce((s,v)=>s+v.reduce((n,x,k)=>n+x*axis[k]/len,0)/3,0);let z=cuts.findIndex(cut=>t<=cut);if(z<0)z=r.recipes.length-1;const area=((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2,id=r.faceFilamentIds[i];actual[z].set(id,(actual[z].get(id)??0)+area);});
 r.recipes.forEach((_,z)=>{for(const id of o.filaments.map(f=>f.id))expect(actual[z].get(id)??0).toBeCloseTo(r.cells.filter(c=>c.zone===z&&c.filamentId===id).reduce((s,c)=>s+c.area,0),8);});
});
it('identical preview/export triangles and duplicate RGB spool IDs; retains 16 slot guard',async()=>{
 const o=options();o.filaments.forEach(f=>f.color='#AAAAAA');const r=assignPhysicalDither(fixture(true),o),preview=buildPhysicalPreview(r);
 expect(preview.children.map(c=>c.userData.filamentId)).toEqual(['a','b','c']);
 for(const spool of preview.children){const coords:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const p=obj.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3)coords.push([0,1,2].flatMap(k=>[p.getX(i+k),p.getY(i+k),p.getZ(i+k)]));}});expect(coords).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}disposeColoredGroup(preview);
 const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Spatial Dither',r),xml=new TextDecoder().decode(unzipSync(new Uint8Array(await blob.arrayBuffer()))['3D/3dmodel.model']);
 const triangles=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(triangles).toHaveLength(r.mesh.faces.length);
 triangles.forEach((f,i)=>{expect(f.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(f[4])).toBe(o.filaments.findIndex(s=>s.id===r.faceFilamentIds[i]));});
 save('spatial-dither-product.3mf',new Uint8Array(await blob.arrayBuffer()));
 save('fixture.json',JSON.stringify({faces:r.mesh.faces.length,cells:r.cells,volume:volume(r.mesh),warnings:r.warnings},null,2));
 const thirty=Array.from({length:30},(_,i)=>({id:'s'+i,color:'#AAAAAA'}));const many=assignPhysicalDither(fixture(),{...options(),filaments:thirty,stops:[{position:0,filamentId:'s0'},{position:1,filamentId:'s29'}],steps:3});expect(many.filaments).toHaveLength(30);expect(physicalPaintExportIssue(many.filaments)).toMatch(/16/);
});
it('supports two spools with repeated stops and independent steps',()=>{
 const o=options();o.filaments=o.filaments.slice(0,2);o.stops[2].filamentId='a';o.reverse=true;const r=assignPhysicalDither(fixture(),o);expect(new Set(r.faceFilamentIds)).toEqual(new Set(['a','b']));expect(r.recipes).toHaveLength(7);expect(assignPhysicalDither(fixture(),{...o,steps:30}).recipes).toHaveLength(30);
});
it('bounds pitch, work, unsupported modes and malformed geometry',()=>{
 const o=options();for(const patch of [{ditherPitch:.1},{ditherPitch:NaN},{kind:'circular',axis:[NaN,0,1]},{axis:[0,0,0]},{profile:{...o.profile,nozzle:0}}] as Partial<DitherOptions>[])expect(()=>assignPhysicalDither(fixture(),{...o,...patch})).toThrow();
 expect(()=>assignPhysicalDither(fixture(),o,15)).toThrow(/budget/);expect(()=>assignPhysicalDither(fixture(),o,250001)).toThrow(/budget/);const m=fixture();m.faces.pop();expect(()=>assignPhysicalDither(m,o)).toThrow();
 const r=assignPhysicalDither(fixture(),{...o,ditherPitch:3});expect(r.pitch).toBe(3);
});

it('actual worker dispatch exports the identical assignment and blocks 17+ slots',async()=>{
 const m=fixture(true),source=new Blob(['OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')]);
 const postMessage=vi.fn(),worker={postMessage,onmessage:null as unknown as (e:{data:{source:Blob;options:DitherOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);
 try{await import('./physicalRingsWorker');const o=options();await worker.onmessage({data:{source,options:o,title:'Spatial Dither product path'}});const response=postMessage.mock.calls[0][0];expect(response.error).toBeUndefined();expect(response.result).toEqual(assignPhysicalDither(m,o));expect(response.blob).toBeInstanceOf(Blob);
 save('spatial-dither-worker-product.3mf',new Uint8Array(await response.blob.arrayBuffer()));
 postMessage.mockClear();const filaments=Array.from({length:30},(_,i)=>({id:'s'+i,color:'#AAAAAA'}));await worker.onmessage({data:{source,options:{...o,filaments,stops:[{position:0,filamentId:'s0'},{position:1,filamentId:'s29'}],steps:3},title:'guard'}});const guarded=postMessage.mock.calls[0][0];expect(guarded.error).toBeUndefined();expect(guarded.blob).toBeNull();expect(guarded.exportIssue).toMatch(/16/);
 }finally{vi.unstubAllGlobals();}
});

it.skipIf(!process.env.G52_DITHER_NATIVE_FIXTURE)('bounded actual complex snowflake native fixture',async()=>{
 const bytes=readFileSync(process.env.G52_DITHER_NATIVE_FIXTURE!),g=new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)),p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};
 for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();
 const r=assignPhysicalDither(m,{...options(),ditherPitch:2});expect(volume(r.mesh)).toBeCloseTo(volume(m),6);expect(r.mesh.faces.length).toBeLessThan(250000);expect(new Set(r.faceFilamentIds)).toEqual(new Set(['a','b','c']));
 const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Snowflake Spatial Dither',r);save('snowflake-dither-unsliced.3mf',new Uint8Array(await blob.arrayBuffer()));save('snowflake-metrics.json',JSON.stringify({sourceFaces:m.faces.length,faces:r.mesh.faces.length,cells:r.cells.length,pitch:r.pitch,volumeBefore:volume(m),volumeAfter:volume(r.mesh),warnings:r.warnings},null,2));
});
