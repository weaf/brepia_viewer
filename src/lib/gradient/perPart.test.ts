import {it,expect} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {Mesh} from 'three';
import {gradientPartCatalog,assignPhysicalParts,idealGradientParts,mappingKey,type PartRequest,type PartCatalog} from './perPart';
import {parsePhysicalOff} from './physicalOff';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {closedSurface} from './physicalLinear3d';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
import {exportPhysicalMeshAsOrcaThreeMf} from '../../utils/orcaThreeMfExport';
import {angularValue} from './gradientNonlinearPrototype';
import type {ParsedOff} from '../../utils/offParser';
const dir=process.env.G53_DIR;
// Actual retained OpenSCAD cube OFF polygons, transformed without changing topology.
const cube=parsePhysicalOff(`OFF 8 6 0\n0 0 0\n24 0 0\n0 20 0\n24 20 0\n0 0 18\n24 0 18\n0 20 18\n24 20 18\n4 4 5 7 6\n4 2 3 1 0\n4 0 1 5 4\n4 1 3 7 5\n4 3 2 6 7\n4 2 0 4 6`);
const transforms=[{size:[24,20,18],at:[0,0,0]},{size:[16,12,10],at:[38,5,2]},{size:[8,8,6],at:[65,0,0]}];
const text=(meshes:ParsedOff[])=>{const vertices=meshes.flatMap(m=>m.vertices);let offset=0;const faces=meshes.flatMap(m=>{const fs=m.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+offset)}));offset+=m.vertices.length;return fs;});return ['OFF',`${vertices.length} ${faces.length} 0`,...vertices.map(v=>v.join(' ')),...faces.map(f=>'3 '+f.vertices.join(' ')+(f.color?' '+f.color.map(c=>c*255).join(' '):''))].join('\n');};
const parts=transforms.map(({size,at})=>({vertices:cube.vertices.map(v=>v.map((x,k)=>x/[24,20,18][k]*size[k]+at[k]) as [number,number,number]),faces:cube.faces}));
const input=text(parts);
const palette=[{id:'f1',color:'#164fca'},{id:'f2',color:'#ffffff'},{id:'f3',color:'#d02030'}];
const option=(kind:'linear'|'circular'='linear',mode:'step'|'smooth'='step'):DitherOptions=>({filaments:palette,stops:[{position:0,filamentId:'f1'},{position:.5,filamentId:'f2'},{position:1,filamentId:'f3'}],steps:5,kind,pattern:'dither',axis:kind==='linear'?[1,0,0]:[1,2,3],rotation:37,mode,centerOffset:[0,0,0],reverse:kind==='circular',ditherPitch:1.68,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
function request(c:PartCatalog,mode:'step'|'smooth'='step'):PartRequest{return {sourceKey:c.sourceKey,assignments:{[c.parts[0].id]:option('linear',mode),[c.parts[1].id]:option('circular',mode)},unassigned:{[mappingKey(c.parts[2].id,'uncolored')]:'f2'}};}
function metrics(m:ParsedOff){const s=closedSurface(m);return {area:s.area,volume:s.volume,lo:s.lo,hi:s.hi};}
it('source-bound identities, local bounds, separate connectivity; touching/nested/duplicates/open fail conservatively',async()=>{
 const c=await gradientPartCatalog(input);expect(c.parts).toHaveLength(3);expect(c.parts.every(p=>!p.issue)).toBe(true);expect(new Set(c.parts.map(p=>p.id)).size).toBe(3);
 expect(c.parts.map(p=>p.lo)).toEqual(transforms.map(t=>t.at));expect(c.parts[1].hi).toEqual([54,17,12]);
 expect((await gradientPartCatalog(input)).parts.map(p=>p.id)).toEqual(c.parts.map(p=>p.id));
 const changed=await gradientPartCatalog(input+'\n# source changed');expect(changed.sourceKey).not.toBe(c.sourceKey);expect(()=>assignPhysicalParts(changed,request(c),palette)).toThrow(/Source changed/);
 for(const ms of [[cube,cube],[cube,{...cube,vertices:cube.vertices.map(v=>[v[0]+24,v[1],v[2]] as [number,number,number])}],[cube,{...cube,vertices:cube.vertices.map(v=>v.map(x=>x*.2+2) as [number,number,number])}],[{...cube,faces:cube.faces.slice(1)}]]){
  const ambiguous=await gradientPartCatalog(text(ms));expect(ambiguous.parts.some(p=>p.issue)).toBe(true);
  expect(()=>assignPhysicalParts(ambiguous,{sourceKey:ambiguous.sourceKey,assignments:{},unassigned:{}},palette)).toThrow(/shell|ambiguous/);
 }
});
for(const mode of ['step','smooth'] as const)it('combined '+mode+' uses independent actual fields, geometry and one full shared palette',async()=>{
 const c=await gradientPartCatalog(input),q=request(c,mode),before=JSON.stringify(c),r=assignPhysicalParts(c,q,palette);
 expect(JSON.stringify(c)).toBe(before);expect(r.exportIssue).toBe(null);expect(r.mesh.faces.length).toBeLessThanOrEqual(250000);
 const rows=[];
 for(const [i,range] of r.componentFaceRanges.entries()){
  const piece={vertices:r.mesh.vertices,faces:r.mesh.faces.slice(range.start,range.start+range.count)};
  // Compact to this component before measuring bounds (unused vertices excluded).
  const compact=await gradientPartCatalog(text([piece]));expect(compact.parts).toHaveLength(1);
  const after=metrics(compact.parts[0].mesh),old=metrics(c.parts[i].mesh);
  expect(after.area).toBeCloseTo(old.area,6);expect(after.volume).toBeCloseTo(old.volume,6);expect(after.lo).toEqual(old.lo);expect(after.hi).toEqual(old.hi);
  if(i<2){const direct=assignPhysicalDither(c.parts[i].mesh,q.assignments[c.parts[i].id]);
   expect(piece.faces.map(f=>f.vertices.map(v=>piece.vertices[v]))).toEqual(direct.mesh.faces.map(f=>f.vertices.map(v=>direct.mesh.vertices[v])));
   expect(r.faceFilamentIds.slice(range.start,range.start+range.count)).toEqual(direct.faceFilamentIds);
   // Independent true centroid field checks for all Stepped triangles.
   if(mode==='step')for(let j=0;j<piece.faces.length;j++){
    const f=piece.faces[j],p=[0,1,2].map(k=>f.vertices.reduce((s,v)=>s+piece.vertices[v][k],0)/3) as [number,number,number];
    const t=i===0?p[0]/24:angularValue(p,[46,11,7],[1,2,3],37);
    const index=direct.recipes.slice(1).findIndex((recipe,k)=>t<=(recipe.position+direct.recipes[k].position)/2);
    const recipe=direct.recipes[index<0?direct.recipes.length-1:index];
    expect(Object.keys(recipe.weights)).toContain(r.faceFilamentIds[range.start+j]);
   }
  }else{expect(piece.faces.map(f=>f.color)).toEqual(c.parts[i].mesh.faces.map(f=>f.color));expect(new Set(r.faceFilamentIds.slice(range.start))).toEqual(new Set(['f2']));}
  rows.push({id:range.id,range,before:old,after});
 }
 const prePreview=JSON.stringify(r.mesh);const group=buildPhysicalPreview(r);expect(JSON.stringify(r.mesh)).toBe(prePreview);let faces=0;group.traverse(o=>{if(o instanceof Mesh)faces+=o.geometry.getAttribute('position').count/3;});expect(faces).toBe(r.mesh.faces.length);disposeColoredGroup(group);
 const raw=new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(r.mesh,'g53-'+mode,r).arrayBuffer());const z=unzipSync(raw),slots=JSON.parse(new TextDecoder().decode(z['Metadata/brepia_physical_filaments.json'])).slots;
 expect(slots.map((s:{filamentId:string})=>s.filamentId)).toEqual(palette.map(p=>p.id));
 if(dir){writeFileSync(dir+'/combined-'+mode+'-actual-worker.json',JSON.stringify({request:q,result:r}));writeFileSync(dir+'/combined-'+mode+'.3mf',raw);writeFileSync(dir+'/combined-'+mode+'-metrics.json',JSON.stringify({sha256:createHash('sha256').update(raw).digest('hex'),components:rows,faces:r.mesh.faces.length,palette,slots,options:q},null,2));writeFileSync(dir+'/fixture.off',input);writeFileSync(dir+'/fixture.scad','/* [Dimensions] */\nlength_mm=24;\n/* [Hidden] */\ncube([length_mm,20,18]);\ntranslate([38,5,2]) cube([16,12,10]);\ntranslate([65,0,0]) cube([8,8,6]);\n');}
},300000);
it('unassigned stays original, explicit per-color mapping fails closed, repeated RGB keeps spool IDs, budgets/slots never reduced',async()=>{
 const c=await gradientPartCatalog(input),q=request(c);delete q.unassigned[mappingKey(c.parts[2].id,'uncolored')];
 const r=assignPhysicalParts(c,q,palette);expect(r.exportIssue).toMatch(/Map every original color/);expect(r.mesh.faces.slice(-12).map(f=>f.color)).toEqual(c.parts[2].mesh.faces.map(f=>f.color));
 const ideal=idealGradientParts(c,q,palette);expect(ideal[2].mesh).toBe(c.parts[2].mesh);
 const repeated=palette.map(f=>({...f,color:'#164fca'}));const mapped=assignPhysicalParts(c,request(c),repeated);expect(new Set(mapped.faceFilamentIds)).toEqual(new Set(['f1','f2','f3']));expect(mapped.filaments).toEqual(repeated);const repeatedZip=unzipSync(new Uint8Array(await exportPhysicalMeshAsOrcaThreeMf(mapped.mesh,'same-rgb',mapped).arrayBuffer()));const repeatedSlots=JSON.parse(new TextDecoder().decode(repeatedZip['Metadata/brepia_physical_filaments.json'])).slots;expect(repeatedSlots.map((s:{filamentId:string})=>s.filamentId)).toEqual(['f1','f2','f3']);expect(new Set(repeatedSlots.map((s:{slot:number})=>s.slot)).size).toBe(3);
 expect(()=>assignPhysicalParts(c,request(c),palette,30)).toThrow(/budget/);expect(()=>assignPhysicalParts(c,request(c),palette,250001)).toThrow(/250000/);
 const seventeen=Array.from({length:17},(_,i)=>({id:'f'+(i+1),color:'#164fca'}));expect(assignPhysicalParts(c,request(c),seventeen).exportIssue).toMatch(/16/);
 const thirty=Array.from({length:30},(_,i)=>({id:'f'+(i+1),color:'#164fca'}));expect(assignPhysicalParts(c,request(c),thirty).filaments).toHaveLength(30);
 expect(()=>assignPhysicalParts(c,request(c),[...thirty,{id:'f31',color:'#164fca'}])).toThrow(/Invalid physical filaments/);
},300000);
it('single component assignment equals direct legacy assignment and smooth ideal uses local bounds',async()=>{
 const c=await gradientPartCatalog(text([parts[1]])),o=option();const q={sourceKey:c.sourceKey,assignments:{[c.parts[0].id]:o},unassigned:{}};
 const combined=assignPhysicalParts(c,q,palette),direct=assignPhysicalDither(c.parts[0].mesh,o);expect(combined.mesh).toEqual(direct.mesh);expect(combined.faceFilamentIds).toEqual(direct.faceFilamentIds);
 q.assignments[c.parts[0].id]={...o,mode:'smooth',kind:'radial',radialMetric:'cylindrical',axis:[1,2,3],centerOffset:[1,2,3]};
 const ideal=idealGradientParts(c,q,palette);expect(ideal[0].field?.center).toEqual([47,13,10]);expect(ideal[0].mesh).toBe(c.parts[0].mesh);
});

it.skipIf(!dir)('real OpenSCAD through-hole remains one connected part alongside an independently assigned cube',async()=>{
 const hole=parsePhysicalOff(readFileSync(dir+'/fixtures/hole.off','utf8'));
 const other={...cube,vertices:cube.vertices.map(v=>[v[0]+100,v[1],v[2]] as [number,number,number])};
 const c=await gradientPartCatalog(text([hole,other]));expect(c.parts).toHaveLength(2);expect(c.parts.every(p=>!p.issue)).toBe(true);
 const q={sourceKey:c.sourceKey,assignments:{[c.parts[0].id]:option('circular')},unassigned:{[mappingKey(c.parts[1].id,'uncolored')]:'f2'}};
 const r=assignPhysicalParts(c,q,palette);expect(r.exportIssue).toBe(null);
 const first=r.componentFaceRanges[0],piece={vertices:r.mesh.vertices,faces:r.mesh.faces.slice(0,first.count)};const after=(await gradientPartCatalog(text([piece]))).parts;
 expect(after).toHaveLength(1);expect(metrics(after[0].mesh).volume).toBeCloseTo(metrics(hole).volume,6);expect(metrics(after[0].mesh).area).toBeCloseTo(metrics(hole).area,6);
});

it('unassigned multicolor faces require every explicit original-color mapping without repainting preview',async()=>{
 const colored={...parts[2],faces:parts[2].faces.map((f,i)=>({...f,color:i%2?[.2,.6,.1,1] as [number,number,number,number]:null}))};
 const c=await gradientPartCatalog(text([parts[0],parts[1],colored]));expect(c.parts[2].originalColors).toHaveLength(2);
 const q=request(c);expect(assignPhysicalParts(c,q,palette).exportIssue).toMatch(/Map every original color/);
 q.unassigned[mappingKey(c.parts[2].id,c.parts[2].originalColors.find(k=>k!=='uncolored')!)]='f3';
 const r=assignPhysicalParts(c,q,palette);expect(r.exportIssue).toBe(null);expect(r.mesh.faces.slice(-12).map(f=>f.color)).toEqual(colored.faces.map(f=>f.color));
 const stale={...q,assignments:{[c.sourceKey+':999']:option()}};expect(()=>assignPhysicalParts(c,stale,palette)).toThrow(/Stale component/);
});
it('per-part Lines falls back to the whole-surface route for non-flat parts',async()=>{
 // Regression: whole-model Lines accepts any closed surface, but per-part
 // Lines used only the flat-extrusion route and errored on tall parts.
 const c=await gradientPartCatalog(input);
 const lines=(pattern:'lines'|'dither'):DitherOptions=>({...option('linear','smooth'),pattern,steps:4,stops:[{position:0,filamentId:'f1'},{position:1,filamentId:'f3'}]});
 const r=assignPhysicalParts(c,{sourceKey:c.sourceKey,assignments:{[c.parts[0].id]:lines('lines'),[c.parts[1].id]:lines('dither'),[c.parts[2].id]:lines('lines')},unassigned:{}},palette);
 expect(r.exportIssue).toBe(null);
 expect(r.mesh.faces.length).toBeGreaterThan(0);
 expect(r.faceFilamentIds).toHaveLength(r.mesh.faces.length);
 expect(new Set(r.faceFilamentIds)).toEqual(new Set(['f1','f3']));
 expect(r.warnings.some(w=>/whole-surface area quantiles/.test(w))).toBe(true);
});
