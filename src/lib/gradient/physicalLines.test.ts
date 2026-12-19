import {it,expect,vi} from 'vitest';
import {writeFileSync} from 'node:fs';
import {ExtrudeGeometry,Shape,Path,Mesh} from 'three';
import {unzipSync} from 'fflate';
import {assignPhysicalLines,occupiedLinearArea} from './physicalLines';
import {assignPhysicalDither} from './physicalDither';
import type {PhysicalRingsOptions} from './physicalRings';
import type {ParsedOff} from '../../utils/offParser';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
function fixture(triangle=false):ParsedOff{
 const s=new Shape();s.moveTo(0,0);s.lineTo(80,0);if(!triangle)s.lineTo(80,40);s.lineTo(0,40);s.closePath();
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position');
 const vertices:ParsedOff['vertices']=[],faces:ParsedOff['faces']=[];
 for(let i=0;i<p.count;i++)vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return {vertices,faces};
}
function options(axis:[number,number,number]=[1,0,0]):PhysicalRingsOptions{return {kind:'linear',pattern:'lines',mode:'smooth',axis,filaments:[{id:'a',color:'#FF0000'},{id:'b',color:'#FFFFFF'},{id:'c',color:'#0000FF'}],stops:[{position:0,filamentId:'a'},{position:.5,filamentId:'b'},{position:1,filamentId:'c'}],steps:9,reverse:false,centerOffset:[0,0,0],profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};}
function geometry(m:ParsedOff){let volume=0;const edges=new Map<string,number>();for(const f of m.faces){const [a,b,c]=f.vertices.map(i=>m.vertices[i]);volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;for(let k=0;k<3;k++){const x=f.vertices[k],y=f.vertices[(k+1)%3],key=[Math.min(x,y),Math.max(x,y)].join();edges.set(key,(edges.get(key)??0)+1);}}return {volume,closed:[...edges.values()].every(n=>n===2),bounds:[0,1,2].map(k=>[Math.min(...m.vertices.map(v=>v[k])),Math.max(...m.vertices.map(v=>v[k]))])};}
for(const axis of [[1,0,0],[2,1,0],[-1,3,0]] as [number,number,number][])for(const triangle of [false,true])it(`exact occupied areas and closed geometry ${axis} triangle=${triangle}`,async()=>{
 const input=fixture(triangle),before=JSON.stringify(input),o=options(axis),r=assignPhysicalLines(input,o),g=geometry(r.mesh);
 expect(JSON.stringify(input)).toBe(before);expect(g.closed).toBe(true);expect(g.volume).toBeCloseTo(triangle?3200:6400,7);expect(g.bounds).toEqual([[0,80],[0,40],[0,2]]);expect(r.mesh.faces.length).toBeLessThan(2000);
 const len=Math.hypot(...axis),scalar=(v:number[])=>v.reduce((s,x,k)=>s+x*axis[k]/len,0);
 for(let z=0;z<r.recipes.length;z++){
  const bands=r.bands.filter(b=>b.zone===z),totals=new Map<string,number>();
  for(let i=0;i<r.mesh.faces.length;i++){const vs=r.mesh.faces[i].vertices.map(j=>r.mesh.vertices[j]);if(!vs.every(v=>v[2]===2))continue;const t=scalar(vs[0].map((_,k)=>vs.reduce((s,v)=>s+v[k],0)/3));if(t<bands[0].lo||t>bands.at(-1)!.hi)continue;const [a,b,c]=vs,w=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;totals.set(r.faceFilamentIds[i],(totals.get(r.faceFilamentIds[i])??0)+w);}
  const total=[...totals.values()].reduce((a,b)=>a+b,0);expect(total).toBeGreaterThan(0);
  if(!r.warnings.some(w=>w.startsWith(`Zone ${z+1}:`)))for(const [id,w] of Object.entries(r.recipes[z].weights))expect((totals.get(id)??0)/total).toBeCloseTo(w,8);
 }
 expect(assignPhysicalLines(input,o)).toEqual(r);
 if(process.env.G52_LINES_EVIDENCE_DIR){const name=process.env.G52_LINES_EVIDENCE_DIR+`/lines-${axis.join('_')}-${triangle?'triangle':'rectangle'}`;const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'physical Lines',r);writeFileSync(name+'.3mf',new Uint8Array(await blob.arrayBuffer()));writeFileSync(name+'.json',JSON.stringify({faces:r.mesh.faces.length,geometry:g,options:o,bands:r.bands,warnings:r.warnings},null,2));}
});
it('integrates triangle area analytically rather than counting vertices',()=>{const m:ParsedOff={vertices:[[0,0,2],[80,0,2],[0,40,2]],faces:[{vertices:[0,1,2],color:null}]};expect(occupiedLinearArea(m,[0,80,0],2)(40)).toBeCloseTo(1200,10);});
it('retains repeated stops, reverse, duplicate RGB and exact preview/export identities',async()=>{
 const o=options();o.filaments=o.filaments.map(f=>({...f,color:'#AAAAAA'}));o.stops[2].filamentId='a';o.reverse=true;o.steps=5;
 const r=assignPhysicalLines(fixture(),o),preview=buildPhysicalPreview(r);expect(preview.children.map(c=>c.userData.filamentId)).toEqual(['a','b']);
 for(const spool of preview.children){const actual:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const p=obj.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3)actual.push([p.getX(i),p.getY(i),p.getZ(i),p.getX(i+1),p.getY(i+1),p.getZ(i+1),p.getX(i+2),p.getY(i+2),p.getZ(i+2)]);}});expect(actual).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}
 const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'lines',r),files=unzipSync(new Uint8Array(await blob.arrayBuffer())),xml=new TextDecoder().decode(files['3D/3dmodel.model']);
 const faces=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(faces.length).toBe(r.mesh.faces.length);
 faces.forEach((f,i)=>{expect(f.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(f[4])).toBe(o.filaments.findIndex(s=>s.id===r.faceFilamentIds[i]));});disposeColoredGroup(preview);
 const rev=assignPhysicalLines(fixture(),{...options(),reverse:true});expect(rev.recipes[0].weights).toEqual({c:1});
 const thirty=Array.from({length:30},(_,i)=>({id:'f'+i,color:'#AAAAAA'}));expect(assignPhysicalLines(fixture(),{...options(),filaments:thirty,stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f29'}],steps:2}).filaments).toHaveLength(30);
});
it('explicitly rejects unsupported inputs and budget overflow',()=>{
 const o=options();for(const p of [{axis:[1,0,1]},{axis:[0,0,0]},{kind:'radial'},{pattern:'rings'},{pattern:'dither'},{mode:'step'},{profile:{...o.profile,nozzle:0}}] as Partial<PhysicalRingsOptions>[])expect(()=>assignPhysicalLines(fixture(),{...o,...p})).toThrow();
 const m=fixture();m.faces.pop();expect(()=>assignPhysicalLines(m,o)).toThrow();expect(()=>assignPhysicalLines(fixture(),o,12)).toThrow(/budget/i);
 const n=fixture();n.vertices[0][2]=1;expect(()=>assignPhysicalLines(n,o)).toThrow();
});

it('uses occupied area around holes and supports 30 steps independently of spool count',()=>{
 const s=new Shape();s.moveTo(0,0);s.lineTo(160,0);s.lineTo(160,80);s.lineTo(0,80);s.closePath();
 const hole=new Path();hole.moveTo(20,10);hole.lineTo(20,30);hole.lineTo(70,30);hole.lineTo(70,10);hole.closePath();s.holes.push(hole);
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};
 for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();
 const o=options(),r=assignPhysicalLines(m,{...o,filaments:o.filaments.slice(0,2),stops:[{position:0,filamentId:'a'},{position:1,filamentId:'b'}],steps:30});
 expect(r.recipes).toHaveLength(30);expect(r.filaments).toHaveLength(2);expect(geometry(r.mesh).closed).toBe(true);expect(geometry(r.mesh).volume).toBeCloseTo((160*80-50*20)*2,7);
 const areaAt=occupiedLinearArea(m,m.vertices.map(v=>v[0]),2);expect(areaAt(80)).toBeCloseTo(80*80-50*20,8);
 for(const recipe of r.recipes){const b=r.bands.filter(b=>b.zone===r.recipes.indexOf(recipe));if(b.length!==2||r.warnings.some(w=>w.startsWith(`Zone ${b[0].zone+1}:`)))continue;const fraction=(areaAt(b[0].hi)-areaAt(b[0].lo))/(areaAt(b[1].hi)-areaAt(b[0].lo));expect(fraction).toBeCloseTo(recipe.weights[b[0].filamentId],9);}
});

