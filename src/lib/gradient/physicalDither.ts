import {assignPhysicalCircular3d} from './physicalCircular3d';
import {assignPhysicalLinear3d,assignPhysicalRadial3d} from './physicalLinear3d';
import type {ParsedOff} from '../../utils/offParser';
import {flatMesh,type PhysicalAssignment,type PhysicalRingsOptions} from './physicalRings';
import {clipScalar} from './gradientScalarPrototype';
import {smoothField} from './smoothField';
import {filamentRecipes} from './filamentRecipes';
import {circularGradient,angularValue} from './gradientNonlinearPrototype';
import {angularDiagnostics,type AngularDitherInfo} from './physicalAngular';
import {occupiedRadialArea,radiusRange,refineRadialBoundaries} from './radialAdaptive';
export type DitherOptions=PhysicalRingsOptions & {ditherPitch?:number;rotation?:number};
export type RadialDitherZone={lo:number;hi:number;area:number;shares:Record<string,number>;deviation:number};
export type DitherCell={x:number;y:number;zone:number;area:number;filamentId:string};
/** Global conforming planes partition actual occupied geometry. All triangles in
 * an occupied cell/zone share one spool; area debt, never triangle count, selects it. */
export function assignPhysicalDither(input:ParsedOff,o:DitherOptions,budget=250_000):PhysicalAssignment & {cells:DitherCell[];pitch:number;angular?:AngularDitherInfo;radial?:{center:[number,number,number];positionError:number;zones:RadialDitherZone[]}} {
 // Keep accepted Smooth flat XY requests on their original byte-identical path.
 if(o.kind==='linear'&&o.pattern==='dither'){
  let acceptedFlat=false;
  if(o.axis?.length===3&&o.axis[2]===0&&o.axis.every(Number.isFinite)&&Math.hypot(...o.axis)>0&&Number.isFinite(Math.hypot(...o.axis))){try{flatMesh(input);acceptedFlat=true;}catch{/* General validation below fails closed. */}}
  if(!acceptedFlat)return assignPhysicalLinear3d(input,o,budget);
 }
 if(o.kind==='radial'&&o.pattern==='dither'){
  let acceptedFlat=false;if(o.radialMetric===undefined){try{flatMesh(input);acceptedFlat=true;}catch{/* General closed surface validation below. */}}
  if(!acceptedFlat)return assignPhysicalRadial3d(input,o,budget);
  if(o.mode==='step'&&o.steps>o.stops.length){
   if(o.centerOffset.length!==3||o.centerOffset.some(x=>!Number.isFinite(x))||o.centerOffset[2]!==0)throw Error('Physical Dither does not support Z offsets.');
   const r=assignPhysicalRadial3d(input,{...o,radialMetric:'cylindrical',axis:[0,0,1]},budget),d=r.radialSurface!;
   const top=input.vertices.reduce((z,v)=>Math.max(z,v[2]),-Infinity);
   const radial=radialDiagnostics(r.mesh,input,top,d.center,[d.lo,...d.cuts,d.hi],r.recipes,r.pitch,r.warnings,r.faceFilamentIds,d.positionError);
   return {...r,radial};
  }
 }
 if(o.kind==='circular'&&o.pattern==='dither'){
  let acceptedFlat=false;
  if(o.axis?.length===3&&o.axis.every(Number.isFinite)&&o.axis[0]===0&&o.axis[1]===0&&Number.isFinite(Math.hypot(...o.axis))&&Math.hypot(...o.axis)>0&&o.centerOffset[2]===0){try{flatMesh(input);acceptedFlat=true;}catch{/* General surface validation below. */}}
  if(!acceptedFlat)return assignPhysicalCircular3d(input,o,budget);
 }
 const radial=o.kind==='radial',angular=o.kind==='circular';
 if(o.pattern!=='dither'||!['linear','radial','circular'].includes(o.kind)||!['smooth','step'].includes(o.mode))throw Error('Physical Dither requires Linear, Radial or Circular / Smooth or Stepped.');
 if(angular&&(!o.axis||o.axis.length!==3||o.axis.some(x=>!Number.isFinite(x))||o.axis[0]!==0||o.axis[1]!==0||!o.axis[2]))throw Error('Physical Circular requires the Z axis normal to the XY extrusion; tilted/X/Y axes are unsupported.');
 if(angular&&!Number.isFinite(o.rotation??0))throw Error('Invalid circular rotation.');
 if(!Number.isInteger(o.steps)||o.steps<2||o.steps>30)throw Error('Invalid gradient step count.');
 if(!radial&&!angular&&(!o.axis||o.axis.length!==3||o.axis.some(x=>!Number.isFinite(x))||o.axis[2]!==0||!Math.hypot(o.axis[0],o.axis[1])))throw Error('Physical Dither requires a finite nonzero XY axis; Z is unsupported.');
 if(o.centerOffset.length!==3||o.centerOffset.some(x=>!Number.isFinite(x))||o.centerOffset[2]!==0)throw Error('Physical Dither does not support Z offsets.');
 if(Object.values(o.profile).some(x=>!Number.isFinite(x)||x<=0))throw Error('Enter positive print profile dimensions.');
 const minimumNominalWidth=2*Math.max(o.profile.nozzle,o.profile.lineWidth),pitch=o.ditherPitch??minimumNominalWidth*2;
 if(!Number.isFinite(pitch)||pitch<minimumNominalWidth)throw Error(`Dither pitch must be at least ${minimumNominalWidth} mm.`);
 const {mesh:base,lo,hi}=flatMesh(input);
 if(!Number.isInteger(budget)||budget<base.faces.length||budget>250_000)throw Error('Dither exceeds 250000 triangle budget.');
 const ordered=o.reverse?o.stops.slice().reverse().map(s=>({...s,position:1-s.position})):o.stops;
 const recipes=filamentRecipes(o.filaments,ordered,o.steps);
 if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops.');
 const center:[number,number,number]=[(lo[0]+hi[0])/2+o.centerOffset[0],(lo[1]+hi[1])/2+o.centerOffset[1],0];
 const projected=radial?{vertices:base.vertices.map(v=>[v[0],v[1],0] as [number,number,number]),faces:base.faces.filter(f=>f.vertices.every(i=>base.vertices[i][2]===hi[2]))}:base;
 const field=angular?smoothField(base,'circular',o.axis!,center,o.rotation??0,[],false):radial?smoothField(projected,'radial',[0,0,1],center,0,[],false):smoothField(base,'linear',o.axis!,[0,0,0],0,[],false);
 const cuts=recipes.slice(1).map((r,i)=>field.lo+field.span*(r.position+recipes[i].position)/2);
 const scalar=(v:number[])=>angular?angularValue(v as [number,number,number],center,o.axis!,o.rotation??0):radial?Math.hypot(v[0]-center[0],v[1]-center[1]):v.reduce((s,x,k)=>s+x*field.axis[k],0);
 const zoneAt=(v:number[])=>{const t=scalar(v);const z=cuts.findIndex(c=>t<=c);return z<0?recipes.length-1:z;};
 const colors=Array.from({length:recipes.length},()=>[0,0,0,1] as [number,number,number,number]);

 // Reuse the accepted pure-anchor radial splitter when no mix recipe is requested.
 if(radial&&o.mode==='step')return radialStepped(base,o,budget,center,[field.lo,...cuts,field.lo+field.span],recipes,pitch,minimumNominalWidth);

 // Bound both plane count and cell work before allocating; budget is never raised.
 const nx=Math.ceil((hi[0]-lo[0])/pitch),ny=Math.ceil((hi[1]-lo[1])/pitch);
 if(nx*ny>30_000||nx+ny>2000||base.faces.length*(nx+ny+recipes.length)>10_000_000)throw Error('Dither grid exceeds bounded cell budget; increase pitch.');
 // Reuse exact ideal angular planes, including seam and orthogonal guard.
 // Classify spatial centroids only AFTER clipping; never average wrapped angles.
 let mesh=angular?circularGradient(base,center,o.axis!,o.rotation??0,recipes.map(r=>({position:r.position,color:colors[0]})),budget):radial?base:clipScalar(base,base.vertices.map(scalar),cuts,colors,budget);
 for(const k of [0,1]){
  const n=k===0?nx:ny,planes=Array.from({length:n-1},(_,i)=>lo[k]+(i+1)*pitch);
  mesh=clipScalar(mesh,mesh.vertices.map(v=>v[k]),planes,Array.from({length:n},()=>colors[0]),budget);
 }
 const index=(v:number[],k:number)=>Math.min((k===0?nx:ny)-1,Math.max(0,Math.floor((v[k]-lo[k])/pitch)));
 const key=(x:number,y:number,z:number)=>radial?`${x},${y}`:`${x},${y},${z}`;
 const occupied=new Map<string,DitherCell>();
 const moments=new Map<string,[number,number]>(),ranges=new Map<string,[number,number]>();
 const faceKeys=mesh.faces.map(f=>{
  const vs=f.vertices.map(i=>mesh.vertices[i]),v=[0,1,2].map(k=>vs.reduce((s,p)=>s+p[k],0)/3);
  if((angular||o.mode==='step')&&!vs.every(p=>p[2]===hi[2])&&!vs.every(p=>p[2]===lo[2])){
   // A boundary wall lying exactly on a grid/ray plane belongs to material
   // on its inward side. Only the lookup point moves, never the geometry.
   const [a,b,c]=vs,u=b.map((x,k)=>x-a[k]),w=c.map((x,k)=>x-a[k]);
   const nx=u[1]*w[2]-u[2]*w[1],ny=u[2]*w[0]-u[0]*w[2],n=Math.hypot(nx,ny);
   if(n>0){v[0]-=nx/n*pitch*1e-9;v[1]-=ny/n*pitch*1e-9;}
  }
  const x=index(v,0),y=index(v,1),zone=zoneAt(v),id=key(x,y,zone);
  if(vs.every(p=>p[2]===hi[2])){const [a,b,c]=vs,area=((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;const cell=occupied.get(id)??{x,y,zone,area:0,filamentId:''};cell.area+=area;occupied.set(id,cell);if(radial){const m=moments.get(id)??[0,0];m[0]+=v[0]*area;m[1]+=v[1]*area;moments.set(id,m);const r=radiusRange(vs.map(p=>[p[0]-center[0],p[1]-center[1]]));const old=ranges.get(id);ranges.set(id,old?[Math.min(old[0],r[0]),Math.max(old[1],r[1])]:r);}}return id;
 });
 const cells=[...occupied.values()],warnings:string[]=[];
 warnings.push(o.mode==='step'?'Stepped uses requested spool-mix recipes at midpoint boundaries; whole occupied print-aware cells retain selected spool identities.':'Smooth samples interpolated spool recipes at Gradient steps positions; physical zones are piecewise constant, not continuous optical mixing.');
 if(radial)for(const [id,c] of occupied){
  const m=moments.get(id)!,range=ranges.get(id)!;
  c.zone=zoneAt([m[0]/c.area,m[1]/c.area,0]);
  // Protect complete true endpoint zones, including occupied fragments whose
  // cell centroid lies across a boundary. No radial geometry cuts or cell loss.
  const inner=range[0]<cuts[0],outer=range[1]>cuts.at(-1)!;
  if(inner&&outer)throw Error('Dither cell overlaps both radial anchors; reduce pitch or steps.');
  if(inner)c.zone=0;else if(outer)c.zone=recipes.length-1;
 }
 // Stable coordinate permutation disperses cells; weighted cumulative debt keeps
 // proportions meaningful even for holes and clipped boundary cells.
 const rank=(c:DitherCell)=>{let h=Math.imul(c.x+1,73856093)^Math.imul(c.y+1,19349663);h^=h>>>16;return h>>>0;};
 for(let zone=0;zone<recipes.length;zone++){
  const group=cells.filter(c=>c.zone===zone).sort((a,b)=>rank(a)-rank(b)||a.x-b.x||a.y-b.y),weights=Object.entries(recipes[zone].weights);
  const total=group.reduce((s,c)=>s+c.area,0);if(!(total>0))throw Error(`Dither zone ${zone+1} has no occupied area.`);
  const used=new Map<string,number>();let traversed=0;
  for(const c of group){traversed+=c.area;const id=weights.reduce((best,w)=>w[1]*traversed-(used.get(w[0])??0)>best[1]*traversed-(used.get(best[0])??0)?w:best)[0];c.filamentId=id;used.set(id,(used.get(id)??0)+c.area);}
  if(weights.some(([id])=>!used.has(id)))warnings.push(`Zone ${zone+1} is undersampled: a requested mix component has no occupied cell; reduce pitch. No substitute spool is introduced.`);
  const error=Math.max(...weights.map(([id,w])=>Math.abs((used.get(id)??0)/total-w)));
  warnings.push(`Zone ${zone+1}: occupied-area recipe deviation ${(error*100).toFixed(2)} percentage points at ${pitch.toFixed(3)} mm pitch.`);
 }
 const slivers=cells.filter(c=>c.area<pitch*pitch*(1-1e-8)).length;
 if(slivers)warnings.push(`${slivers} clipped boundary/zone cells may contain slivers below nominal minimum ${minimumNominalWidth.toFixed(3)} mm; inspect toolpaths. Nominal pitch does not establish printability.`);
 if(radial&&slivers)warnings.push('Clipped radial grid cells may include disconnected fragments and narrow arms below printable width; reduce pitch and inspect native toolpaths. No fragment is removed.');
 const faceFilamentIds=faceKeys.map(k=>{const c=occupied.get(k);if(!c)throw Error('Dither wall has no matching occupied cell; no export generated.');return c.filamentId;});
 for(const s of ordered)if(!faceFilamentIds.includes(s.filamentId))throw Error(`Physical filament ${s.filamentId} has no assigned faces; increase occupied resolution.`);
 const palette=new Map(o.filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
 mesh.faces=mesh.faces.map((f,i)=>({...f,color:palette.get(faceFilamentIds[i])!}));
 // Refuse clipping defects; no repair or missing-face fallback.
 const edges=new Map<string,{n:number;b:number}>();let maxEdge=0;
 for(const f of mesh.faces)for(let k=0;k<3;k++){const a=f.vertices[k],b=f.vertices[(k+1)%3],id=[Math.min(a,b),Math.max(a,b)].join(),e=edges.get(id)??{n:0,b:0};e.n++;e.b+=a<b?1:-1;edges.set(id,e);maxEdge=Math.max(maxEdge,Math.hypot(...mesh.vertices[a].map((x,j)=>x-mesh.vertices[b][j])));}
 const volume=(m:ParsedOff)=>m.faces.reduce((sum,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return sum+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
 if(Math.abs(volume(mesh)-volume(base))>Math.abs(volume(base))*1e-8)throw Error('Dither clipping changed volume; no export generated.');
 if([...edges.values()].some(e=>e.n!==2||e.b!==0))throw Error('Dither clipping did not preserve shared edges/watertight winding; no repair applied.');
 const angularInfo=angular?angularDiagnostics(mesh,base,hi[2],center,o.axis!,o.rotation??0,[0,...cuts,1],recipes,pitch,warnings,faceFilamentIds):undefined;
 const radialInfo=radial?radialDiagnostics(mesh,base,hi[2],center,[field.lo,...cuts,field.lo+field.span],recipes,pitch,warnings,faceFilamentIds):undefined;
 return {...(angularInfo?{angular:angularInfo}:{}),...(radialInfo?{radial:radialInfo}:{}),mesh,faceFilamentIds,filaments:o.filaments.map(f=>({...f})),recipes,bands:[],warnings,minimumNominalWidth,maxEdge,cells,pitch};
}

/** Independent disk/triangle integration over exported top faces. Whole occupied
 * XY cells approximate zones; the cell diagonal bounds radial position error,
 * including clipped/disconnected cells whose centroid may lie in a void. Endpoint
 * overlap reservations expand anchor paint by at most the same cell diagonal. */
function radialDiagnostics(mesh:ParsedOff,base:ParsedOff,top:number,center:[number,number,number],bounds:number[],recipes:ReturnType<typeof filamentRecipes>,pitch:number,warnings:string[],faceIds:string[],boundaryTolerance?:number){
 const positionError=boundaryTolerance??Math.SQRT2*pitch,areaAt=occupiedRadialArea(base,center,top);
 const bySpool=new Map([...new Set(faceIds)].map(id=>[id,occupiedRadialArea({vertices:mesh.vertices,faces:mesh.faces.filter((_,i)=>faceIds[i]===id)},center,top)]));
 const zones:RadialDitherZone[]=[];
 for(let z=0;z<recipes.length;z++){
  const lo=bounds[z],hi=bounds[z+1],area=areaAt(hi)-areaAt(lo);
  if(!(area>1e-10))throw Error(`Dither true radial zone ${z+1} has no occupied area; change center or steps.`);
  const shares=Object.fromEntries([...bySpool].map(([id,at])=>[id,Math.max(0,at(hi)-at(lo))/area]));
  if(Math.abs(Object.values(shares).reduce((a,b)=>a+b,0)-1)>1e-7)throw Error('Dither true radial area did not conserve occupied material.');
  const deviation=Math.max(...[...bySpool.keys()].map(id=>Math.abs(shares[id]-(recipes[z].weights[id]??0))));
  zones.push({lo,hi,area,shares,deviation});
  warnings.push(`True radial zone ${z+1}: occupied area ${area.toFixed(3)} mm²; mesh recipe deviation ${(deviation*100).toFixed(2)} percentage points.`);
  if(hi-lo<positionError)warnings.push(`Radial zone ${z+1} is undersampled: width ${(hi-lo).toFixed(3)} mm < ${boundaryTolerance===undefined?'cell diagonal':'boundary tolerance'} ${positionError.toFixed(3)} mm; ${boundaryTolerance===undefined?'reduce pitch or steps':'move explicit stops or review print dimensions'}.`);
  if(boundaryTolerance===undefined&&(z===0||z===recipes.length-1)){
   const id=Object.keys(recipes[z].weights)[0];
   if(Math.abs(shares[id]-1)>1e-7)throw Error('Dither pure true radial anchor was not preserved.');
  }
 }
 if(boundaryTolerance===undefined)warnings.push(`Radial zones use whole occupied XY cell centroids with endpoint-overlap cells reserved for pure anchors, not circular cuts. Conservative radial position error ≤ ${positionError.toFixed(3)} mm (cell diagonal at ${pitch.toFixed(3)} mm pitch).`);
 return {center,positionError,zones};
}

/** Reuse the Rings conforming splitter at true radius midpoints, without its
 * occupied-area quantiles or mixed bands. Pitch cannot change pure stop zones. */
function radialStepped(base:ParsedOff,o:DitherOptions,budget:number,center:[number,number,number],bounds:number[],recipes:ReturnType<typeof filamentRecipes>,pitch:number,minimumNominalWidth:number){
 const top=base.vertices.reduce((z,v)=>Math.max(z,v[2]),-Infinity);
 const tolerance=minimumNominalWidth/4,cuts=bounds.slice(1,-1);
 const mesh=refineRadialBoundaries(base,center,cuts,tolerance,budget);
 const zoneAt=(v:number[])=>{const radius=Math.hypot(v[0]-center[0],v[1]-center[1]),z=cuts.findIndex(c=>radius<=c);return z<0?recipes.length-1:z;};
 const sampledZones=new Set<number>();
 const faceFilamentIds=mesh.faces.map(f=>{
  const v=[0,1,2].map(k=>f.vertices.reduce((s,i)=>s+mesh.vertices[i][k],0)/3);
  const zone=zoneAt(v);if(f.vertices.every(i=>mesh.vertices[i][2]===top))sampledZones.add(zone);
  return Object.keys(recipes[zone].weights)[0];
 });
 for(let z=0;z<recipes.length;z++)if(!sampledZones.has(z))throw Error(`Radial Stepped zone ${z+1} has no sampled occupied top area at adaptive resolution; no export generated.`);
 const warnings=['Stepped uses the requested pure anchor recipes at midpoint boundaries. Increase Gradient steps to add spool-mix recipes.',
  `Radial Stepped uses adaptive midpoint boundaries (tolerance ${tolerance.toFixed(3)} mm), without mix cells. Dither pitch does not affect this geometry or paint. Boundary triangles may straddle true circles; inspect native toolpaths.`,
  'Nominal radial width does not resolve narrow arms, holes or boundary fragments below printable width. No fragment is removed; inspect native toolpaths.'];
 const bands=recipes.map((r,z)=>({lo:bounds[z],hi:bounds[z+1],zone:z,filamentId:Object.keys(r.weights)[0]}));
 for(const b of bands)if(b.hi-b.lo<minimumNominalWidth)warnings.push(`Radial zone ${b.zone+1}: width ${(b.hi-b.lo).toFixed(3)} mm is below nominal minimum ${minimumNominalWidth.toFixed(3)} mm; minimum printable features are unresolved. No zone is removed.`);
 for(const id of new Set(o.stops.map(s=>s.filamentId)))if(!faceFilamentIds.includes(id))throw Error(`Physical filament ${id} has no assigned faces at adaptive resolution; no export generated.`);
 const palette=new Map(o.filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
 mesh.faces=mesh.faces.map((f,i)=>({...f,color:palette.get(faceFilamentIds[i])!}));
 const edges=new Map<string,{n:number;b:number}>();let maxEdge=0;
 for(const f of mesh.faces)for(let k=0;k<3;k++){
  const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),e=edges.get(key)??{n:0,b:0};e.n++;e.b+=a<b?1:-1;edges.set(key,e);
  maxEdge=Math.max(maxEdge,Math.hypot(...mesh.vertices[a].map((x,j)=>x-mesh.vertices[b][j])));
 }
 if([...edges.values()].some(e=>e.n!==2||e.b!==0))throw Error('Radial Stepped refinement did not preserve closed oriented shared edges; no export generated.');
 const volume=(m:ParsedOff)=>m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
 if(Math.abs(volume(mesh)-volume(base))>Math.abs(volume(base))*1e-8)throw Error('Radial Stepped refinement changed volume; no export generated.');
 const radial=radialDiagnostics(mesh,base,top,center,bounds,recipes,pitch,warnings,faceFilamentIds,tolerance);
 for(const z of radial.zones)if(z.deviation>.02)warnings.push('Radial Stepped true-zone mesh deviation exceeds 2 percentage points; adaptive resolution has not resolved this feature. Inspect diagnostics and native toolpaths.');
 return {mesh,faceFilamentIds,filaments:o.filaments.map(f=>({...f})),recipes,bands,warnings,minimumNominalWidth,maxEdge,cells:[],pitch,radial};
}
