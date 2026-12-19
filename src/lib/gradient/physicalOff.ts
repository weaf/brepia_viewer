import {ShapeUtils,Vector2} from 'three';
import {parseColoredOff,type ParsedOff} from '../../utils/offParser';

type V=[number,number,number];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const orient=(a:Vector2,b:Vector2,c:Vector2)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);

/** Strict physical adapter; existing OFF parser remains unchanged for ordinary preview/export.
 * Validate every face and use its existing fan triangulation when geometrically safe.
 * For simple concave planar polygons use Three's existing earcut-based triangulation,
 * then check boundary, orientation and area before accepting. No face repair or removal. */
export function parsePhysicalOff(text:string):ParsedOff{
 const lines=text.split('\n').map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'));
 if(!lines.length||!/^OFF(?:\s|$)/.test(lines[0]))throw Error('Invalid physical OFF header.');
 const h=lines[0]==='OFF'?1:0;
 const counts=(h?lines[1]??'':lines[0].slice(3).trim()).split(/\s+/).map(Number);
 const [nv,nf]=counts;
 // Same ceiling as the physical pipeline budget: large multi-part models such
 // as baloon (105k triangles) must reach validation instead of being refused.
 if(!Number.isInteger(nv)||!Number.isInteger(nf)||nv<=0||nf<=0||nv>750000||nf>250000||lines.length!==h+1+nv+nf)throw Error('Physical OFF has incomplete or excessive geometry.');
 const vertices:V[]=lines.slice(h+1,h+1+nv).map(s=>{
  const p=s.split(/\s+/).map(Number);
  if(p.length!==3||p.some(x=>!Number.isFinite(x)))throw Error('Invalid physical OFF vertex.');
  return p as V;
 });
 const polygons:{ids:number[];triangles?:number[][]}[]=[];
 let total=0,checks=0;
 for(const line of lines.slice(h+1+nv)){
  const p=line.split(/\s+/).map(Number),n=p[0],ids=p.slice(1,n+1),color=p.slice(n+1);
  if(!Number.isInteger(n)||n<3||n>4096||ids.length!==n||new Set(ids).size!==n||ids.some(i=>!Number.isInteger(i)||i<0||i>=nv)||![0,3,4].includes(color.length)||color.some(c=>!Number.isFinite(c)||c<0||c>255))throw Error('Invalid physical OFF polygon; no faces may be skipped.');
  total+=n-2;checks+=n>3?n*n:0;
  if(total>250000||checks>8000000)throw Error('Physical OFF triangulation budget exceeded.');
  if(n===3){polygons.push({ids});continue;}
  const origin=vertices[ids[0]],v=ids.map(i=>sub(vertices[i],origin));
  const scale=Math.max(...v.map(p=>Math.hypot(...p)));
  let normal:V=[0,0,0];for(let i=0;i<n;i++){const c=cross(v[i],v[(i+1)%n]);normal=[normal[0]+c[0],normal[1]+c[1],normal[2]+c[2]];}
  const len=Math.hypot(...normal);
  if(!(scale>0&&len>scale*scale*1e-12)||v.some(p=>Math.abs(dot(p,normal))/len>scale*1e-9))throw Error('Physical OFF polygon is degenerate or nonplanar.');
  const axis=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
  const pts=v.map(p=>new Vector2(p[(axis+1)%3],p[(axis+2)%3]));
  const eps=scale*scale*1e-12,distEps=scale*1e-12;
  let area=0;for(let i=0;i<n;i++)area+=orient(new Vector2(0,0),pts[i],pts[(i+1)%n]);
  const sign=Math.sign(area);
  const on=(a:Vector2,b:Vector2,c:Vector2)=>Math.abs(orient(a,b,c))<=eps&&c.x>=Math.min(a.x,b.x)-distEps&&c.x<=Math.max(a.x,b.x)+distEps&&c.y>=Math.min(a.y,b.y)-distEps&&c.y<=Math.max(a.y,b.y)+distEps;
  let convex=true;
  for(let i=0;i<n;i++){
   const a=pts[i],b=pts[(i+1)%n];
   if(a.distanceTo(b)<=distEps)throw Error('Physical OFF polygon contains a zero-length edge.');
   if(sign*orient(a,b,pts[(i+2)%n])<=eps)convex=false;
   for(let j=i+2;j<n;j++){
    if(i===0&&j===n-1)continue;
    const c=pts[j],d=pts[(j+1)%n],ab1=orient(a,b,c),ab2=orient(a,b,d),cd1=orient(c,d,a),cd2=orient(c,d,b);
    if(((ab1>eps&&ab2< -eps)||(ab2>eps&&ab1< -eps))&&((cd1>eps&&cd2< -eps)||(cd2>eps&&cd1< -eps))||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))throw Error('Physical OFF polygon is self-intersecting.');
   }
  }
  const fan=Array.from({length:n-2},(_,i)=>[0,i+1,i+2]);
  if(convex&&fan.every(t=>sign*orient(pts[t[0]],pts[t[1]],pts[t[2]])>eps)){polygons.push({ids});continue;}
  const ts=ShapeUtils.triangulateShape(pts.slice(),[]);
  if(ts.length!==n-2)throw Error('Physical OFF polygon cannot be triangulated without losing boundary vertices.');
  let sum=0;const edges=new Map<string,number>();
  for(const t of ts){
   if(t.length!==3||t.some(i=>!Number.isInteger(i)||i<0||i>=n))throw Error('Invalid physical polygon triangulation.');
   let a=orient(pts[t[0]],pts[t[1]],pts[t[2]]);
   if(sign*a<0){[t[1],t[2]]=[t[2],t[1]];a=-a;}
   if(sign*a<=eps)throw Error('Degenerate physical polygon triangle.');
   sum+=a;
   for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b);edges.set(key,(edges.get(key)??0)+(a<b?1:-1));}
  }
  for(let i=0;i<n;i++){const j=(i+1)%n,key=Math.min(i,j)+','+Math.max(i,j);edges.set(key,(edges.get(key)??0)-(i<j?1:-1));}
  if([...edges.values()].some(x=>x!==0)||Math.abs(sum-area)>Math.abs(area)*1e-9)throw Error('Physical polygon triangulation changed boundary or area.');
  polygons.push({ids,triangles:ts});
 }
 const parsed=parseColoredOff(text);
 if(parsed.faces.length!==total)throw Error('Physical OFF contains invalid faces; no automatic face removal is allowed.');
 let cursor=0;
 const faces:ParsedOff['faces']=[];
 for(const p of polygons){
  const count=p.ids.length-2,original=parsed.faces.slice(cursor,cursor+count);
  if(p.triangles){for(const t of p.triangles)faces.push({vertices:t.map(i=>p.ids[i]) as V,color:original[0].color});}
  else faces.push(...original);
  cursor+=count;
 }
 return {vertices:parsed.vertices,faces};
}
