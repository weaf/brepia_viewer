import type {ParsedOff,OffFace} from '../../utils/offParser';
type V=[number,number,number];
type P=[number,number];
const dot=(a:P,b:P)=>a[0]*b[0]+a[1]*b[1];
const cross=(a:P,b:P)=>a[0]*b[1]-a[1]*b[0];
const sub=(a:P,b:P):P=>[a[0]-b[0],a[1]-b[1]];
const dist=(a:P,b:P)=>{const d=sub(b,a),l=dot(d,d);const t=l?Math.max(0,Math.min(1,-dot(a,d)/l)):0;return Math.hypot(a[0]+t*d[0],a[1]+t*d[1]);};
const project=(v:V,c:V):P=>[v[0]-c[0],v[1]-c[1]];
export function radiusRange(t:P[]):[number,number]{
 const signs=t.map((p,i)=>cross(p,t[(i+1)%3]));
 const area=cross(sub(t[1],t[0]),sub(t[2],t[0]));
 const inside=area!==0&&(signs.every(s=>s>=0)||signs.every(s=>s<=0));
 return [inside?0:Math.min(...t.map((p,i)=>dist(p,t[(i+1)%3]))),Math.max(...t.map(p=>Math.hypot(...p)))];
}
function diskEdge(a:P,b:P,r:number){
 const d=sub(b,a),A=dot(d,d);if(!A)return 0;
 const B=2*dot(a,d),C=dot(a,a)-r*r,D=B*B-4*A*C;
 const cuts=[0,1];if(D>0){const root=Math.sqrt(D);for(const t of [(-B-root)/(2*A),(-B+root)/(2*A)])if(t>0&&t<1)cuts.push(t);}
 cuts.sort((a,b)=>a-b);let sum=0;
 for(let i=1;i<cuts.length;i++){
  const u=cuts[i-1],v=cuts[i],p:P=[a[0]+u*d[0],a[1]+u*d[1]],q:P=[a[0]+v*d[0],a[1]+v*d[1]],mid:P=[(p[0]+q[0])/2,(p[1]+q[1])/2];
  sum+=dot(mid,mid)<=r*r*(1+1e-12)?cross(p,q)/2:r*r*Math.atan2(cross(p,q),dot(p,q))/2;
 }
 return sum;
}
export function occupiedRadialArea(mesh:ParsedOff,center:V,top:number){
 const ts=mesh.faces.filter(f=>f.vertices.every(i=>mesh.vertices[i][2]===top)).map(f=>{
  const p=f.vertices.map(i=>project(mesh.vertices[i],center));return {p,range:radiusRange(p),area:cross(sub(p[1],p[0]),sub(p[2],p[0]))/2};
 });
 return (r:number)=>{
  if(r<=0)return 0;
  let a=0;for(const t of ts){if(r>=t.range[1])a+=t.area;else if(r>t.range[0])a+=t.p.reduce((s,p,i)=>s+diskEdge(p,t.p[(i+1)%3],r),0);}
  return a;
 };
}
/** Only refine faces crossing recipe or color boundaries. Shared midpoints preserve conformity. */
export function refineRadialBoundaries(input:ParsedOff,center:V,cuts:number[],tolerance:number,limit:number,field?:{range:(vs:V[])=>[number,number];distance:(a:V,b:V)=>number}):ParsedOff{
 const vertices=input.vertices.map(v=>[...v] as V);let faces=input.faces.slice();
 const key=(a:number,b:number)=>Math.min(a,b)+','+Math.max(a,b);
 for(let pass=0;pass<64;pass++){
  const mid=new Map<string,number>();
  for(const f of faces){
   const vs=f.vertices.map(i=>vertices[i]),t=vs.map(v=>project(v,center)),[lo,hi]=field?field.range(vs):radiusRange(t);
   if(!cuts.some(c=>c>lo&&c<hi))continue;
   let longest=-1,best=tolerance;
   for(let i=0;i<3;i++){const d=field?field.distance(vs[i],vs[(i+1)%3]):Math.hypot(...sub(t[i],t[(i+1)%3]));if(d>best){best=d;longest=i;}}
   if(longest>=0){
    const a=f.vertices[longest],b=f.vertices[(longest+1)%3],k=key(a,b);
    if(!mid.has(k)){mid.set(k,vertices.length);vertices.push(vertices[a].map((x,k)=>(x+vertices[b][k])/2) as V);}
   }
  }
  if(!mid.size)return {vertices,faces};
  const next:OffFace[]=[];
  for(const f of faces){
   const [i,j,k]=f.vertices,x=mid.get(key(i,j)),y=mid.get(key(j,k)),z=mid.get(key(k,i));
   const add=(a:number,b:number,c:number)=>{if(next.length>=limit)throw Error('Gradient exceeds adaptive triangle budget; original geometry is retained.');next.push({vertices:[a,b,c],color:f.color});};
   const n=[x,y,z].filter(v=>v!==undefined).length;
   if(!n)add(i,j,k);
   else if(n===3){add(i,x!,z!);add(x!,j,y!);add(z!,y!,k);add(x!,y!,z!);}
   else if(n===1){if(x!==undefined){add(i,x,k);add(x,j,k);}else if(y!==undefined){add(j,y,i);add(y,k,i);}else{add(k,z!,j);add(z!,i,j);}}
   else if(x===undefined){add(k,z!,y!);add(i,j,y!);add(i,y!,z!);}
   else if(y===undefined){add(i,x,z!);add(j,k,z!);add(j,z!,x);}
   else{add(j,y,x);add(k,i,x);add(k,x,y);}
  }
  faces=next;
 }
 throw Error('Adaptive physical refinement did not converge.');
}
