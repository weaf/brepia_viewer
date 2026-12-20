import type {ParsedOff} from '../../utils/offParser';
import {connectedClosedShells} from '../../utils/orcaSplitSafeThreeMf';
import {parsePhysicalOff} from './physicalOff';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {assignPhysicalLines,assignPhysicalLines3d} from './physicalLines';
import {assignPhysicalRings,type PhysicalAssignment} from './physicalRings';
import {filamentRecipes,type PhysicalFilament} from './filamentRecipes';
import {physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
import {smoothField,type SmoothField} from './smoothField';
import {linearGradientMesh} from './gradientLinearPrototype';
import {radialGradient,circularGradient} from './gradientNonlinearPrototype';
import {printPalette} from './gradientPalettePrototype';
import {SOURCE_TEXT_BUDGET,sourceBudgetLabel} from './precisionTransport';
type Vec=[number,number,number];
export type GradientPart={id:string;index:number;mesh:ParsedOff;lo:Vec;hi:Vec;closed:boolean;issue:string|null;originalColors:string[]};
export type PartCatalog={sourceKey:string;parts:GradientPart[]};
export type PartRequest={sourceKey:string;assignments:Record<string,DitherOptions>;unassigned:Record<string,string>};
const originalColorKey=(color:ParsedOff['faces'][number]['color'])=>color===null?'uncolored':color.join(',');
export const mappingKey=(id:string,color:string)=>id+'/'+color;

/** Compact each existing edge-connected OFF component without translating or
 * welding it to another component. IDs are valid only within this exact source. */
export async function gradientPartCatalog(text:string,physicalMesh?:ParsedOff):Promise<PartCatalog>{
 if(new Blob([text]).size>SOURCE_TEXT_BUDGET)throw Error(`Gradient input exceeds ${sourceBudgetLabel}.`);
 const mesh=physicalMesh??parsePhysicalOff(text);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 const sourceKey=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const shells=connectedClosedShells(mesh);
 if(shells.length>256)throw Error('Per-part gradients support at most 256 connected components.');
 const parts:GradientPart[]=shells.map((shell,index)=>{
  const vertices:Vec[]=[],remap=new Map<number,number>();
  const faces=shell.faceIndices.map(i=>({...mesh.faces[i],vertices:mesh.faces[i].vertices.map(v=>{
   let id=remap.get(v);if(id===undefined){id=vertices.length;vertices.push(mesh.vertices[v]);remap.set(v,id);}return id;
  }) as Vec}));
  const lo:Vec=[Infinity,Infinity,Infinity],hi:Vec=[-Infinity,-Infinity,-Infinity];
  for(const v of vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}
  // Edge count alone does not establish oriented, nondegenerate closed geometry.
  const edges=new Map<string,number>();let volume=0,degenerate=false;
  for(const f of faces){
   const [a,b,c]=f.vertices.map(i=>vertices[i]);
   const u=b.map((v,k)=>v-a[k]),v=c.map((v,k)=>v-a[k]);
   if(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])===0)degenerate=true;
   volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
   for(let k=0;k<3;k++){const a=vertices[f.vertices[k]].join(','),b=vertices[f.vertices[(k+1)%3]].join(',');const key=a<b?a+'|'+b:b+'|'+a;edges.set(key,(edges.get(key)??0)+(a<b?1:-1));}
  }
  const closed=shell.closed&&!degenerate&&volume>0&&[...edges.values()].every(n=>n===0);
  return {id:sourceKey+':'+index,index,mesh:{vertices,faces},lo,hi,closed,issue:closed?null:'Open, degenerate, duplicated or inconsistently oriented shell; per-part assignment/export is unavailable.',originalColors:[...new Set(faces.map(f=>originalColorKey(f.color)))]};
 });
 // Deliberately conservative: nested cavities, touching and intersecting shells
 // need a solid ownership decision. Never process them as independent solids.
 for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++)if(![0,1,2].some(k=>parts[i].hi[k]<parts[j].lo[k]||parts[j].hi[k]<parts[i].lo[k])){
  parts[i].issue=parts[j].issue='Component bounds touch or overlap (including nested shells). Independent solid ownership is ambiguous; separate the source geometry before using per-part gradients.';
 }
 return {sourceKey,parts};
}
function validatePartRequest(catalog:PartCatalog,request:PartRequest){
 if(request.sourceKey!==catalog.sourceKey)throw Error('Source changed. Per-part gradients were reset; select and assign parts again.');
 for(const id of Object.keys(request.assignments))if(!catalog.parts.some(p=>p.id===id))throw Error('Stale component identity; select and assign parts again.');
}
function append(mesh:ParsedOff,part:ParsedOff){const offset=mesh.vertices.length;for(const v of part.vertices)mesh.vertices.push(v);for(const f of part.faces)mesh.faces.push({...f,vertices:f.vertices.map(i=>i+offset) as Vec});}
export function assignPhysicalParts(catalog:PartCatalog,request:PartRequest,filaments:PhysicalFilament[],budget=250000):PhysicalAssignment & {exportIssue:string|null;componentFaceRanges:{id:string;start:number;count:number}[]}{
 validatePartRequest(catalog,request);
 if(!Number.isInteger(budget)||budget>250000||budget<1)throw Error('Combined physical export budget must be at most 250000 faces.');
 // Validate the shared palette even when no component is assigned.
 filamentRecipes(filaments,[{position:0,filamentId:filaments[0]?.id},{position:1,filamentId:filaments[1]?.id}],2);
 const result:PhysicalAssignment & {exportIssue:string|null;componentFaceRanges:{id:string;start:number;count:number}[]}={mesh:{vertices:[],faces:[]},faceFilamentIds:[],originalFaceMask:[],filaments:filaments.map(f=>({...f})),recipes:[],bands:[],warnings:[],minimumNominalWidth:0,maxEdge:0,exportIssue:physicalPaintExportIssue(filaments),componentFaceRanges:[]};
 let remainingOriginal=catalog.parts.reduce((n,p)=>n+p.mesh.faces.length,0);
 for(const part of catalog.parts){
  if(part.issue)throw Error('Part '+(part.index+1)+': '+part.issue);
  remainingOriginal-=part.mesh.faces.length;
  const options=request.assignments[part.id],start=result.mesh.faces.length;
  if(options){
   const shared={...options,filaments};
   const available=budget-start-remainingOriginal;
   if(available<part.mesh.faces.length)throw Error('Combined physical mesh exceeds 250000 face budget. Reduce steps or simplify source; no silent reduction.');
   const assigned=options.pattern==='dither'?assignPhysicalDither(part.mesh,shared,available):options.pattern==='lines'?(()=>{try{return assignPhysicalLines(part.mesh,shared,available);}catch(error){
     // Same whole-surface fallback as whole-model Lines: a part that is not
     // a flat XY extrusion still gets Lines instead of an error.
     if(error instanceof Error&&/flat XY extrusion|unavailable: mesh must have flat|100,000 triangles/.test(error.message))return assignPhysicalLines3d(part.mesh,shared,available);
     throw error;
    }})():assignPhysicalRings(part.mesh,shared,available);
   append(result.mesh,assigned.mesh);for(const id of assigned.faceFilamentIds)result.faceFilamentIds.push(id);
   result.recipes.push(...assigned.recipes);result.warnings.push(...assigned.warnings.map(w=>'Part '+(part.index+1)+': '+w));
   result.minimumNominalWidth=Math.max(result.minimumNominalWidth,assigned.minimumNominalWidth);result.maxEdge=Math.max(result.maxEdge,assigned.maxEdge);
  }else{
   append(result.mesh,part.mesh);
   for(const face of part.mesh.faces){const id=request.unassigned[mappingKey(part.id,originalColorKey(face.color))];
    if(!id||!filaments.some(f=>f.id===id)){result.exportIssue??='Map every original color of unassigned Part '+(part.index+1)+' to a real physical filament, or assign a gradient. Original preview colors are preserved.';result.faceFilamentIds.push('');}
    else result.faceFilamentIds.push(id);
   }
  }
  for(let i=start;i<result.mesh.faces.length;i++)result.originalFaceMask!.push(!options);
  result.componentFaceRanges.push({id:part.id,start,count:result.mesh.faces.length-start});
  if(result.mesh.faces.length+remainingOriginal>budget)throw Error('Combined physical mesh exceeds 250000 face budget; no silent reduction.');
 }
 return result;
}
export function idealGradientParts(catalog:PartCatalog,request:PartRequest,filaments:PhysicalFilament[]):{id:string;mesh:ParsedOff;field?:SmoothField;original?:boolean}[]{
 validatePartRequest(catalog,request);
 let remaining=250000;
 let unprocessed=catalog.parts.reduce((n,p)=>n+p.mesh.faces.length,0);
 return catalog.parts.map(part=>{
  unprocessed-=part.mesh.faces.length;
  const o=request.assignments[part.id];if(!o){remaining-=part.mesh.faces.length;return {id:part.id,mesh:part.mesh,original:true};}
  if(part.issue)throw Error('Part '+(part.index+1)+': '+part.issue);
  const stops=o.stops.map(s=>{const f=filaments.find(f=>f.id===s.filamentId);if(!f)throw Error('Missing shared filament.');return {position:s.position,color:[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]};});
  const center=part.lo.map((v,k)=>(v+part.hi[k])/2+o.centerOffset[k]) as Vec;
  const field=smoothField(part.mesh,o.kind,o.axis!,center,o.rotation??0,stops,o.reverse,o.radialMetric);
  if(o.mode==='smooth'){remaining-=part.mesh.faces.length;return {id:part.id,mesh:part.mesh,field};}
  const palette=printPalette(stops,o.steps,'step'),ordered=o.reverse?palette.slice().reverse().map(s=>({...s,position:1-s.position})):palette;
  const mesh=o.kind==='linear'?linearGradientMesh(part.mesh,o.axis!,ordered,remaining-unprocessed):o.kind==='radial'?radialGradient(part.mesh,center,ordered,Math.hypot(...part.hi.map((v,k)=>v-part.lo[k]))/Math.max(12,Math.min(32,o.steps)),remaining-unprocessed,o.radialMetric,o.axis):circularGradient(part.mesh,center,o.axis!,o.rotation??0,ordered,remaining-unprocessed);
  remaining-=mesh.faces.length;if(remaining<0)throw Error('Combined ideal preview exceeds 250000 faces.');return {id:part.id,mesh};
 });
}
