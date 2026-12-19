import type {ParsedOff} from '../../../utils/offParser';
import {filamentRecipes,type PhysicalFilament,type MixRecipe} from '../filamentRecipes';
import {flatMesh,type PhysicalRingsOptions,type PhysicalBand} from '../physicalRings';
import {occupiedRadialArea} from '../radialAdaptive';
import {smoothField} from '../smoothField';
import {radialRange,type Band} from './radial';
import {progressiveRingBands,validRingRange} from '../progressiveRingBands';
import {fadeBandPlan,validFadeSettings} from '../fadeBandPlan';
import {adaptiveRadialPainter} from './adaptiveRadialPaint';
import {encodePaint,visitPaint,type Tri} from './paintTree';
import {recheckSurface} from '../physicalLinear3d';
import {radialSurfaceField} from '../radialSurfaceField';

export type HierarchicalRingsAssignment={
 mesh:ParsedOff; filaments:PhysicalFilament[]; recipes:MixRecipe[]; bands:PhysicalBand[];
 faceFilamentIds:string[]; facePaintCodes:string[]; leafCounts:number[];
 warnings:string[]; minimumNominalWidth:number; paintTolerance:number; fadeLineCount?:number;
 stats:{leaves:number;chars:number;visitedNodes:number;maxDepth:number;maxRadialExcursion:number};
};
const NODE_BUDGET=4_000_000,LEAF_BUDGET=1_500_000,CHAR_BUDGET=4_000_000;
const triangle=(mesh:ParsedOff,i:number):Tri=>mesh.faces[i].vertices.map(j=>mesh.vertices[j]) as unknown as Tri;
const area=(t:Tri)=>{const [a,b,c]=t;const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];return Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)/2;};

/** Isolated candidate: exact occupied-area cuts with unchanged legacy width
 * rules, then bounded Orca paint metadata on the validated base geometry.
 * No adaptive source tessellation and no physical volume partition. */
