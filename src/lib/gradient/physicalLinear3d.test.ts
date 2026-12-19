import {describe,it,expect,vi} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {parsePhysicalOff} from './physicalOff';
import {Mesh,Triangle,Vector3} from 'three';
import {unzipSync} from 'fflate';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {assignPhysicalRings} from './physicalRings';
import {assignPhysicalLines} from './physicalLines';
import {assignPhysicalLinear3d,closedSurface} from './physicalLinear3d';
import type {ParsedOff} from '../../utils/offParser';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
const dir=process.env.G52_XYZ_EVIDENCE_DIR;
const save=(n:string,d:string|Uint8Array)=>{if(dir)writeFileSync(dir+'/'+n,d);};
const fixture=(name='cube')=>parsePhysicalOff(readFileSync(dir!+'/'+name+'.off','utf8'));
const off=(m:ParsedOff)=>'OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n');
const options=():DitherOptions=>({kind:'linear',pattern:'dither',mode:'smooth',axis:[0,0,1],filaments:[{id:'blue',color:'#164FCA'},{id:'white',color:'#FFFFFF'},{id:'red',color:'#D02030'}],stops:[{position:0,filamentId:'blue'},{position:.5,filamentId:'white'},{position:1,filamentId:'red'}],steps:7,reverse:false,centerOffset:[0,0,0],profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
// Independent polygon half-space integration on ORIGINAL triangles. Do not use
// clipScalar, assigned patch areas, or XYZ implementation diagnostics as reference.
function reference(m:ParsedOff,axis:number[],lower:number,upper:number){
 const dot=(v:number[])=>v.reduce((s,x,k)=>s+x*axis[k],0);
 const clip=(vs:number[][],cut:number,low:boolean)=>{const out:number[][]=[];for(let i=0;i<vs.length;i++){const a=vs[i],b=vs[(i+1)%vs.length],x=dot(a),y=dot(b),inside=low?x<=cut:x>=cut,next=low?y<=cut:y>=cut;if(inside)out.push(a);if(inside!==next){const t=(cut-x)/(y-x);out.push(a.map((v,k)=>v+(b[k]-v)*t));}}return out;};
 const area=(vs:number[][])=>{let sum=0;for(let i=1;i+1<vs.length;i++)sum+=new Triangle(new Vector3(...vs[0]),new Vector3(...vs[i]),new Vector3(...vs[i+1])).getArea();return sum;};
 const result={top:0,bottom:0,side:0};
 for(const f of m.faces){const vs=f.vertices.map(i=>m.vertices[i]),n=new Triangle(...vs.map(v=>new Vector3(...v)) as [Vector3,Vector3,Vector3]).getNormal(new Vector3()),surface=n.z>1-1e-10?'top':n.z<-1+1e-10?'bottom':'side';result[surface]+=area(clip(clip(vs,lower,false),upper,true));}return result;
}
function verify(m:ParsedOff,o:DitherOptions){
 const before=JSON.stringify(m),r=assignPhysicalLinear3d(m,o),a=closedSurface(m),b=closedSurface(r.mesh);
 expect(JSON.stringify(m)).toBe(before);expect(b.area).toBeCloseTo(a.area,6);expect(b.volume).toBeCloseTo(a.volume,6);expect(b.lo).toEqual(a.lo);expect(b.hi).toEqual(a.hi);expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
 // Every emitted triangle remains coplanar and contained in a source triangle.
 const originals=m.faces.map(f=>new Triangle(...f.vertices.map(i=>new Vector3(...m.vertices[i])) as [Vector3,Vector3,Vector3]));
 for(const f of r.mesh.faces){const vs=f.vertices.map(i=>new Vector3(...r.mesh.vertices[i]));expect(originals.some(t=>vs.every(v=>t.closestPointToPoint(v,new Vector3()).distanceTo(v)<1e-7))).toBe(true);}
 const scale=Math.max(...o.axis!.map(Math.abs)),v=o.axis!.map(x=>x/scale),len=Math.hypot(...v),axis=v.map(x=>x/len),values=m.vertices.map(p=>p.reduce((s,x,k)=>s+x*axis[k],0)),lo=Math.min(...values),hi=Math.max(...values),bounds=[lo,...r.recipes.slice(1).map((x,i)=>lo+(hi-lo)*(x.position+r.recipes[i].position)/2),hi];
 const metrics=[];
 for(let z=0;z<r.recipes.length;z++){
  const ref=reference(m,axis,bounds[z],bounds[z+1]);
  for(const surface of ['top','bottom','side'] as const){
   const diagnostic=r.surfaceZones.find(d=>d.zone===z&&d.surface===surface);if(ref[surface]<1e-8){expect(diagnostic?.area??0).toBeLessThan(1e-7);continue;}
   expect(diagnostic).toBeDefined();expect(diagnostic!.area).toBeCloseTo(ref[surface],6);
   const shares:Record<string,number>={};
   for(const f of o.filaments){const painted={vertices:r.mesh.vertices,faces:r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===f.id)},assigned=reference(painted,axis,bounds[z],bounds[z+1])[surface];shares[f.id]=assigned/ref[surface];expect(shares[f.id]).toBeCloseTo(diagnostic!.shares[f.id],7);}
   const deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(r.recipes[z].weights[f.id]??0))));expect(deviation).toBeCloseTo(diagnostic!.deviation,7);if(Object.keys(r.recipes[z].weights).length===1)expect(deviation).toBeLessThan(1e-7);else {expect(deviation).toBeLessThanOrEqual(diagnostic!.maxPatchArea/ref[surface]+1e-7);if(deviation>.03)expect(r.warnings.some(w=>w.includes(`Zone ${z+1} ${surface}: undersampled`))).toBe(true);}
   metrics.push({zone:z,surface,referenceArea:ref[surface],shares,deviation});
  }
 }
 return {r,metrics,geometry:{before:{area:a.area,volume:a.volume,faces:m.faces.length},after:{area:b.area,volume:b.volume,faces:r.mesh.faces.length},lo:a.lo,hi:a.hi}};
}
describe.skipIf(!dir)('XYZ actual WASM surface fixtures',()=>{
for(const name of ['cube','stepped','sphere','hole'])for(const mode of ['smooth','step'] as const)for(const axis of [[0,0,1],[1,1,1],[-1,-2,-3]] as [number,number,number][]){
 it(`actual WASM ${name} ${mode} axis ${axis}`,async()=>{
  const m=fixture(name),o={...options(),mode,axis},result=verify(m,o),r=result.r;
  expect(assignPhysicalDither(m,o)).toEqual(r);expect(assignPhysicalDither(m,o)).toEqual(r);
  const label=name+'-'+mode+'-'+axis.join('_');save(name+'-triangulated-source.off',off(m));save(label+'-metrics.json',JSON.stringify({options:o,...result, r:undefined,recipes:r.recipes,surfaceZones:r.surfaceZones,surfaceStrata:r.surfaceStrata,warnings:r.warnings},null,2));
  save(label+'-unsliced.3mf',new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,label,r).arrayBuffer()));
 },300000);
}
it('each resolved cube wall balances its own true bands without compensation from other walls',()=>{
 // Evaluate each ORIGINAL cube face plane independently; no implementation
 // stratum IDs, normal bins, patches or diagnostic shares in the reference.
 const m=fixture();
 for(const axis of [[0,0,1],[1,1,1],[-1,-2,-3]] as [number,number,number][]){
  const o={...options(),axis},r=assignPhysicalLinear3d(m,o),len=Math.hypot(...axis),unit=axis.map(x=>x/len),values=m.vertices.map(v=>v.reduce((s,x,k)=>s+x*unit[k],0)),lo=Math.min(...values),span=Math.max(...values)-lo,bounds=[lo,...r.recipes.slice(1).map((x,i)=>lo+span*(x.position+r.recipes[i].position)/2),lo+span];
  for(let dim=0;dim<3;dim++)for(const plane of [Math.min(...m.vertices.map(v=>v[dim])),Math.max(...m.vertices.map(v=>v[dim]))]){
   const onPlane=(mesh:ParsedOff)=>({...mesh,faces:mesh.faces.filter(f=>f.vertices.every(i=>Math.abs(mesh.vertices[i][dim]-plane)<1e-8))});
   for(let z=0;z<r.recipes.length;z++){
    const sum=(mesh:ParsedOff)=>Object.values(reference(mesh,unit,bounds[z],bounds[z+1])).reduce((s,x)=>s+x,0),area=sum(onPlane(m));if(area<1e-8)continue;
    const deviations=o.filaments.map(f=>Math.abs(sum(onPlane({...r.mesh,faces:r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===f.id)}))/area-(r.recipes[z].weights[f.id]??0)));
    // Ten nominal patches of occupied area are a conservative test resolution,
    // not a product acceptance threshold. Smaller patches remain in the mesh.
    if(area>=10*r.pitch*r.pitch)expect(Math.max(...deviations)).toBeLessThan(.05);
   }
  }
  if(axis[0]===1){expect(r.warnings.some(w=>w.includes('0.945 mm²')&&w.includes('50.00'))).toBe(true);}
 }
});
it.skipIf(!process.env.G52_XYZ_PREIMAGE_ROOT)('requested Stepped recipes and unchanged Smooth geometry against preimage',async()=>{
 const prior=await import(process.env.G52_XYZ_PREIMAGE_ROOT+'/src/lib/gradient/physicalLinear3d.ts');
 const results=[];
 for(const name of ['cube','stepped','sphere','hole'])for(const axis of [[0,0,1],[1,1,1],[-1,-2,-3]] as [number,number,number][])for(const reverse of [false,true]){
  const m=fixture(name),o={...options(),axis,reverse};
  for(const stops of [o.stops,[{position:0,filamentId:'blue'},{position:.2,filamentId:'white'},{position:.73,filamentId:'blue'},{position:1,filamentId:'red'}]]){
   const step={...o,stops,mode:'step' as const},b=assignPhysicalLinear3d(m,step);expect(b.recipes).toHaveLength(step.steps);
   const pure={...step,steps:stops.length},pureBefore=prior.assignPhysicalLinear3d(m,pure),pureAfter=assignPhysicalLinear3d(m,pure);
   expect(pureAfter.mesh).toEqual(pureBefore.mesh);expect(pureAfter.faceFilamentIds).toEqual(pureBefore.faceFilamentIds);expect(pureAfter.recipes).toEqual(pureBefore.recipes);
   const smooth={...o,stops},before=prior.assignPhysicalLinear3d(m,smooth),after=assignPhysicalLinear3d(m,smooth);
   expect(after.mesh.vertices).toEqual(before.mesh.vertices);expect(after.mesh.faces.map(f=>f.vertices)).toEqual(before.mesh.faces.map((f:{vertices:number[]})=>f.vertices));expect(after.recipes).toEqual(before.recipes);expect(after.filaments).toEqual(before.filaments);expect(after.pitch).toBe(before.pitch);
   results.push({name,axis,reverse,stops,steppedRecipeCount:true,smoothGeometryByteIdentical:true,faces:after.mesh.faces.length});
  }
 }
 save('slice-invariants.json',JSON.stringify(results,null,2));
},300000);
it('reverse, repeated/nonuniform explicit stops, same RGB and requested Stepped mix counts',()=>{
 const m=fixture('stepped');for(const reverse of [false,true])for(const mode of ['smooth','step'] as const){const o=options();o.reverse=reverse;o.mode=mode;o.axis=[1,1,1];o.stops=[{position:0,filamentId:'blue'},{position:.2,filamentId:'white'},{position:.73,filamentId:'blue'},{position:1,filamentId:'red'}];o.filaments.forEach(f=>f.color='#AAAAAA');const {r}=verify(m,o);if(mode==='step'){const b=assignPhysicalLinear3d(m,{...o,steps:o.steps+1});expect(b.recipes).toHaveLength(o.steps+1);expect(b.mesh).not.toEqual(r.mesh);}}
});
it('deterministic preview and export triangle IDs, worker dispatch and 16 slot export guard',async()=>{
 const o=options();o.filaments.forEach(f=>f.color='#AAAAAA');o.axis=[1,1,1];const m=fixture(),r=assignPhysicalLinear3d(m,o),preview=buildPhysicalPreview(r);
 for(const spool of preview.children){const coords:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const p=obj.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3)coords.push([0,1,2].flatMap(k=>[p.getX(i+k),p.getY(i+k),p.getZ(i+k)]));}});expect(coords).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}disposeColoredGroup(preview);
 const xml=new TextDecoder().decode(unzipSync(new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'XYZ identities',r).arrayBuffer()))['3D/3dmodel.model']),ts=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(ts).toHaveLength(r.mesh.faces.length);ts.forEach((t,i)=>{expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(t[4])).toBe(o.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]));});
 const worker={postMessage:vi.fn(),onmessage:null as unknown as (e:{data:{source:Blob;options:DitherOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);
 try{await import('./physicalRingsWorker');const source=new Blob([off(m)]);await worker.onmessage({data:{source,options:o,title:'XYZ'}});expect(worker.postMessage.mock.calls[0][0].result).toEqual(r);expect(worker.postMessage.mock.calls[0][0].blob).toBeInstanceOf(Blob);worker.postMessage.mockClear();await worker.onmessage({data:{source,options:{...o,filaments:Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'})),stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f16'}]},title:'guard'}});expect(worker.postMessage.mock.calls[0][0].blob).toBeNull();expect(worker.postMessage.mock.calls[0][0].exportIssue).toMatch(/16/);}finally{vi.unstubAllGlobals();}
});
it('fail closed: zero/invalid axis, open/degenerate/inward geometry, work and triangle budget, missing anchors',()=>{
 const m=fixture(),o=options();for(const axis of [[0,0,0],[NaN,0,1],[Infinity,0,1]])expect(()=>assignPhysicalDither(m,{...o,axis:axis as [number,number,number]})).toThrow();
 for(const budget of [0,12,250001])expect(()=>assignPhysicalLinear3d(m,o,budget)).toThrow(/budget/);
 for(const bad of [{...m,faces:m.faces.slice(1)},{...m,faces:[...m.faces,{vertices:[0,0,1] as [number,number,number],color:null}]},{...m,faces:m.faces.map(f=>({...f,vertices:f.vertices.slice().reverse() as [number,number,number]}))}])expect(()=>assignPhysicalDither(bad,o)).toThrow();
 expect(()=>assignPhysicalLinear3d(m,{...o,ditherPitch:.1})).toThrow();expect(()=>assignPhysicalLinear3d(m,{...o,profile:{...o.profile,layerHeight:2},ditherPitch:1.68})).toThrow();
 expect(()=>assignPhysicalLinear3d(m,{...o,stops:[{position:0,filamentId:'missing'},{position:1,filamentId:'red'}]})).toThrow();
 expect(()=>assignPhysicalLinear3d(m,{...o,stops:[{position:0,filamentId:'blue'},{position:Number.MIN_VALUE,filamentId:'white'},{position:1,filamentId:'red'}]})).toThrow();
 expect(()=>assignPhysicalLinear3d({...m,vertices:m.vertices.map(v=>v.map(x=>x*100) as [number,number,number])},o)).toThrow(/budget/);
 for(const axis of [[0,0,Number.MIN_VALUE],[Number.MAX_VALUE,Number.MAX_VALUE,Number.MAX_VALUE],[Number.MAX_VALUE,Number.MAX_VALUE,0]] as [number,number,number][])expect(assignPhysicalLinear3d(m,{...o,axis,mode:'step'}).mesh.faces.length).toBeGreaterThan(12);
});
it('nozzle, line width, layer height and explicit pitch retain physical resolution controls',()=>{
 const o={...options(),axis:[1,1,1] as [number,number,number],profile:{nozzle:.6,lineWidth:.65,layerHeight:.3}},before=JSON.stringify(o),r=assignPhysicalLinear3d(fixture(),o);
 expect(JSON.stringify(o)).toBe(before);expect(r.minimumNominalWidth).toBe(1.3);expect(r.pitch).toBe(2.6);
 const coarser=assignPhysicalLinear3d(fixture(),{...o,ditherPitch:3.2});expect(coarser.pitch).toBe(3.2);expect(coarser.mesh.faces.length).toBeLessThan(r.mesh.faces.length);
 expect(()=>assignPhysicalLinear3d(fixture(),{...o,ditherPitch:1.2})).toThrow(/pitch/);
});
it('undersampled geometry is explicitly reported without changing settings or losing geometry',()=>{const o=options();o.stops=[{position:0,filamentId:'blue'},{position:.01,filamentId:'white'},{position:1,filamentId:'red'}];const r=assignPhysicalLinear3d(fixture(),o);expect(r.warnings.some(w=>w.includes('unresolved'))).toBe(true);expect(r.warnings.some(w=>w.includes('minimum'))).toBe(true);expect(r.warnings.some(w=>w.includes('internal volume'))).toBe(true);});
it.skipIf(!process.env.G52_XYZ_PREIMAGE_ROOT)('all accepted planar Dither paths byte-identical to saved current preimage',async()=>{
 const root=process.env.G52_XYZ_PREIMAGE_ROOT;if(!root)throw Error('Preimage required');const prior=await import(root+'/src/lib/gradient/physicalDither.ts');
 // Flatten this TEST fixture only, to exercise the accepted extrusion route.
 const m=fixture();m.vertices=m.vertices.map(v=>[v[0],v[1],v[2]/9]);const results=[];
 for(const kind of ['linear','radial','circular'] as const)for(const mode of ['smooth'] as const)for(const reverse of [false,true]){const o={...options(),kind,mode,reverse,axis:(kind==='linear'?[1,.4,0]:[0,0,1]) as [number,number,number]};const a=prior.assignPhysicalDither(m,o),b=assignPhysicalDither(m,o);expect(JSON.stringify(b)).toBe(JSON.stringify(a));results.push({kind,mode,reverse,faces:b.mesh.faces.length,byteIdentical:true});}const beforeRings=await import(root+'/src/lib/gradient/physicalRings.ts'),beforeLines=await import(root+'/src/lib/gradient/physicalLines.ts');
 const ro={...options(),kind:'radial' as const,pattern:'rings' as const,steps:5},lr={...ro,kind:'linear' as const,pattern:'lines' as const,axis:[1,.4,0] as [number,number,number]};
 expect(JSON.stringify(assignPhysicalRings(m,ro))).toBe(JSON.stringify(beforeRings.assignPhysicalRings(m,ro)));expect(JSON.stringify(assignPhysicalLines(m,lr))).toBe(JSON.stringify(beforeLines.assignPhysicalLines(m,lr)));
 save('accepted-planar-preimage.json',JSON.stringify({dither:results,ringsByteIdentical:true,linesByteIdentical:true},null,2));
});

