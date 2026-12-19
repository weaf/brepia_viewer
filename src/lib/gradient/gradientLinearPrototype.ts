import type {ParsedOff,OffFace} from '../../utils/offParser';
type Vec=[number,number,number];
type Stop={position:number;color:NonNullable<OffFace['color']>};
type Point={id:number;mask:number};
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const lerp=(a:Vec,b:Vec,t:number):Vec=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
/** Prototype: exact parallel-plane clipping; no source mutation or coordinate rounding. */
export function linearGradientMesh(input:ParsedOff,direction:Vec,stops:Stop[],limit=1_000_000):ParsedOff{
 if(stops.length<2||stops.length>30||stops.some((s,i)=>!Number.isFinite(s.position)||s.position<0||s.position>1||(i>0&&s.position<=stops[i-1].position)||s.color.some(x=>!Number.isFinite(x)||x<0||x>1)))throw Error('Invalid stops');
 const length=Math.hypot(...direction);
 if(!Number.isFinite(length)||length===0)throw Error('Invalid direction');
 const dir=direction.map(x=>x/length) as Vec;
 const vertices=input.vertices.map(v=>[...v] as Vec), faces:OffFace[]=[];
 const values=vertices.map(v=>dot(v,dir));
 let low=Infinity,high=-Infinity;for(const face of input.faces)for(const i of face.vertices){low=Math.min(low,values[i]);high=Math.max(high,values[i]);}
 if(!(high>low))throw Error('Degenerate gradient extent');
 const cuts=stops.slice(1).map((s,i)=>low+(high-low)*(s.position+stops[i].position)/2);
 // Classify round-off-coincident original vertices consistently across all faces.
 // Keep the original coordinates; only canonicalize the scalar used for clipping.
 const extent=high-low;
 const scale=Math.max(Math.abs(low),Math.abs(high),extent);
 const eps=64*Number.EPSILON*scale;
 for(let i=0;i<values.length;i++){
  let nearest=Infinity,chosen=values[i];
  for(const cut of cuts){const d=Math.abs(values[i]-cut);if(d<nearest){nearest=d;chosen=cut;}}
  if(nearest<=eps)values[i]=chosen;
 }
 const cache=new Map<string,number>();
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
    if(id===undefined){const t=(cut-values[u])/(values[v]-values[u]);if(!(t>0&&t<1))throw Error('Invalid edge intersection');id=vertices.length;vertices.push(lerp(vertices[u],vertices[v],t));values.push(cut);cache.set(key,id);}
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
   for(let i=1;i+1<poly.length;i++){
    const a=poly[0].id,b=poly[i].id,c=poly[i+1].id;
    if(a===b||b===c||a===c)continue;
    const p=vertices[a],q=vertices[b],r=vertices[c],u=q.map((x,j)=>x-p[j]),v=r.map((x,j)=>x-p[j]);
    if(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])===0)continue;
    if(faces.length>=limit)throw Error('Gradient exceeds triangle budget');
    faces.push({vertices:[a,b,c],color:[...color]});
   }
  };
  for(let ci=0;ci<cuts.length&&rest.length>=3;ci++){
   const cut=cuts[ci];
   if(rest.every(p=>values[p.id]===cut)){emit(rest,stops[ci].color);rest=[];break;}
   emit(clip(rest,cut,ci,true),stops[ci].color);
   rest=clip(rest,cut,ci,false);
  }
  emit(rest,stops.at(-1)!.color);
 }
 return {vertices,faces};
}
