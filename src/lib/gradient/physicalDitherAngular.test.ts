import {it,expect,vi} from 'vitest';
import {Shape,Path,ExtrudeGeometry,Mesh} from 'three';
import {writeFileSync,readFileSync} from 'node:fs';
import {unzipSync} from 'fflate';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {circularGradient} from './gradientNonlinearPrototype';
import {linearGradientMesh} from './gradientLinearPrototype';
import {printPalette} from './gradientPalettePrototype';
import {parsePhysicalOff} from './physicalOff';
import {flatMesh} from './physicalRings';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
import type {ParsedOff} from '../../utils/offParser';
const evidence=process.env.G52_ANGULAR_EVIDENCE_DIR;
const save=(name:string,data:string|Uint8Array)=>{if(evidence)writeFileSync(evidence+'/'+name,data);};
function fixture(kind='hole'):ParsedOff{
 const s=new Shape();
 if(kind==='hole'||kind==='rectangle'){
  s.moveTo(-20,-16);s.lineTo(20,-16);s.lineTo(20,16);s.lineTo(-20,16);s.closePath();
  if(kind==='hole'){const h=new Path();h.moveTo(-4,-3);h.lineTo(-4,3);h.lineTo(4,3);h.lineTo(4,-3);h.closePath();s.holes.push(h);}
 }else{
  // Exact polygonal annulus / 300° annular sector; deliberately crosses seam.
  const start=kind==='sector'?-.4:0,end=kind==='sector'?Math.PI*5/3-.4:Math.PI*2;
  for(let i=0;i<(kind==='sector'?97:96);i++){const t=start+(end-start)*i/96,x=20*Math.cos(t),y=20*Math.sin(t);if(i===0)s.moveTo(x,y);else s.lineTo(x,y);}
  if(kind==='sector'){for(let i=96;i>=0;i--){const t=start+(end-start)*i/96;s.lineTo(7*Math.cos(t),7*Math.sin(t));}}
  else {const h=new Path();for(let i=95;i>=0;i--){const t=Math.PI*2*i/96;if(i===95)h.moveTo(7*Math.cos(t),7*Math.sin(t));else h.lineTo(7*Math.cos(t),7*Math.sin(t));}h.closePath();s.holes.push(h);}
  s.closePath();
 }
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false,steps:1}),p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};
 for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return m;
}
const options=():DitherOptions=>({kind:'circular',axis:[0,0,1],rotation:0,pattern:'dither',mode:'smooth',filaments:[{id:'real-A',color:'#AAAAAA'},{id:'real-B',color:'#AAAAAA'},{id:'real-C',color:'#AAAAAA'}],stops:[{position:0,filamentId:'real-A'},{position:.5,filamentId:'real-B'},{position:1,filamentId:'real-C'}],steps:7,reverse:false,centerOffset:[0,0,0],ditherPitch:1.68,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
const topArea=(m:ParsedOff)=>m.faces.reduce((sum,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return sum+(a[2]===2&&b[2]===2&&c[2]===2?((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2:0);},0);
function verify(m:ParsedOff,o:DitherOptions){
 const before=JSON.stringify(m),r=assignPhysicalDither(m,o);expect(JSON.stringify(m)).toBe(before);expect(assignPhysicalDither(m,o)).toEqual(r);
 // Re-run established full closed extrusion geometry/volume/winding validator.
 const edges=new Map<string,{n:number;b:number}>();
 for(const f of r.mesh.faces)for(let k=0;k<3;k++){const a=f.vertices[k],b=f.vertices[(k+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(),e=edges.get(key)??{n:0,b:0};e.n++;e.b+=a<b?1:-1;edges.set(key,e);}
 expect([...edges.values()].every(e=>e.n===2&&e.b===0)).toBe(true);
 const volume=(m:ParsedOff)=>m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
 expect(volume(r.mesh)).toBeCloseTo(volume(m),6);
 for(let k=0;k<3;k++)for(const sign of [-1,1]){const extent=(mesh:ParsedOff)=>mesh.faces.reduce((best,f)=>Math.max(best,...f.vertices.map(i=>sign*mesh.vertices[i][k])),-Infinity);expect(extent(r.mesh)).toBeCloseTo(extent(m),7);}
 expect(topArea(r.mesh)).toBeCloseTo(topArea(m),6);expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
 const d=r.angular!;expect(d.zones.reduce((s,z)=>s+z.area,0)).toBeCloseTo(topArea(m),6);
 // Independent existing ideal angular engine on ORIGINAL footprint. Encoded
 // digital colors identify zones; no assigned-cell information is consulted.
 const ref=circularGradient(flatMesh(m).mesh,d.center,o.axis!,o.rotation??0,r.recipes.map((x,i)=>({position:x.position,color:[i/30,0,0,1]})),250000);
 for(let z=0;z<r.recipes.length;z++){
  const expected=topArea({vertices:ref.vertices,faces:ref.faces.filter(f=>f.color?.[0]===z/30)});
  expect(d.zones[z].area).toBeCloseTo(expected,6);
  const group=r.cells.filter(c=>c.zone===z),max=Math.max(...group.map(c=>c.area));
  for(const [id,w] of Object.entries(r.recipes[z].weights))expect(Math.abs(d.zones[z].shares[id]-w)*expected).toBeLessThanOrEqual(max+1e-6);
  if(Object.keys(r.recipes[z].weights).length===1)expect(d.zones[z].shares[Object.keys(r.recipes[z].weights)[0]]).toBeCloseTo(1,7);
 }
 expect(new Set(r.faceFilamentIds)).toEqual(new Set(o.stops.map(s=>s.filamentId)));
 return r;
}
for(const shape of ['annulus','sector','hole','rectangle'])for(const mode of ['smooth','step'] as const)it(`true angular zones and geometry: ${shape} ${mode}`,()=>{
 const o={...options(),mode,rotation:17,reverse:shape==='sector',centerOffset:(shape==='hole'?[1,-1,0]:[0,0,0]) as [number,number,number]};
 const m=fixture(shape),r=verify(m,o);if(shape==='annulus')for(const z of r.angular!.zones)expect(z.area).toBeCloseTo(topArea(m)*(z.hi-z.lo),5);save(shape+'-'+mode+'-input.off','OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n'));save(shape+'-'+mode+'-metrics.json',JSON.stringify({options:o,sourceFaces:m.faces.length,faces:r.mesh.faces.length,cells:r.cells.length,recipes:r.recipes,angular:r.angular,warnings:r.warnings},null,2));
});
it('Stepped uses requested recipes and preserves explicit pure anchors; Smooth retains mix weights',()=>{
 for(const kind of ['linear','radial','circular'] as const){
  const o={...options(),kind,axis:(kind==='linear'?[1,.4,0]:[0,0,1]) as [number,number,number],mode:'step' as const},m=fixture();
  const a=assignPhysicalDither(m,{...o,steps:3}),b=assignPhysicalDither(m,{...o,steps:4});
  expect(a.recipes).toHaveLength(3);expect(b.recipes).toHaveLength(4);expect(a.recipes.every(r=>Object.keys(r.weights).length===1)).toBe(true);expect(b.recipes.some(r=>Object.keys(r.weights).length===2)).toBe(true);expect(b.mesh).not.toEqual(a.mesh);
  if(kind==='linear'){const palette=printPalette(o.stops.map((s,i)=>({position:s.position,color:[i/3,0,0,1] as [number,number,number,number]})),3,'step'),ref=linearGradientMesh(flatMesh(m).mesh,o.axis,palette);for(let i=0;i<3;i++)expect(topArea({vertices:a.mesh.vertices,faces:a.mesh.faces.filter((_,j)=>a.faceFilamentIds[j]===o.stops[i].filamentId)})).toBeCloseTo(topArea({vertices:ref.vertices,faces:ref.faces.filter(f=>f.color?.[0]===i/3)}),6);}
  const smooth=assignPhysicalDither(m,{...o,mode:'smooth'});expect(smooth.recipes).toHaveLength(7);expect(smooth.recipes.some(r=>Object.keys(r.weights).length===2)).toBe(true);
 }
},300000);
it('two spools, repeated stops, negative normal, reverse and full rotation equivalence',()=>{
 const o=options();o.filaments.pop();o.stops[2].filamentId='real-A';o.reverse=true;o.axis=[0,0,-2];o.rotation=31;
 verify(fixture(),o);const a=assignPhysicalDither(fixture(),o),b=assignPhysicalDither(fixture(),{...o,rotation:391});expect(b.angular!.zones.map(z=>z.area)).toEqual(expect.arrayContaining(a.angular!.zones.map(z=>expect.closeTo(z.area,6))));
});
it('guards invalid direction, missing zones, open mesh and budget; accepts 3D and warns slivers',()=>{
 const o=options(),m=fixture();for(const patch of [{axis:[0,0,0]},{axis:[NaN,1,1]},{rotation:NaN},{ditherPitch:.5},{mode:'invalid'}] as Partial<DitherOptions>[])expect(()=>assignPhysicalDither(m,{...o,...patch})).toThrow();
 expect(()=>assignPhysicalDither(m,{...o,centerOffset:[100,0,0]})).toThrow(/zone.*(no|occupied)/i);
 expect(()=>assignPhysicalDither({...m,faces:m.faces.slice(1)},o)).toThrow();expect(()=>assignPhysicalDither({...m,vertices:m.vertices.map(v=>[v[0],v[1],v[2]*20])},o)).not.toThrow();
 for(const patch of [{axis:[1,0,0]},{axis:[0,1,1]},{centerOffset:[0,0,1]}] as Partial<DitherOptions>[])expect(()=>assignPhysicalDither(m,{...o,...patch})).not.toThrow();
 for(const n of [12,250001])expect(()=>assignPhysicalDither(m,o,n)).toThrow(/budget/);
 const r=assignPhysicalDither(fixture('rectangle'),{...o,ditherPitch:30,steps:9});expect(r.warnings.some(w=>w.includes('undersampled'))).toBe(true);expect(r.warnings.some(w=>w.includes('center axis has zero area'))).toBe(true);
},300000);
it('exact preview/export real IDs, 16 slot guard, retained unsliced angular fixture',async()=>{
 const r=verify(fixture(),{...options(),rotation:23,reverse:true}),p=buildPhysicalPreview(r);
 for(const spool of p.children){const coords:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const v=obj.geometry.getAttribute('position');for(let i=0;i<v.count;i+=3)coords.push([0,1,2].flatMap(k=>[v.getX(i+k),v.getY(i+k),v.getZ(i+k)]));}});expect(coords).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}disposeColoredGroup(p);
 const bytes=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Circular Spatial Dither',r).arrayBuffer()),xml=new TextDecoder().decode(unzipSync(bytes)['3D/3dmodel.model']),ts=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(ts).toHaveLength(r.mesh.faces.length);ts.forEach((t,i)=>{expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(t[4])).toBe(r.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]));});save('circular-hole-unsliced.3mf',bytes);
 expect(physicalPaintExportIssue(Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'})))).toMatch(/16/);
 const step=assignPhysicalDither(fixture(),{...options(),mode:'step'});save('circular-stepped-hole-unsliced.3mf',new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(step.mesh,'Circular Stepped',step).arrayBuffer()));
});
it.skipIf(!process.env.G52_PREIMAGE_ROOT)('Linear/Smooth and Radial/Smooth byte-identical assignment to saved preimage',async()=>{
 const {assignPhysicalDither:before}=await import(process.env.G52_PREIMAGE_ROOT!+'/src/lib/gradient/physicalDither.ts');
 const results=[];
 for(const kind of ['linear','radial'] as const)for(const reverse of [false,true])for(const repeat of [false,true]){
  const o={...options(),kind,reverse,axis:[1,.4,0] as [number,number,number]};if(repeat){o.filaments.pop();o.stops[2].filamentId='real-A';}
  const a=before(fixture(),o),b=assignPhysicalDither(fixture(),o);
  expect(b.mesh).toEqual(a.mesh);expect(b.faceFilamentIds).toEqual(a.faceFilamentIds);expect(b.cells).toEqual(a.cells);expect(b.recipes).toEqual(a.recipes);expect(b.radial).toEqual(a.radial);results.push({kind,reverse,repeat,faces:b.mesh.faces.length,cells:b.cells.length,identical:true});
 }save('preimage-comparisons.json',JSON.stringify(results,null,2));
});

it('two explicit stops, exact seam/grid alignment, nonuniform and repeated anchors',()=>{
 const o=options();o.filaments.pop();o.stops=[{position:0,filamentId:'real-A'},{position:1,filamentId:'real-B'}];o.steps=5;
 for(const rotation of [0,90,-45])for(const mode of ['step','smooth'] as const)verify(fixture(),{...o,rotation,mode,ditherPitch:2});
 o.stops=[{position:0,filamentId:'real-A'},{position:.2,filamentId:'real-B'},{position:.65,filamentId:'real-A'},{position:1,filamentId:'real-B'}];o.steps=8;verify(fixture(),{...o,rotation:13,reverse:true});
});
it('actual worker dispatch handles Circular/Stepped and slot refusal, preserves rotation',async()=>{
 const postMessage=vi.fn(),worker={postMessage,onmessage:null as unknown as (e:{data:{source:Blob;options:DitherOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);
 try{
  await import('./physicalRingsWorker');const m=fixture(),source=new Blob(['OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')]);
  const o={...options(),rotation:41,mode:'step' as const};await worker.onmessage({data:{source,options:o,title:'angular-worker'}});
  const payload=postMessage.mock.calls[0][0];expect(payload.error).toBeUndefined();expect(payload.result).toEqual(assignPhysicalDither(m,o));expect(payload.blob).toBeInstanceOf(Blob);
  postMessage.mockClear();await worker.onmessage({data:{source,options:{...o,filaments:Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'})),stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f16'}],steps:3},title:'slot-guard'}});expect(postMessage.mock.calls[0][0].blob).toBeNull();expect(postMessage.mock.calls[0][0].exportIssue).toMatch(/16/);
 }finally{vi.unstubAllGlobals();}
});

it.skipIf(!process.env.G52_ANGULAR_OFF_FIXTURE)('retained actual browser WASM polygon cylinder, Circular and Stepped unsliced exports',async()=>{
 const source=readFileSync(process.env.G52_ANGULAR_OFF_FIXTURE!,'utf8'),m=parsePhysicalOff(source);expect(m.faces).toHaveLength(380);
 for(const mode of ['smooth','step'] as const){const o={...options(),mode,rotation:37,reverse:true,centerOffset:[2,-1,0] as [number,number,number]},r=verify(m,o);save('wasm-cylinder-'+mode+'-unsliced.3mf',new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'WASM Circular '+mode,r).arrayBuffer()));save('wasm-cylinder-'+mode+'-metrics.json',JSON.stringify({options:o,sourceFaces:m.faces.length,faces:r.mesh.faces.length,cells:r.cells.length,angular:r.angular,warnings:r.warnings},null,2));}
 save('actual-wasm-cylinder.off',source);
});