it('dispatches actual physical worker Lines and rejects mismatched patterns without fallback',async()=>{
 const mesh=fixture(),source=new Blob(['OFF\n'+mesh.vertices.length+' '+mesh.faces.length+' 0\n'+mesh.vertices.map(v=>v.join(' ')).join('\n')+'\n'+mesh.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')]);
 const postMessage=vi.fn(),worker={postMessage,onmessage:null as unknown as (e:{data:{source:Blob;options:PhysicalRingsOptions;title:string}})=>Promise<void>};
 vi.stubGlobal('self',worker);
 try{
  await import('./physicalRingsWorker');
  await worker.onmessage({data:{source,options:options([2,1,0]),title:'worker Lines'}});
  const response=postMessage.mock.calls[0][0];expect(response.error).toBeUndefined();expect(response.blob).toBeInstanceOf(Blob);expect(response.result).toEqual(assignPhysicalLines(mesh,options([2,1,0])));
  // Circular Dither became supported in G5.2, including tilted/XYZ axes.
  // Verify the actual worker dispatch instead of treating this mode as invalid.
  postMessage.mockClear();
  const circular={...options(),pattern:'dither' as const,kind:'circular' as const};
  await worker.onmessage({data:{source,options:circular,title:'worker Circular Dither'}});
  const circularResponse=postMessage.mock.calls[0][0];
  expect(circularResponse.error).toBeUndefined();
  expect(circularResponse.blob).toBeInstanceOf(Blob);
  expect(circularResponse.result).toEqual(assignPhysicalDither(mesh,circular));
  for(const patch of [{pattern:'rings'},{kind:'radial'}] as Partial<PhysicalRingsOptions>[]){postMessage.mockClear();await worker.onmessage({data:{source,options:{...options(),...patch},title:'unsupported'}});expect(postMessage.mock.calls[0][0].error).toMatch(/require|unavailable/i);expect(postMessage.mock.calls[0][0].blob).toBeUndefined();}
 }finally{vi.unstubAllGlobals();}
},300000);
