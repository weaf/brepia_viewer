import {it,expect,vi} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {parsePhysicalOff} from './physicalOff';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {assignPhysicalCircular3d} from './physicalCircular3d';
import {closedSurface} from './physicalLinear3d';
import {smoothField} from './smoothField';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {Mesh} from 'three';
import {angleFrame,angularValue} from './gradientNonlinearPrototype';
import {exportPhysicalMeshAsOrcaThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
const dir=process.env.G52_CIRCULAR3D_DIR;
const options=():DitherOptions=>({kind:'circular',pattern:'dither',mode:'smooth',axis:[0,0,1],rotation:0,filaments:[{id:'blue',color:'#164FCA'},{id:'white',color:'#FFFFFF'},{id:'red',color:'#D02030'}],stops:[{position:0,filamentId:'blue'},{position:.5,filamentId:'white'},{position:1,filamentId:'red'}],steps:5,reverse:false,centerOffset:[0,0,0],ditherPitch:1.68,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
const fixture=(name:string)=>parsePhysicalOff(readFileSync(dir+'/fixtures/'+name+'.off','utf8'));
const save=(name:string,data:unknown)=>writeFileSync(dir+'/'+name,JSON.stringify(data,null,2));
// Direct orthonormal projection and true atan2 at interior barycentric points:
// no interpolated vertex angles, no reuse of allocation diagnostics.
function reference(r:ReturnType<typeof assignPhysicalCircular3d>,o:DitherOptions,n=3){
 const frame=angleFrame(o.axis!,o.rotation??0),center=r.angularSurface.center,groups=new Map<string,{area:number;used:Record<string,number>}>();
 // Independently connect adjacent faces only when their true angular zone and
 // signed dominant normal agree. Do not merge disconnected local sheets.
 const labels=r.mesh.faces.map(f=>{const vs=f.vertices.map(i=>r.mesh.vertices[i]),u=vs[1].map((x,k)=>x-vs[0][k]),v=vs[2].map((x,k)=>x-vs[0][k]),normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],dominant=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs))),p=[0,1,2].map(k=>vs.reduce((s,v)=>s+v[k],0)/3-center[k]),x=p.reduce((s,v,k)=>s+v*frame.a[k],0),y=p.reduce((s,v,k)=>s+v*frame.b[k],0),t=((Math.atan2(y,x)/(2*Math.PI))%1+1)%1;let zone=r.angularSurface.cuts.findIndex(c=>t<=c);if(zone<0)zone=r.recipes.length-1;return zone+':'+'XYZ'[dominant]+(normal[dominant]<0?'-':'+');});
 const parents=labels.map((_,i)=>i),find=(i:number):number=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;},edges=new Map<string,number>();
 r.mesh.faces.forEach((f,i)=>f.vertices.forEach((a,k)=>{const b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),j=edges.get(key);if(j!==undefined&&labels[i]===labels[j])parents[find(i)]=find(j);else if(j===undefined)edges.set(key,i);}));
 let crossingArea=0;
 for(const [index,f] of r.mesh.faces.entries()){
  const vs=f.vertices.map(i=>r.mesh.vertices[i]),u=vs[1].map((x,k)=>x-vs[0][k]),v=vs[2].map((x,k)=>x-vs[0][k]),normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],area=Math.hypot(...normal)/2,dominant=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs))),orientation='XYZ'[dominant]+(normal[dominant]<0?'-':'+'),zones=new Set<number>();
  for(let i=0;i<n;i++)for(let j=0;j<n-i;j++)for(let half=0;half<(i+j<n-1?2:1);half++){
   const a=(i+(half?2/3:1/3))/n,b=(j+(half?2/3:1/3))/n,p=vs[0].map((x,k)=>x*(1-a-b)+vs[1][k]*a+vs[2][k]*b-center[k]);
   const x=p.reduce((s,v,k)=>s+v*frame.a[k],0),y=p.reduce((s,v,k)=>s+v*frame.b[k],0),t=((Math.atan2(y,x)/(2*Math.PI))%1+1)%1;
   let zone=r.angularSurface.cuts.findIndex(c=>t<=c);if(zone<0)zone=r.recipes.length-1;zones.add(zone);
   const key=zone+':'+orientation+':component-'+find(index),g=groups.get(key)??{area:0,used:{}};g.area+=area/(n*n);const id=r.faceFilamentIds[index];g.used[id]=(g.used[id]??0)+area/(n*n);groups.set(key,g);
   expect(Object.keys(r.recipes[zone].weights),JSON.stringify({t,zone,index})).toContain(r.faceFilamentIds[index]);
  }
  if(zones.size>1)crossingArea+=area;
 }
 return {crossingArea,zones:[...groups].map(([key,g])=>{const zone=Number(key.split(':')[0]),shares=Object.fromEntries(o.filaments.map(f=>[f.id,(g.used[f.id]??0)/g.area])),deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(r.recipes[zone].weights[f.id]??0))));return {key,area:g.area,shares,deviation};})};
}
for(const name of ['cube','cylinder','sphere','hole'])for(const axis of [[0,0,1],[1,2,3]] as [number,number,number][])for(const mode of ['smooth','step'] as const)it.skipIf(!dir)(`${name} ${axis} ${mode} geometry and true angular recipes`,async()=>{
 const m=fixture(name),o={...options(),axis,mode,rotation:name==='cube'?0:37,centerOffset:(name==='hole'?[3,-2,1]:[0,0,0]) as [number,number,number],reverse:name==='hole'};
 if(name==='hole')o.stops=[{position:0,filamentId:'blue'},{position:.23,filamentId:'white'},{position:.71,filamentId:'blue'},{position:1,filamentId:'red'}];
 const before=closedSurface(m),pre=JSON.stringify(m),r=assignPhysicalCircular3d(m,o),after=closedSurface(r.mesh),label=name+'-'+(axis[0]?'oblique':'z')+'-'+mode;
 expect(JSON.stringify(m)).toBe(pre);expect(after.area).toBeCloseTo(before.area,6);expect(after.volume).toBeCloseTo(before.volume,6);expect(after.lo).toEqual(before.lo);expect(after.hi).toEqual(before.hi);expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
 // Require conformity by actual indices, without validation's coordinate weld.
 const edges=new Map<string,{count:number;balance:number}>();r.mesh.faces.forEach(f=>f.vertices.forEach((a,k)=>{const b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),e=edges.get(key)??{count:0,balance:0};e.count++;e.balance+=a<b?1:-1;edges.set(key,e);}));expect([...edges.values()].every(e=>e.count===2&&e.balance===0)).toBe(true);
 const samples=reference(r,o);expect(samples.crossingArea).toBe(0);expect(samples.zones.reduce((s,z)=>s+z.area,0)).toBeCloseTo(before.area,6);
 if(name==='cube'&&axis[0]&&mode==='smooth'){const finer=reference(r,o,6);expect(finer.crossingArea).toBe(0);for(const [i,z] of samples.zones.entries())expect(finer.zones[i].shares).toEqual(Object.fromEntries(Object.entries(z.shares).map(([id,value])=>[id,expect.closeTo(value,10)])));save('quadrature-convergence.json',{coarse:samples,fine:finer});}
 const resolved=samples.zones.filter(s=>s.area>=10*r.pitch*r.pitch),tiny=samples.zones.filter(s=>s.area<10*r.pitch*r.pitch);
 for(const z of resolved)expect(z.deviation,JSON.stringify(z)).toBeLessThanOrEqual(.05);
 const raw=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,label,r).arrayBuffer());writeFileSync(dir+'/'+label+'-unsliced.3mf',raw);
 save(label+'-metrics.json',{options:o,faces:r.mesh.faces.length,sourceFaces:m.faces.length,sourceSha256:createHash('sha256').update(readFileSync(dir+'/fixtures/'+name+'.off')).digest('hex'),sha256:createHash('sha256').update(raw).digest('hex'),before:{area:before.area,volume:before.volume,lo:before.lo,hi:before.hi},after:{area:after.area,volume:after.volume,lo:after.lo,hi:after.hi},angular:r.angularSurface,surfaceStrata:r.surfaceStrata,samples,resolved,tiny,warnings:r.warnings});
 if(name==='cube'){expect(assignPhysicalDither(m,o)).toEqual(r);expect(assignPhysicalCircular3d(m,o)).toEqual(r);}
 if(mode==='step'){const other=assignPhysicalCircular3d(m,{...o,steps:o.steps+1});expect(other.recipes).toHaveLength(o.steps+1);expect(other.mesh).not.toEqual(r.mesh);}
},300000);
it.skipIf(!dir)('accepted full planar and XYZ payloads byte-identical to preimage',async()=>{
 const old=await import(dir+'/preimage/src/lib/gradient/physicalDither.ts'),cube=fixture('cube'),flat={...cube,vertices:cube.vertices.map(v=>[v[0],v[1],v[2]/9] as [number,number,number])},rows=[];
 for(const kind of ['linear','radial','circular'] as const)for(const mode of ['smooth'] as const)for(const reverse of [false,true]){
  const o={...options(),kind,mode,reverse,axis:(kind==='linear'?[1,.4,0]:[0,0,-1]) as [number,number,number]};
  expect(JSON.stringify(assignPhysicalDither(flat,o))).toBe(JSON.stringify(old.assignPhysicalDither(flat,o)));rows.push({kind,mode,reverse,identical:true});
 }
 for(const axis of [[0,0,1],[0,0,-2]] as [number,number,number][])for(const mode of ['smooth'] as const)for(const reverse of [false,true]){const o={...options(),axis,mode,reverse,rotation:37,centerOffset:[2,-1,0] as [number,number,number]};expect(JSON.stringify(assignPhysicalDither(flat,o))).toBe(JSON.stringify(old.assignPhysicalDither(flat,o)));rows.push({kind:'circular',mode,reverse,axis,rotation:37,identical:true});}
 for(const kind of ['linear','radial'] as const)for(const mode of ['smooth'] as const){const o={...options(),kind,mode,axis:[1,2,3] as [number,number,number],radialMetric:kind==='radial'?'cylindrical' as const:undefined};expect(JSON.stringify(assignPhysicalDither(cube,o))).toBe(JSON.stringify(old.assignPhysicalDither(cube,o)));rows.push({kind,mode,xyz:true,identical:true});}
 save('preimage-comparison.json',rows);
 for(const kind of ['linear','radial','circular'] as const)for(const reverse of [false,true]){
  const o={...options(),kind,reverse,mode:'step' as const,steps:options().stops.length,axis:(kind==='linear'?[1,.4,0]:[0,0,-1]) as [number,number,number]},before=old.assignPhysicalDither(flat,o),after=assignPhysicalDither(flat,o);
  expect(after.mesh).toEqual(before.mesh);expect(after.faceFilamentIds).toEqual(before.faceFilamentIds);expect(after.recipes).toEqual(before.recipes);
 }
},300000);
it.skipIf(!dir)('seam rotation center reverse repeated stops and extreme finite XYZ axes',()=>{
 const m=fixture('cube');for(const axis of [[-1,-2,-3],[Number.MAX_VALUE,Number.MAX_VALUE,1],[Number.MIN_VALUE,Number.MIN_VALUE,0],[0,0,Number.MIN_VALUE]] as [number,number,number][]){const o={...options(),axis,mode:'step' as const,rotation:-413,centerOffset:[1,-2,3] as [number,number,number],reverse:true,stops:[{position:0,filamentId:'blue'},{position:.2,filamentId:'white'},{position:.7,filamentId:'blue'},{position:1,filamentId:'red'}]},r=assignPhysicalCircular3d(m,o);expect(reference(r,o).crossingArea).toBe(0);}
});

