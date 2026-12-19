import {expect,it,vi,afterAll,beforeAll} from 'vitest';
import {BoxGeometry,Triangle,Vector3} from 'three';
import {angleFrame} from './gradientNonlinearPrototype';
import {unzipSync,strFromU8} from 'fflate';
import {writeFileSync,mkdirSync} from 'node:fs';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {closedSurface,assignPhysicalLinear3d,assignPhysicalRadial3d} from './physicalLinear3d';
import {assignPhysicalCircular3d} from './physicalCircular3d';
import {filamentRecipes} from './filamentRecipes';
import type {ParsedOff} from '../../utils/offParser';
import type {PhysicalAssignment} from './physicalRings';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
const out=process.env.STEPPED_EVIDENCE;
const save=(n:string,v:unknown)=>{if(out){mkdirSync(out,{recursive:true});writeFileSync(out+'/'+n,JSON.stringify(v,null,2));}};
function box(flat=false):ParsedOff{
 const g=new BoxGeometry(32,32,flat?2:16).toNonIndexed(),p=g.getAttribute('position');
 const mesh={vertices:Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)] as [number,number,number]),faces:Array.from({length:p.count/3},(_,i)=>({vertices:[3*i,3*i+1,3*i+2] as [number,number,number],color:null}))};g.dispose();return mesh;
}
const options=(steps:number):DitherOptions=>({kind:'linear',pattern:'dither',mode:'step',axis:[0,0,1],steps,filaments:[{id:'owner-blue',color:'#0033FF'},{id:'owner-white',color:'#FFFFFF'}],stops:[{position:0,filamentId:'owner-blue'},{position:1,filamentId:'owner-white'}],reverse:false,centerOffset:[0,0,0],ditherPitch:.84,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
for(const [kind,assign,count] of [['linear',assignPhysicalLinear3d,28],['circular',assignPhysicalCircular3d,44]] as const){
 for(const [side,pitch] of [[100,.84],[32,1.68]])it(`pure Stepped ${kind} retains bounded midpoint output: ${side}mm / ${pitch}`,async()=>{
  const m=box();m.vertices=m.vertices.map(v=>[v[0]*side/32,v[1]*side/32,v[2]*side/16]);
  const o={...options(2),kind,ditherPitch:pitch},r=assign(m,o);
  expect(r.mesh.faces).toHaveLength(count);expect(r.recipes).toEqual(filamentRecipes(o.filaments,o.stops,2));
  const before=closedSurface(m),after=closedSurface(r.mesh);expect(after.area).toBe(before.area);expect(after.volume).toBeCloseTo(before.volume,6);expect(after.lo).toEqual(before.lo);expect(after.hi).toEqual(before.hi);
  // This pitch is unused by the restored pure route, including invalid values.
  for(const ditherPitch of [.1,NaN,Infinity])expect(assign(m,{...o,ditherPitch})).toEqual(r);
  const text='OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n');
  await handle({data:{source:new Blob([text]),options:o,title:'Pure compatibility'}});expect(response.error).toBeUndefined();expect(response.blob).toBeInstanceOf(Blob);expect(response.result).toEqual(r);
  const xml=strFromU8(unzipSync(new Uint8Array(await response.blob!.arrayBuffer()))['3D/3dmodel.model']);expect([...xml.matchAll(/<triangle /g)]).toHaveLength(count);
 });
 for(const allSame of [false,true])for(const reverse of [false,true])it(`pure Stepped ${kind} keeps extra repeated-spool recipes: same=${allSame} reverse=${reverse}`,()=>{
  const m=box(),o={...options(allSame?12:5),kind,reverse,stops:allSame?[{position:0,filamentId:'owner-blue'},{position:1,filamentId:'owner-blue'}]:[{position:0,filamentId:'owner-blue'},{position:.75,filamentId:'owner-blue'},{position:1,filamentId:'owner-white'}]},r=assign(m,o);
  const stops=reverse?o.stops.slice().reverse().map(s=>({...s,position:1-s.position})):o.stops;
  expect(r.recipes).toEqual(filamentRecipes(o.filaments,stops,o.steps));expect(r.recipes).toHaveLength(o.steps);expect(r.recipes.length).toBeGreaterThan(stops.length);expect(r.recipes.every(r=>Object.values(r.weights).filter(w=>w>0).length===1)).toBe(true);
  expect(r.filaments).toEqual(o.filaments);expect(assign(m,{...o,ditherPitch:NaN})).toEqual(r);
  const cuts=r.recipes.slice(1).map((recipe,i)=>(recipe.position+r.recipes[i].position)/2),frame=angleFrame(o.axis!,0),occupied=new Set<number>();
  for(const [i,f] of r.mesh.faces.entries()){
   const vs=f.vertices.map(j=>r.mesh.vertices[j]),center=[0,1,2].map(k=>vs.reduce((s,v)=>s+v[k],0)/3),dot=(p:number[],a:number[])=>p.reduce((s,x,k)=>s+x*a[k],0);
   const t=kind==='linear'?(center[2]+8)/16:((Math.atan2(dot(center,frame.b),dot(center,frame.a))/(2*Math.PI))%1+1)%1,index=cuts.findIndex(c=>t<=c),zone=index<0?o.steps-1:index;
   occupied.add(zone);expect(r.recipes[zone].weights[r.faceFilamentIds[i]]).toBe(1);
  }
  expect(occupied.size).toBe(o.steps);
  if(kind==='linear')for(const c of cuts)expect(r.mesh.vertices.some(v=>Math.abs(v[2]-(-8+16*c))<1e-12)).toBe(true);
  else expect('angularSurface' in r&&r.angularSurface.cuts).toEqual(cuts);
 });
 it(`pure Stepped ${kind} still rejects actual invalid inputs and bounded output`,()=>{
  const m=box(),o={...options(2),kind};
  expect(()=>assign(m,o,12)).toThrow(/budget/);expect(()=>assign({...m,faces:m.faces.slice(1)},o)).toThrow();
  expect(()=>assign(m,{...o,axis:[0,0,0]})).toThrow();expect(()=>assign(m,{...o,profile:{...o.profile,nozzle:NaN}})).toThrow();
  expect(()=>assign(m,{...o,steps:4,ditherPitch:.1})).toThrow(/pitch/);
 });
}
it('general radial pure recipes ignore unused pitch while mixed recipes validate it',()=>{
 const o={...options(2),kind:'radial' as const,radialMetric:'cylindrical' as const},m=box();m.vertices=m.vertices.map(v=>v.map(x=>x/4) as [number,number,number]);const r=assignPhysicalRadial3d(m,o);
 expect(assignPhysicalRadial3d(m,{...o,ditherPitch:NaN})).toEqual(r);expect(r.recipes).toHaveLength(2);
 expect(()=>assignPhysicalRadial3d(m,{...o,steps:4,ditherPitch:.1})).toThrow(/pitch/);
});
for(const steps of [4,8,12])for(const [name,extra,flat] of [
 ['Z',{},false],['XYZ',{axis:[1,2,3]},false],['radial3d',{kind:'radial',radialMetric:'cylindrical'},false],
 ['spherical',{kind:'radial',radialMetric:'spherical'},false],['circular3d',{kind:'circular',axis:[1,2,3],rotation:37},false],
 ['XY',{axis:[1,0,0]},true],['radial-planar',{kind:'radial'},true],['circular-planar',{kind:'circular'},true],
] as const)it(`two physical spools form ${steps} occupied Stepped bands: ${name}`,()=>{
 const input=box(flat);if(name==='radial3d'||name==='radial-planar'||name==='spherical')input.vertices=input.vertices.map(v=>v.map(x=>x/2) as [number,number,number]);const o={...options(steps),...extra} as DitherOptions,r=assignPhysicalDither(input,o),before=closedSurface(input),after=closedSurface(r.mesh);
 expect(r.recipes).toHaveLength(steps);expect(r.filaments).toEqual(o.filaments);expect(new Set(r.faceFilamentIds)).toEqual(new Set(o.filaments.map(f=>f.id)));
 expect(after.area).toBeCloseTo(before.area,5);expect(after.volume).toBeCloseTo(before.volume,5);expect(after.lo).toEqual(before.lo);expect(after.hi).toEqual(before.hi);
 const d=r as typeof r & {surfaceZones?:{zone:number;surface:string;area:number;shares:Record<string,number>;deviation:number;patches:number;maxPatchArea:number}[];patchCount?:number};
 const axis=new Vector3(...o.axis!).normalize(),frame=angleFrame(o.axis!,o.rotation??0),dot=(p:number[],a:number[])=>p.reduce((s,v,k)=>s+v*a[k],0);
 const project=input.vertices.map(v=>dot(v,axis.toArray())),low=name==='spherical'?after.hi[2]:0;
 const lo=o.kind==='radial'?low:Math.min(...project),hi=o.kind==='radial'?Math.hypot(after.hi[0],after.hi[1],o.radialMetric==='spherical'?after.hi[2]:0):Math.max(...project);
 const cuts=r.recipes.slice(1).map((recipe,i)=>(recipe.position+r.recipes[i].position)/2);
 const bands=Array.from({length:steps},(_,zone)=>({zone,area:0,white:0}));
 const faceZones:number[]=[];
 for(const [i,f] of r.mesh.faces.entries()){
  const tri=new Triangle(...f.vertices.map(j=>new Vector3(...r.mesh.vertices[j])) as [Vector3,Vector3,Vector3]),p=tri.getMidpoint(new Vector3()).toArray();
  const t=o.kind==='circular'?((Math.atan2(dot(p,frame.b),dot(p,frame.a))/(2*Math.PI))%1+1)%1:o.kind==='radial'?(Math.hypot(p[0],p[1],o.radialMetric==='spherical'?p[2]:0)-lo)/(hi-lo):(dot(p,axis.toArray())-lo)/(hi-lo);
  const index=cuts.findIndex(c=>t<=c),zone=index<0?steps-1:index,area=tri.getArea();faceZones.push(zone);bands[zone].area+=area;if(r.faceFilamentIds[i]==='owner-white')bands[zone].white+=area;
  expect(Object.keys(r.recipes[zone].weights)).toContain(r.faceFilamentIds[i]);
 }
 for(const b of bands)b.white/=b.area;
 // Independently verify adjacent exported triangles in the same occupied
 // print cell, recipe and orientation are painted as one whole patch.
 const labels=r.mesh.faces.map((f,i)=>{const tri=new Triangle(...f.vertices.map(j=>new Vector3(...r.mesh.vertices[j])) as [Vector3,Vector3,Vector3]),n=tri.getNormal(new Vector3()).toArray(),p=tri.getMidpoint(new Vector3()).toArray(),a=n.map(Math.abs),k=a.findIndex(v=>v>=Math.max(...a)-1e-8);return [faceZones[i],k,n[k]<0?-1:1,...p.map((v,k)=>Math.max(0,Math.min(Math.ceil((after.hi[k]-after.lo[k])/r.pitch)-1,Math.floor((v-after.lo[k])/r.pitch))))].join(',');});
 const edges=new Map<string,number>();let joined=0;
 r.mesh.faces.forEach((f,i)=>f.vertices.forEach((a,k)=>{const b=f.vertices[(k+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(','),j=edges.get(key);if(j!==undefined&&labels[i]===labels[j]){expect(r.faceFilamentIds[i]).toBe(r.faceFilamentIds[j]);joined++;}else if(j===undefined)edges.set(key,i);}));
 expect(joined).toBeGreaterThan(0);
 expect(bands.every(b=>b.area>0)).toBe(true);
 for(const b of bands)expect(Math.abs(b.white-(r.recipes[b.zone].weights['owner-white']??0))).toBeLessThan(.065);
 expect(new Set(bands.map(b=>b.white.toFixed(2))).size).toBe(steps);
 if(d.patchCount)expect(d.patchCount).toBeLessThan(r.mesh.faces.length);
 save(`${name}-${steps}.json`,{options:o,recipes:r.recipes,bands,faces:r.mesh.faces.length,patchCount:d.patchCount,warnings:r.warnings});
},180000);
let handle:(e:{data:unknown})=>Promise<void>;let response:{result?:PhysicalAssignment;blob?:Blob;error?:string};
beforeAll(async()=>{const worker={onmessage:null,postMessage:(v:typeof response)=>{response=v;}};vi.stubGlobal('self',worker);await import('./physicalRingsWorker');handle=worker.onmessage!;});
afterAll(()=>vi.unstubAllGlobals());
for(const n of [2,10])for(const steps of [4,8,12])it(`Stepped worker/archive/preview exact ${n} slots and ${steps} recipes with equal RGB identities`,async()=>{
 const m=box(),o=options(steps);o.filaments=Array.from({length:n},(_,i)=>({id:'selected-'+i,color:'#888888'}));o.stops=n===10&&steps===12?o.filaments.map((f,i)=>({position:i/9,filamentId:f.id})):[{position:0,filamentId:'selected-0'},{position:1,filamentId:'selected-1'}];
 const text='OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n');
 await handle({data:{source:new Blob([text]),options:o,title:'Owner Stepped'}});expect(response.error).toBeUndefined();const r=response.result!;expect(r.recipes).toHaveLength(steps);
 const zip=unzipSync(new Uint8Array(await response.blob!.arrayBuffer())),xml=strFromU8(zip['3D/3dmodel.model']),settings=JSON.parse(strFromU8(zip['Metadata/project_settings.config'])),slots=JSON.parse(strFromU8(zip['Metadata/brepia_physical_filaments.json'])).slots;
 expect(settings.filament_colour).toHaveLength(n);expect(slots.map((s:{filamentId:string})=>s.filamentId)).toEqual(o.filaments.map(f=>f.id));
 const triangles=[...xml.matchAll(/<triangle [^>]+p1="(\d+)" p2="(\d+)" p3="(\d+)" paint_color="([^"]+)"/g)];expect(triangles).toHaveLength(r.mesh.faces.length);
 triangles.forEach((t,i)=>{const index=o.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]);expect(t.slice(1,4).map(Number)).toEqual([index,index,index]);expect(t[4]).toBe(index===0?'4':index===1?'8':(index-2).toString(16).toUpperCase()+'C');});
 const preview=buildPhysicalPreview(r);expect(preview.children.map(c=>c.userData.filamentId)).toEqual(n===10&&steps===12?o.filaments.map(f=>f.id):['selected-0','selected-1']);disposeColoredGroup(preview);
 if(out){writeFileSync(out+`/worker-n${n}-${steps}.3mf`,new Uint8Array(await response.blob!.arrayBuffer()));save(`worker-n${n}-${steps}.json`,{options:o,recipes:r.recipes,slots,faces:r.mesh.faces.length,ids:r.faceFilamentIds});}
},180000);
it('explicit anchors and reverse retain identities and true recipe planes',()=>{
 const o={...options(8),stops:[{position:0,filamentId:'owner-blue'},{position:.3,filamentId:'owner-white'},{position:1,filamentId:'owner-blue'}]},r=assignPhysicalDither(box(),o),rev=assignPhysicalDither(box(),{...o,reverse:true});
 expect(r.recipes.find(r=>r.position===.3)?.weights).toEqual({'owner-white':1});expect(rev.recipes.find(r=>r.position===.7)?.weights).toEqual({'owner-white':1});expect(r.mesh).not.toEqual(rev.mesh);
 expect(()=>assignPhysicalDither(box(),{...o,ditherPitch:.1})).toThrow(/pitch/);expect(()=>assignPhysicalDither(box(),o,100)).toThrow(/budget/);
 expect(()=>assignPhysicalDither(box(true),{...o,kind:'radial',centerOffset:[0,0,1]})).toThrow(/Z offsets/);
},180000);
it('negative oblique axes, circular rotation and reversal preserve explicit anchors and occupied patches',()=>{
 const m=box();m.vertices=m.vertices.map(v=>v.map(x=>x/2) as [number,number,number]);
 for(const kind of ['linear','radial','circular'] as const){
  const o={...options(4),kind,axis:[-1,-2,-3] as [number,number,number],radialMetric:kind==='radial'?'cylindrical' as const:undefined,rotation:37,reverse:true,stops:[{position:0,filamentId:'owner-blue'},{position:.3,filamentId:'owner-white'},{position:1,filamentId:'owner-blue'}]},r=assignPhysicalDither(m,o);
  expect(r.recipes).toHaveLength(4);expect(r.recipes.find(r=>r.position===.7)?.weights).toEqual({'owner-white':1});expect(new Set(r.faceFilamentIds)).toEqual(new Set(['owner-blue','owner-white']));expect(r.pitch).toBe(.84);
  const before=closedSurface(m),after=closedSurface(r.mesh);expect(after.volume).toBeCloseTo(before.volume,6);expect(after.area).toBeCloseTo(before.area,6);expect(after.lo).toEqual(before.lo);expect(after.hi).toEqual(before.hi);
 }
},180000);
