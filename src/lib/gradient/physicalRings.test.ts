import {describe,it,expect} from 'vitest';
import {unzipSync} from 'fflate';
import {Mesh, Shape, Path, ExtrudeGeometry} from 'three';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';
import {writeFileSync,readFileSync} from 'node:fs';
import {assignPhysicalRings,type PhysicalRingsOptions} from './physicalRings';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
import type {ParsedOff} from '../../utils/offParser';

const colors=[{id:'blue',color:'#164FCA'},{id:'white',color:'#FFFFFF'},{id:'red',color:'#D73739'}];
function fixture():ParsedOff {
 const vertices:ParsedOff['vertices']=[[-20,-20,0],[20,-20,0],[20,20,0],[-20,20,0],[-20,-20,2],[20,-20,2],[20,20,2],[-20,20,2]];
 const faces:ParsedOff['faces']=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]].map(v=>({vertices:v as [number,number,number],color:null}));
 return {vertices,faces};
}
function options(repeat=false):PhysicalRingsOptions{return {filaments:repeat?colors.slice(0,2):colors,stops:[{position:0,filamentId:'blue'},{position:.5,filamentId:'white'},{position:1,filamentId:repeat?'blue':'red'}],steps:9,kind:'radial',pattern:'rings',mode:'smooth',centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};}
function geometry(mesh:ParsedOff){
 const edges=new Map<string,number>();let volume=0;
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const v of mesh.vertices)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],v[i]);hi[i]=Math.max(hi[i],v[i]);}
 for(const f of mesh.faces){const [a,b,c]=f.vertices.map(i=>mesh.vertices[i]);volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;for(let k=0;k<3;k++){const x=f.vertices[k],y=f.vertices[(k+1)%3],key=Math.min(x,y)+','+Math.max(x,y);edges.set(key,(edges.get(key)??0)+1);}}
 return {lo,hi,volume,closed:[...edges.values()].every(n=>n===2)};
}
describe('physical Rings product assignment',()=>{
 for(const repeat of [false,true])it(`preserves exact preview/export assignments, closed geometry and ${repeat?'blue-white-blue':'three physical colors'}`,async()=>{
  const input=fixture(),before=JSON.stringify(input),o=options(repeat),r=assignPhysicalRings(input,o);
  expect(JSON.stringify(input)).toBe(before);
  expect(r.recipes).toHaveLength(9);expect(new Set(r.faceFilamentIds)).toEqual(new Set(o.filaments.map(f=>f.id)));
  const actual=geometry(r.mesh),original=geometry(input);expect(actual.lo).toEqual(original.lo);expect(actual.hi).toEqual(original.hi);expect(actual.closed).toBe(true);expect(actual.volume).toBeCloseTo(original.volume,7);expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
  // Compare occupied-area shares against the effective (possibly width-clamped)
  // band cuts; this verifies the recipe method independently of exporter mapping.
  for(let zone=0;zone<r.recipes.length;zone++){
   const bands=r.bands.filter(b=>b.zone===zone);let area=0,first=0;const tiedAreas=new Map<number,number>();
   for(let i=0;i<r.mesh.faces.length;i++){
    const f=r.mesh.faces[i],v=f.vertices.map(k=>r.mesh.vertices[k]);
    if(!v.every(p=>p[2]===2))continue;
    const radius=Math.hypot(v.reduce((n,p)=>n+p[0],0)/3,v.reduce((n,p)=>n+p[1],0)/3);
    if(radius<bands[0].lo||radius>bands.at(-1)!.hi)continue;
    const a=v[0],b=v[1],c=v[2],w=((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
    area+=w;tiedAreas.set(radius,(tiedAreas.get(radius)??0)+w);if(r.faceFilamentIds[i]===bands[0].filamentId)first+=w;
   }
   expect(area).toBeGreaterThan(0);
   if(!r.warnings.some(w=>w.startsWith(`Zone ${zone+1}:`)))expect(Math.abs(first/area-r.recipes[zone].weights[bands[0].filamentId])).toBeLessThanOrEqual(Math.max(...tiedAreas.values())/area+1e-10);
  }
  const preview=buildPhysicalPreview(r),byId=new Map<string,number[][]>();
  for(const spool of preview.children){const triangles:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const p=obj.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3)triangles.push([p.getX(i),p.getY(i),p.getZ(i),p.getX(i+1),p.getY(i+1),p.getZ(i+1),p.getX(i+2),p.getY(i+2),p.getZ(i+2)]);}});byId.set(spool.userData.filamentId,triangles);}
  const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'physical fixture',{filaments:r.filaments,faceFilamentIds:r.faceFilamentIds});
  const bytes=new Uint8Array(await blob.arrayBuffer()),files=unzipSync(bytes),decode=(name:string)=>new TextDecoder().decode(files[name]),xml=decode('3D/3dmodel.model');
  expect(JSON.parse(decode('Metadata/project_settings.config')).filament_colour).toEqual(o.filaments.map(f=>f.color));
  expect(JSON.parse(decode('Metadata/brepia_physical_filaments.json')).slots.map((s:{filamentId:string})=>s.filamentId)).toEqual(o.filaments.map(f=>f.id));
  const exportedVertices=[...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)].map(m=>m.slice(1).map(Number));
  expect(exportedVertices).toEqual(r.mesh.vertices);
  const exportedFaces=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)" p2="(\d+)" p3="(\d+)" paint_color="([^"]+)"\/>/g)];
  expect(exportedFaces).toHaveLength(r.mesh.faces.length);
  const counters=new Map<string,number>();
  for(let i=0;i<exportedFaces.length;i++){
   const m=exportedFaces[i],id=r.faceFilamentIds[i],slot=o.filaments.findIndex(f=>f.id===id),n=counters.get(id)??0;
   expect(m.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);
   expect(m.slice(4,7).map(Number)).toEqual([slot,slot,slot]);expect(m[7]).toBe(['4','8','0C'][slot]);
   expect(byId.get(id)![n]).toEqual(r.mesh.faces[i].vertices.flatMap(v=>exportedVertices[v].map(Math.fround)));counters.set(id,n+1);
  }
  disposeColoredGroup(preview);
  if(process.env.G52_EVIDENCE_DIR){const path=process.env.G52_EVIDENCE_DIR+'/'+(repeat?'repeat':'three');writeFileSync(path+'.3mf',bytes);writeFileSync(path+'.json',JSON.stringify({geometry:geometry(r.mesh),faces:r.mesh.faces.length,filaments:r.filaments,bands:r.bands,warnings:r.warnings,maxEdge:r.maxEdge},null,2));}
 },300000);
 it('is deterministic, supports independent steps, reverse/XY centers, and ignores layer height laterally',()=>{
  const input=fixture(),o=options(true),a=assignPhysicalRings(input,{...o,steps:3}),b=assignPhysicalRings(input,{...o,steps:3,profile:{...o.profile,layerHeight:.3}});
  expect(a.faceFilamentIds).toEqual(b.faceFilamentIds);expect(a.mesh).toEqual(b.mesh);expect(a.recipes).toHaveLength(3);
  const reversed=assignPhysicalRings(input,{...options(),steps:3,reverse:true,centerOffset:[1,2,0]});
  expect(reversed.recipes[0].weights).toEqual({red:1});expect(reversed.recipes.at(-1)!.weights).toEqual({blue:1});
 });
 it('warns when minimum band clamping changes proportions; blocks impossible recipes',()=>{
  const o=options(),r=assignPhysicalRings(fixture(),{...o,stops:[{position:0,filamentId:'blue'},{position:1,filamentId:'white'}],steps:3});
  expect(r.bands.every(b=>b.hi-b.lo>=r.minimumNominalWidth-1e-9)).toBe(true);
  const warning=assignPhysicalRings(fixture(),o);
  expect(warning.warnings.length).toBeGreaterThan(0);
 });
 it('uses occupied top surface around holes and welds duplicated input coordinates without repair',()=>{
  const shape=new Shape();shape.moveTo(-20,-20);shape.lineTo(20,-20);shape.lineTo(20,20);shape.lineTo(-20,20);shape.closePath();
  const hole=new Path();hole.moveTo(-4,-4);hole.lineTo(-4,4);hole.lineTo(4,4);hole.lineTo(4,-4);hole.closePath();shape.holes.push(hole);
  const g=new ExtrudeGeometry(shape,{depth:2,bevelEnabled:false}),p=g.getAttribute('position');
  const mesh:ParsedOff={vertices:[],faces:[]};
  for(let i=0;i<p.count;i++)mesh.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
  for(let i=0;i<p.count;i+=3)mesh.faces.push({vertices:[i,i+1,i+2],color:null});
  const r=assignPhysicalRings(mesh,options());expect(r.bands[0].lo).toBeCloseTo(4,6);expect(geometry(r.mesh).closed).toBe(true);
  expect(geometry(r.mesh).volume).toBeCloseTo((40*40-8*8)*2,6);g.dispose();
 });
 it.skipIf(!process.env.G52_STL_FIXTURE)('generates an unsliced product-path fixture from an existing native STL',async()=>{
  const bytes=readFileSync(process.env.G52_STL_FIXTURE!),g=new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)),p=g.getAttribute('position');
  const mesh:ParsedOff={vertices:[],faces:[]};
  for(let i=0;i<p.count;i++)mesh.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
  for(let i=0;i<p.count;i+=3)mesh.faces.push({vertices:[i,i+1,i+2],color:null});
  const before=JSON.stringify(mesh),r=assignPhysicalRings(mesh,options()),result=geometry(r.mesh);
  expect(result.closed).toBe(true);expect(result.volume).toBeCloseTo(geometry(mesh).volume,5);expect(JSON.stringify(mesh)).toBe(before);
  const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'product physical Rings fixture',r);
  if(process.env.G52_EVIDENCE_DIR){writeFileSync(process.env.G52_EVIDENCE_DIR+'/native-model-product.3mf',new Uint8Array(await blob.arrayBuffer()));writeFileSync(process.env.G52_EVIDENCE_DIR+'/native-model-product.json',JSON.stringify({sourceFaces:mesh.faces.length,faces:r.mesh.faces.length,geometry:result,filaments:r.filaments,bands:r.bands,warnings:r.warnings,maxEdge:r.maxEdge},null,2));}
  g.dispose();
 },300000);
 it('rejects unsupported patterns, directions, modes, unsafe budgets, open/nonflat geometry, invalid profiles and impossible steps',()=>{
  const f=fixture(),o=options();
  for(const patch of [{pattern:'lines'},{pattern:'dither'},{kind:'linear'},{kind:'circular'},{mode:'step'},{centerOffset:[0,0,1]},{profile:{...o.profile,lineWidth:0}},{steps:30}] as Partial<PhysicalRingsOptions>[])expect(()=>assignPhysicalRings(f,{...o,...patch})).toThrow();
  expect(()=>assignPhysicalRings(f,o,12)).toThrow(/budget/);
  expect(()=>assignPhysicalRings({...f,faces:f.faces.slice(1)},o)).toThrow(/closed/);
  f.vertices[6][2]=3;expect(()=>assignPhysicalRings(f,o)).toThrow(/flat/);
 });
 it('reports available and required radial width without relaxing the Rings minimum',()=>{
  const o=options(true),stops=[{position:0,filamentId:'blue'},{position:1,filamentId:'white'}];
  expect(()=>assignPhysicalRings(fixture(),{...o,stops,steps:30})).toThrow(/Rings: zone 1 is 0\.442 mm wide; it needs 0\.840 mm\. Reduce steps or spread stops\./);
 });
 it('keeps duplicate RGB spool identities and blocks >16 export slots without changing 2–30 configuration',async()=>{
  const o=options(),r=assignPhysicalRings(fixture(),{...o,steps:3,filaments:o.filaments.map(f=>({...f,color:'#F9D72C'}))});
  const preview=buildPhysicalPreview(r);expect(preview.children.map(s=>s.userData.filamentId)).toEqual(o.filaments.map(f=>f.id));disposeColoredGroup(preview);
  const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'duplicates',r),files=unzipSync(new Uint8Array(await blob.arrayBuffer())),xml=new TextDecoder().decode(files['3D/3dmodel.model']);
  expect((xml.match(/<m:color color="#F9D72CFF"/g)??[])).toHaveLength(3);expect(xml).toContain('paint_color="0C"');
  const thirty=[...o.filaments,...Array.from({length:27},(_,i)=>({id:'spare'+i,color:'#FFFFFF'}))];
  const many=assignPhysicalRings(fixture(),{...o,filaments:thirty,steps:3});expect(many.filaments).toHaveLength(30);
  expect(physicalPaintExportIssue(thirty)).toContain('16');expect(()=>exportPhysicalMeshAsOrcaThreeMf(many.mesh,'too many',many)).toThrow(/16/);
  expect(()=>exportPhysicalMeshAsOrcaThreeMf(r.mesh,'missing',{filaments:r.filaments,faceFilamentIds:[]})).toThrow(/count/);
 });
});