it('rejects intersecting/overlapping shells and inward disconnected shells, allows real cavities',()=>{
 const a=closedSurface(fixture()).mesh,combine=(b:ParsedOff):ParsedOff=>({vertices:[...a.vertices,...b.vertices],faces:[...a.faces,...b.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+a.vertices.length) as [number,number,number]}))]});
 const shifted=(offset:number,scale=1,inward=false):ParsedOff=>({vertices:a.vertices.map(v=>v.map(x=>x*scale+offset) as [number,number,number]),faces:a.faces.map(f=>({...f,vertices:(inward?f.vertices.slice().reverse():f.vertices.slice()) as [number,number,number]}))});
 const o={...options(),mode:'step' as const};
 expect(()=>assignPhysicalLinear3d(combine(shifted(5)),o)).toThrow(/intersect/);
 expect(()=>assignPhysicalLinear3d(combine(shifted(0,1)),o)).toThrow();
 expect(()=>assignPhysicalLinear3d(combine(shifted(40,.5,true)),o)).toThrow(/orientation/);
 expect(()=>assignPhysicalLinear3d(combine(shifted(4,.25)),o)).toThrow(/nesting/);
 const cavity=combine(shifted(4,.25,true));expect(assignPhysicalLinear3d(cavity,o).faceFilamentIds).toContain('white');
});

});
