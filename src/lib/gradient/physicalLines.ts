import type {ParsedOff} from '../../utils/offParser';
import {flatMesh, type PhysicalAssignment, type PhysicalBand, type PhysicalRingsOptions} from './physicalRings';
import {filamentRecipes} from './filamentRecipes';
import {smoothField} from './smoothField';
import {clipScalar} from './gradientScalarPrototype';
import {closedSurface,recheckSurface,assertEmbeddedParts} from './physicalLinear3d';
import {assertEmbeddedSurface} from './surfaceIntersections';
import {isBandWidthFactor} from './bandWidthFactor';
import {fadeBandPlan,validFadeSettings} from './fadeBandPlan';
type Vec=[number,number,number];
const area=(p:Vec[])=>{const o=p[0];return Math.abs(p.slice(1,-1).reduce((sum,a,i)=>{const b=p[i+2];return sum+(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);},0))/2;};
/** Exact integration of each occupied top triangle clipped by a scalar half-plane. */
export function occupiedLinearArea(mesh:ParsedOff,values:number[],top:number):(cut:number)=>number {
 const triangles=mesh.faces.filter(f=>f.vertices.every(i=>mesh.vertices[i][2]===top));
 return cut=>triangles.reduce((sum,f)=>{
  const out:Vec[]=[];
  for(let k=0;k<3;k++){
   const i=f.vertices[k],j=f.vertices[(k+1)%3],a=mesh.vertices[i],b=mesh.vertices[j],va=values[i],vb=values[j];
   if(va<=cut)out.push(a);
   if((va<=cut)!==(vb<=cut)){const t=(cut-va)/(vb-va);out.push(a.map((x,n)=>x+t*(b[n]-x)) as Vec);}
  }
  return sum+(out.length>=3?area(out):0);
 },0);
}
/** True 3D polygon area, used when the whole closed surface carries paint. */
const area3=(p:Vec[])=>{let sum:Vec=[0,0,0];for(let i=1;i+1<p.length;i++){const u=p[i].map((x,k)=>x-p[0][k]),v=p[i+1].map((x,k)=>x-p[0][k]);sum=[sum[0]+u[1]*v[2]-u[2]*v[1],sum[1]+u[2]*v[0]-u[0]*v[2],sum[2]+u[0]*v[1]-u[1]*v[0]];}return Math.hypot(...sum)/2;};
/** Exact integration of every surface triangle clipped by a scalar half-plane. */
function surfaceAreaBelow(mesh:ParsedOff,values:number[],cut:number){
 return mesh.faces.reduce((sum,f)=>{
  const out:Vec[]=[];
  for(let k=0;k<3;k++){
   const i=f.vertices[k],j=f.vertices[(k+1)%3],a=mesh.vertices[i],b=mesh.vertices[j],va=values[i],vb=values[j];
   if(va<=cut)out.push(a);
   if((va<=cut)!==(vb<=cut)){const t=(cut-va)/(vb-va);out.push(a.map((x,n)=>x+t*(b[n]-x)) as Vec);}
  }
  return sum+(out.length>=3?area3(out):0);
 },0);
}
/** Physical Lines on a closed surface that is not a single flat XY extrusion.
 * Bands along any axis use true whole-surface area quantiles and exact
 * conforming cuts; no voxel grid, no fallback to another pattern. */
