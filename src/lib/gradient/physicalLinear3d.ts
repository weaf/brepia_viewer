import type {ParsedOff} from '../../utils/offParser';
import type {DitherOptions,DitherCell} from './physicalDither';
import type {PhysicalAssignment} from './physicalRings';
import {clipScalar} from './gradientScalarPrototype';
import {assertEmbeddedSurface} from './surfaceIntersections';
import {smoothField} from './smoothField';
import {radialSurfaceField} from './radialSurfaceField';
import {refineRadialBoundaries} from './radialAdaptive';
import {filamentRecipes} from './filamentRecipes';
import {pinchedEdges,splitTouchingSheets} from './manifoldSplit';
type Vec=[number,number,number];
export type SurfaceStratum={zone:number;surface:'top'|'bottom'|'side';orientation:string;area:number;shares:Record<string,number>;deviation:number;patches:number;maxPatchArea:number};
export type SurfaceZone={zone:number;surface:'top'|'bottom'|'side';area:number;shares:Record<string,number>;deviation:number;patches:number;maxPatchArea:number};
const normal=(a:Vec,b:Vec,c:Vec):Vec=>{const u=b.map((x,k)=>x-a[k]),v=c.map((x,k)=>x-a[k]);return [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];};
/** Exact position welding, closed oriented edges AND vertex links. No repairs,
 * simplification, rotation, flattening or discarded nondegenerate fragments. */
export function closedSurface(input:ParsedOff,limit=250000,weld=true,allowPinched=false){
 if(!input.vertices.length||!input.faces.length||input.faces.length>limit)throw Error('Physical surface exceeds triangle budget or is empty.');
 const vertices:Vec[]=[],lookup=new Map<string,number>();
 // weld=false keeps deliberate vertex copies apart: two sheets that touch along
 // one edge stay two shells after splitTouchingSheets.
 const remap=input.vertices.map(v=>{if(v.length!==3||v.some(x=>!Number.isFinite(x)))throw Error('Invalid surface coordinate.');if(!weld){vertices.push([...v]);return vertices.length-1;}const key=v.join(',');let id=lookup.get(key);if(id===undefined){id=vertices.length;vertices.push([...v]);lookup.set(key,id);}return id;});
 const edges=new Map<string,{count:number;balance:number}>(),links=new Map<number,Map<number,number[]>>();
 let area=0,volume=0,maxEdge=0;const origin=vertices[0];
 const faces=input.faces.map(f=>{
  if(f.vertices.length!==3||f.vertices.some(i=>!Number.isInteger(i)||i<0||i>=remap.length))throw Error('Invalid surface triangle.');
  const ids=f.vertices.map(i=>remap[i]) as Vec,[a,b,c]=ids.map(i=>vertices[i]),n=normal(a,b,c),size=Math.hypot(...n)/2;
  if(!(size>0)||!Number.isFinite(size))throw Error('Degenerate surface triangle.');area+=size;
  const p=a.map((x,k)=>x-origin[k]),q=b.map((x,k)=>x-origin[k]),r=c.map((x,k)=>x-origin[k]);
  volume+=(p[0]*(q[1]*r[2]-q[2]*r[1])+p[1]*(q[2]*r[0]-q[0]*r[2])+p[2]*(q[0]*r[1]-q[1]*r[0]))/6;
  for(let k=0;k<3;k++){
   const x=ids[k],y=ids[(k+1)%3],z=ids[(k+2)%3],key=Math.min(x,y)+','+Math.max(x,y),e=edges.get(key)??{count:0,balance:0};e.count++;e.balance+=x<y?1:-1;edges.set(key,e);
   maxEdge=Math.max(maxEdge,Math.hypot(...vertices[x].map((v,j)=>v-vertices[y][j])));
   const link=links.get(x)??new Map<number,number[]>();link.set(y,[...(link.get(y)??[]),z]);link.set(z,[...(link.get(z)??[]),y]);links.set(x,link);
  }
  return {...f,vertices:ids};
 });
 const broken=[...edges.values()].filter(e=>e.count!==2||e.balance!==0);
 // allowPinched accepts a surface that touches itself along an edge (four faces
 // on one edge). Open edges and wrong winding stay fatal.
 const blocking=allowPinched?broken.filter(e=>e.count<2||e.balance!==0):broken;
 if(blocking.length||!(volume>0)||!Number.isFinite(volume)){
  // Name the defect so the model, not the app, can be fixed.
  const count=(n:number)=>(n===1?'1 edge':`${n} edges`),over=broken.filter(e=>e.count>2).length,open=broken.filter(e=>e.count===1).length,flipped=broken.filter(e=>e.count===2).length;
  const defects=[over&&`${count(over)} shared by more than two faces`,open&&`${count(open)} open on one side`,flipped&&`${count(flipped)} with inconsistent winding`].filter(Boolean);
  throw Error(`Physical surface requires a closed outward oriented manifold with positive volume.${defects.length?` This body has ${defects.join(', ')}.`:''}`);
 }
 // A self-touching edge also makes its two end vertices nonmanifold; that is
 // accepted only when the caller asked for it.
 for(const link of allowPinched?[]:links.values()){
  if([...link.values()].some(v=>v.length!==2))throw Error('Nonmanifold surface vertex.');
  const seen=new Set<number>(),pending=[link.keys().next().value!];while(pending.length){const v=pending.pop()!;if(seen.has(v))continue;seen.add(v);pending.push(...link.get(v)!.filter(n=>!seen.has(n)));}
  if(seen.size!==link.size)throw Error('Nonmanifold disconnected surface vertex link.');
 }
 if(links.size!==vertices.length)throw Error('Unused surface vertices are unsupported.');
 const lo:Vec=[Infinity,Infinity,Infinity],hi:Vec=[-Infinity,-Infinity,-Infinity];for(const v of vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}
 return {mesh:{vertices,faces},lo,hi,area,volume,maxEdge};
}

