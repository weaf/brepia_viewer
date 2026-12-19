import {exactPredicateContext} from './exactPredicates';
import {triangleContactClassifier} from './triangleContact';
import type {ParsedOff} from '../../utils/offParser';

type Tri = [number,number,number];
type Box = {lo:number[];hi:number[]};
type Node = {box:Box;ids?:number[];left?:Node;right?:Node};
const fail=()=>Error('Exact physical polygon region proof failed; no export generated.');
/** All ownership, ring, containment, coverage and spatial-contact operations
 * share this budget, including BVH construction/traversal. Exact predicates
 * share a second finite fallback allowance across BOTH triangulations. */
export function polygonProofContext(workLimit=4000000,exactLimit=1000000){
 let work=0;
 return {exact:exactPredicateContext(exactLimit),spend:(n=1)=>{work+=n;if(work>workLimit)throw Error('Physical polygon proof work budget exceeded; no export generated.');}};
}
type Context=ReturnType<typeof polygonProofContext>;
const overlap=(a:Box,b:Box)=>a.lo.every((x,k)=>x<=b.hi[k]&&b.lo[k]<=a.hi[k]);
/** Bounded spatial candidate filtering; no global all-pairs scan. Boxes contain
 * original binary64 endpoints exactly; sorting affects speed, never geometry. */
function contacts(mesh:ParsedOff,ctx:Context){
 const boxes=mesh.faces.map(f=>({lo:[0,1,2].map(k=>Math.min(...f.vertices.map(i=>mesh.vertices[i][k]))),hi:[0,1,2].map(k=>Math.max(...f.vertices.map(i=>mesh.vertices[i][k])))}));
 const classifier=triangleContactClassifier(mesh,undefined,ctx.exact);
 const build=(ids:number[]):Node=>{
  ctx.spend(ids.length);const box={lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]};
  for(const i of ids)for(let k=0;k<3;k++){box.lo[k]=Math.min(box.lo[k],boxes[i].lo[k]);box.hi[k]=Math.max(box.hi[k],boxes[i].hi[k]);}
  if(ids.length<=8)return {box,ids};
  const spans=box.hi.map((v,k)=>v-box.lo[k]),axis=spans.indexOf(Math.max(...spans));
  ids.sort((i,j)=>{ctx.spend();return boxes[i].lo[axis]-boxes[j].lo[axis]||i-j;});
  const mid=Math.floor(ids.length/2);return {box,left:build(ids.slice(0,mid)),right:build(ids.slice(mid))};
 };
   // Only a real overlap invalidates the parent surface. Shared edges, shared
  // vertices and a coincident face between two touching parts are allowed, as
  // in the shell check. T junctions stay rejected by the region rules below.
  const pair=(i:number,j:number)=>{ctx.spend();if(overlap(boxes[i],boxes[j])&&classifier.penetrates(i,j))throw fail();};
 const cross=(a:Node,b:Node):void=>{
  ctx.spend();if(!overlap(a.box,b.box))return;
  if(a.ids&&b.ids){for(const i of a.ids)for(const j of b.ids)pair(i,j);}
  else if(a.ids){cross(a,b.left!);cross(a,b.right!);}else{cross(a.left!,b);cross(a.right!,b);}
 };
 const self=(n:Node):void=>{ctx.spend();if(n.ids){for(let i=0;i<n.ids.length;i++)for(let j=i+1;j<n.ids.length;j++)pair(n.ids[i],n.ids[j]);}else{self(n.left!);self(n.right!);cross(n.left!,n.right!);}};
 self(build(mesh.faces.map((_,i)=>i)));
}
const bits=new DataView(new ArrayBuffer(8));
function dyadic(x:number){
 bits.setFloat64(0,x);const hi=bits.getUint32(0),lo=bits.getUint32(4),e=(hi>>>20)&2047;
 return {n:(hi>>>31?-1n:1n)*((BigInt(hi&0xfffff)<<32n)|BigInt(lo)|(e?1n<<52n:0n)),e:e?e-1075:-1074};
}
const det=(a:bigint[],b:bigint[],c:bigint[])=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const sign=(n:bigint)=>n>0n?1:n<0n?-1:0;
const edgeKey=(a:number,b:number)=>Math.min(a,b)+','+Math.max(a,b);

