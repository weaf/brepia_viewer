import type {ParsedOff} from '../../utils/offParser';
import {filamentRecipes, type PhysicalFilament, type FilamentStop, type MixRecipe} from './filamentRecipes';
import {occupiedRadialArea,refineRadialBoundaries} from './radialAdaptive';
import {smoothField} from './smoothField';
import type {PrintProfile} from './printResolution';
import type {BandWidthFactor} from './bandWidthFactor';
import type {RingRange} from './progressiveRingBands';
import type {FadeSettings} from './fadeBandPlan';

type Vec = [number, number, number];
export type PhysicalRingsOptions = {
  filaments: PhysicalFilament[]; stops: FilamentStop[]; steps: number;
  kind: 'linear' | 'radial' | 'circular'; pattern: 'rings' | 'lines' | 'dither';
  radialMetric?: 'spherical' | 'cylindrical'; axis?: Vec; mode: 'smooth' | 'step'; centerOffset: Vec; reverse: boolean; profile: PrintProfile; minimumBandWidthFactor?: BandWidthFactor; preciseRings?: boolean; ringSpacing?: 'progressive'; ringRange?: RingRange; fadeSettings?: FadeSettings;
};
export type PhysicalBand = {lo: number; hi: number; filamentId: string; zone: number};
export type PhysicalAssignment = {
  mesh: ParsedOff; faceFilamentIds: string[]; originalFaceMask?: boolean[]; filaments: PhysicalFilament[];
  recipes: MixRecipe[]; bands: PhysicalBand[]; warnings: string[];
  minimumNominalWidth: number; maxEdge: number; fadeLineCount?:number;
};
const cross = (a: Vec, b: Vec, c: Vec): Vec => {
  const u=b.map((x,i)=>x-a[i]), v=c.map((x,i)=>x-a[i]);
  return [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
};
/** Weld exact shared positions only. Validate a closed, oriented XY extrusion;
 * no tolerance-based welding, repair, face removal or source mutation. */
export function flatMesh(input: ParsedOff): {mesh: ParsedOff; lo: Vec; hi: Vec} {
  if (!input.vertices.length || !input.faces.length || input.faces.length>100_000) throw Error('Physical input must contain 1–100,000 triangles.');
  const vertices: Vec[]=[], ids=new Map<string,number>();
  const remap=input.vertices.map(v=>{
    if(v.length!==3 || v.some(x=>!Number.isFinite(x))) throw Error('Invalid physical mesh coordinate.');
    const key=v.join(','); let i=ids.get(key);
    if(i===undefined){i=vertices.length;vertices.push([...v]);ids.set(key,i);}return i;
  });
  const lo:Vec=[Infinity,Infinity,Infinity],hi:Vec=[-Infinity,-Infinity,-Infinity];
  for(const v of vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}
  const height=hi[2]-lo[2], span=Math.max(hi[0]-lo[0],hi[1]-lo[1]);
  if(!(height>0 && span>0 && height<=span/4)) throw Error('Physical Rings require a flat XY extrusion (height ≤ one quarter of XY span).');
  const edges=new Map<string,{count:number;balance:number}>();
  let top=0,bottom=0,volume=0;
  const faces=input.faces.map(f=>{
    if(f.vertices.length!==3 || f.vertices.some(i=>!Number.isInteger(i)||i<0||i>=remap.length)) throw Error('Invalid physical mesh face.');
    const vv=f.vertices.map(i=>remap[i]) as Vec;
    const [a,b,c]=vv.map(i=>vertices[i]),n=cross(a,b,c);
    if(Math.hypot(...n)===0)throw Error('Physical mesh contains a degenerate face.');
    const atTop=[a,b,c].every(v=>v[2]===hi[2]),atBottom=[a,b,c].every(v=>v[2]===lo[2]);
    if(atTop && n[2]>0)top+=n[2]/2;
    else if(atBottom && n[2]<0)bottom-=n[2]/2;
    else if(!atTop&&!atBottom&&[a,b,c].every(v=>v[2]===lo[2]||v[2]===hi[2])&&Math.abs(n[2])<=1e-12*Math.hypot(...n)) { /* vertical wall */ }
    else throw Error('Physical Rings unavailable: mesh must have flat, outward-facing top/bottom and vertical walls in current XY orientation.');
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
    for(let k=0;k<3;k++){
      const x=vv[k],y=vv[(k+1)%3],key=Math.min(x,y)+','+Math.max(x,y),e=edges.get(key)??{count:0,balance:0};
      e.count++;e.balance+=x<y?1:-1;edges.set(key,e);
    }
    return {vertices:vv,color:f.color};
  });
  if([...edges.values()].some(e=>e.count!==2||e.balance!==0)||!(top>0)||Math.abs(top-bottom)>top*1e-7||Math.abs(volume-top*height)>top*height*1e-7) throw Error('Physical Rings require a verified closed, consistently oriented XY extrusion; no automatic repair is applied.');
  return {mesh:{vertices,faces},lo,hi};
}

/** One bounded conforming refinement, followed by deterministic centroid paint.
 * Area quantiles use only occupied top surface, including holes/disconnected arms.
 * Width is a nominal radial bound; neither mesh resolution nor RGB predicts printability. */
export function assignPhysicalRings(input: ParsedOff, options: PhysicalRingsOptions, faceBudget=250_000): PhysicalAssignment {
  const {filaments,stops,steps,profile,centerOffset,reverse}=options;
  if(options.radialMetric!==undefined)throw Error('Explicit radial distance requires Spatial Dither physical pattern.');
  if(options.kind!=='radial'||options.pattern!=='rings'||options.mode!=='smooth') throw Error('Rings requires Radial type and Smooth transition.');
  if(centerOffset.length!==3||centerOffset.some(x=>!Number.isFinite(x))||centerOffset[2]!==0) throw Error('Physical Rings use XY radius; Z center offset is unavailable.');
  if(Object.values(profile).some(x=>!(x>0)||!Number.isFinite(x)))throw Error('Enter positive nozzle diameter, line width and layer height.');
  const ordered=reverse?stops.slice().reverse().map(s=>({...s,position:1-s.position})):stops;
  const recipes=filamentRecipes(filaments,ordered,steps);
  if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops at 0 and 100%.');
  const {mesh:base,lo,hi}=flatMesh(input);
  const center:Vec=[(lo[0]+hi[0])/2+centerOffset[0],(lo[1]+hi[1])/2+centerOffset[1],0];
  // Reuse the field's closest-surface extent calculation, projected onto XY.
  const projected={vertices:base.vertices.map(v=>[v[0],v[1],0] as Vec),faces:base.faces.filter(f=>f.vertices.every(i=>base.vertices[i][2]===hi[2]))};
  const field=smoothField(projected,'radial',[0,0,1],center,0,[],false);
  const minimumNominalWidth=2*Math.max(profile.nozzle,profile.lineWidth);
  const maxEdge=minimumNominalWidth*0.75;
  const boundaries=[field.lo,...recipes.slice(1).map((r,i)=>field.lo+field.span*(r.position+recipes[i].position)/2),field.lo+field.span];
  for(let z=0;z<recipes.length;z++){
    const width=boundaries[z+1]-boundaries[z],parts=Object.keys(recipes[z].weights).length;
    if(width<parts*minimumNominalWidth)throw Error(`Rings: zone ${z+1} is ${width.toFixed(3)} mm wide; it needs ${(parts*minimumNominalWidth).toFixed(3)} mm. Reduce steps or spread stops.`);
  }
  if(!Number.isInteger(faceBudget)||faceBudget<base.faces.length||faceBudget>1_000_000)throw Error('Physical mesh exceeds face budget (maximum 1,000,000).');
  const areaAt=occupiedRadialArea(base,center,hi[2]);
  const estimateCuts:number[]=[]; const exactCuts=new Map<number,number>();
  for(let z=0;z<recipes.length;z++){
    const a=boundaries[z],b=boundaries[z+1],weights=Object.values(recipes[z].weights);
    const area0=areaAt(a),area1=areaAt(b);
    if(!(area1>area0))throw Error('Physical recipe zone has no occupied top area.');
    if(weights.length===1)continue;
    const target=area0+(area1-area0)*weights[0];
    let l=a,h=b;
    for(let k=0;k<32;k++){const mid=(l+h)/2;if(areaAt(mid)<target)l=mid;else h=mid;}
    const cut=Math.max(a+minimumNominalWidth,Math.min(b-minimumNominalWidth,(l+h)/2));
    exactCuts.set(z,cut);estimateCuts.push(cut);
  }
  const mesh=refineRadialBoundaries(base,center,[...boundaries.slice(1,-1),...estimateCuts],maxEdge,faceBudget);
  const samples=mesh.faces.map(f=>{
    const [a,b,c]=f.vertices.map(i=>mesh.vertices[i]);
    return {radius:Math.hypot((a[0]+b[0]+c[0])/3-center[0],(a[1]+b[1]+c[1])/3-center[1]),area:a[2]===hi[2]&&b[2]===hi[2]&&c[2]===hi[2]?cross(a,b,c)[2]/2:0};
  });
  const bands:PhysicalBand[]=[],warnings:string[]=[];
  for(let zone=0;zone<recipes.length;zone++){
    const a=boundaries[zone],b=boundaries[zone+1],weights=Object.entries(recipes[zone].weights);
    const occupied=samples.filter(s=>s.area>0&&(zone===0?s.radius>=a:s.radius>a)&&s.radius<=b).sort((x,y)=>x.radius-y.radius);
    const area=occupied.reduce((sum,s)=>sum+s.area,0);
    if(!(area>0))throw Error(`Physical recipe zone ${zone+1} has no sampled occupied top surface; cannot preserve this recipe. Change steps/stops or center.`);
    if(weights.length===1){bands.push({lo:a,hi:b,filamentId:weights[0][0],zone});continue;}
    const target=area*weights[0][1];let sum=0,cut=a;
    for(const s of occupied){sum+=s.area;cut=s.radius;if(sum>=target)break;}
    const safe=Math.max(a+minimumNominalWidth,Math.min(b-minimumNominalWidth,cut));
    if(Math.abs(safe-exactCuts.get(zone)!)>maxEdge)throw Error("Physical zone "+(zone+1)+" exceeds adaptive color boundary tolerance; reduce steps or adjust profile.");
    if(Math.abs(cut-safe)>1e-9)warnings.push(`Zone ${zone+1}: minimum nominal band ${minimumNominalWidth.toFixed(3)} mm changed the requested recipe proportions.`);
    bands.push({lo:a,hi:safe,filamentId:weights[0][0],zone},{lo:safe,hi:b,filamentId:weights[1][0],zone});
  }
  const faceFilamentIds=samples.map(s=>(bands.find(b=>s.radius<=b.hi)??bands.at(-1)!).filamentId);
  const colors=new Map(filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
  mesh.faces=mesh.faces.map((f,i)=>({...f,color:colors.get(faceFilamentIds[i])!}));
  const used=new Set(faceFilamentIds);
  for(const id of new Set(ordered.map(s=>s.filamentId)))if(!used.has(id))throw Error(`Physical filament ${id} has no assigned faces at this resolution; no export generated.`);
  return {mesh,faceFilamentIds,filaments:filaments.map(f=>({...f})),recipes,bands,warnings,minimumNominalWidth,maxEdge};
}