/** Emitted-surface re-proof with the same allowance as the input surface: a
 * body that only touches itself along an edge (four faces on one edge) is
 * accepted, while open edges and wrong winding stay fatal. */
export function recheckSurface(mesh:ParsedOff,budget:number){
 try{return closedSurface(mesh,budget);}
 catch(error){
  if(!(error instanceof Error)||!/shared by more than two faces/.test(error.message)||/open on one side|inconsistent winding/.test(error.message))throw error;
  return closedSurface(mesh,budget,true,true);
 }
}
/** Separate printed bodies may touch or intersect each other; that does not
 * change the paint of either body. Every body must still be its own closed,
 * consistently oriented, embedded surface. Bodies are joined only across
 * manifold edges (two incident faces), so two solids that share an edge stay
 * separate shells instead of forming one nonmanifold edge. A single-body model
 * keeps the exact whole-surface check. */
export function assertEmbeddedParts(input:ParsedOff,limit=250000){
 try{assertClosedParts(input,false,limit);return {selfTouching:false};}
 catch(error){
  // A surface that only touches itself along an edge can still be painted; it
  // cannot be cut, so the caller must keep the source triangles.
  if(!(error instanceof Error)||!/shared by more than two faces/.test(error.message)||/open on one side|inconsistent winding/.test(error.message))throw error;
  assertClosedParts(input,true,limit);
  return {selfTouching:true};
 }
}
/** Strict form: every body must be a closed manifold. */
export function assertClosedParts(input:ParsedOff,allowPinched=false,limit=250000){
 const parent=input.faces.map((_,i)=>i);
 const find=(i:number):number=>{let root=i;while(parent[root]!==root)root=parent[root];while(parent[i]!==i){const next=parent[i];parent[i]=root;i=next;}return root;};
 const union=(a:number,b:number)=>{const x=find(a),y=find(b);if(x!==y)parent[y]=x;};
 const byEdge=new Map<string,number[]>();
 input.faces.forEach((f,i)=>{for(let k=0;k<3;k++){
  const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),list=byEdge.get(key);
  if(list)list.push(i);else byEdge.set(key,[i]);
 }});
 for(const list of byEdge.values())if(list.length===2)union(list[0],list[1]);
 const groups=new Map<number,number[]>();
 input.faces.forEach((_,i)=>{const root=find(i);const ids=groups.get(root);if(ids)ids.push(i);else groups.set(root,[i]);});
 const split=(mesh:ParsedOff)=>{const parts=pinchedEdges(mesh);return parts?splitTouchingSheets(mesh).mesh:mesh;};
 if(groups.size<2){assertEmbeddedSurface(closedSurface(split(input),limit,false,allowPinched).mesh,false,limit);return;}
 for(const ids of groups.values()){
  const remap=new Map<number,number>(),vertices:ParsedOff['vertices']=[],faces:ParsedOff['faces']=[];
  for(const i of ids){
   const face=input.faces[i];
   faces.push({...face,vertices:face.vertices.map(id=>{
    let next=remap.get(id);
    if(next===undefined){next=vertices.length;remap.set(id,next);vertices.push(input.vertices[id]);}
    return next;
   }) as [number,number,number]});
  }
  assertEmbeddedSurface(closedSurface(split({vertices,faces}),limit,false,allowPinched).mesh,false,limit);
 }
}

