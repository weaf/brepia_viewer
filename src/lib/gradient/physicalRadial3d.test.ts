import {it,expect,vi} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Triangle,Vector3} from 'three';
import {unzipSync} from 'fflate';
import {parsePhysicalOff} from './physicalOff';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {assignPhysicalLinear3d,assignPhysicalRadial3d,closedSurface} from './physicalLinear3d';
import {radialSurfaceField} from './radialSurfaceField';
import {smoothField} from './smoothField';
import {assignPhysicalRings} from './physicalRings';
import {assignPhysicalLines} from './physicalLines';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
const dir=process.env.G52_RADIAL3D_DIR;
const fixture=(n:string)=>parsePhysicalOff(readFileSync(dir+'/fixtures/'+n+'.off','utf8'));
const save=(n:string,data:unknown)=>{if(dir)writeFileSync(dir+'/'+n,JSON.stringify(data,null,2));};
const options=():DitherOptions=>({kind:'radial',pattern:'dither',mode:'smooth',axis:[0,0,1],radialMetric:'cylindrical',filaments:[{id:'blue',color:'#164FCA'},{id:'white',color:'#FFFFFF'},{id:'red',color:'#D02030'}],stops:[{position:0,filamentId:'blue'},{position:.5,filamentId:'white'},{position:1,filamentId:'red'}],steps:5,reverse:false,centerOffset:[0,0,0],ditherPitch:1.68,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
// Independent deterministic uniform barycentric quadrature of exported triangles.
// Uses true distance directly, never refinement/range/clipScalar or patch diagnostics.
function reference(r:ReturnType<typeof assignPhysicalLinear3d>,o:DitherOptions,n=12){
 const d=r.radialSurface!,axis=new Vector3(...(o.axis??[0,0,1])).normalize(),center=new Vector3(...d.center),groups=new Map<string,{area:number;used:Record<string,number>}>();
 const trueRadius=(p:Vector3)=>o.radialMetric==='cylindrical'?p.clone().addScaledVector(axis,-p.dot(axis)).length():p.length();
 const zoneAt=(p:Vector3)=>{const z=d.cuts.findIndex(c=>trueRadius(p)<=c);return z<0?d.cuts.length:z;};
 const labels=r.mesh.faces.map(f=>{const tri=new Triangle(...f.vertices.map(i=>new Vector3(...r.mesh.vertices[i])) as [Vector3,Vector3,Vector3]),n=tri.getNormal(new Vector3()).toArray(),a=n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));return zoneAt(tri.getMidpoint(new Vector3()).sub(center))+':'+'XYZ'[a]+(n[a]<0?'-':'+');});
 const parents=labels.map((_,i)=>i),find=(i:number):number=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;},edges=new Map<string,number>();
 r.mesh.faces.forEach((f,i)=>f.vertices.forEach((a,k)=>{const b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),j=edges.get(key);if(j!==undefined&&labels[i]===labels[j])parents[find(i)]=find(j);else if(j===undefined)edges.set(key,i);}));
 for(const [faceIndex,f] of r.mesh.faces.entries()){const ps=f.vertices.map(i=>new Vector3(...r.mesh.vertices[i])),tri=new Triangle(...ps as [Vector3,Vector3,Vector3]),normal=tri.getNormal(new Vector3()),area=tri.getArea(),ns=normal.toArray(),dominant=ns.map(Math.abs).indexOf(Math.max(...ns.map(Math.abs))),orientation='XYZ'[dominant]+(ns[dominant]<0?'-':'+');
  for(let i=0;i<n;i++)for(let j=0;j<n-i;j++)for(let half=0;half<(i+j<n-1?2:1);half++){
   const u=(i+(half?2/3:1/3))/n,v=(j+(half?2/3:1/3))/n,p=ps[0].clone().multiplyScalar(1-u-v).addScaledVector(ps[1],u).addScaledVector(ps[2],v).sub(center);
   const radius=trueRadius(p);let zone=d.cuts.findIndex(c=>radius<=c);if(zone<0)zone=d.cuts.length;
   const key=zone+':'+orientation+':component-'+find(faceIndex),g=groups.get(key)??{area:0,used:{}};const a=area/(n*n);g.area+=a;const id=r.faceFilamentIds[faceIndex];g.used[id]=(g.used[id]??0)+a;groups.set(key,g);
  }
 }
 return [...groups].map(([key,g])=>{const zone=Number(key.split(':')[0]),shares=Object.fromEntries(o.filaments.map(f=>[f.id,(g.used[f.id]??0)/g.area])),deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(r.recipes[zone].weights[f.id]??0))));return {key,area:g.area,shares,deviation};});
}
it.skipIf(!dir)('smoke radial geometry and budget',()=>{
 const m=fixture('cube'),o=options(),r=assignPhysicalRadial3d(m,o);save('initial-cube.json',{faces:r.mesh.faces.length,radial:r.radialSurface,warnings:r.warnings});expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
});
it.skipIf(!dir)('exact face/edge minima, spherical backwards compatibility, cylindrical oblique/negative/extreme axes',()=>{
 const m=fixture('cube'),c:[number,number,number]=[12,10,9],s=radialSurfaceField(m,c);expect(s.lo).toBe(9);expect(s.lo).toBe(smoothField(m,'radial',[1,0,0],c,0,[],false).lo);
 const f=radialSurfaceField(m,c,'cylindrical',[0,0,1]);expect(f.lo).toBe(0);expect(f.scalar([12,10,100])).toBe(0);
 for(const axis of [[1,2,3],[-1,-2,-3],[0,0,Number.MIN_VALUE],[Number.MAX_VALUE,Number.MAX_VALUE,1]] as [number,number,number][]){const f=radialSurfaceField(m,c,'cylindrical',axis);expect(Number.isFinite(f.span)).toBe(true);}
});
for(const [name,metric,axis,offset] of [
 ['cylinder','cylindrical',[0,0,1],[0,0,0]],['cube','cylindrical',[1,2,3],[1,-2,1]],['sphere','cylindrical',[1,1,1],[2,-1,0]],['hole','cylindrical',[0,0,-1],[3,-2,0]],['stepped','spherical',[0,0,1],[2,1,-1]],['cube','spherical',[0,0,1],[0,0,0]],
] as const)for(const mode of ['smooth','step'] as const)it.skipIf(!dir)(`${name} ${metric} ${mode} actual WASM full geometry and independent true radial shares`,async()=>{
 const m=fixture(name),o={...options(),mode,radialMetric:metric,axis:[...axis],centerOffset:[...offset],reverse:name==='hole'} as DitherOptions;
 if(name==='hole')o.stops=[{position:0,filamentId:'blue'},{position:.23,filamentId:'white'},{position:.71,filamentId:'blue'},{position:1,filamentId:'red'}];
 const pre=JSON.stringify(m),r=assignPhysicalRadial3d(m,o),before=closedSurface(m),after=closedSurface(r.mesh),label=name+'-'+metric+'-'+mode;
 expect(JSON.stringify(m)).toBe(pre);expect(after.area).toBeCloseTo(before.area,5);expect(after.volume).toBeCloseTo(before.volume,5);expect(after.lo).toEqual(before.lo);expect(after.hi).toEqual(before.hi);
 const samples=reference(r,o,3),resolved=samples.filter(s=>s.area>=10*o.ditherPitch!**2),tiny=samples.filter(s=>s.area<10*o.ditherPitch!**2);
 const data=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,label,r).arrayBuffer()),sha256=createHash('sha256').update(data).digest('hex');writeFileSync(dir+'/'+label+'-unsliced.3mf',data);
 save(label+'-metrics.json',{options:o,faces:r.mesh.faces.length,sourceFaces:m.faces.length,sourceSha256:createHash('sha256').update(readFileSync(dir+'/fixtures/'+name+'.off')).digest('hex'),sha256,before:{area:before.area,volume:before.volume,lo:before.lo,hi:before.hi},after:{area:after.area,volume:after.volume,lo:after.lo,hi:after.hi},radial:r.radialSurface,surfaceStrata:r.surfaceStrata,samples,resolved,tiny,warnings:r.warnings});
 expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);expect(samples.reduce((s,z)=>s+z.area,0)).toBeCloseTo(before.area,5);
 for(const s of resolved)expect(s.deviation,JSON.stringify(s)).toBeLessThanOrEqual(.05);
 expect(new Set(r.faceFilamentIds).size).toBeGreaterThan(1);
 if(mode==='step'){const b=assignPhysicalRadial3d(m,{...o,steps:o.steps+1});expect(b.recipes).toHaveLength(o.steps+1);expect(b.mesh).not.toEqual(r.mesh);}
},180000);
it.skipIf(!dir)('worker, real duplicate RGB IDs, preview/export identity, 16-slot guard and deterministic output',async()=>{
 const m=fixture('cube'),o={...options(),mode:'step' as const,filaments:options().filaments.map(f=>({...f,color:'#AAAAAA'}))},r=assignPhysicalRadial3d(m,o);
 expect(assignPhysicalDither(m,o)).toEqual(r);expect(assignPhysicalRadial3d(m,o)).toEqual(r);
 const xml=new TextDecoder().decode(unzipSync(new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'radial IDs',r).arrayBuffer()))['3D/3dmodel.model']);
 const ts=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(ts).toHaveLength(r.mesh.faces.length);ts.forEach((t,i)=>{expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(t[4])).toBe(o.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]));});
 const worker={postMessage:vi.fn(),onmessage:null as unknown as (e:{data:{source:Blob;options:DitherOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);
 try{await import('./physicalRingsWorker');const source=new Blob([readFileSync(dir+'/fixtures/cube.off','utf8')]);await worker.onmessage({data:{source,options:o,title:'Radial'}});expect(worker.postMessage.mock.calls[0][0].result).toEqual(r);expect(worker.postMessage.mock.calls[0][0].blob).toBeInstanceOf(Blob);worker.postMessage.mockClear();await worker.onmessage({data:{source,options:{...o,filaments:Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'})),stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f16'}]},title:'guard'}});expect(worker.postMessage.mock.calls[0][0].blob).toBeNull();expect(worker.postMessage.mock.calls[0][0].exportIssue).toMatch(/16/);}finally{vi.unstubAllGlobals();}
});
it.skipIf(!dir)('accepted planar and XYZ full payloads byte-identical to saved preimage, no reslice',async()=>{
 const root=dir+'/preimage/src/lib/gradient/',old=await import(root+'physicalDither.ts'),oldLinear=await import(root+'physicalLinear3d.ts'),oldRings=await import(root+'physicalRings.ts'),oldLines=await import(root+'physicalLines.ts'),m=fixture('cube'),results=[];
 const flat={...m,vertices:m.vertices.map(v=>[v[0],v[1],v[2]/9] as [number,number,number])};
 for(const kind of ['linear','radial','circular'] as const)for(const mode of ['smooth'] as const)for(const reverse of [false,true]){const o={...options(),radialMetric:undefined,kind,mode,reverse,axis:(kind==='linear'?[1,.4,0]:[0,0,1]) as [number,number,number]};expect(JSON.stringify(assignPhysicalDither(flat,o))).toBe(JSON.stringify(old.assignPhysicalDither(flat,o)));results.push({kind,mode,reverse,identical:true});}
 for(const axis of [[0,0,1],[1,1,1],[-1,-2,-3]] as [number,number,number][])for(const mode of ['smooth'] as const){const o={...options(),radialMetric:undefined,kind:'linear' as const,axis,mode};expect(JSON.stringify(assignPhysicalLinear3d(m,o))).toBe(JSON.stringify(oldLinear.assignPhysicalLinear3d(m,o)));results.push({kind:'xyz',mode,axis,identical:true});}
 const ro={...options(),radialMetric:undefined,pattern:'rings' as const},lo={...ro,kind:'linear' as const,pattern:'lines' as const,axis:[1,.4,0] as [number,number,number]};
 for(const axis of [[0,0,1],[1,1,1],[-1,-2,-3]] as [number,number,number][]){
  const o={...options(),kind:'linear' as const,mode:'step' as const,steps:options().stops.length,axis},before=oldLinear.assignPhysicalLinear3d(m,o),after=assignPhysicalLinear3d(m,o);
  expect(after.mesh).toEqual(before.mesh);expect(after.faceFilamentIds).toEqual(before.faceFilamentIds);expect(after.recipes).toEqual(before.recipes);
 }
 expect(assignPhysicalRings(flat,ro)).toEqual(oldRings.assignPhysicalRings(flat,ro));expect(assignPhysicalLines(flat,lo)).toEqual(oldLines.assignPhysicalLines(flat,lo));save('preimage-comparison.json',{results,rings:true,lines:true});
},180000);
it.skipIf(!dir)('fail closed on invalid/open/inward meshes, unresolved anchors, work and triangle budget, invalid axes',()=>{
 const m=fixture('cube'),o=options();for(const axis of [[0,0,0],[Infinity,0,1],[NaN,1,1]])expect(()=>assignPhysicalDither(m,{...o,axis:axis as [number,number,number]})).toThrow(/axis/);
 for(const bad of [{...m,faces:m.faces.slice(1)},{...m,faces:m.faces.map(f=>({...f,vertices:f.vertices.slice().reverse() as [number,number,number]}))}])expect(()=>assignPhysicalDither(bad,o)).toThrow();
 for(const budget of [0,12,250001])expect(()=>assignPhysicalDither(m,o,budget)).toThrow(/budget/);
 expect(()=>assignPhysicalDither(m,{...o,steps:30},100)).toThrow(/budget/);
 expect(()=>assignPhysicalDither(m,{...o,centerOffset:[Infinity,0,0]})).toThrow(/center/);
 expect(()=>assignPhysicalDither(m,{...o,mode:'step',stops:[{position:0,filamentId:'blue'},{position:Number.MIN_VALUE,filamentId:'white'},{position:1,filamentId:'red'}]})).toThrow(/unresolved/);
});

