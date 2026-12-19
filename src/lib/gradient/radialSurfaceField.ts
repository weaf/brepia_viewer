import {Triangle,Vector3} from 'three';
import type {ParsedOff} from '../../utils/offParser';
import {radiusRange} from './radialAdaptive';
type V=[number,number,number];
/** Ideal Radial historically means spherical distance. Cylindrical is explicit;
 * both are norms of an affine field, with exact face-interior minima and vertex maxima. */
export function radialSurfaceField(mesh:ParsedOff,center:V,metric:'spherical'|'cylindrical'='spherical',direction:V=[0,0,1]){
 if(center.length!==3||center.some(x=>!Number.isFinite(x)))throw Error('Invalid radial center.');
 if(!['spherical','cylindrical'].includes(metric))throw Error('Invalid radial metric.');
 let axis:V=[0,0,1],a:V=[1,0,0],b:V=[0,1,0];
 if(metric==='cylindrical'){
  if(direction.length!==3||direction.some(x=>!Number.isFinite(x))||!direction.some(x=>x!==0))throw Error('Radial requires a finite nonzero XYZ axis.');
  const scale=Math.max(...direction.map(Math.abs)),n=direction.map(x=>x/scale),len=Math.hypot(...n);axis=n.map(x=>x/len) as V;
  const helper=new Vector3(...(Math.abs(axis[0])<.9?[1,0,0]:[0,1,0]) as V),normal=new Vector3(...axis);
  helper.addScaledVector(normal,-helper.dot(normal)).normalize();a=helper.toArray() as V;b=new Vector3().crossVectors(normal,helper).toArray() as V;
 }
 const project=(v:V):V=>{const p=v.map((x,k)=>x-center[k]);return metric==='spherical'?p as V:[p.reduce((s,x,k)=>s+x*a[k],0),p.reduce((s,x,k)=>s+x*b[k],0),0];};
 const scalar=(v:V)=>Math.hypot(...project(v));
 const range=(vs:V[]):[number,number]=>{
  const ps=vs.map(project),hi=Math.max(...ps.map(p=>Math.hypot(...p)));
  if(metric==='cylindrical')return radiusRange(ps.map(p=>[p[0],p[1]]));
  const tri=new Triangle(...ps.map(p=>new Vector3(...p)) as [Vector3,Vector3,Vector3]);
  return [tri.closestPointToPoint(new Vector3(),new Vector3()).length(),hi];
 };
 let lo=Infinity,hi=-Infinity;for(const f of mesh.faces){const r=range(f.vertices.map(i=>mesh.vertices[i]));lo=Math.min(lo,r[0]);hi=Math.max(hi,r[1]);}
 if(!(hi>lo)||!Number.isFinite(hi-lo))throw Error('Degenerate radial extent.');
 const distance=(x:V,y:V)=>{const p=project(x),q=project(y);return Math.hypot(...p.map((v,k)=>v-q[k]));};
 return {center,axis,metric,lo,span:hi-lo,scalar,range,distance};
}