const gridRetry = /budget|closed outward oriented manifold|self-intersects|unshared geometric contact|conforming shared boundaries|duplicate/i;
/** Conforming XYZ cell cuts multiply triangles at fine pitch and can place a cut
 * exactly on existing geometry. When the clipped surface cannot be certified
 * within the fixed budget, keep the recipe cuts and let each source triangle
 * take the cell of its centroid. Geometry is never simplified or repaired. */
/** Cheap upper estimate of the emitted triangle count, so an obviously too fine
 * grid is skipped before any clipping work. Each plane strictly inside a
 * triangle's bounding box can add at most two returned fragments. */
function estimateGrid(seed: ParsedOff, lo: Vec, hi: Vec, pitch: number) {
 const boxes = seed.faces.map(f => ({
  lo: [0, 1, 2].map(k => Math.min(...f.vertices.map(i => seed.vertices[i][k]))),
  hi: [0, 1, 2].map(k => Math.max(...f.vertices.map(i => seed.vertices[i][k]))),
 }));
 const planes = [0, 1, 2].map(k => Array.from({length: Math.max(0, Math.ceil((hi[k] - lo[k]) / pitch) - 1)}, (_, i) => lo[k] + (i + 1) * pitch));
 let total = 0;
 for (const b of boxes) {
  let crossings = 0;
  for (let k = 0; k < 3; k++) for (const p of planes[k]) if (p > b.lo[k] && p < b.hi[k]) crossings++;
  total += 1 + 2 * crossings;
 }
 return total;
}
/** One vertex reached from two different cutting planes rounds to two nearby
 * binary64 values. The pair then reads as an edge with four faces and blocks the
 * closed-surface proof, although the difference is below the model precision.
 * Merge such points; coordinates move by no more than that precision, and a
 * triangle that collapses to a segment has no area and is not geometry. */
