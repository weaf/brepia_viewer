import {radialSurfaceField} from './radialSurfaceField';
import type {ParsedOff,OffFace} from '../../utils/offParser';
import {clipScalar} from './gradientScalarPrototype.ts';
type Vec=[number,number,number];
type Color=NonNullable<OffFace['color']>;
export type Stop={position:number;color:Color};
const sub=(a:Vec,b:Vec):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(a:Vec):Vec=>{let n=Math.hypot(...a);if(!a.every(Number.isFinite)||!a.some(x=>x!==0))throw Error('Invalid axis');if(!Number.isFinite(n)||n<2.2250738585072014e-308){const scale=Math.max(...a.map(Math.abs));a=a.map(x=>x/scale) as Vec;n=Math.hypot(...a);}return a.map(x=>x/n) as Vec;};
const tau=2*Math.PI;
const wrap=(n:number)=>((n%1)+1)%1;
const bounds=(values:number[])=>{let lo=Infinity,hi=-Infinity;for(const v of values){lo=Math.min(lo,v);hi=Math.max(hi,v);}return [lo,hi];};
function validate(stops:Stop[]){
 if(stops.length<2||stops.length>30||stops.some((s,i)=>!Number.isFinite(s.position)||s.position<0||s.position>1||(i>0&&s.position<=stops[i-1].position)||s.color.length!==4||s.color.some(x=>!Number.isFinite(x)||x<0||x>1)))throw Error('Invalid stops');
}
const thresholds=(stops:Stop[])=>stops.slice(1).map((s,i)=>(s.position+stops[i].position)/2);
const band=(value:number,cuts:number[])=>{let i=0;while(i<cuts.length&&value>cuts[i])i++;return i;};
/** Conforming edge refinement: shared midpoint per edge, no T-junctions. */
export function refine(input:ParsedOff,maxEdge:number,limit:number):ParsedOff{
 if(!(maxEdge>0)||!Number.isFinite(maxEdge))throw Error('Invalid radial tolerance');
 const vertices=input.vertices.map(v=>[...v] as Vec);let faces=input.faces;
 for(let pass=0;pass<32;pass++){
  const mids=new Map<string,number>();let changed=false;
  const midpoint=(a:number,b:number)=>{
   if(Math.hypot(...sub(vertices[a],vertices[b]))<=maxEdge)return -1;
   const key=Math.min(a,b)+','+Math.max(a,b);let k=mids.get(key);
   if(k===undefined){k=vertices.length;vertices.push(vertices[a].map((x,i)=>x+(vertices[b][i]-x)*0.5) as Vec);mids.set(key,k);}
   changed=true;return k;
  };
  const next:OffFace[]=[];
  for(const f of faces){
   const v=f.vertices,m=v.map((x,i)=>midpoint(x,v[(i+1)%3]));
   const add=(a:number,b:number,c:number)=>{if(next.length>=limit)throw Error(`Gradient exceeds triangle budget (${limit.toLocaleString()} faces); original geometry is retained.`);next.push({vertices:[a,b,c],color:f.color});};
   const count=m.filter(x=>x>=0).length;
   if(count===0)add(...v);
   else if(count===3){add(v[0],m[0],m[2]);add(m[0],v[1],m[1]);add(m[2],m[1],v[2]);add(m[0],m[1],m[2]);}
   else if(count===1){const i=m.findIndex(x=>x>=0),a=v[i],b=v[(i+1)%3],c=v[(i+2)%3];add(a,m[i],c);add(m[i],b,c);}
   else {const i=m.findIndex(x=>x<0),a=v[(i+1)%3],b=v[(i+2)%3],c=v[i],ab=m[(i+1)%3],bc=m[(i+2)%3];add(a,ab,c);add(ab,b,bc);add(ab,bc,c);}
  }
  if(!changed)return {vertices,faces:next};faces=next;
 }
 throw Error('Radial refinement did not converge');
}
/** Spherical radial field. Linear interpolation error is bounded by maxEdge in mm. */
export function radialGradient(input:ParsedOff,center:Vec,stops:Stop[],maxEdge:number,limit=1_000_000,radialMetric?:'spherical'|'cylindrical',axis?:Vec):ParsedOff{
 validate(stops);if(center.some(x=>!Number.isFinite(x)))throw Error('Invalid center');
 const field=radialMetric?radialSurfaceField(input,center,radialMetric,axis):undefined;
 const fine=refine(input,maxEdge,limit),values=fine.vertices.map(v=>field?field.scalar(v):Math.hypot(...sub(v,center)));
 const [lo,hi]=field?[field.lo,field.lo+field.span]:bounds(values);if(!(hi>lo))throw Error('Degenerate radial extent');
 return clipScalar(fine,values,thresholds(stops).map(t=>lo+(hi-lo)*t),stops.map(s=>s.color),limit);
}
export function angleFrame(axis:Vec,rotation:number){
 const n=norm(axis),helper:Vec=Math.abs(n[0])<0.9?[1,0,0]:[0,1,0];
 const a=norm(sub(helper,n.map(x=>x*dot(n,helper)) as Vec)),b=cross(n,a);
 const raw=rotation*tau/360,r=Number.isFinite(raw)?raw:(rotation%360)*tau/360;return {a:a.map((x,i)=>x*Math.cos(r)+b[i]*Math.sin(r)) as Vec,b:b.map((x,i)=>x*Math.cos(r)-a[i]*Math.sin(r)) as Vec};
}
export function angularValue(v:Vec,center:Vec,axis:Vec,rotation:number){
 const {a,b}=angleFrame(axis,rotation),p=sub(v,center);return wrap(Math.atan2(dot(p,b),dot(p,a))/tau);
}
/** Exact angular bands: split along planes through the axis, then classify each wedge. */
export function circularGradient(input:ParsedOff,center:Vec,axis:Vec,rotation:number,stops:Stop[],limit=1_000_000):ParsedOff{
 validate(stops);if(center.some(x=>!Number.isFinite(x))||!Number.isFinite(rotation))throw Error('Invalid frame');
 const {a,b}=angleFrame(axis,rotation),cuts=thresholds(stops);
 // Seam and orthogonal planes prevent a triangle spanning the angle singularity.
 const planes=[0,0.25,...cuts].map(t=>wrap(t*2)/2).sort((x,y)=>x-y).filter((v,i,arr)=>i===0||Math.abs(v-arr[i-1])>1e-12);
 let mesh=input;
 const dummy:Color=[0,0,0,1];
 for(const t of planes){
  const theta=t*tau,n=a.map((x,i)=>-x*Math.sin(theta)+b[i]*Math.cos(theta)) as Vec;
  const values=mesh.vertices.map(v=>dot(sub(v,center),n));
  mesh=clipScalar(mesh,values,[0],[dummy,dummy],limit);
 }
 return {vertices:mesh.vertices,faces:mesh.faces.map(f=>{
  const p=[0,0,0] as Vec;for(const i of f.vertices)for(let k=0;k<3;k++)p[k]+=(mesh.vertices[i][k]-center[k])/3;
  const t=wrap(Math.atan2(dot(p,b),dot(p,a))/tau);
  return {vertices:f.vertices,color:[...stops[band(t,cuts)].color]};
 })};
}
