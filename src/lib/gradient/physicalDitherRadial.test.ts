import {it,expect,vi} from 'vitest';
import {Shape,Path,ExtrudeGeometry,Mesh} from 'three';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {occupiedRadialArea} from './radialAdaptive';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
import type {ParsedOff} from '../../utils/offParser';
const evidence=process.env.G52_RADIAL_EVIDENCE_DIR;
function save(name:string,data:string|Uint8Array){if(evidence)writeFileSync(evidence+'/'+name,data);}
function fromGeometry(g:ExtrudeGeometry|ReturnType<STLLoader['parse']>):ParsedOff{
 const p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};
 for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return m;
}
function fixture(hole=false){const s=new Shape();s.moveTo(-40,-30);s.lineTo(40,-30);s.lineTo(40,30);s.lineTo(-40,30);s.closePath();if(hole){const p=new Path();p.moveTo(-9,-7);p.lineTo(-9,7);p.lineTo(9,7);p.lineTo(9,-7);p.closePath();s.holes.push(p);}return fromGeometry(new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}));}
const options=():DitherOptions=>({kind:'radial',pattern:'dither',mode:'smooth',filaments:[{id:'spool-red',color:'#AAAAAA'},{id:'spool-white',color:'#AAAAAA'},{id:'spool-blue',color:'#AAAAAA'}],stops:[{position:0,filamentId:'spool-red'},{position:.5,filamentId:'spool-white'},{position:1,filamentId:'spool-blue'}],steps:7,reverse:false,centerOffset:[0,0,0],ditherPitch:1.68,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
function volume(m:ParsedOff){return m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);}
function verify(m:ParsedOff,o:DitherOptions){
 const before=JSON.stringify(m),r=assignPhysicalDither(m,o),d=r.radial!;
 expect(JSON.stringify(m)).toBe(before);expect(assignPhysicalDither(m,o)).toEqual(r);
 expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);expect(volume(r.mesh)).toBeCloseTo(volume(m),6);
 const edges=new Map<string,{n:number;b:number}>();for(const f of r.mesh.faces)for(let k=0;k<3;k++){const a=f.vertices[k],b=f.vertices[(k+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(),e=edges.get(key)??{n:0,b:0};e.n++;e.b+=a<b?1:-1;edges.set(key,e);}expect([...edges.values()].every(e=>e.n===2&&e.b===0)).toBe(true);
 expect(r.cells.every(c=>c.area>0&&c.filamentId)).toBe(true);expect(new Set(r.faceFilamentIds)).toEqual(new Set(o.stops.map(s=>s.filamentId)));
 const top=Math.max(...m.vertices.map(v=>v[2])),at=occupiedRadialArea(m,d.center,top);
 expect(d.zones.reduce((s,z)=>s+z.area,0)).toBeCloseTo(r.cells.reduce((s,c)=>s+c.area,0),6);
 d.zones.forEach((z,i)=>{
  expect(z.area).toBeCloseTo(at(z.hi)-at(z.lo),7);
  for(const id of r.filaments.map(f=>f.id)){
   const actual=occupiedRadialArea({vertices:r.mesh.vertices,faces:r.mesh.faces.filter((_,j)=>r.faceFilamentIds[j]===id)},d.center,top);
   expect(z.shares[id]??0).toBeCloseTo((actual(z.hi)-actual(z.lo))/z.area,7);
  }
  const cells=r.cells.filter(c=>c.zone===i),total=cells.reduce((s,c)=>s+c.area,0),max=Math.max(...cells.map(c=>c.area));
  for(const [id,w] of Object.entries(r.recipes[i].weights))expect(Math.abs(cells.filter(c=>c.filamentId===id).reduce((s,c)=>s+c.area,0)-w*total)).toBeLessThanOrEqual(max+1e-7);
 });
 // Verify complete true anchor regions directly against each spool's true disk area.
 for(const z of [0,d.zones.length-1]){const zone=d.zones[z],a=zone.lo,b=zone.hi;if(b<=a||at(b)-at(a)<1e-9)continue;const id=Object.keys(r.recipes[z].weights)[0],painted=occupiedRadialArea({vertices:r.mesh.vertices,faces:r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===id)},d.center,top);expect(painted(b)-painted(a)).toBeCloseTo(at(b)-at(a),6);}
 if(!m.vertices.some(v=>Math.abs(v[0])<10&&Math.abs(v[1])<10)&&d.zones[0].lo===0&&d.zones[0].hi<20){expect(d.zones[0].area).toBeCloseTo(Math.PI*d.zones[0].hi**2,6);}
 expect(d.positionError).toBeCloseTo(Math.SQRT2*r.pitch);expect(r.warnings.some(w=>w.includes('not circular cuts'))).toBe(true);
 return r;
}
for(const hole of [false,true])for(const reverse of [false,true])it(`radial three spools, true zones, holes=${hole}, reverse=${reverse}`,()=>{const o={...options(),reverse,centerOffset:[3,-2,0] as [number,number,number]};verify(fixture(hole),o);});
it('two spools, repeated stops, independent step count and pitch',()=>{const o=options();o.filaments.pop();o.stops[2].filamentId=o.stops[0].filamentId;o.reverse=true;verify(fixture(true),{...o,steps:9,ditherPitch:2});expect(assignPhysicalDither(fixture(),{...o,steps:5}).recipes).toHaveLength(5);});
it('explicit undersampling, unresolvable anchors, empty zones, invalid pitch and unsupported states',()=>{
 const o=options(),r=assignPhysicalDither(fixture(),{...o,ditherPitch:10,steps:3});expect(r.warnings.some(w=>/undersampled|no resolvable/.test(w))).toBe(true);
 for(const patch of [{ditherPitch:.83},{ditherPitch:NaN},{kind:'circular'},{centerOffset:[0,0,1]},{centerOffset:[NaN,0,0]}] as Partial<DitherOptions>[])expect(()=>assignPhysicalDither(fixture(),{...o,...patch})).toThrow();
 expect(()=>assignPhysicalDither(fixture(),{...o,ditherPitch:100})).toThrow(/both radial anchors/);
 expect(()=>assignPhysicalDither(fixture(),o,250001)).toThrow(/budget/);expect(()=>assignPhysicalDither(fixture(),o,12)).toThrow(/budget/);
 // Disconnected occupied regions with an empty radial annulus must reject.
 const a=fixture(),b=fixture();a.vertices=a.vertices.map(v=>v.map((x,k)=>k<2?x/100:x) as [number,number,number]);b.vertices=b.vertices.map(v=>[v[0]/100+30,v[1]/100,v[2]]);const m={vertices:[...a.vertices,...b.vertices],faces:[...a.faces,...b.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+a.vertices.length) as [number,number,number]}))]};expect(()=>assignPhysicalDither(m,{...o,centerOffset:[-15,0,0],ditherPitch:1,steps:7})).toThrow(/zone.*(no|occupied)/i);
});
it('radial product preview/export preserves all triangles and real duplicate-RGB spool IDs',async()=>{
 const m=fixture(true),o=options(),r=verify(m,o),preview=buildPhysicalPreview(r);
 for(const spool of preview.children){const coords:number[][]=[];spool.traverse(obj=>{if(obj instanceof Mesh){const p=obj.geometry.getAttribute('position');for(let i=0;i<p.count;i+=3)coords.push([0,1,2].flatMap(k=>[p.getX(i+k),p.getY(i+k),p.getZ(i+k)]));}});expect(coords).toEqual(r.mesh.faces.filter((_,i)=>r.faceFilamentIds[i]===spool.userData.filamentId).map(f=>f.vertices.flatMap(i=>r.mesh.vertices[i].map(Math.fround))));}disposeColoredGroup(preview);
 const blob=exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Radial Spatial Dither',r),bytes=new Uint8Array(await blob.arrayBuffer()),xml=new TextDecoder().decode(unzipSync(bytes)['3D/3dmodel.model']),ts=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)"/g)];expect(ts).toHaveLength(r.mesh.faces.length);ts.forEach((t,i)=>{expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(Number(t[4])).toBe(r.filaments.findIndex(f=>f.id===r.faceFilamentIds[i]));});save('radial-hole-unsliced.3mf',bytes);save('radial-hole-metrics.json',JSON.stringify({faces:r.mesh.faces.length,cells:r.cells.length,radial:r.radial,warnings:r.warnings,sha256:createHash('sha256').update(bytes).digest('hex')},null,2));
 const postMessage=vi.fn(),worker={postMessage,onmessage:null as unknown as (e:{data:{source:Blob;options:DitherOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);
 try{await import('./physicalRingsWorker');const source=new Blob(['OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')]);await worker.onmessage({data:{source,options:o,title:'radial'}});expect(postMessage.mock.calls[0][0].result).toEqual(r);expect(postMessage.mock.calls[0][0].blob).toBeInstanceOf(Blob);
 postMessage.mockClear();await worker.onmessage({data:{source,options:{...o,filaments:Array.from({length:17},(_,i)=>({id:'f'+i,color:'#AAAAAA'})),stops:[{position:0,filamentId:'f0'},{position:1,filamentId:'f16'}],steps:3},title:'guard'}});expect(postMessage.mock.calls[0][0].blob).toBeNull();expect(postMessage.mock.calls[0][0].exportIssue).toMatch(/16/);
 }finally{vi.unstubAllGlobals();}
});
it.skipIf(!process.env.G52_RADIAL_NATIVE_FIXTURE)('actual retained native Rings snowflake, bounded grid and unsliced export',async()=>{
 const path=process.env.G52_RADIAL_NATIVE_FIXTURE!,bytes=readFileSync(path),m=fromGeometry(new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))),o=options();o.filaments.forEach((f,i)=>f.color=['#FF0000','#FFFFFF','#0000FF'][i]);const r=verify(m,{...o,ditherPitch:2});
 expect(r.warnings.some(w=>/slivers/.test(w))).toBe(true);
 const data=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'Native snowflake radial Spatial Dither',r).arrayBuffer());save('snowflake-radial-unsliced.3mf',data);save('snowflake-radial-metrics.json',JSON.stringify({fixture:path,fixtureSha256:createHash('sha256').update(bytes).digest('hex'),sourceFaces:m.faces.length,faces:r.mesh.faces.length,cells:r.cells.length,pitch:r.pitch,volumeBefore:volume(m),volumeAfter:volume(r.mesh),radial:r.radial,warnings:r.warnings,exportSha256:createHash('sha256').update(data).digest('hex')},null,2));
},300000);