function weldPrecision(mesh: ParsedOff, tol: number) {
 const cells = new Map<string, number[]>(), vertices: Vec[] = [];
 const rep = mesh.vertices.map(p => {
  const cx = Math.round(p[0] / tol), cy = Math.round(p[1] / tol), cz = Math.round(p[2] / tol);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
   const list = cells.get((cx + dx) + ',' + (cy + dy) + ',' + (cz + dz));
   if (!list) continue;
   for (const id of list) if (Math.abs(vertices[id][0] - p[0]) <= tol && Math.abs(vertices[id][1] - p[1]) <= tol && Math.abs(vertices[id][2] - p[2]) <= tol) return id;
  }
  const id = vertices.length; vertices.push(p);
  const key = cx + ',' + cy + ',' + cz, list = cells.get(key);
  if (list) list.push(id); else cells.set(key, [id]);
  return id;
 });
 const faces: ParsedOff['faces'] = [];
 for (const f of mesh.faces) {
  const ids = f.vertices.map(i => rep[i]) as [number, number, number];
  if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) continue;
  faces.push({...f, vertices: ids});
 }
 const used = new Map<number, number>(), out: ParsedOff['vertices'] = [];
 for (const f of faces) f.vertices = f.vertices.map(i => {
  let next = used.get(i);
  if (next === undefined) { next = out.length; used.set(i, next); out.push(vertices[i]); }
  return next;
 }) as [number, number, number];
 return {vertices: out, faces} as ParsedOff;
}
export function clipXyzGrid(seed: ParsedOff, lo: Vec, hi: Vec, requested: number, blank: [number, number, number, number], budget: number, exact: boolean, recipeCount = 0) {
 let pitch = requested, reason = '';
 for (let attempt = 0; attempt < 3; attempt++, pitch *= 2) {
  const ns = hi.map((v, k) => Math.max(1, Math.ceil((v - lo[k]) / pitch)));
  const planes = ns.reduce((s, n) => s + n, 0);
  if (planes > 1500 || seed.faces.length * (planes + recipeCount) > 10000000) { reason = 'XYZ grid exceeds bounded clipping work budget'; continue; }
  if (estimateGrid(seed, lo, hi, pitch) > budget * 0.8) { reason = `Gradient exceeds triangle budget`; continue; }
  try {
   let mesh = seed;
   for (let k = 0; k < 3; k++) {
    const cuts = Array.from({length: ns[k] - 1}, (_, i) => lo[k] + (i + 1) * pitch);
    mesh = clipScalar(mesh, mesh.vertices.map(v => v[k]), cuts, Array.from({length: ns[k]}, () => blank), budget, exact);
   }
   // Two cutting planes can reach one vertex from different sides; merge those
   // precision-level duplicates before the closedness proof.
   mesh = weldPrecision(mesh, 64 * Number.EPSILON * Math.max(...lo.map(Math.abs), ...hi.map(Math.abs)));
   // Whole-surface proof: per part closedness, winding, volume and contacts.
   assertClosedParts(mesh);
   return {mesh, clipped: true, pitch, ns, reason: ''};
  } catch (error) {
   if (!(error instanceof Error) || !gridRetry.test(error.message)) throw error;
   reason = error.message;
  }
 }
 return {mesh: seed, clipped: false, pitch: requested, ns: hi.map((v, k) => Math.max(1, Math.ceil((v - lo[k]) / requested))), reason};
}
/** Shared general-surface Linear and Radial assignment. Shares describe paint area,
 * never internal volume mixing. Reuses ideal scalar planes and spool records. */
