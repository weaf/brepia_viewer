import type {ParsedOff} from '../../utils/offParser';
import type {PhysicalRingsOptions} from './physicalRings';
import {closedSurface,recheckSurface,assertEmbeddedParts} from './physicalLinear3d';
import {pinchedEdges,splitTouchingSheets} from './manifoldSplit';
import {radialSurfaceField} from './radialSurfaceField';
import {fadeBandPlan,validFadeSettings} from './fadeBandPlan';
import {filamentRecipes} from './filamentRecipes';
import type {FadeVolumeAssignment,VolumeRange} from './fadeVolumes';
import {GENERATED_FACE_BUDGET} from './fadeVolumeRenderer';
type V=[number,number,number];
const dot=(a:V,b:V)=>a.reduce((s,x,k)=>s+x*b[k],0);
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=(a:V):V=>{const n=Math.hypot(...a);if(!(n>0)||!Number.isFinite(n))throw Error('Invalid volume axis');return a.map(x=>x/n) as V;};
const sub=(a:V,b:V)=>a.map((x,k)=>x-b[k]) as V;
const fail=(s:string):never=>{throw Error('General 3D prototype: '+s);};
/** Experimental CSG plan only. No UI or export integration until independent
 * spatial partition proof and browser evidence are available. */
export function planGeneral3dVolumes(input:ParsedOff,o:PhysicalRingsOptions){
 const radial=o.pattern==='rings';
 if(!validFadeSettings(o.fadeSettings)||o.mode!=='smooth'||(radial?o.kind!=='radial':o.pattern!=='lines'||o.kind!=='linear'))fail('unsupported pattern');
 if(o.centerOffset.length!==3||o.centerOffset.some(x=>!Number.isFinite(x)))fail('invalid center');
 const checked=recheckSurface(input,250000);assertEmbeddedParts(checked.mesh);
 // Two sheets that touch along one edge get one vertex copy per shell so the
 // CSG source stays a valid polyhedron. Positions and properties never move.
 const sourceMesh=pinchedEdges(checked.mesh)?closedSurface(splitTouchingSheets(checked.mesh).mesh,250000,false).mesh:checked.mesh;
 const origin=checked.lo.map((x,k)=>x+(checked.hi[k]-x)/2) as V;
 const span=Math.hypot(...sub(checked.hi,checked.lo));
 const mesh:ParsedOff={vertices:sourceMesh.vertices.map(v=>sub(v,origin)),faces:sourceMesh.faces};
 const axis=unit(o.axis??(radial?[0,0,1]:[1,0,0]));
 const helper:V=Math.abs(axis[0])<.9?[1,0,0]:[0,1,0];
 const a=unit(cross(helper,axis)),b=cross(axis,a);
 const center=o.centerOffset as V;
 const field=radial?radialSurfaceField(mesh,center,'cylindrical',axis):null;
 let lo=field?.lo??Infinity,hi=field?field.lo+field.span:-Infinity;
 if(!field)for(const v of mesh.vertices){const s=dot(v,axis);lo=Math.min(lo,s);hi=Math.max(hi,s);}
 const stops=o.reverse?o.stops.slice().reverse().map(s=>({...s,position:1-s.position})):o.stops;
 const recipes=filamentRecipes(o.filaments,stops,stops.length);
 const p=fadeBandPlan(lo,hi,stops,o.profile.lineWidth,o.fadeSettings!,o.ringRange);
 const L=4*(span+Math.hypot(...center))+100;
 const sagitta=Math.min(.0015,o.profile.lineWidth/100);
 const segments=radial?4*Math.ceil(Math.max(128,Math.ceil(Math.PI/Math.acos(1-Math.min(sagitta,hi/2)/hi)))/4):0;
 if(segments>4096||segments*p.bands.length>1000000||mesh.faces.length>100000)fail('geometry budget');
 const transform=(c:V)=>JSON.stringify([0,1,2].map(k=>[a[k],b[k],axis[k],c[k]]).concat([[0,0,0,1]]));
 const source='module source(){polyhedron(points='+JSON.stringify(mesh.vertices)+',faces='+JSON.stringify(mesh.faces.map(f=>f.vertices.slice().reverse()))+',convexity=10);}\n';
 // Separate printed bodies may overlap. Detect overlapping component bounds so
 // the volume proof can use the true union volume as its lower bound instead of
 // the shell sum, which counts the overlap more than once.
 const parent=sourceMesh.vertices.map((_,i)=>i),find=(i:number):number=>{let r=i;while(parent[r]!==r)r=parent[r];while(parent[i]!==i){const n=parent[i];parent[i]=r;i=n;}return r;};
 const join=(x:number,y:number)=>{const a=find(x),b=find(y);if(a!==b)parent[b]=a;};
 for(const f of sourceMesh.faces){join(f.vertices[0],f.vertices[1]);join(f.vertices[1],f.vertices[2]);}
 const groups=new Map<number,number[]>();sourceMesh.faces.forEach((f,i)=>{const r=find(f.vertices[0]),g=groups.get(r);if(g)g.push(i);else groups.set(r,[i]);});
 const bodies=[...groups.values()].map(faces=>{
  const lo:[number,number,number]=[Infinity,Infinity,Infinity],hi:[number,number,number]=[-Infinity,-Infinity,-Infinity];
  for(const fi of faces)for(const id of sourceMesh.faces[fi].vertices){const p=sourceMesh.vertices[id];for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}}
  return {faces,lo,hi};
 });
 let overlappingBodies=false;
 for(let i=0;i<bodies.length&&!overlappingBodies;i++)for(let j=i+1;j<bodies.length;j++)if([0,1,2].every(k=>bodies[i].lo[k]<bodies[j].hi[k]&&bodies[j].lo[k]<bodies[i].hi[k])){overlappingBodies=true;break;}
 const sourceUnionScript=overlappingBodies?bodies.map((body,i)=>{
  const remap=new Map<number,number>(),points:V[]=[];
  const faces=body.faces.map(fi=>sourceMesh.faces[fi].vertices.map(id=>{let n=remap.get(id);if(n===undefined){n=points.length;remap.set(id,n);points.push(sub(sourceMesh.vertices[id],origin));}return n;}).reverse());
  return 'module body'+i+'(){polyhedron(points='+JSON.stringify(points)+',faces='+JSON.stringify(faces)+',convexity=10);}\n';
 }).join('')+'union(){'+bodies.map((_,i)=>'body'+i+'();').join('')+'}':undefined;
 const mask=(r:number)=>radial?'multmatrix('+transform(center)+') translate([0,0,'+(-L)+']) cylinder(r='+r+',h='+2*L+',$fn='+segments+');':'multmatrix('+transform([0,0,0])+') translate(['+(-L)+','+(-L)+','+(-L)+']) cube(['+2*L+','+2*L+','+(L+r)+']);';
 const scripts=o.filaments.flatMap(f=>{
  const body=p.bands.map((band,i)=>band.filamentId!==f.id?'':p.bands.length===1?'source();':i===0?'intersection(){source();'+mask(band.hi)+'}':i===p.bands.length-1?'difference(){source();'+mask(band.lo)+'}':'intersection(){source();difference(){'+mask(band.hi)+mask(band.lo)+'}}').join('');
  return body?[{filamentId:f.id,script:source+'union(){'+body+'}'}]:[];
 });
 // Exact construction masks per filament for the mask-mode partition
 // audit: first band = prefix mask(hi); middle band = annulus
 // mask(hi) minus mask(lo); last band = complement of mask(lo) inside a
 // cube far larger than the source. Source-intersecting these reproduces
 // the construction regions exactly, at unchanged tolerances.
 const bigCube='translate('+JSON.stringify([-L,-L,-L])+') cube('+JSON.stringify([2*L,2*L,2*L])+');';
 const bandMask=(band:{lo:number;hi:number},i:number)=>p.bands.length===1?'':i===0?mask(band.hi):i===p.bands.length-1?'difference(){'+bigCube+mask(band.lo)+'}':'difference(){'+mask(band.hi)+mask(band.lo)+'}';
 const masksByFilament=o.filaments.flatMap(f=>{
  const maskBody=p.bands.map((band,i)=>band.filamentId!==f.id?'':bandMask(band,i)).join('');
  return maskBody?[{filamentId:f.id,mask:maskBody}]:[];
 });
 return {origin,sourceVolume:checked.volume,lo:checked.lo,hi:checked.hi,span,filaments:o.filaments,recipes,bands:p.bands,warnings:p.warnings,minimumNominalWidth:p.lineThickness,fadeLineCount:p.cycles.length,scripts,masksByFilament,...(sourceUnionScript?{sourceUnionScript}:{}),radialChordError:radial?hi*(1-Math.cos(Math.PI/segments)):0,boundaryTolerance:Math.min(.0003,Math.max(1e-6,span*2e-6))};
}
export async function buildGeneral3dPrototype(p:ReturnType<typeof planGeneral3dVolumes>,render:(s:string,id:string)=>Promise<ParsedOff>):Promise<FadeVolumeAssignment>{
 const mesh:ParsedOff={vertices:[],faces:[]},faceFilamentIds:string[]=[],materialVolumes:VolumeRange[]=[];
 let totalVolume=0,maxEdge=0;
 let volumeRange:{lo:number;hi:number}|undefined;
 let overlapping=false;
 if(p.sourceUnionScript){
  const merged=recheckSurface(await render(p.sourceUnionScript,'source-union'),GENERATED_FACE_BUDGET);
  // Component bounds can overlap without shared volume. Relax the embedded
  // check only when the union volume proves that separate bodies overlap.
  overlapping=merged.volume<p.sourceVolume-Math.max(1e-9,p.sourceVolume*1e-7);
  if(!overlapping)assertEmbeddedParts(merged.mesh,GENERATED_FACE_BUDGET);
  // Overlapping separate bodies: the shell sum counts shared space more than
  // once, so allow total output between the true union volume and that sum.
  // Material loss smaller than the overlap is inherent to this relaxed check.
  volumeRange={lo:merged.volume,hi:p.sourceVolume};
 }
 for(const entry of p.scripts){
  const checked=recheckSurface(await render(entry.script,entry.filamentId),GENERATED_FACE_BUDGET);
  // When separate printed bodies overlap, CSG output can keep crossing regions
  // between those bodies. Closedness, orientation and volume still apply.
  if(!overlapping)assertEmbeddedParts(checked.mesh,GENERATED_FACE_BUDGET);
  const part=checked.mesh,f=p.filaments.find(x=>x.id===entry.filamentId)!;
  const color=[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number];
  const firstVertex=mesh.vertices.length,firstFace=mesh.faces.length;
  for(const v of part.vertices){
   const q=v.map((x,k)=>x+p.origin[k]) as V;
   if(q.some((x,k)=>x<p.lo[k]-p.boundaryTolerance||x>p.hi[k]+p.boundaryTolerance))fail('output escaped source bounds');
   mesh.vertices.push(q);
  }
  for(const t of part.faces){mesh.faces.push({vertices:t.vertices.map(i=>i+firstVertex) as V,color});faceFilamentIds.push(f.id);}
  materialVolumes.push({filamentId:f.id,firstVertex,vertexCount:part.vertices.length,firstFace,faceCount:part.faces.length});
  totalVolume+=checked.volume;maxEdge=Math.max(maxEdge,checked.maxEdge);
  if(mesh.faces.length>GENERATED_FACE_BUDGET)fail('triangle budget');
 }
 const allowed=volumeRange??{lo:p.sourceVolume,hi:p.sourceVolume};
 // Distance outside the allowed range, relative to the source shell sum.
 // With no overlap the range is a single value and this is the old error.
 const relativeVolumeError=(totalVolume<allowed.lo?allowed.lo-totalVolume:totalVolume>allowed.hi?totalVolume-allowed.hi:0)/p.sourceVolume;
 if(!Number.isFinite(relativeVolumeError)||relativeVolumeError>2e-5)fail('volume conservation');
 return {mesh,faceFilamentIds,materialVolumes,filaments:p.filaments,recipes:p.recipes,bands:p.bands,warnings:p.warnings,minimumNominalWidth:p.minimumNominalWidth,fadeLineCount:p.fadeLineCount,maxEdge,volumeProof:{sourceVolume:p.sourceVolume,totalVolume,relativeVolumeError,...(volumeRange?{sourceVolumeRange:volumeRange}:{}),boundaryTolerance:p.boundaryTolerance,radialChordError:p.radialChordError}};
}

