import {expect,it,vi} from 'vitest';
import {ExtrudeGeometry,Shape,Path} from 'three';
import {assignPhysicalLines,occupiedLinearArea} from './physicalLines';
import {closedSurface} from './physicalLinear3d';
import {assertEmbeddedSurface} from './surfaceIntersections';
import type {ParsedOff} from '../../utils/offParser';
import type {PhysicalRingsOptions} from './physicalRings';
function fixture():ParsedOff{
 const s=new Shape();s.moveTo(0,0);s.lineTo(90,0);s.lineTo(90,50);s.lineTo(0,50);s.closePath();
 const h=new Path();h.moveTo(20,10);h.lineTo(20,30);h.lineTo(40,30);h.lineTo(40,10);h.closePath();s.holes.push(h);
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position');const m:ParsedOff={vertices:[],faces:[]};for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return m;
}
const options=(steps=4):PhysicalRingsOptions=>({filaments:[{id:'white-spool',color:'#FFFFFF'},{id:'blue-spool',color:'#315CE8'}],stops:[{position:0,filamentId:'white-spool'},{position:1,filamentId:'blue-spool'}],steps,kind:'linear',pattern:'lines',axis:[1,0,0],mode:'step',centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
for(const steps of [4,8,12])it(`Physical Bands X ${steps} recipes: exact cuts, raw manifold, conserved geometry and measured area`,()=>{
 const m=fixture(),before=JSON.stringify(m),r=assignPhysicalLines(m,options(steps)),source=closedSurface(m),after=closedSurface(r.mesh);expect(JSON.stringify(m)).toBe(before);expect(r.recipes).toHaveLength(steps);expect(r.filaments).toEqual(options().filaments);expect(after.mesh.vertices.length).toBe(r.mesh.vertices.length);expect(after.mesh.faces.map(f=>f.vertices)).toEqual(r.mesh.faces.map(f=>f.vertices));expect(after.lo).toEqual(source.lo);expect(after.hi).toEqual(source.hi);expect(after.area).toBeCloseTo(source.area,8);expect(after.volume).toBeCloseTo(source.volume,8);assertEmbeddedSurface(r.mesh);
 for(let i=0;i<r.mesh.faces.length;i++){const f=r.mesh.faces[i],xs=f.vertices.map(j=>r.mesh.vertices[j][0]);expect(r.bands.some(b=>b.filamentId===r.faceFilamentIds[i]&&Math.min(...xs)>=b.lo-1e-12&&Math.max(...xs)<=b.hi+1e-12)).toBe(true);}
 const areaAt=occupiedLinearArea(m,m.vertices.map(v=>v[0]),2);
 for(const b of r.bands)expect(b.hi-b.lo).toBeGreaterThanOrEqual(r.minimumNominalWidth-1e-12);
 for(let z=0;z<steps;z++){const bs=r.bands.filter(b=>b.zone===z),total=areaAt(bs.at(-1)!.hi)-areaAt(bs[0].lo);if(!r.warnings.some(w=>w.startsWith(`Zone ${z+1}:`)))for(const b of bs)expect((areaAt(b.hi)-areaAt(b.lo))/total).toBeCloseTo(r.recipes[z].weights[b.filamentId],9);}
 // Stepped reuses the already aligned Lines recipe allocation; it is not a
 // second band algorithm or a new serialized pattern.
 const smooth=assignPhysicalLines(m,{...options(steps),mode:'smooth'});const conservative=assignPhysicalLines(m,{...options(steps),minimumBandWidthFactor:2});expect(conservative.bands).toEqual(smooth.bands);expect(r.recipes).toEqual(smooth.recipes);
});
it('recipe count changes physical distribution, independent of source triangulation',()=>{
 const m=closedSurface(fixture()).mesh,refined:ParsedOff={vertices:m.vertices.map(v=>[...v]),faces:[]};for(const f of m.faces){if(!f.vertices.every(i=>m.vertices[i][2]===0)&&!f.vertices.every(i=>m.vertices[i][2]===2)){refined.faces.push({...f,vertices:[...f.vertices]});continue;}const id=refined.vertices.length;refined.vertices.push([0,1,2].map(k=>f.vertices.reduce((s,j)=>s+m.vertices[j][k],0)/3) as [number,number,number]);for(let k=0;k<3;k++)refined.faces.push({vertices:[f.vertices[k],f.vertices[(k+1)%3],id],color:null});}
 const cuts=[];for(const steps of [4,8,12]){const r=assignPhysicalLines(m,options(steps)),other=assignPhysicalLines(refined,options(steps));expect(other.bands).toHaveLength(r.bands.length);r.bands.forEach((b,i)=>{expect(other.bands[i].lo).toBeCloseTo(b.lo,10);expect(other.bands[i].hi).toBeCloseTo(b.hi,10);expect(other.bands[i].filamentId).toBe(b.filamentId);});cuts.push(r.bands.map(b=>b.hi));}expect(new Set(cuts.map(c=>JSON.stringify(c))).size).toBe(3);
});
it('retains ordered physical identities with identical RGB, reverse and an unused selected slot',()=>{
 const o=options(),m=fixture();o.filaments=o.filaments.map(f=>({...f,color:'#FFFFFF'}));const r=assignPhysicalLines(m,{...o,reverse:true});expect(r.filaments).toEqual(o.filaments);expect(r.recipes[0].weights).toEqual({'blue-spool':1});expect(new Set(r.faceFilamentIds).size).toBe(2);
 const unused=assignPhysicalLines(m,{...o,stops:o.stops.map(s=>({...s,filamentId:'white-spool'}))});expect(unused.filaments).toEqual(o.filaments);expect(new Set(unused.faceFilamentIds)).toEqual(new Set(['white-spool']));
});
it('fails closed for unsupported choices, unresolved widths, source topology and budget',()=>{
 const o=options(),m=fixture();for(const patch of [{axis:[0,1,0]},{axis:[1,1,0]},{axis:[1,0,1]},{kind:'radial'},{filaments:[...o.filaments,{id:'extra',color:'#FFFFFF'}]}] as Partial<PhysicalRingsOptions>[])expect(()=>assignPhysicalLines(m,{...o,...patch})).toThrow(/Stepped|require/);
 expect(()=>assignPhysicalLines(m,{...o,steps:30,profile:{...o.profile,lineWidth:2}})).toThrow(/nominal space/);expect(()=>assignPhysicalLines({...m,faces:m.faces.slice(1)},o)).toThrow();expect(()=>assignPhysicalLines(m,o,12)).toThrow(/budget/);
});
it('real worker routes Stepped Lines with the same two identities and rejects unsupported direction without a blob',async()=>{
 const m=fixture(),source=new Blob(['OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')]);const postMessage=vi.fn(),worker={postMessage,onmessage:null as unknown as (e:{data:{source:Blob;options:PhysicalRingsOptions;title:string}})=>Promise<void>};vi.stubGlobal('self',worker);try{await import('./physicalRingsWorker');await worker.onmessage({data:{source,options:options(),title:'Bands X'}});const response=postMessage.mock.calls[0][0];expect(response.error).toBeUndefined();expect(response.blob).toBeInstanceOf(Blob);expect(response.result.filaments).toEqual(options().filaments);postMessage.mockClear();await worker.onmessage({data:{source,options:{...options(),axis:[0,1,0]},title:'unsupported'}});expect(postMessage.mock.calls[0][0].error).toMatch(/Stepped/);expect(postMessage.mock.calls[0][0].blob).toBeUndefined();}finally{vi.unstubAllGlobals();}
});