export function assignPhysicalSurface3d(input:ParsedOff,o:DitherOptions,budget=250000):PhysicalAssignment & {cells:DitherCell[];surfaceZones:SurfaceZone[];pitch:number;patchCount:number;surfaceStrata?:SurfaceStratum[];radialSurface?:{metric:string;center:Vec;axis:Vec;lo:number;hi:number;positionError:number;cuts:number[]}}{
 const radial=o.kind==='radial';
 if(!['linear','radial'].includes(o.kind)||o.pattern!=='dither'||!['smooth','step'].includes(o.mode))throw Error('XYZ surface paint requires Linear / Spatial Dither / Smooth or Stepped.');
 if(!radial&&(!o.axis||o.axis.length!==3||o.axis.some(x=>!Number.isFinite(x))||!o.axis.some(x=>x!==0)))throw Error('Linear requires a finite nonzero XYZ axis.');
 if(!Number.isInteger(budget)||budget<1||budget>250000)throw Error('Linear exceeds 250000 triangle budget.');
 if(Object.values(o.profile).some(x=>!Number.isFinite(x)||x<=0))throw Error('Enter positive print profile dimensions.');
 if(!Number.isInteger(o.steps)||o.steps<2||o.steps>30)throw Error('Invalid gradient step count.');
 const ordered=o.reverse?o.stops.slice().reverse().map(s=>({...s,position:1-s.position})):o.stops;
 const recipes=filamentRecipes(o.filaments,ordered,o.steps);
 // Pure requested recipes need only the accepted midpoint splitter. Spatial
 // cells are needed for Smooth and for Stepped recipes mixing real spools.
 const spatial=o.mode==='smooth'||recipes.some(r=>Object.values(r.weights).filter(w=>w>0).length>1);
 if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops at 0 and 100%.');
 let selfTouching=false,base;
 try{base=closedSurface(input,budget);}catch(error){
  if(!(error instanceof Error)||!/shared by more than two faces/.test(error.message)||/open on one side|inconsistent winding/.test(error.message))throw error;
  base=closedSurface(input,budget,true,true);selfTouching=true;
 }
 const minimumNominalWidth=2*Math.max(o.profile.nozzle,o.profile.lineWidth,o.profile.layerHeight);
 let pitch=spatial?o.ditherPitch??minimumNominalWidth*2:minimumNominalWidth*2;
 if(!Number.isFinite(pitch)||pitch<minimumNominalWidth)throw Error(`XYZ cell pitch must be at least ${minimumNominalWidth} mm (including layer height).`);
 // Scale before normalization to accept every finite nonzero vector, including
 // values whose unscaled Euclidean norm over/underflows.
 const scale=Math.max(...(o.axis??[0,0,1]).map(Math.abs)),axis=(o.axis??[0,0,1]).map(x=>x/scale) as Vec;
 selfTouching=assertEmbeddedParts(base.mesh).selfTouching||selfTouching;
 const center=base.lo.map((x,k)=>(x+base.hi[k])/2+o.centerOffset[k]) as Vec;
 const radialField=radial?radialSurfaceField(base.mesh,center,o.radialMetric,o.axis):undefined;
 const field=radialField??smoothField(base.mesh,'linear',axis,[0,0,0],0,[],false),scalar=radialField?.scalar??((v:Vec)=>v.reduce((s,x,k)=>s+x*field.axis[k],0));
 const cuts=recipes.slice(1).map((r,i)=>field.lo+field.span*(r.position+recipes[i].position)/2),blank:[number,number,number,number]=[0,0,0,1];
 if(cuts.some((c,i)=>!(c-(i?cuts[i-1]:field.lo)>64*Number.EPSILON*Math.max(Math.abs(field.lo),Math.abs(field.lo+field.span),field.span)&&field.lo+field.span-c>64*Number.EPSILON*Math.max(Math.abs(field.lo),Math.abs(field.lo+field.span),field.span))))throw Error('Pure anchor/recipe planes are unresolved at coordinate precision.');
 // Refinement uses exact face ranges, including interior minima. A norm is
 // 1-Lipschitz in its projected coordinates: crossing faces of diameter ≤
 // tolerance bound true-radius paint error even after affine/grid clipping.
 const tolerance=minimumNominalWidth/8;
 const fine=radialField?refineRadialBoundaries(base.mesh,center,cuts,tolerance,budget,radialField):base.mesh;
 let mesh=clipScalar(fine,fine.vertices.map(scalar),cuts,recipes.map(()=>blank),budget,true);
 const warnings=[radial?(o.mode==='step'?(spatial?'Stepped uses requested spool-mix recipes at true radial midpoint boundaries and deterministic whole occupied print-aware patches.':'Stepped uses requested pure recipes at adaptive true radial midpoint boundaries; pitch does not change geometry or paint.'):'Smooth uses real-spool whole occupied patches balanced by surface area in connected signed orientation strata within radial zones.') :o.mode==='step'?(spatial?'Stepped uses requested spool-mix recipes at exact midpoint planes and deterministic whole occupied print-aware patches.':'Stepped uses requested pure recipes at exact midpoint planes; pitch does not change geometry or paint.'):'Smooth uses piecewise constant real-spool recipes and deterministic occupied surface patches balanced within connected orientation strata in each true projection band by 3D surface area.',
  'Surface paint does not establish internal volume fractions. Slicer paint propagation into walls/infill must be checked in native toolpaths.',
  `Current XYZ print orientation is preserved. Layer height ${o.profile.layerHeight} mm limits Z transitions; oblique/vertical surfaces and layer quantization may change deposited proportions. No print settings are changed.`];
 if(radialField)warnings.push(`Radial ${radialField.metric} distance uses exact surface extrema; true boundary radius error ≤ ${tolerance.toFixed(5)} mm. Rotation about the radial axis has no effect. Legacy flat XY Radial remains its accepted XY-radius path. Surface paint is not internal volume mixing.`);
 const zoneAt=(v:Vec)=>{const z=cuts.findIndex(c=>scalar(v)<=c);return z<0?recipes.length-1:z;};
 let ns=base.hi.map((v,k)=>Math.max(1,Math.ceil((v-base.lo[k])/pitch)));
 if(spatial&&selfTouching){
  warnings.push(`The model touches itself along an edge, so cells follow the source triangles instead of cuts. No geometry is simplified.`);
 }else if(spatial){
  const grid=clipXyzGrid(mesh,base.lo,base.hi,pitch,blank,budget,true,recipes.length);mesh=grid.mesh;ns=grid.ns;
  if(grid.clipped&&grid.pitch!==pitch)warnings.push(`Conforming cell cuts at ${pitch.toFixed(3)} mm exceed the ${budget.toLocaleString()} triangle budget; cells use ${grid.pitch.toFixed(3)} mm instead. Geometry and print settings are unchanged.`);
  if(!grid.clipped)warnings.push(`Cells at ${pitch.toFixed(3)} mm cannot be cut within the ${budget.toLocaleString()} triangle budget (${grid.reason.replace(/\.$/,'').toLowerCase()}). Each source triangle keeps the cell of its centroid, so painted blocks can be coarser than the nominal pitch; no geometry is simplified.`);
  pitch=grid.pitch;
 }
 const samples=mesh.faces.map(f=>{const vs=f.vertices.map(i=>mesh.vertices[i]),n=normal(...vs as [Vec,Vec,Vec]),area=Math.hypot(...n)/2,center=[0,1,2].map(k=>vs.reduce((s,v)=>s+v[k],0)/3) as Vec;
  const surface:SurfaceZone['surface']=n[2]/(2*area)>1-1e-10?'top':n[2]/(2*area)<-1+1e-10?'bottom':'side';
  const cell=center.map((v,k)=>Math.min(ns[k]-1,Math.max(0,Math.floor((v-base.lo[k])/pitch))));const magnitude=n.map(Math.abs),dominant=magnitude.findIndex(x=>x>=Math.max(...magnitude)-2*area*1e-8),orientation='XYZ'[dominant]+(n[dominant]<0?'-':'+');
  return {area,surface,orientation,zone:zoneAt(center),key:cell.join(','),n};});
 // Six signed dominant-normal strata follow print orientation on curved as
 // well as planar surfaces. Edge connectivity separates disconnected sheets;
 // neither triangle IDs nor cube-specific planes define allocation regions.
 // Keep each occupied cell/orientation patch whole. No precision-driven cuts,
 // smaller pitch, geometry edits or additional triangles are introduced.
 const parent=mesh.faces.map((_,i)=>i),strataParent=parent.slice();
 const find=(parents:number[],i:number):number=>{let root=i;while(parents[root]!==root)root=parents[root];while(parents[i]!==i){const next=parents[i];parents[i]=root;i=next;}return root;};
 const edgeOwner=new Map<string,number>();
 if(spatial)mesh.faces.forEach((f,i)=>{for(let k=0;k<3;k++){
  const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),j=edgeOwner.get(key);
  if(j!==undefined){const x=samples[i],y=samples[j];
   if(x.zone===y.zone&&x.surface===y.surface&&x.orientation===y.orientation){
    strataParent[find(strataParent,i)]=find(strataParent,j);
    if(x.key===y.key)parent[find(parent,i)]=find(parent,j);
   }
  }else edgeOwner.set(key,i);
 }});
 const patches=new Map<number,{id:string;area:number;zone:number;surface:SurfaceZone['surface'];stratum:number;orientation:string;faces:number[]}>();
 samples.forEach((s,i)=>{const key=spatial?find(parent,i):i,p=patches.get(key)??{id:'',area:0,zone:s.zone,surface:s.surface,stratum:find(strataParent,i),orientation:s.orientation,faces:[]};p.area+=s.area;p.faces.push(i);patches.set(key,p);});
 const faceFilamentIds:string[]=Array(mesh.faces.length),surfaceZones:SurfaceZone[]=[],surfaceStrata:SurfaceStratum[]=[];
 const hash=(i:number)=>{let h=Math.imul(i+1,73856093);h^=h>>>16;return h>>>0;};
 for(let zone=0;zone<recipes.length;zone++){
  const weights=Object.entries(recipes[zone].weights);let occupied=0;
  for(const surface of ['top','bottom','side'] as const){
   const group=[...patches.entries()].filter(([,p])=>p.zone===zone&&p.surface===surface).sort(([a],[b])=>hash(a)-hash(b)||a-b);
   const area=group.reduce((s,[,p])=>s+p.area,0);if(!area)continue;occupied+=area;
   // Preserve the accepted pure Stepped loop/order; mixes use whole patches.
   const strata=new Map<number,typeof group>();
   for(const entry of group){const key=spatial?entry[1].stratum:0,g=strata.get(key)??[];g.push(entry);strata.set(key,g);}
   const used=new Map<string,number>();
   for(const entries of strata.values()){
    const localArea=entries.reduce((s,[,p])=>s+p.area,0),localUsed=new Map<string,number>();let traversed=0;
    for(const [,p] of entries){traversed+=p.area;const id=weights.reduce((best,w)=>w[1]*traversed-(localUsed.get(w[0])??0)>best[1]*traversed-(localUsed.get(best[0])??0)?w:best)[0];p.id=id;localUsed.set(id,(localUsed.get(id)??0)+p.area);}
    if(weights.length===2){
     // Each interpolated recipe contains at most two real spools. Correct the
     // final area debt by moving only whole occupied patches, largest first.
     // Two bounded passes avoid an unbounded subset-sum search. Stable hashed
     // ties retain spatial dispersion; tiny triangles cannot be used as paint
     // currency independently of their connected cell patch.
     const [first,second]=weights.map(w=>w[0]),target=weights[0][1]*localArea;
     const largest=entries.slice().sort((a,b)=>b[1].area-a[1].area||hash(a[0])-hash(b[0])||a[0]-b[0]);
     for(let pass=0;pass<2;pass++)for(const [,p] of largest){
      const current=localUsed.get(first)??0,delta=p.id===first?-p.area:p.area;
      if(Math.abs(current+delta-target)<Math.abs(current-target)-localArea*1e-12){
       p.id=p.id===first?second:first;localUsed.set(first,current+delta);localUsed.set(second,localArea-current-delta);
      }
     }
     // A bounded nearest-area exchange can resolve debt that no single whole
     // patch can improve. Four O(n log n) rounds, independent of mesh budget;
     // no triangle-level subdivision or exponential partition search.
     for(let pass=0;pass<4;pass++){
      const error=(localUsed.get(first)??0)-target;
      const secondPatches=largest.filter(([,p])=>p.id===second).sort((a,b)=>a[1].area-b[1].area||hash(a[0])-hash(b[0])||a[0]-b[0]);
      let bestError=Math.abs(error),exchange:[typeof entries[number],typeof entries[number]]|undefined;
      for(const a of largest){if(a[1].id!==first)continue;
       const desired=a[1].area-error;let lo=0,hi=secondPatches.length;
       while(lo<hi){const mid=(lo+hi)>>>1;if(secondPatches[mid][1].area<desired)lo=mid+1;else hi=mid;}
       for(const i of [lo-1,lo]){const b=secondPatches[i];if(!b)continue;const next=Math.abs(error-a[1].area+b[1].area);
        if(next<bestError-localArea*1e-12){bestError=next;exchange=[a,b];}
       }
      }
      if(!exchange)break;
      const [a,b]=exchange; a[1].id=second;b[1].id=first;
      const current=(localUsed.get(first)??0)-a[1].area+b[1].area;
      localUsed.set(first,current);localUsed.set(second,localArea-current);
     }
    }
    for(const [,p] of entries){used.set(p.id,(used.get(p.id)??0)+p.area);for(const i of p.faces)faceFilamentIds[i]=p.id;}
    if(spatial){
     const shares=Object.fromEntries(o.filaments.map(f=>[f.id,(localUsed.get(f.id)??0)/localArea])),deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(recipes[zone].weights[f.id]??0))));
     const maxPatchArea=entries.reduce((a,[,p])=>Math.max(a,p.area),0),orientation=entries[0][1].orientation;
     surfaceStrata.push({zone,surface,orientation,area:localArea,shares,deviation,patches:entries.length,maxPatchArea});
     if(deviation>.03||weights.some(([id])=>!(localUsed.get(id)!>0)))warnings.push(`Zone ${zone+1} ${surface} ${orientation} connected stratum: undersampled recipe, deviation ${(100*deviation).toFixed(2)} percentage points over ${localArea.toFixed(3)} mm², ${entries.length} occupied patches (largest ${maxPatchArea.toFixed(3)} mm²). Whole patches are retained; inspect toolpaths or adjust pitch/explicit stops.`);
    }
   }
   const shares=Object.fromEntries(o.filaments.map(f=>[f.id,(used.get(f.id)??0)/area])),deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(recipes[zone].weights[f.id]??0))));
   surfaceZones.push({zone,surface,area,shares,deviation,patches:group.length,maxPatchArea:Math.max(...group.map(([,p])=>p.area))});
   if(deviation>.03||weights.some(([id])=>!used.has(id)))warnings.push(`Zone ${zone+1} ${surface}: undersampled recipe, deviation ${(100*deviation).toFixed(2)} percentage points across ${group.length} occupied patches; inspect toolpaths or adjust pitch/explicit stops.`);
  }
  if(!(occupied>0))throw Error(`Linear zone ${zone+1} has no occupied surface; pure anchors/recipes unresolved.`);
  if(weights.length===1&&!faceFilamentIds.includes(weights[0][0]))throw Error(`Pure anchor ${weights[0][0]} is unresolved.`);
  const width=(zone===cuts.length?field.lo+field.span:cuts[zone])-(zone===0?field.lo:cuts[zone-1]);
  if(width<minimumNominalWidth)warnings.push(`Zone ${zone+1} width ${width.toFixed(3)} mm is below print-aware minimum ${minimumNominalWidth.toFixed(3)} mm; orientation/layer resolution and minimum features are unresolved.`);
 }
 for(const stop of ordered)if(!faceFilamentIds.includes(stop.filamentId))throw Error(`Missing pure anchor spool ${stop.filamentId}; no export generated.`);
 if(spatial)warnings.push(`Nominal XYZ pitch ${pitch.toFixed(3)} mm ≥ ${minimumNominalWidth.toFixed(3)} mm print-aware minimum. Clipped cells and curved or disconnected surface patches can contain arbitrarily narrow fragments; none are removed. Nominal pitch does not prove printable features.`);
 const colors=new Map(o.filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
 mesh.faces=mesh.faces.map((f,i)=>({...f,color:colors.get(faceFilamentIds[i])!}));
 const check=recheckSurface(mesh,budget);
 if(Math.abs(check.area-base.area)>base.area*1e-8||Math.abs(check.volume-base.volume)>base.volume*1e-8||check.lo.some((v,k)=>v!==base.lo[k])||check.hi.some((v,k)=>v!==base.hi[k]))throw Error('Linear clipping changed source bounds, surface area or volume; no export generated.');
 if(check.mesh.vertices.length!==mesh.vertices.length)throw Error('Generated physical surface has duplicate indexed positions; no repair applied.');
 // Distinct positions make closedSurface's remap the identity, so its edge
 // and vertex-link checks also certify the raw emitted indices.
 // Validate actual emitted indices/coordinates, not closedSurface's remap.
 // Source certification alone cannot prove binary64 interpolation is embedded.
 assertEmbeddedParts(mesh);
 // Return original splitter indices; validation welding never renumbers export.
 return {cells:[],mesh,faceFilamentIds,filaments:o.filaments.map(f=>({...f})),recipes,bands:[],warnings,minimumNominalWidth,maxEdge:check.maxEdge,surfaceZones,pitch,patchCount:patches.size,...(spatial?{surfaceStrata}:{}),...(radialField?{radialSurface:{metric:radialField.metric,center,axis:radialField.axis,lo:field.lo,hi:field.lo+field.span,positionError:tolerance,cuts}}:{})};
}

/** Keep the accepted Linear entrypoint and payload unchanged. */
export function assignPhysicalLinear3d(input:ParsedOff,o:DitherOptions,budget=250000){
 if(o.kind!=='linear')throw Error('XYZ surface paint requires Linear.');
 return assignPhysicalSurface3d(input,o,budget);
}
export function assignPhysicalRadial3d(input:ParsedOff,o:DitherOptions,budget=250000){
 if(o.kind!=='radial')throw Error('Radial surface paint requires Radial.');
 return assignPhysicalSurface3d(input,o,budget);
}
