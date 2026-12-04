import {type Tri,type PaintTree,splitPaintTriangle} from './paintTree';
import {radialRange,type Band,type Budget} from './radial';

/** Split only one edge at a time, retaining the native one-side paint-tree
 * format. Prefer a split that separates radial color intervals, with longest
 * projected edge as deterministic tie break and regular refinement fallback. */
export function adaptiveRadialPainter(center:readonly [number,number],bands:readonly Band[],tolerance:number,budget:Budget):(tri:Tri)=>PaintTree{
 if(center.some(v=>!Number.isFinite(v))||!Number.isFinite(tolerance)||tolerance<=0||!bands.length||bands.at(-1)?.hi!==Infinity||bands.some((b,i)=>!(b.hi>0)||(i>0&&b.hi<=bands[i-1].hi)||!Number.isInteger(b.state)||b.state<1||b.state>16))throw Error('Invalid radial paint options');
 const idx=(r:number)=>{let l=0,h=bands.length-1;while(l<h){const m=(l+h)>>1;if(r<=bands[m].hi)h=m;else l=m+1;}return l;};
 const range=(tri:Tri)=>radialRange(tri,center);
 type Range=[number,number];
 const cost=(r:Range)=>idx(r[0])===idx(r[1])?0:(r[1]-r[0])/tolerance+1;
 function recurse(t:Tri,rr:Range,depth:number):PaintTree{
  if(--budget.remaining<0||depth>24)throw Error('Radial paint complexity budget exceeded; no export');
  const [lo,hi]=rr,a=idx(lo),b=idx(hi);
  if(a===b)return {state:bands[a].state};
  if(hi-lo<=tolerance){
   const r=Math.hypot((t[0][0]+t[1][0]+t[2][0])/3-center[0],(t[0][1]+t[1][1]+t[2][1])/3-center[1]);
   return {state:bands[idx(r)].state};
  }
  const lengths=[0,1,2].map(i=>{const x=t[(i+1)%3],y=t[(i+2)%3];return Math.hypot(x[0]-y[0],x[1]-y[1]);});
  const longest=lengths.reduce((best,n,i)=>n>lengths[best]?i:best,0);
  let side=longest,pieces=splitPaintTriangle(t,1,side),ranges=pieces.map(range);
  // Very short edges do not materially reduce the domain. Keep a periodic
  // longest-edge split to avoid indefinitely stretching the triangle shape.
  if(depth%3!==2){
   let best=ranges.reduce((s,r)=>s+cost(r),0);
   for(let i=0;i<3;i++){
    if(i===longest||lengths[i]<lengths[longest]*0.4)continue;
    const candidate=splitPaintTriangle(t,1,i),rs=candidate.map(range),score=rs.reduce((s,r)=>s+cost(r),0);
    if(score<best-1e-10){best=score;side=i;pieces=candidate;ranges=rs;}
   }
  }
  const children=pieces.map((p,i)=>recurse(p,ranges[i],depth+1));
  if('state' in children[0]&&'state' in children[1]&&children[0].state===children[1].state)return children[0];
  return {side,children};
 }
 return tri=>recurse(tri,range(tri),0);
}