/** Single-loop OFF regions only. STL vertices must already have been mapped
 * bijectively to OFF IDs. Keep the OFF proposal; STL is only a geometry witness.
 * Conservative boundary: no inserted vertices, overlay, bridges or repairs. */
export function provePolygonRegions(mesh:ParsedOff,rings:number[][],witness:Tri[],ctx=polygonProofContext(),nativeWitness=false):ParsedOff|undefined{
 const {vertices}=mesh,{orient2,orient3}=ctx.exact;
 const incident=new Map<number,number[]>();
 rings.forEach((ids,p)=>ids.forEach(id=>{ctx.spend();const list=incident.get(id)??[];list.push(p);incident.set(id,list);}));
 const regions=rings.map(ids=>{
  ctx.spend(ids.length);
  const project=(id:number,drop:number)=>vertices[id].filter((_,k)=>k!==drop);
  let drop=-1,third=-1;
  for(let i=2;i<ids.length&&drop<0;i++)for(let k=0;k<3;k++){ctx.spend();if(orient2(project(ids[0],k),project(ids[1],k),project(ids[i],k))!==0){drop=k;third=i;break;}}
  if(drop<0)throw fail();
  // In the experimental path, the native STL is the authoritative piecewise
  // planar boundary. Select the most stable projection for each OFF region.
  // This does not invent an OFF triangulation for a non-coplanar binary64 ring.
  if(nativeWitness){
   const areas=[0,1,2].map(k=>{
    const ps=ids.map(id=>project(id,k)),a=ps[0];
    return Math.abs(ps.slice(1,-1).reduce((s,b,i)=>{const c=ps[i+2];return s+(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);},0));
   });
   drop=areas.indexOf(Math.max(...areas));if(!(areas[drop]>0)||!Number.isFinite(areas[drop]))throw fail();
  }
  const basis=[vertices[ids[0]],vertices[ids[1]],vertices[ids[third]]] as const;
  for(const id of ids){ctx.spend();if(!nativeWitness&&orient3(...basis,vertices[id])!==0)throw fail();}
  const pts=ids.map(id=>project(id,drop));
  const ds=pts.flat().map(dyadic),exponent=Math.min(...ds.map(x=>x.e));
  const ns=ds.map(x=>x.n<<BigInt(x.e-exponent));
  const ints=new Map(ids.map((id,i)=>[id,[ns[2*i],ns[2*i+1]]]));
  const o=(a:number,b:number,c:number)=>orient2(project(a,drop),project(b,drop),project(c,drop));
  const interval=(p:number,a:number,b:number)=>project(p,drop).every((x,k)=>x>=Math.min(project(a,drop)[k],project(b,drop)[k])&&x<=Math.max(project(a,drop)[k],project(b,drop)[k]));
  // Contact beyond a shared indexed endpoint or the identical indexed edge is
  // forbidden. This also rejects backtracking, T junctions and notch crossings.
  const badEdges=(a:number,b:number,c:number,d:number)=>{
   ctx.spend();if(a===c&&b===d||a===d&&b===c)return false;
   const x=o(a,b,c),y=o(a,b,d),z=o(c,d,a),w=o(c,d,b);
   return x*y<0&&z*w<0||x===0&&interval(c,a,b)&&c!==a&&c!==b||y===0&&interval(d,a,b)&&d!==a&&d!==b||z===0&&interval(a,c,d)&&a!==c&&a!==d||w===0&&interval(b,c,d)&&b!==c&&b!==d;
  };
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)if(badEdges(ids[i],ids[(i+1)%ids.length],ids[j],ids[(j+1)%ids.length]))throw fail();
  const zero=[0n,0n];let area=0n;
  for(let i=0;i<ids.length;i++){ctx.spend();area+=det(zero,ints.get(ids[i])!,ints.get(ids[(i+1)%ids.length])!);}
  const direction=sign(area);if(!direction)throw fail();
  // Query the exact rational centroid (sum / 3), without constructing a rounded
  // floating point. Winding works for concave rings and either orientation.
  const centroidInside=(t:Tri)=>{
   const q=[0,1].map(k=>t.reduce((s,id)=>s+ints.get(id)![k],0n));let winding=0;
   for(let i=0;i<ids.length;i++){
    ctx.spend();const a=ints.get(ids[i])!.map(x=>3n*x),b=ints.get(ids[(i+1)%ids.length])!.map(x=>3n*x),s=sign(det(a,b,q));
    if(s===0&&q.every((x,k)=>x>=(a[k]<b[k]?a[k]:b[k])&&x<=(a[k]>b[k]?a[k]:b[k])))return false;
    if(a[1]<=q[1]&&b[1]>q[1]&&s>0)winding++;
    if(a[1]>q[1]&&b[1]<=q[1]&&s<0)winding--;
   }
   return winding!==0;
  };
  const contains=(t:Tri)=>{
   if(t.some(id=>!ints.has(id)))return false;
   if((!nativeWitness&&t.some(id=>orient3(...basis,vertices[id])!==0))||o(...t)!==direction)return false;
   for(let k=0;k<3;k++)for(let i=0;i<ids.length;i++)if(badEdges(t[k],t[(k+1)%3],ids[i],ids[(i+1)%ids.length]))return false;
   // A notch boundary may enter the triangle through a shared vertex. Reject
   // any other ring vertex in its open interior as well as boundary crossings.
   for(const id of ids){ctx.spend();if(!t.includes(id)&&[0,1,2].every(k=>o(t[k],t[(k+1)%3],id)===direction))return false;}
   return centroidInside(t);
  };
  const cover=(ts:Tri[])=>{
   if(ts.length!==ids.length-2)throw fail();
   const edges=new Map<string,number[]>();let sum=0n;
   for(const t of ts){
    ctx.spend();if(!contains(t))throw fail();sum+=det(...t.map(id=>ints.get(id)!) as [bigint[],bigint[],bigint[]]);
    for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],key=edgeKey(a,b),uses=edges.get(key)??[];uses.push(a<b?1:-1);if(uses.length>2)throw fail();edges.set(key,uses);}
   }
   for(let i=0;i<ids.length;i++){
    ctx.spend();const a=ids[i],b=ids[(i+1)%ids.length],key=edgeKey(a,b),uses=edges.get(key);
    if(!uses||uses.length!==1||uses[0]!== (a<b?1:-1))throw fail();edges.delete(key);
   }
   if([...edges.values()].some(xs=>xs.length!==2||xs[0]+xs[1]!==0)||sum!==area)throw fail();
  };
  return {contains,cover};
 });
 const owned:Tri[][]=rings.map(()=>[]);
 for(const t of witness){
  const lists=t.map(id=>incident.get(id)??[]).sort((a,b)=>a.length-b.length);
  let owner=-1;
  for(const p of lists[0]){
   ctx.spend();let candidate=true;
   for(const id of t){const ids=rings[p];ctx.spend(ids.length);if(!ids.includes(id)){candidate=false;break;}}
   if(candidate&&regions[p].contains(t)){if(owner!==-1)throw fail();owner=p;}
  }
  if(owner<0)throw fail();owned[owner].push(t);
 }
 let cursor=0;
 for(let p=0;p<rings.length;p++){
  const n=rings[p].length-2;if(!nativeWitness)regions[p].cover(mesh.faces.slice(cursor,cursor+n).map(f=>f.vertices));regions[p].cover(owned[p]);cursor+=n;
 }
 if(!nativeWitness&&cursor!==mesh.faces.length)throw fail();
 if(nativeWitness){
  const result={vertices,faces:owned.flatMap(ts=>ts.map(vertices=>({vertices,color:null})))};
  contacts(result,ctx);return result;
 }
 // Independently certify both sets, globally: overlapping parent interiors
 // (even identical RGB), unindexed contacts and T junctions cannot hide behind
 // an ownership index or boundary/area cancellation. No shell guard replaced.
 contacts(mesh,ctx);
 contacts({vertices,faces:witness.map(vertices=>({vertices,color:null}))},ctx);
}
