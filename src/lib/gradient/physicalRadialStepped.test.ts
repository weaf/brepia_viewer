import {it,expect,vi} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Shape,Path,ExtrudeGeometry,Mesh} from 'three';
import {unzipSync} from 'fflate';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {assignPhysicalRings} from './physicalRings';
import {assignPhysicalLines} from './physicalLines';
import {parsePhysicalOff} from './physicalOff';
import {occupiedRadialArea} from './radialAdaptive';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
import type {ParsedOff} from '../../utils/offParser';
const evidence=process.env.G52_EVIDENCE;
const save=(name:string,data:string|Uint8Array)=>{if(evidence)writeFileSync(evidence+'/'+name,data);};
const options=():DitherOptions=>({kind:'radial',pattern:'dither',mode:'step',filaments:[{id:'real-blue',color:'#164FCA'},{id:'real-white',color:'#FFFFFF'},{id:'real-red',color:'#D73739'}],stops:[{position:0,filamentId:'real-blue'},{position:.5,filamentId:'real-white'},{position:1,filamentId:'real-red'}],steps:3,reverse:false,centerOffset:[0,0,0],ditherPitch:2,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
const wasm=()=>parsePhysicalOff(readFileSync(process.env.G52_STEPPED_OFF_FIXTURE!,'utf8'));
function fixture(annulus=false):ParsedOff{
 const s=new Shape();
 if(annulus){for(let i=0;i<96;i++){const t=2*Math.PI*i/96;if(i===0)s.moveTo(40,0);else s.lineTo(40*Math.cos(t),40*Math.sin(t));}s.closePath();const h=new Path();for(let i=95;i>=0;i--){const t=2*Math.PI*i/96;if(i===95)h.moveTo(12*Math.cos(t),12*Math.sin(t));else h.lineTo(12*Math.cos(t),12*Math.sin(t));}h.closePath();s.holes.push(h);}
 else {s.moveTo(-40,-30);s.lineTo(40,-30);s.lineTo(40,30);s.lineTo(-40,30);s.closePath();const h=new Path();h.moveTo(-10,-7);h.lineTo(-10,7);h.lineTo(10,7);h.lineTo(10,-7);h.closePath();s.holes.push(h);}
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return m;
}
const volume=(m:ParsedOff)=>m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
const topArea=(m:ParsedOff,top:number)=>m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+(a[2]===top&&b[2]===top&&c[2]===top?((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2:0);},0);
function verify(m:ParsedOff,o:DitherOptions){
 const pre=JSON.stringify(m),r=assignPhysicalDither(m,o),d=r.radial!,top=Math.max(...m.vertices.map(v=>v[2]));expect(JSON.stringify(m)).toBe(pre);expect(assignPhysicalDither(m,o)).toEqual(r);expect(r.cells).toEqual([]);expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
 expect(volume(r.mesh)).toBeCloseTo(volume(m),6);expect(topArea(r.mesh,top)).toBeCloseTo(topArea(m,top),6);
 const edges=new Map<string,{n:number;b:number}>();for(const f of r.mesh.faces)for(let k=0;k<3;k++){const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),e=edges.get(key)??{n:0,b:0};e.n++;e.b+=a<b?1:-1;edges.set(key,e);}expect([...edges.values()].every(e=>e.n===2&&e.b===0)).toBe(true);
 for(let k=0;k<3;k++)for(const sign of [-1,1])expect(Math.max(...r.mesh.vertices.map(v=>sign*v[k]))).toBeCloseTo(Math.max(...m.vertices.map(v=>sign*v[k])),9);
 // Independent true disk intersections on the painted surface, never cell groups.
 const at=occupiedRadialArea(m,d.center,top);for(const [i,z] of d.zones.entries()){
  expect(z.area).toBeCloseTo(at(z.hi)-at(z.lo),7);
  let error=0;for(const f of o.filaments){const a=occupiedRadialArea({vertices:r.mesh.vertices,faces:r.mesh.faces.filter((_,j)=>r.faceFilamentIds[j]===f.id)},d.center,top),share=(a(z.hi)-a(z.lo))/z.area;expect(z.shares[f.id]??0).toBeCloseTo(share,7);error=Math.max(error,Math.abs(share-(r.recipes[i].weights[f.id]??0)));}
  expect(z.deviation).toBeCloseTo(error,8);expect(error).toBeLessThanOrEqual(.02);
 }
 return r;
}
it.skipIf(!process.env.G52_STEPPED_OFF_FIXTURE)('actual WASM cylinder, same 80 x 2 mm / three stops / 2 mm pitch, before and after',async()=>{
 const m=wasm(),o=options(),r=verify(m,o);expect(m.faces).toHaveLength(380);
 expect(r.radial!.zones.map(z=>z.lo)).toEqual([0,expect.closeTo(10,3),expect.closeTo(30,3)]);
 // Independent analytic areas for circles wholly within the polygon disk.
 expect(r.radial!.zones[0].area).toBeCloseTo(Math.PI*r.radial!.zones[0].hi**2,6);
 expect(r.radial!.zones[1].area).toBeCloseTo(Math.PI*(r.radial!.zones[1].hi**2-r.radial!.zones[1].lo**2),6);
 const root=process.env.G52_STEPPED_PREIMAGE_ROOT;
 const prior=root?(await import(root+'/src/lib/gradient/physicalDither.ts')).assignPhysicalDither(m,o):null;
 if(prior)expect(Math.max(...prior.radial!.zones.map((z:{deviation:number})=>z.deviation))).toBeGreaterThan(.13);
 const bytes=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Radial Stepped true midpoint cylinder',r).arrayBuffer());save('wasm-cylinder-radial-stepped-unsliced.3mf',bytes);
 save('wasm-cylinder-before-after.json',JSON.stringify({options:o,sourceFaces:m.faces.length,before:prior?{faces:prior.mesh.faces.length,radial:prior.radial}:null,after:{faces:r.mesh.faces.length,radial:r.radial},volumeBefore:volume(m),volumeAfter:volume(r.mesh),topAreaBefore:topArea(m,2),topAreaAfter:topArea(r.mesh,2),warnings:r.warnings,exportSha256:createHash('sha256').update(bytes).digest('hex')},null,2));
 save('actual-wasm-cylinder.off',readFileSync(process.env.G52_STEPPED_OFF_FIXTURE!,'utf8'));
});
for(const annulus of [false,true])for(const reverse of [false,true])it(`true radial midpoint normalization, holes/annulus=${annulus}, reverse=${reverse}, repeat and nonuniform stops`,()=>{
 const o=options();o.reverse=reverse;o.centerOffset=annulus?[0,0,0]:[7,-4,0];o.filaments.pop();o.steps=4;o.stops=[{position:0,filamentId:'real-blue'},{position:.2,filamentId:'real-white'},{position:.67,filamentId:'real-blue'},{position:1,filamentId:'real-white'}];const m=fixture(annulus),r=verify(m,o);
 if(annulus){const minRadius=12*Math.cos(Math.PI/96),maxRadius=Math.max(...m.vertices.map(v=>Math.hypot(v[0],v[1])));expect(r.radial!.zones[0].lo).toBeCloseTo(minRadius,5);const positions=reverse?[0,.33,.8,1]:[0,.2,.67,1];for(let z=0;z<3;z++)expect(r.radial!.zones[z].hi).toBeCloseTo(minRadius+(maxRadius-minRadius)*(positions[z]+positions[z+1])/2,5);}
 save(`hole-${annulus}-reverse-${reverse}.json`,JSON.stringify({options:o,faces:r.mesh.faces.length,radial:r.radial,warnings:r.warnings},null,2));
// The annulus repeats expensive exact mesh and disk-intersection checks.
},annulus?30000:5000);

it('center outside the footprint uses closest occupied radius, not zero or vertex minimum',()=>{
 const m=fixture(),o={...options(),centerOffset:[55,-10,0] as [number,number,number]},r=verify(m,o);
 expect(r.radial!.zones[0].lo).toBeCloseTo(15,8);
 const maxRadius=Math.max(...m.vertices.map(v=>Math.hypot(v[0]-55,v[1]+10)));
 expect(r.radial!.zones[0].hi).toBeCloseTo(15+(maxRadius-15)/4,8);
});

it('pure radial anchors retain geometry across pitch; extra steps create mix recipes',()=>{
 const m=fixture(),o=options(),a=assignPhysicalDither(m,o),b=assignPhysicalDither(m,{...o,ditherPitch:10000});expect(a.mesh).toEqual(b.mesh);expect(a.faceFilamentIds).toEqual(b.faceFilamentIds);expect(a.radial).toEqual(b.radial);expect(a.recipes).toEqual(b.recipes);const small={...m,vertices:m.vertices.map(v=>v.map(x=>x/3) as [number,number,number])};const mixed=assignPhysicalDither(small,{...o,steps:4});expect(mixed.recipes).toHaveLength(4);expect(mixed.recipes.some(r=>Object.keys(r.weights).length===2)).toBe(true);
},300000);
it('explicit budget/unsupported states, no lost minimum features',()=>{
 const m=fixture(),o=options();for(const budget of [12,500,250001])expect(()=>assignPhysicalDither(m,o,budget)).toThrow(/budget/);
 for(const patch of [{centerOffset:[0,0,1]},{ditherPitch:.5}] as Partial<DitherOptions>[])expect(()=>assignPhysicalDither(m,{...o,...patch})).toThrow();expect(()=>assignPhysicalDither({...m,faces:m.faces.slice(1)},o)).toThrow();
 o.steps=4;o.stops=[{position:0,filamentId:'real-blue'},{position:.01,filamentId:'real-white'},{position:.02,filamentId:'real-red'},{position:1,filamentId:'real-blue'}];const r=assignPhysicalDither(fixture(true),o);expect(r.warnings.some(w=>w.includes('minimum printable features are unresolved'))).toBe(true);
});
it('exact duplicate-RGB preview/export IDs and worker dispatch with 16 slot guard',async()=>{
 const m=fixture(),o=options();o.filaments.forEach(f=>f.color='#AAAAAA');const r=verify(m,o),p=buildPhysicalPreview(r);
 for(const spool of p.children){const coords:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const v=obj.geometry.getAttribute('position');for(let i=0;i<v.count;i+=3)coords.push([0,1,2].flatMap(k=>[v.getX(i+k),v.getY(i+k),v.getZ(i+k)]));}});expect(coords).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}disposeColoredGroup(p);
 const data=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Radial Stepped hole',r).arrayBuffer()),xml=new TextDecoder().decode(unzipSync(data)['3D/3dmodel.model']),ts=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(ts).toHaveLength(r.mesh.faces.length);ts.forEach((t,i)=>{expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(t[4])).toBe(o.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]));});save('hole-radial-stepped-unsliced.3mf',data);
 const postMessage=vi.fn(),worker={postMessage,onmessage:null as unknown as (e:{data:{source:Blob;options:DitherOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);try{await import('./physicalRingsWorker');const source=new Blob(['OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')]);await worker.onmessage({data:{source,options:o,title:'radial'}});expect(postMessage.mock.calls[0][0].result).toEqual(r);expect(postMessage.mock.calls[0][0].blob).toBeInstanceOf(Blob);postMessage.mockClear();await worker.onmessage({data:{source,options:{...o,steps:2,filaments:Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'})),stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f16'}]},title:'guard'}});expect(postMessage.mock.calls[0][0].blob).toBeNull();expect(postMessage.mock.calls[0][0].exportIssue).toMatch(/16/);}finally{vi.unstubAllGlobals();}