export function assignHierarchicalRings(input:ParsedOff,options:PhysicalRingsOptions,paintTolerance=0.05):HierarchicalRingsAssignment{
 return hierarchicalRings(input,options,paintTolerance,false);
}
/** Facet-paint fallback for general 3D models that exceed the CSG volume budget. */
export function assignHierarchicalRings3d(input:ParsedOff,options:PhysicalRingsOptions,paintTolerance=0.05):HierarchicalRingsAssignment{
 if(options.fadeSettings===undefined&&options.ringSpacing!=='progressive')throw Error('General 3D hierarchical Rings requires Fade or Progressive spacing.');
 return hierarchicalRings(input,options,paintTolerance,true);
}
function hierarchicalRings(input:ParsedOff,options:PhysicalRingsOptions,paintTolerance:number,general3d:boolean):HierarchicalRingsAssignment{
 const {filaments,stops,steps,profile,centerOffset,reverse}=options;
 if(options.kind!=='radial'||options.pattern!=='rings'||options.mode!=='smooth'||options.radialMetric!==undefined)throw Error('Hierarchical Rings requires legacy XY Radial and Smooth.');
 if(centerOffset.length!==3||centerOffset.some(x=>!Number.isFinite(x))||centerOffset[2]!==0)throw Error('Rings requires finite XY center offset.');
 if(![profile.nozzle,profile.lineWidth,profile.layerHeight].every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid physical print profile.');
 if(!Number.isFinite(paintTolerance)||paintTolerance<=0||(!general3d&&paintTolerance!==0.05&&paintTolerance!==0.025))throw Error('Unsupported hierarchical paint tolerance.');
 if(filaments.length>16)throw Error('Hierarchical export supports at most 16 physical paint slots.');
 if(options.ringSpacing!==undefined&&options.ringSpacing!=='progressive')throw Error('Rings: invalid progressive spacing mode.');
 if(options.ringRange!==undefined&&(options.ringSpacing!=='progressive'||!validRingRange(options.ringRange)))throw Error('Rings: invalid range; progressive spacing is required.');
 const ordered=reverse?stops.slice().reverse().map(s=>({...s,position:1-s.position})):stops;
 if(options.fadeSettings!==undefined&&(options.ringSpacing!=='progressive'||!validFadeSettings(options.fadeSettings)))throw Error('Rings: invalid Fade settings.');
 const recipes=filamentRecipes(filaments,ordered,options.fadeSettings?ordered.length:steps);
 if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops at 0 and 100%.');
 const {mesh,lo,hi}=general3d?recheckSurface(input,250000):flatMesh(input);
 const center:[number,number,number]=[(lo[0]+hi[0])/2+centerOffset[0],(lo[1]+hi[1])/2+centerOffset[1],0];
 if(center.some(v=>!Number.isFinite(v)))throw Error('Invalid radial center.');
 const field=general3d?radialSurfaceField(mesh,center,'cylindrical',[0,0,1]):(()=>{const projected={vertices:mesh.vertices.map(v=>[v[0],v[1],0] as [number,number,number]),faces:mesh.faces.filter(f=>f.vertices.every(i=>mesh.vertices[i][2]===hi[2]))};return smoothField(projected,'radial',[0,0,1],center,0,[],false);})();
 const minimumNominalWidth=options.fadeSettings?profile.lineWidth*options.fadeSettings.thickness:2*Math.max(profile.nozzle,profile.lineWidth);
 let fadeLineCount:number|undefined;
 const bands:PhysicalBand[]=[],warnings:string[]=[];
 if(options.fadeSettings){
  const plan=fadeBandPlan(field.lo,field.lo+field.span,ordered,profile.lineWidth,options.fadeSettings,options.ringRange);
  bands.push(...plan.bands);warnings.push(...plan.warnings);fadeLineCount=plan.cycles.length;
 }else if(options.ringSpacing==='progressive'){
  const plan=progressiveRingBands(field.lo,field.lo+field.span,ordered,recipes,minimumNominalWidth,options.ringRange);
  bands.push(...plan.bands);warnings.push(...plan.warnings);
 }else{
 const boundaries=[field.lo,...recipes.slice(1).map((r,i)=>field.lo+field.span*(r.position+recipes[i].position)/2),field.lo+field.span];
 const areaAt=occupiedRadialArea(mesh,center,hi[2]);
 for(let zone=0;zone<recipes.length;zone++){
  const a=boundaries[zone],b=boundaries[zone+1],weights=Object.entries(recipes[zone].weights);
  if(b-a<weights.length*minimumNominalWidth)throw Error('Rings: zone '+(zone+1)+' is '+(b-a).toFixed(3)+' mm wide; it needs '+(weights.length*minimumNominalWidth).toFixed(3)+' mm. Reduce steps or spread stops.');
  const area0=areaAt(a),area1=areaAt(b);
  if(!(area1>area0))throw Error('Physical recipe zone has no occupied top area.');
  if(weights.length===1){bands.push({lo:a,hi:b,filamentId:weights[0][0],zone});continue;}
  const target=area0+(area1-area0)*weights[0][1];let l=a,h=b;
  for(let k=0;k<32;k++){const mid=(l+h)/2;if(areaAt(mid)<target)l=mid;else h=mid;}
  const cut=(l+h)/2,safe=Math.max(a+minimumNominalWidth,Math.min(b-minimumNominalWidth,cut));
  if(Math.abs(cut-safe)>1e-9)warnings.push('Zone '+(zone+1)+': minimum nominal band '+minimumNominalWidth.toFixed(3)+' mm changed the requested recipe proportions.');
  bands.push({lo:a,hi:safe,filamentId:weights[0][0],zone},{lo:safe,hi:b,filamentId:weights[1][0],zone});
 }
 }
 if(general3d)warnings.push('General 3D volume rendering exceeded the browser budget; Rings use Orca facet paint on the original mesh. Verify toolpaths in your slicer.');
 const slots=new Map(filaments.map((f,i)=>[f.id,i+1]));
 const paintBands:Band[]=[];
 for(const band of bands){const state=slots.get(band.filamentId)!;const prev=paintBands.at(-1);if(prev?.state===state)prev.hi=band.hi;else paintBands.push({hi:band.hi,state});}
 paintBands[paintBands.length-1].hi=Infinity;
 const centerXY:[number,number]=[center[0],center[1]];
 const budget={remaining:NODE_BUDGET};
 const paint=adaptiveRadialPainter(centerXY,paintBands,paintTolerance,budget);
 const leafCounts=filaments.map(()=>0),facePaintCodes:string[]=[],faceFilamentIds:string[]=[];
 let leaves=0,chars=0,maxDepth=0,maxRadialExcursion=0;
 for(let i=0;i<mesh.faces.length;i++){
  const tri=triangle(mesh,i),tree=paint(tri);
  const code=encodePaint(tree);chars+=code.length;if(chars>CHAR_BUDGET)throw Error('Hierarchical paint code budget exceeded; no export.');
  const areas=filaments.map(()=>0);
  visitPaint(tree,tri,(state,t,depth)=>{
   if(++leaves>LEAF_BUDGET)throw Error('Hierarchical paint leaf budget exceeded; no export.');
   leafCounts[state-1]++;areas[state-1]+=area(t);maxDepth=Math.max(maxDepth,depth);
   const r=Math.hypot((t[0][0]+t[1][0]+t[2][0])/3-centerXY[0],(t[0][1]+t[1][1]+t[2][1])/3-centerXY[1]);
   const j=paintBands.findIndex(b=>r<=b.hi);
   if(j<0||paintBands[j].state!==state)throw Error('Hierarchical paint leaf classification mismatch.');
   const [r0,r1]=radialRange(t,centerXY);
   const err=Math.max(0,(j?paintBands[j-1].hi:0)-r0,r1-paintBands[j].hi);
   if(err>paintTolerance+1e-8)throw Error('Hierarchical radial boundary tolerance exceeded.');
   maxRadialExcursion=Math.max(maxRadialExcursion,err);
  });
  const primary=areas.reduce((best,value,index)=>value>areas[best]?index:best,0);
  faceFilamentIds.push(filaments[primary].id);facePaintCodes.push(code);
 }
 for(const s of ordered)if(!leafCounts[slots.get(s.filamentId)!-1])throw Error('A physical stop filament has no paint leaves; no export.');
 return {mesh,filaments:filaments.map(f=>({...f})),recipes,bands,faceFilamentIds,facePaintCodes,leafCounts,warnings,minimumNominalWidth,paintTolerance,...(fadeLineCount!==undefined?{fadeLineCount}:{}),stats:{leaves,chars,visitedNodes:NODE_BUDGET-budget.remaining,maxDepth,maxRadialExcursion}};
}