it.skipIf(!dir)('ideal smooth and exact wedge frames agree including helper threshold and extreme axes',()=>{
 const m=fixture('cube');for(const axis of [[1,2,3],[.9,Math.sqrt(.19),0],[Number.MAX_VALUE,Number.MAX_VALUE,1],[Number.MIN_VALUE,Number.MIN_VALUE,0]] as [number,number,number][]){
  const f=smoothField(m,'circular',axis,[12,10,9],37,[],false),frame=angleFrame(axis,37);
  for(let k=0;k<3;k++){expect(f.a[k]).toBeCloseTo(frame.a[k],14);expect(f.b[k]).toBeCloseTo(frame.b[k],14);}
  for(const p of [[13,11,8],[2,3,4]] as [number,number,number][]){const d=p.map((x,k)=>x-f.center[k]),x=d.reduce((s,v,k)=>s+v*f.a[k],0),y=d.reduce((s,v,k)=>s+v*f.b[k],0);expect(((Math.atan2(y,x)/(2*Math.PI))%1+1)%1).toBeCloseTo(angularValue(p,f.center,axis,37),14);}
 }
});
it.skipIf(!dir)('export preview assignment identity, 2-30 real IDs and active Orca slot guard',async()=>{
 const m=fixture('cube'),o=options(),r=assignPhysicalCircular3d(m,o),z=unzipSync(new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'circular',r).arrayBuffer())),xml=new TextDecoder().decode(z['3D/3dmodel.model']),tri=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(tri).toHaveLength(r.mesh.faces.length);tri.forEach((t,i)=>{expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(t[4])).toBe(o.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]));});
 const preview=buildPhysicalPreview(r);
 for(const spool of preview.children){const coords:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const a=obj.geometry.getAttribute('position');for(let i=0;i<a.count;i+=3)coords.push([0,1,2].flatMap(k=>[a.getX(i+k),a.getY(i+k),a.getZ(i+k)]));}});expect(coords).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}disposeColoredGroup(preview);
 for(const n of [2,16,17,30]){const filaments=Array.from({length:n},(_,i)=>({id:'actual-'+i,color:'#AAAAAA'})),stops=filaments.map((f,i)=>({position:i/(n-1),filamentId:f.id})),r=assignPhysicalCircular3d(m,{...o,mode:'step',steps:30,filaments,stops});expect(new Set(r.faceFilamentIds).size).toBe(n);expect(physicalPaintExportIssue(r.filaments)===null).toBe(n<=16);}
 const worker={postMessage:vi.fn(),onmessage:null as unknown as(e:{data:unknown})=>Promise<void>};vi.stubGlobal('self',worker);try{await import('./physicalRingsWorker');await worker.onmessage({data:{source:new Blob([readFileSync(dir+'/fixtures/cube.off','utf8')]),options:o,title:'Circular'}});expect(worker.postMessage.mock.calls[0][0].result).toEqual(r);expect(worker.postMessage.mock.calls[0][0].blob).toBeInstanceOf(Blob);worker.postMessage.mockClear();const filaments=Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'}));await worker.onmessage({data:{source:new Blob([readFileSync(dir+'/fixtures/cube.off','utf8')]),options:{...o,mode:'step',steps:17,filaments,stops:filaments.map((f,i)=>({position:i/16,filamentId:f.id}))},title:'Circular slots'}});expect(worker.postMessage.mock.calls[0][0].result).toBeDefined();expect(worker.postMessage.mock.calls[0][0].blob).toBeNull();expect(worker.postMessage.mock.calls[0][0].exportIssue).toMatch(/16/);}finally{vi.unstubAllGlobals();}
});
it.skipIf(!dir)('actionable invalid and unresolved cases fail closed',()=>{
 const m=fixture('cube'),o=options();for(const axis of [[0,0,0],[Infinity,0,1],[NaN,1,1]])expect(()=>assignPhysicalDither(m,{...o,axis:axis as [number,number,number]})).toThrow(/axis/);
 for(const bad of [{...m,faces:m.faces.slice(1)},{...m,faces:m.faces.map(f=>({...f,vertices:f.vertices.slice().reverse() as [number,number,number]}))}])expect(()=>assignPhysicalDither(bad,o)).toThrow();
 for(const budget of [0,12,250001])expect(()=>assignPhysicalDither(m,o,budget)).toThrow(/budget/);
 expect(()=>assignPhysicalDither(m,{...o,centerOffset:[Infinity,0,0]})).toThrow(/center/);expect(()=>assignPhysicalDither(m,{...o,rotation:NaN})).toThrow(/rotation/);
 expect(()=>assignPhysicalDither(m,{...o,mode:'step',stops:[{position:0,filamentId:'blue'},{position:1e-13,filamentId:'white'},{position:1,filamentId:'red'}]})).toThrow(/unresolved/);
 // Offset to the cube edge: axis is a real mesh edge, no invented axis angle.
 const edge={...o,mode:'step' as const,centerOffset:[12,10,0] as [number,number,number]};expect(()=>assignPhysicalDither(m,edge)).toThrow(/occupied|anchor/);
});