// Several complete Dither builds, mesh checks and ZIP exports can exceed 5 s on shared CI runners.
},300000);
it.skipIf(!process.env.G52_STEPPED_PREIMAGE_ROOT)('accepted paths retain byte-identical full assignments against preimage',async()=>{
 const root=process.env.G52_STEPPED_PREIMAGE_ROOT!,before=await import(root+'/src/lib/gradient/physicalDither.ts'),rings=await import(root+'/src/lib/gradient/physicalRings.ts'),lines=await import(root+'/src/lib/gradient/physicalLines.ts'),m=fixture(),results=[];
 for(const kind of ['linear','circular','radial'] as const)for(const mode of ['smooth','step'] as const)for(const reverse of [false,true]){
  const o={...options(),kind,mode,reverse,axis:(kind==='linear'?[1,.4,0]:[0,0,1]) as [number,number,number],steps:mode==='step'?options().stops.length:7,ditherPitch:1.68};const a=before.assignPhysicalDither(m,o),b=assignPhysicalDither(m,o);
  if(mode==='smooth')expect(JSON.stringify(b)).toBe(JSON.stringify(a));else {expect(b.mesh).toEqual(a.mesh);expect(b.faceFilamentIds).toEqual(a.faceFilamentIds);expect(b.recipes).toEqual(a.recipes);}
  results.push({kind,mode,reverse,faces:b.mesh.faces.length,geometryAndPaintIdentical:true,fullPayloadByteIdentical:mode==='smooth'});
 }
 const ro={...options(),mode:'smooth' as const,pattern:'rings' as const,steps:5};expect(JSON.stringify(assignPhysicalRings(m,ro))).toBe(JSON.stringify(rings.assignPhysicalRings(m,ro)));
 const lo={...ro,kind:'linear' as const,pattern:'lines' as const,axis:[1,.4,0] as [number,number,number]};expect(JSON.stringify(assignPhysicalLines(m,lo))).toBe(JSON.stringify(lines.assignPhysicalLines(m,lo)));save('accepted-path-comparisons.json',JSON.stringify(results,null,2));
});
