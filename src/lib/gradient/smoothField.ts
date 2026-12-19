import {radialSurfaceField} from './radialSurfaceField';
import {Triangle,Vector3} from "three";
import type {ParsedOff} from "../../utils/offParser";
import {angleFrame} from "./gradientNonlinearPrototype";
type Vec=[number,number,number];
type Stop={position:number;color:[number,number,number,number]};
export type SmoothField={kind:"linear"|"radial"|"circular";axis:Vec;center:Vec;a:Vec;b:Vec;lo:number;span:number;stops:Stop[];reverse:boolean;radialMetric?:'spherical'|'cylindrical'};
export function smoothField(input:ParsedOff,kind:SmoothField["kind"],axis:Vec,center:Vec,rotation:number,stops:Stop[],reverse:boolean,radialMetric?:'spherical'|'cylindrical'):SmoothField{
 if(kind==='radial'&&radialMetric){const f=radialSurfaceField(input,center,radialMetric,axis);return {kind,axis:f.axis,center,a:[1,0,0],b:[0,1,0],lo:f.lo,span:f.span,stops,reverse,radialMetric};}
 // Circular shares angleFrame's finite-vector contract, including extreme
 // magnitudes. Preserve ordinary accepted axis normalization byte for byte.
 if(kind==='circular'&&axis.every(Number.isFinite)&&axis.some(x=>x!==0)){
  const size=Math.hypot(...axis);
  if(!Number.isFinite(size)||size<2.2250738585072014e-308){const scale=Math.max(...axis.map(Math.abs));axis=axis.map(x=>x/scale) as Vec;}
 }
 const len=Math.hypot(...axis);
 if(kind!=="radial"&&(!(len>0)||!Number.isFinite(len)))throw Error("Invalid axis");
 const n:Vec=kind==="radial"?[1,0,0]:axis.map(x=>x/len) as Vec;
 const frame=kind==="circular"?angleFrame(axis,rotation):{a:[1,0,0] as Vec,b:[0,1,0] as Vec};
 let lo=Infinity,hi=-Infinity;
 for(const v of input.vertices){
  const value=kind==="radial"?Math.hypot(v[0]-center[0],v[1]-center[1],v[2]-center[2]):v[0]*n[0]+v[1]*n[1]+v[2]*n[2];
  lo=Math.min(lo,value);hi=Math.max(hi,value);
 }
 if(kind==="radial"){
  const c=new Vector3(...center),closest=new Vector3(),tri=new Triangle();
  for(const f of input.faces){
   tri.a.fromArray(input.vertices[f.vertices[0]]);tri.b.fromArray(input.vertices[f.vertices[1]]);tri.c.fromArray(input.vertices[f.vertices[2]]);
   tri.closestPointToPoint(c,closest);lo=Math.min(lo,closest.distanceTo(c));
  }
 }
 if(kind==="circular"){lo=0;hi=1;}
 if(!(hi>lo)||!Number.isFinite(hi-lo))throw Error("Degenerate gradient extent");
 return {kind,axis:n,center,a:frame.a,b:frame.b,lo,span:hi-lo,stops,reverse};
}