it.skipIf(!dir)('true-radius quadrature convergence and measured nonlinear boundary error',()=>{
 const m=fixture('cube'),o={...options(),axis:[1,2,3] as [number,number,number]},r=assignPhysicalRadial3d(m,o),a=reference(r,o,3),b=reference(r,o,6),d=r.radialSurface!;
 let maxBoundaryError=0;const field=radialSurfaceField(m,d.center,'cylindrical',o.axis);
 for(const f of r.mesh.faces){const vs=f.vertices.map(i=>r.mesh.vertices[i]),centroid=vs[0].map((_,k)=>vs.reduce((s,v)=>s+v[k],0)/3) as [number,number,number],value=field.scalar(centroid);let z=d.cuts.findIndex(c=>value<=c);if(z<0)z=d.cuts.length;const lo=z?d.cuts[z-1]:d.lo,hi=z<d.cuts.length?d.cuts[z]:d.hi,[min,max]=field.range(vs);maxBoundaryError=Math.max(maxBoundaryError,lo-min,max-hi);}
 const resolved=b.filter(s=>s.area>=10*r.pitch*r.pitch),convergence=resolved.map(s=>{const prior=a.find(x=>x.key===s.key);return {key:s.key,area:s.area,delta:Math.max(...o.filaments.map(f=>Math.abs(s.shares[f.id]-(prior?.shares[f.id]??0))))};});
 save('convergence.json',{n3:a,n6:b,convergence,maxBoundaryError,bound:d.positionError});expect(maxBoundaryError).toBeLessThanOrEqual(d.positionError*(1+1e-9));expect(Math.max(...convergence.map(s=>s.delta))).toBeLessThan(.005);
});
it.skipIf(!dir)('negative axis leaves cylindrical radius unchanged; 30 real configured spool IDs remain intact',()=>{
 const m=fixture('cube'),center:[number,number,number]=[12,10,9],a=radialSurfaceField(m,center,'cylindrical',[1,2,3]),b=radialSurfaceField(m,center,'cylindrical',[-1,-2,-3]);
 for(const v of m.vertices)expect(a.scalar(v)).toBeCloseTo(b.scalar(v),12);
 const filaments=Array.from({length:30},(_,i)=>({id:'f'+i,color:'#AAAAAA'})),o={...options(),filaments,mode:'step' as const,steps:30,stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f29'}]},r=assignPhysicalRadial3d(m,o);
 expect(r.filaments).toEqual(filaments);expect(new Set(r.faceFilamentIds)).toEqual(new Set(['f0','f29']));
});
