import {exactPredicateContext} from './exactPredicates';
import type {ParsedOff,OffFace} from '../../utils/offParser';
type Vec=[number,number,number];
type Stop={position:number;color:NonNullable<OffFace['color']>};
type Point={id:number;mask:number};
const lerp=(a:Vec,b:Vec,t:number):Vec=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
/** Prototype: exact parallel-plane clipping; no source mutation or coordinate rounding. */
export function clipScalar(input:ParsedOff,rawValues:number[],cuts:number[],colors:Stop['color'][],limit=1_000_000,preserveBoundary=false):ParsedOff{
 if(rawValues.length!==input.vertices.length||rawValues.some(v=>!Number.isFinite(v))||cuts.length+1!==colors.length||cuts.some((v,i)=>!Number.isFinite(v)||(i>0&&v<=cuts[i-1])))throw Error('Invalid scalar field');
 const vertices=input.vertices.map(v=>[...v] as Vec),faces:OffFace[]=[];
 const values=rawValues.slice();
 let scale=0;for(const v of values)scale=Math.max(scale,Math.abs(v));for(const v of cuts)scale=Math.max(scale,Math.abs(v));
 const eps=64*Number.EPSILON*scale;
 for(let i=0;i<values.length;i++){let nearest=Infinity,chosen=values[i];for(const cut of cuts){const d=Math.abs(values[i]-cut);if(d<nearest){nearest=d;chosen=cut;}}if(nearest<=eps)values[i]=chosen;}
 const cache=new Map<string,number>();
 const exact=preserveBoundary?exactPredicateContext():undefined;
 // Identity at construction, not a post-generation repair: different source
 // edges can round to the same binary64 intersection. Reuse that exact point
 // only when its scalar value agrees; never merge nearby positions.
 const positions=preserveBoundary?new Map(vertices.map((v,i)=>[v.join(','),i])):undefined;
 const sharedVertices=preserveBoundary?vertices.slice():vertices,sharedIds=vertices.map((_,i)=>i);
 for(const face of input.faces){
  const ids=face.vertices;
  let rest:Point[]=ids.map((id,k)=>({id,mask:1<<k}));
  const clip=(poly:Point[],cut:number,ci:number,keepLow:boolean)=>{
   const out:Point[]=[];
   const add=(p:Point)=>{if(out.at(-1)?.id!==p.id)out.push(p);};
   const intersect=(a:Point,b:Point):Point=>{
    if(values[a.id]===cut)return a;if(values[b.id]===cut)return b;
    const mask=a.mask|b.mask;
    const edge=ids.filter((_,i)=>mask&(1<<i)).sort((x,y)=>x-y);
    if(edge.length!==2)throw Error('Unexpected interior clipping edge');
    const [u,v]=edge,key=u+','+v+','+ci;
    let id=cache.get(key);
    if(id===undefined){const t=(cut-values[u])/(values[v]-values[u]);if(!(t>0&&t<1))throw Error('Invalid edge intersection');const p=lerp(vertices[u],vertices[v],t),existing=positions?.get(p.join(','));
     if(existing!==undefined&&values[existing]!==cut)throw Error('Physical scalar intersection has conflicting values; no export generated.');
     id=vertices.length;vertices.push(p);values.push(cut);
     if(positions){
      // Scalar samples retain their source-edge masks even if their rounded
      // positions coincide. Export identity is shared at construction instead.
      if(existing!==undefined)sharedIds.push(sharedIds[existing]);
      else{sharedIds.push(sharedVertices.length);sharedVertices.push(p);positions.set(p.join(','),id);}
     }
     cache.set(key,id);}
    return {id,mask};
   };
   for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    const ia=keepLow?values[a.id]<=cut:values[a.id]>=cut,ib=keepLow?values[b.id]<=cut:values[b.id]>=cut;
    if(ia)add(a);if(ia!==ib)add(intersect(a,b));
   }
   if(out.length>1&&out[0].id===out.at(-1)?.id)out.pop();
   return out;
  };
  const emit=(poly:Point[],color:Stop['color'])=>{
   if(poly.length<3)return;
   if(exact){
    // A fan rooted on a straight boundary run can skip a distinct boundary
    // vertex and leave a T junction on the neighbouring source triangle.
    // Keep every computed position and the existing fan whenever possible;
    // only rotate the boundary, never weld, move or remove a nonzero fragment.
    const same=(a:number,b:number)=>vertices[a].every((x,k)=>x===vertices[b][k]);
    const nonzero=(a:number,b:number,c:number)=>[0,1,2].some(drop=>exact.orient2(...[a,b,c].map(id=>vertices[id].filter((_,k)=>k!==drop)) as [number[],number[],number[]])!==0);
    const usable=(ps:Point[])=>ps.slice(1,-1).every((p,i)=>nonzero(ps[0].id,p.id,ps[i+2].id)||same(ps[0].id,p.id)||same(p.id,ps[i+2].id)||same(ps[0].id,ps[i+2].id));
    if(!usable(poly)){
     let replacement:Point[]|undefined;
     for(let k=1;k<poly.length;k++){const rotated=poly.slice(k).concat(poly.slice(0,k));if(usable(rotated)){replacement=rotated;break;}}
     if(!replacement)throw Error('Physical scalar clipping cannot preserve polygon boundary; no export generated.');
     poly=replacement;
    }
   }
   for(let i=1;i+1<poly.length;i++){
    const a=poly[0].id,b=poly[i].id,c=poly[i+1].id;
    if(a===b||b===c||a===c)continue;
    const p=vertices[a],q=vertices[b],r=vertices[c],u=q.map((x,j)=>x-p[j]),v=r.map((x,j)=>x-p[j]);
    if(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])===0){
     if(exact&&[0,1,2].some(drop=>exact.orient2(...[p,q,r].map(v=>v.filter((_,k)=>k!==drop)) as [number[],number[],number[]])!==0))throw Error('Physical scalar triangle area is unresolved; no export generated.');
     continue;
    }
    if(faces.length>=limit)throw Error('Gradient exceeds triangle budget');
    faces.push({vertices:preserveBoundary?[sharedIds[a],sharedIds[b],sharedIds[c]]:[a,b,c],color:[...color]});
   }
  };
  for(let ci=0;ci<cuts.length&&rest.length>=3;ci++){
   const cut=cuts[ci];
   if(rest.every(p=>values[p.id]===cut)){emit(rest,colors[ci]);rest=[];break;}
   emit(clip(rest,cut,ci,true),colors[ci]);
   rest=clip(rest,cut,ci,false);
  }
  emit(rest,colors.at(-1)!);
 }
 return {vertices:sharedVertices,faces};
}
