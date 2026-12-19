import type {ParsedOff} from '../../utils/offParser';
import {angleFrame} from './gradientNonlinearPrototype';
import type {MixRecipe} from './filamentRecipes';
import {radiusRange} from './radialAdaptive';
type Vec=[number,number,number];
type Point=[number,number];
export type AngularDitherInfo={center:Vec;rotation:number;zones:{lo:number;hi:number;area:number;shares:Record<string,number>;deviation:number}[]};
/** Independent occupied angular area: intersect each original top triangle with
 * two ray half-planes. Recipe midpoint wedges are at most half a turn. This
 * does not use assigned cells, their centroids, or the circular mesh splitter. */
export function occupiedAngularArea(mesh:ParsedOff,top:number,center:Vec,axis:Vec,rotation:number,lo:number,hi:number){
 if(!(hi>lo&&lo>=0&&hi<=1&&hi-lo<=.5+1e-12))throw Error('Invalid angular area wedge.');
 const {a,b}=angleFrame(axis,rotation),tau=2*Math.PI;
 const cut=(poly:Point[],t:number,sign:number)=>{
  const value=(p:Point)=>sign*(-p[0]*Math.sin(t*tau)+p[1]*Math.cos(t*tau)),out:Point[]=[];
  for(let i=0;i<poly.length;i++){
   const p=poly[i],q=poly[(i+1)%poly.length],u=value(p),v=value(q);
   if(u>=0)out.push(p);
   if((u>=0)!==(v>=0)){const f=u/(u-v);out.push([p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1])]);}
  }return out;
 };
 let total=0;
 for(const f of mesh.faces){
  if(!f.vertices.every(i=>mesh.vertices[i][2]===top))continue;
  let poly:Point[]=f.vertices.map(i=>{const p=mesh.vertices[i].map((x,k)=>x-center[k]);return [p.reduce((s,x,k)=>s+x*a[k],0),p.reduce((s,x,k)=>s+x*b[k],0)];});
  poly=cut(cut(poly,lo,1),hi,-1);
  let area=0;for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];area+=p[0]*q[1]-p[1]*q[0];}total+=Math.abs(area)/2;
 }return total;
}
export function angularDiagnostics(mesh:ParsedOff,base:ParsedOff,top:number,center:Vec,axis:Vec,rotation:number,bounds:number[],recipes:MixRecipe[],pitch:number,warnings:string[],faceIds:string[]):AngularDitherInfo{
 const spools=new Map([...new Set(faceIds)].map(id=>[id,{vertices:mesh.vertices,faces:mesh.faces.filter((_,i)=>faceIds[i]===id)}]));
 const zones:AngularDitherInfo['zones']=[];
 let minimumRadius=Infinity;
 for(const f of base.faces)if(f.vertices.every(i=>base.vertices[i][2]===top))minimumRadius=Math.min(minimumRadius,radiusRange(f.vertices.map(i=>[base.vertices[i][0]-center[0],base.vertices[i][1]-center[1]]))[0]);
 for(let z=0;z<recipes.length;z++){
  const lo=bounds[z],hi=bounds[z+1],area=occupiedAngularArea(base,top,center,axis,rotation,lo,hi);
  if(!(area>1e-10))throw Error(`Dither true angular zone ${z+1} has no occupied area; change center, rotation or stops.`);
  const shares=Object.fromEntries([...spools].map(([id,m])=>[id,occupiedAngularArea(m,top,center,axis,rotation,lo,hi)/area]));
  if(Math.abs(Object.values(shares).reduce((s,x)=>s+x,0)-1)>1e-7)throw Error('Dither angular seam/zone area is unresolved; no export generated.');
  const deviation=Math.max(...[...spools.keys()].map(id=>Math.abs(shares[id]-(recipes[z].weights[id]??0))));
  zones.push({lo,hi,area,shares,deviation});
  warnings.push(`True angular zone ${z+1}: ${(360*lo).toFixed(3)}–${(360*hi).toFixed(3)}°; occupied area ${area.toFixed(3)} mm²; mesh recipe deviation ${(100*deviation).toFixed(2)} percentage points.`);
  if(2*minimumRadius*Math.sin(Math.PI*(hi-lo))<Math.SQRT2*pitch)warnings.push(`Angular zone ${z+1} is undersampled near its inner radius: ray spacing is below the cell diagonal; exact cuts can create sub-pitch slivers. Reduce pitch and inspect toolpaths.`);
  if(Object.keys(recipes[z].weights).length===1){const id=Object.keys(recipes[z].weights)[0];if(Math.abs(shares[id]-1)>1e-7)throw Error('Dither pure true angular anchor was not preserved; unresolved seam.');}
 }
 warnings.push('Circular uses exact angular midpoint zones about center/rotation, including the 1→0 seam. Cells crossing rays are split; no wrapped-angle average. The center axis has zero area and no unique angle; incident wedges retain their spool assignments. Near-center wedge widths approach zero; no minimum printable width is claimed.');
 return {center,rotation,zones};
}
