import type {ParsedOff} from '../../utils/offParser';
import {flatMesh,type PhysicalAssignment,type PhysicalRingsOptions,type PhysicalBand} from './physicalRings';
import {closedSurface} from './physicalLinear3d';
import {filamentRecipes} from './filamentRecipes';
import {fadeBandPlan,validFadeSettings} from './fadeBandPlan';
import {smoothField} from './smoothField';

type Vec=[number,number,number];
type XY=[number,number];
type Edge=[XY,XY];
export type VolumeRange={filamentId:string;firstVertex:number;vertexCount:number;firstFace:number;faceCount:number};
export type FadeVolumeAssignment=PhysicalAssignment&{materialVolumes:VolumeRange[];volumeProof:{sourceVolume:number;totalVolume:number;relativeVolumeError:number;boundaryTolerance:number;radialChordError:number;sourceVolumeRange?:{lo:number;hi:number}}};
const cross=(a:Vec,b:Vec,c:Vec):Vec=>{
 const u=b.map((v,k)=>v-a[k]),v=c.map((v,k)=>v-a[k]);
 return [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
};
const xy=(v:Vec):XY=>[v[0],v[1]];
const fail=(why:string):never=>{throw Error('Fade volume: '+why+' No export generated.');};
/** Recover ordered, oriented top boundary; every internal triangle edge cancels. */
function boundary(mesh:ParsedOff,z:number):Edge[]{
 const edges=new Map<string,{a:number;b:number;count:number}>();
 for(const f of mesh.faces){
  if(!f.vertices.every(i=>mesh.vertices[i][2]===z))continue;
  const [a,b,c]=f.vertices.map(i=>mesh.vertices[i]);
  if(!(cross(a,b,c)[2]>0))fail('invalid top orientation.');
  for(let i=0;i<3;i++){
   const a=f.vertices[i],b=f.vertices[(i+1)%3],key=Math.min(a,b)+','+Math.max(a,b),old=edges.get(key);
   if(old){if(old.count!==1||old.a!==b||old.b!==a)fail('nonconforming top mesh.');old.count++;}
   else edges.set(key,{a,b,count:1});
  }
 }
 return [...edges.values()].filter(e=>e.count===1).map(e=>[xy(mesh.vertices[e.a]),xy(mesh.vertices[e.b])]);
}
function loops(edges:Edge[]):XY[][]{
 const next=new Map<string,XY>();const points=new Map<string,XY>();
 for(const [a,b] of edges){const k=a.join(',');if(next.has(k))fail('ambiguous footprint vertex.');next.set(k,b);points.set(k,a);}
 const result:XY[][]=[];
 while(next.size){
  const first=next.keys().next().value!,ring:XY[]=[];let k=first;
  while(next.has(k)){ring.push(points.get(k)!);const b=next.get(k)!;next.delete(k);k=b.join(',');}
  if(k!==first||ring.length<3)fail('open footprint.');result.push(ring);
 }
 return result;
}
const signedArea=(edges:Edge[])=>edges.reduce((s,[a,b])=>s+(a[0]*b[1]-a[1]*b[0])/2,0);
/** Compare the oriented planar boundary chain of all parts with the source.
 * Subdivisions are allowed; opposite coincident segments must cover each
 * other. All top triangles are CCW, so a cancelled boundary chain plus
 * conserved area rules out macroscopic gaps/overlaps. No mesh repair. */
export function proveVolumeBoundary(source:Edge[],parts:Edge[],tol:number,span:number):void{
 const edges=[...parts,...source.map(([a,b])=>[b,a] as Edge)];
 const size=Math.max(span/64,tol*64),bins=new Map<string,number[]>();let work=0;
 const cells=([a,b]:Edge)=>{
  const out:string[]=[];
  for(let x=Math.floor((Math.min(a[0],b[0])-tol)/size);x<=Math.floor((Math.max(a[0],b[0])+tol)/size);x++)
   for(let y=Math.floor((Math.min(a[1],b[1])-tol)/size);y<=Math.floor((Math.max(a[1],b[1])+tol)/size);y++){
    if(++work>5_000_000)fail('boundary proof budget exceeded.');out.push(x+','+y);
   }
  return out;
 };
 const indexed=edges.map(cells);
 indexed.forEach((ks,i)=>ks.forEach(k=>{const a=bins.get(k);if(a)a.push(i);else bins.set(k,[i]);}));
 for(let i=0;i<edges.length;i++){
  const [a,b]=edges[i],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
  if(!(len>0))fail('zero boundary edge.');
  const ux=dx/len,uy=dy/len,candidates=new Set<number>();
  for(const key of indexed[i])for(const j of bins.get(key)??[])candidates.add(j);
  const hits:[number,number][]=[];
  for(const j of candidates){
   if(i===j)continue;if(++work>15_000_000)fail('boundary proof work exceeded.');
   const [c,d]=edges[j];
   if((d[0]-c[0])*ux+(d[1]-c[1])*uy>=0)continue;
   const pc=(c[0]-a[0])*ux+(c[1]-a[1])*uy,pd=(d[0]-a[0])*ux+(d[1]-a[1])*uy;
   if(pc< -tol||pd>len+tol)continue;
   // Compare on the interval of overlap, not on distant endpoints of a
   // longer counterpart (rounded CSG output can subdivide a straight edge).
   const l=Math.max(0,pd),h=Math.min(len,pc);if(h<=l)continue;
   const dc=(c[0]-a[0])*uy-(c[1]-a[1])*ux,dd=(d[0]-a[0])*uy-(d[1]-a[1])*ux;
   const dist=(q:number)=>dc+(dd-dc)*(q-pc)/(pd-pc);
   if(Math.max(Math.abs(dist(l)),Math.abs(dist(h)))<=tol)hits.push([l,h]);
  }
  hits.sort((x,y)=>x[0]-y[0]);let end=0;
  for(const [l,h] of hits){if(l>end+tol)break;end=Math.max(end,h);if(end>=len-tol)break;}
  if(end<len-tol)fail('material boundaries do not match the source or each other.');
 }
}
export type FadeVolumePlan=ReturnType<typeof planFadeVolumes>;
/** Reuses the approved exact physical-mm Fade band planner, not its previous
 * surface-paint tessellation. Coordinates are centered solely for CSG; restored
 * to the original source frame for both preview and archive. */
export function planFadeVolumes(input:ParsedOff,o:PhysicalRingsOptions){
 const radial=o.pattern==='rings';
 if(!validFadeSettings(o.fadeSettings)||o.mode!=='smooth'||(radial?
  o.kind!=='radial'||o.radialMetric!==undefined||o.preciseRings!==true||o.ringSpacing!=='progressive':
  o.pattern!=='lines'||o.kind!=='linear'||o.preciseRings||o.ringSpacing!==undefined))fail('unsupported Fade settings.');
 if(o.centerOffset.length!==3||o.centerOffset.some(v=>!Number.isFinite(v))||o.centerOffset[2]!==0)fail('invalid XY center.');
 if(Object.values(o.profile).some(v=>!Number.isFinite(v)||v<=0))fail('invalid print profile.');
 const axis=o.axis??[0,0,1];
 if(!radial&&(axis.length!==3||axis.some(v=>!Number.isFinite(v))||axis[2]!==0||!(Math.hypot(...axis)>0)))fail('invalid XY direction.');
 const ordered=o.reverse?o.stops.slice().reverse().map(s=>({...s,position:1-s.position})):o.stops;
 const recipes=filamentRecipes(o.filaments,ordered,ordered.length);
 const {mesh,lo,hi}=flatMesh(input),checked=closedSurface(mesh);
 const origin:Vec=[(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]],height=hi[2]-lo[2];
 const span=Math.max(hi[0]-lo[0],hi[1]-lo[1]);
 const local:ParsedOff={vertices:checked.mesh.vertices.map(v=>[v[0]-origin[0],v[1]-origin[1],v[2]===lo[2]?0:height]),faces:checked.mesh.faces};
 const top=boundary(local,height),rings=loops(top);
 const area=signedArea(top);if(!(area>0)||Math.abs(area*height-checked.volume)>checked.volume*1e-8)fail('source footprint mismatch.');
 const center:Vec=[origin[0]+o.centerOffset[0],origin[1]+o.centerOffset[1],0];
 const projected:ParsedOff={vertices:mesh.vertices.map(v=>[v[0],v[1],0]),faces:mesh.faces.filter(f=>f.vertices.every(i=>mesh.vertices[i][2]===hi[2]))};
 const field=radial?smoothField(projected,'radial',[0,0,1],center,0,[],false):smoothField(mesh,'linear',axis,[0,0,0],0,[],false);
 const p=fadeBandPlan(field.lo,field.lo+field.span,ordered,o.profile.lineWidth,o.fadeSettings!,o.ringRange);
 const shift=radial?0:origin[0]*field.axis[0]+origin[1]*field.axis[1];
 const localBands=p.bands.map(b=>({...b,lo:b.lo-shift,hi:b.hi-shift}));
 const maxR=radial?Math.max(...localBands.map(b=>b.hi)):0;
 const sagitta=radial?Math.min(.0015,o.profile.lineWidth/100):0;
 const segments=radial?4*Math.ceil(Math.max(128,Math.ceil(Math.PI/Math.acos(1-Math.min(sagitta,maxR/2)/maxR)))/4):0;
 if(segments>4096||segments*localBands.length>1_000_000||top.length>100_000)fail('geometry complexity exceeds browser budget; increase thickness or Fade.');
 const points=rings.flat(),paths:number[][]=[];let at=0;
 for(const r of rings){paths.push(r.map(()=>at++));}
 const source='module source2d(){polygon(points='+JSON.stringify(points)+',paths='+JSON.stringify(paths)+');}\n';
 const [ax,ay]=field.axis;
 const L=span*8+100;
 const s0=Math.min(...points.map(([x,y])=>ax*x+ay*y))-L,t0=Math.min(...points.map(([x,y])=>-ay*x+ax*y))-L,t1=Math.max(...points.map(([x,y])=>-ay*x+ax*y))+L;
 const mask=(value:number)=>{
  if(radial){if(!(value>0))fail('invalid radial cut.');return 'translate('+JSON.stringify(o.centerOffset.slice(0,2))+') circle(r='+value+',$fn='+segments+');';}
  return 'polygon(points='+JSON.stringify([[s0,t0],[value,t0],[value,t1],[s0,t1]].map(([s,t])=>[s*ax-t*ay,s*ay+t*ax]))+');';
 };
 const band=(b:PhysicalBand,i:number)=>{
  if(i===0)return 'intersection(){source2d();'+mask(b.hi)+'}';
  if(i===localBands.length-1)return 'difference(){source2d();'+mask(b.lo)+'}';
  return 'intersection(){source2d();difference(){'+mask(b.hi)+mask(b.lo)+'}}';
 };
 const scripts=o.filaments.flatMap(f=>{
  const body=localBands.map((b,i)=>b.filamentId===f.id?band(b,i):'').join('');
  return body?[{filamentId:f.id,script:source+'linear_extrude(height='+height+',convexity=10) union(){'+body+'}\n'}]:[];
 });
 const tol=Math.min(.0003,Math.max(1e-6,span*2e-6));
 return {radial,origin,height,span,top,sourceVolume:checked.volume,filaments:o.filaments.map(f=>({...f})),recipes,bands:p.bands,localBands,warnings:p.warnings,minimumNominalWidth:p.lineThickness,fadeLineCount:p.cycles.length,axis:field.axis,center:o.centerOffset.slice(0,2) as XY,radialChordError:radial?maxR*(1-Math.cos(Math.PI/segments)):0,boundaryTolerance:tol,scripts};
}
function radialExtent(t:Vec[],center:XY):[number,number]{
 const q=t.map(v=>[v[0]-center[0],v[1]-center[1]] as XY);
 const high=Math.max(...q.map(v=>Math.hypot(...v)));let low=Infinity;const signs:number[]=[];
 for(let i=0;i<3;i++){
  const a=q[i],b=q[(i+1)%3],dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy;
  const u=d?Math.max(0,Math.min(1,-(a[0]*dx+a[1]*dy)/d)):0;
  low=Math.min(low,Math.hypot(a[0]+u*dx,a[1]+u*dy));signs.push(a[0]*b[1]-a[1]*b[0]);
 }
 if(signs.every(x=>x>=0)||signs.every(x=>x<=0))low=0;
 return [low,high];
}
/** CSG output is a fresh closed extrusion for each physical spool. The
 * renderer is injectable for deterministic geometry tests; production uses
 * the already-vendored OpenSCAD WASM module. */
export async function buildFadeVolumeAssignment(p:FadeVolumePlan,render:(script:string,id:string)=>Promise<ParsedOff>):Promise<FadeVolumeAssignment>{
 const mesh:ParsedOff={vertices:[],faces:[]},faceFilamentIds:string[]=[],materialVolumes:VolumeRange[]=[],edges:Edge[]=[];
 let totalVolume=0,maxEdge=0;
 for(const entry of p.scripts){
  const raw=await render(entry.script,entry.filamentId);
  // Only the two generated extrusion Z planes may be restored to the exact
  // requested height. Reject any other plane rather than altering geometry.
  const input:ParsedOff={vertices:raw.vertices.map(v=>{
   if(v.some(x=>!Number.isFinite(x)))fail('invalid generated coordinate.');
   const z=Math.abs(v[2])<=p.boundaryTolerance?0:Math.abs(v[2]-p.height)<=p.boundaryTolerance?p.height:NaN;
   if(!Number.isFinite(z))fail('non-extruded generated geometry.');
   return [v[0],v[1],z];
  }),faces:raw.faces};
  const checked=closedSurface(input),part=checked.mesh;let topArea=0,bottomArea=0;
  for(const f of part.faces){
   const t=f.vertices.map(i=>part.vertices[i]),n=cross(t[0],t[1],t[2]);
   if(t.every(v=>v[2]===p.height)){
    if(n[2]<=0)fail('invalid top face.');topArea+=n[2]/2;
    const q=p.radial?radialExtent(t,p.center):(()=>{const a=t.map(v=>v[0]*p.axis[0]+v[1]*p.axis[1]);return [Math.min(...a),Math.max(...a)];})();
    const eps=p.boundaryTolerance+p.radialChordError;
    if(!p.localBands.some((b,i)=>b.filamentId===entry.filamentId&&(i===0||q[0]>=b.lo-eps)&&(i===p.localBands.length-1||q[1]<=b.hi+eps)))fail('generated face crosses an incompatible material band.');
   }else if(t.every(v=>v[2]===0)){if(n[2]>=0)fail('invalid bottom face.');bottomArea-=n[2]/2;}
   else if(Math.abs(n[2])>1e-10*Math.hypot(...n))fail('generated wall is not vertical.');
  }
  if(!(topArea>0)||Math.abs(topArea-bottomArea)>topArea*2e-5||Math.abs(checked.volume-topArea*p.height)>checked.volume*2e-5)fail('generated volume does not match its extrusion.');
  edges.push(...boundary(part,p.height));totalVolume+=checked.volume;maxEdge=Math.max(maxEdge,checked.maxEdge);
  const f=p.filaments.find(x=>x.id===entry.filamentId)!;
  const color=[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number];
  const firstVertex=mesh.vertices.length,firstFace=mesh.faces.length;
  for(const v of part.vertices)mesh.vertices.push([v[0]+p.origin[0],v[1]+p.origin[1],v[2]+p.origin[2]]);
  for(const t of part.faces){mesh.faces.push({vertices:t.vertices.map(i=>i+firstVertex) as Vec,color});faceFilamentIds.push(f.id);}
  materialVolumes.push({filamentId:f.id,firstVertex,vertexCount:part.vertices.length,firstFace,faceCount:part.faces.length});
  if(mesh.faces.length>250_000)fail('total mesh exceeds 250000 triangles.');
 }
 const relativeVolumeError=Math.abs(totalVolume-p.sourceVolume)/p.sourceVolume;
 if(relativeVolumeError>2e-5)fail('source volume was not conserved.');
 proveVolumeBoundary(p.top,edges,p.boundaryTolerance,p.span);
 return {mesh,faceFilamentIds,materialVolumes,filaments:p.filaments,recipes:p.recipes,bands:p.bands,warnings:p.warnings,minimumNominalWidth:p.minimumNominalWidth,fadeLineCount:p.fadeLineCount,maxEdge,volumeProof:{sourceVolume:p.sourceVolume,totalVolume,relativeVolumeError,boundaryTolerance:p.boundaryTolerance,radialChordError:p.radialChordError}};
}