export function assignPhysicalLines3d(input:ParsedOff,options:PhysicalRingsOptions,faceBudget=250_000):PhysicalAssignment {
 if(options.kind!=='linear'||options.pattern!=='lines'||!['smooth','step'].includes(options.mode))throw Error('Physical Lines require Linear / Lines / Smooth or Stepped X. No pattern fallback is applied.');
 if(options.centerOffset.length!==3||options.centerOffset.some(x=>!Number.isFinite(x)))throw Error('Physical Lines require a finite XYZ center offset.');
 if(Object.values(options.profile).some(x=>!Number.isFinite(x)||x<=0))throw Error('Enter positive nozzle diameter, line width and layer height.');
 const axis=options.axis;
 if(!axis||axis.length!==3||axis.some(x=>!Number.isFinite(x))||!axis.some(x=>x!==0))throw Error('Physical Lines require a finite nonzero XYZ axis.');
 const factor=options.minimumBandWidthFactor===undefined?1:options.minimumBandWidthFactor;
 if(options.mode==='step'&&(!isBandWidthFactor(factor)||!Number.isFinite(options.profile.lineWidth)||options.profile.lineWidth<=0))throw Error('Physical Bands require positive finite extrusion line width and a minimum width factor of 0.75, 1, 1.5 or 2.');
 const ordered=options.reverse?options.stops.slice().reverse().map(s=>({...s,position:1-s.position})):options.stops;
 const recipes=filamentRecipes(options.filaments,ordered,options.steps);
 if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops at 0 and 100%.');
 let base;try{base=closedSurface(input,faceBudget);}catch(error){
  // Sheets that touch along one edge are accepted like the other physical
  // paths; each part must still be a closed oriented body.
  if(!(error instanceof Error)||!/shared by more than two faces/.test(error.message)||/open on one side|inconsistent winding/.test(error.message))throw error;
  base=closedSurface(input,faceBudget,true,true);
 }
 if(!Number.isInteger(faceBudget)||faceBudget<base.mesh.faces.length||faceBudget>250_000)throw Error('Physical Lines exceed the 250000 face budget.');
 assertEmbeddedParts(base.mesh);
 const minimumNominalWidth=options.mode==='step'?factor*options.profile.lineWidth:2*Math.max(options.profile.nozzle,options.profile.lineWidth);
 const scale=Math.max(...axis.map(Math.abs)),unit=(axis.map(x=>x/scale) as Vec),length=Math.hypot(...unit),u=(unit.map(x=>x/length) as Vec);
 const values=base.mesh.vertices.map(v=>v.reduce((s,x,k)=>s+x*u[k],0));
 const lo=Math.min(...values),hi=Math.max(...values),span=hi-lo;
 const boundaries=[lo,...recipes.slice(1).map((r,i)=>lo+span*(r.position+recipes[i].position)/2),hi];
 const areaAt=(cut:number)=>surfaceAreaBelow(base.mesh,values,cut);
 const bands:PhysicalBand[]=[],warnings:string[]=[];
 for(let zone=0;zone<recipes.length;zone++){
  const a=boundaries[zone],b=boundaries[zone+1],weights=Object.entries(recipes[zone].weights);
  if(weights.length>2)throw Error(`Physical Lines zone ${zone+1} needs at most two spools per section.`);
  if(b-a<weights.length*minimumNominalWidth)throw Error(`Physical Lines zone ${zone+1} needs ${weights.length*minimumNominalWidth} mm nominal space. Reduce steps or review nozzle/line width.`);
  const start=areaAt(a),end=areaAt(b);
  if(!(end>start))throw Error(`Physical Lines zone ${zone+1} has no occupied surface area.`);
  if(weights.length===1){bands.push({lo:a,hi:b,filamentId:weights[0][0],zone});continue;}
  const target=start+(end-start)*weights[0][1];let l=a,h=b;
  for(let k=0;k<48;k++){const m=(l+h)/2;if(areaAt(m)<target)l=m;else h=m;}
  const exact=(l+h)/2,cut=Math.max(a+minimumNominalWidth,Math.min(b-minimumNominalWidth,exact));
  if(Math.abs(cut-exact)>1e-9)warnings.push(`Zone ${zone+1}: minimum nominal band ${minimumNominalWidth.toFixed(3)} mm changed the requested recipe proportions.`);
  bands.push({lo:a,hi:cut,filamentId:weights[0][0],zone},{lo:cut,hi:b,filamentId:weights[1][0],zone});
 }
 const mesh=clipScalar(base.mesh,values,bands.slice(0,-1).map(b=>b.hi),bands.map((_,i)=>[i,0,0,1]),faceBudget,true);
    const check=recheckSurface(mesh,faceBudget);
 if(check.mesh.vertices.length!==mesh.vertices.length)throw Error('Physical Lines have duplicate indexed positions; no repair applied.');
 if(Math.abs(check.area-base.area)>base.area*1e-8||Math.abs(check.volume-base.volume)>base.volume*1e-8||check.lo.some((v,k)=>v!==base.lo[k])||check.hi.some((v,k)=>v!==base.hi[k]))throw Error('Physical Lines changed source bounds, surface area or volume; no export generated.');
 assertEmbeddedParts(mesh);
 const faceFilamentIds=mesh.faces.map(f=>{
  const t=[0,1,2].map(k=>f.vertices.reduce((s,i)=>s+mesh.vertices[i][k],0)/3).reduce((s,x,k)=>s+x*u[k],0);
  return (bands.find(b=>t<=b.hi)??bands.at(-1)!).filamentId;
 });
 const colors=new Map(options.filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
 mesh.faces=mesh.faces.map((f,i)=>({...f,color:colors.get(faceFilamentIds[i])!}));
 const used=new Set(faceFilamentIds);
 for(const s of ordered)if(!used.has(s.filamentId))throw Error(`Physical filament ${s.filamentId} has no assigned faces.`);
 if(options.fadeSettings!==undefined)warnings.push('Fade needs a flat XY extrusion with vertical walls; this closed surface uses plain bands. No fade is applied.');
 warnings.push(`Lines follow true whole-surface area quantiles along the axis; horizontal and vertical surfaces share each band. Nominal band width ${minimumNominalWidth.toFixed(3)} mm does not prove printable features. Surface paint is not internal volume mixing.`);
 let maxEdge=0;
 for(const f of mesh.faces)for(let k=0;k<3;k++){const a=mesh.vertices[f.vertices[k]],b=mesh.vertices[f.vertices[(k+1)%3]];maxEdge=Math.max(maxEdge,Math.hypot(...a.map((x,j)=>x-b[j])));}
 return {mesh,faceFilamentIds,filaments:options.filaments.map(f=>({...f})),recipes,bands,warnings,minimumNominalWidth,maxEdge};
}
/** Physical Lines use exact conforming planes, occupied area quantiles, and slot
 * labels independent of RGB. No uniform refinement or virtual filament slots. */
export function assignPhysicalLines(input:ParsedOff,options:PhysicalRingsOptions,faceBudget=250_000):PhysicalAssignment {
 const stepped=options.mode==='step';
 const fade=options.fadeSettings;
 if(fade!==undefined&&(stepped||!validFadeSettings(fade)))throw Error('Lines: Fade requires valid settings and Smooth transition.');
 if(options.kind!=='linear'||options.pattern!=='lines'||!['smooth','step'].includes(options.mode))throw Error('Physical Lines require Linear / Lines / Smooth or Stepped X. No pattern fallback is applied.');
 if(stepped&&(options.filaments.length!==2||!options.axis||!Number.isFinite(options.axis[0])||options.axis[0]===0||options.axis[1]!==0||options.axis[2]!==0))throw Error('Physical Bands Stepped requires Linear X and exactly two selected filaments. Choose X or Smooth; no fallback is applied.');
 const axis=options.axis;
 if(!axis||axis.length!==3||axis.some(x=>!Number.isFinite(x))||axis[2]!==0||!(Math.hypot(axis[0],axis[1])>0))throw Error('Physical Lines require a finite nonzero XY direction; Z components are unsupported.');
 if(Object.values(options.profile).some(x=>!Number.isFinite(x)||x<=0))throw Error('Enter positive nozzle diameter, line width and layer height.');
 const factor=options.minimumBandWidthFactor===undefined?1:options.minimumBandWidthFactor;
 if(stepped&&(!isBandWidthFactor(factor)||!Number.isFinite(options.profile.lineWidth)||options.profile.lineWidth<=0))throw Error('Physical Bands require positive finite extrusion line width and a minimum width factor of 0.75, 1, 1.5 or 2.');
 if(options.centerOffset.length!==3||options.centerOffset.some(x=>!Number.isFinite(x))||options.centerOffset[2]!==0)throw Error('Physical Lines do not support Z center offsets.');
 const ordered=options.reverse?options.stops.slice().reverse().map(s=>({...s,position:1-s.position})):options.stops;
 const recipes=filamentRecipes(options.filaments,ordered,fade?ordered.length:options.steps);
 if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops at 0 and 100%.');
 const {mesh:base,hi}=flatMesh(input);
 if(!Number.isInteger(faceBudget)||faceBudget<base.faces.length||faceBudget>250_000)throw Error('Physical Lines exceed the 250000 face budget.');
 // The opt-in Stepped slice reuses Lines' recipe boundaries and occupied-area
 // quantiles. It adds no volume partition or optical-mixing model. Existing
 // Smooth output keeps its established clipping path and defaults.
 const exactBoundary=stepped||!!fade;
 const sourceCheck=exactBoundary?closedSurface(base,faceBudget):null;
 if(exactBoundary)assertEmbeddedSurface(base);
 const field=smoothField(base,'linear',axis,[0,0,0],0,[],false);
 const values=base.vertices.map(v=>v.reduce((s,x,k)=>s+x*field.axis[k],0));
 const areaAt=occupiedLinearArea(base,values,hi[2]);
 const boundaries=[field.lo,...recipes.slice(1).map((r,i)=>field.lo+field.span*(r.position+recipes[i].position)/2),field.lo+field.span];
 const minimumNominalWidth=fade?options.profile.lineWidth*fade.thickness:stepped?factor*options.profile.lineWidth:2*Math.max(options.profile.nozzle,options.profile.lineWidth);
 let fadeLineCount:number|undefined;
 const bands:PhysicalBand[]=[],warnings:string[]=[];
 if(fade){
  const plan=fadeBandPlan(field.lo,field.lo+field.span,ordered,options.profile.lineWidth,fade,options.ringRange);
  bands.push(...plan.bands);warnings.push(...plan.warnings);fadeLineCount=plan.cycles.length;
 }else for(let zone=0;zone<recipes.length;zone++){
  const a=boundaries[zone],b=boundaries[zone+1],weights=Object.entries(recipes[zone].weights);
  if(b-a<weights.length*minimumNominalWidth)throw Error(`Physical Lines zone ${zone+1} needs ${weights.length*minimumNominalWidth} mm nominal space. Reduce steps or review nozzle/line width.`);
  const start=areaAt(a),end=areaAt(b);
  if(!(end>start))throw Error(`Physical Lines zone ${zone+1} has no occupied top area.`);
  if(weights.length===1){bands.push({lo:a,hi:b,filamentId:weights[0][0],zone});continue;}
  const target=start+(end-start)*weights[0][1];let l=a,h=b;
  for(let k=0;k<48;k++){const m=(l+h)/2;if(areaAt(m)<target)l=m;else h=m;}
  const exact=(l+h)/2,cut=Math.max(a+minimumNominalWidth,Math.min(b-minimumNominalWidth,exact));
  if(Math.abs(cut-exact)>1e-9)warnings.push(`Zone ${zone+1}: minimum nominal band ${minimumNominalWidth.toFixed(3)} mm changed the requested recipe proportions.`);
  bands.push({lo:a,hi:cut,filamentId:weights[0][0],zone},{lo:cut,hi:b,filamentId:weights[1][0],zone});
 }
 // clipScalar carries band indices through clipping. Actual RGB is restored only
 // after recovering physical IDs, so equal colors never collapse spool identity.
 const mesh=clipScalar(base,values,bands.slice(0,-1).map(b=>b.hi),bands.map((_,i)=>[i,0,0,1]),faceBudget,exactBoundary);
 if(sourceCheck){
  const check=recheckSurface(mesh,faceBudget);
  if(check.mesh.vertices.length!==mesh.vertices.length)throw Error('Physical Bands have duplicate indexed positions; no repair applied.');
  if(Math.abs(check.area-sourceCheck.area)>sourceCheck.area*1e-8||Math.abs(check.volume-sourceCheck.volume)>sourceCheck.volume*1e-8||check.lo.some((v,k)=>v!==sourceCheck.lo[k])||check.hi.some((v,k)=>v!==sourceCheck.hi[k]))throw Error('Physical Bands changed source bounds, surface area or volume; no export generated.');
  assertEmbeddedSurface(mesh);
 }
 const faceFilamentIds=mesh.faces.map(f=>bands[f.color![0]].filamentId);
 const colors=new Map(options.filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
 mesh.faces=mesh.faces.map((f,i)=>({...f,color:colors.get(faceFilamentIds[i])!}));
 const used=new Set(faceFilamentIds);
 for(const s of ordered)if(!used.has(s.filamentId))throw Error(`Physical filament ${s.filamentId} has no assigned faces.`);
 let maxEdge=0;
 for(const f of mesh.faces)for(let k=0;k<3;k++){const a=mesh.vertices[f.vertices[k]],b=mesh.vertices[f.vertices[(k+1)%3]];maxEdge=Math.max(maxEdge,Math.hypot(...a.map((x,j)=>x-b[j])));}
 return {mesh,faceFilamentIds,filaments:options.filaments.map(f=>({...f})),recipes,bands,warnings,minimumNominalWidth,maxEdge,...(fadeLineCount!==undefined?{fadeLineCount}:{})};
}
