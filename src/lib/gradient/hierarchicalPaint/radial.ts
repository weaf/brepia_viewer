import {type Tri,type PaintTree,splitPaintTriangle} from './paintTree.js';
export type Band={hi:number;state:number};
export type Budget={remaining:number};
export function radialRange(t:Tri,center:readonly [number,number]):[number,number]{
 const p=t.map(v=>[v[0]-center[0],v[1]-center[1]]);
 const sq=(a:number[])=>a[0]*a[0]+a[1]*a[1];
 const cross=(a:number[],b:number[])=>a[0]*b[1]-a[1]*b[0];
 const max=Math.max(...p.map(sq));let min=Infinity;
 const signed=p.map((a,i)=>cross(a,p[(i+1)%3]));
 const area=signed.reduce((a,b)=>a+b,0);
 if(area!==0&&(signed.every(x=>x>=0)||signed.every(x=>x<=0)))min=0;
 else for(let i=0;i<3;i++){
  const a=p[i],b=p[(i+1)%3],dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy;
  const u=l===0?0:Math.min(1,Math.max(0,-(a[0]*dx+a[1]*dy)/l));
  min=Math.min(min,(a[0]+u*dx)**2+(a[1]+u*dy)**2);
 }
 return [Math.sqrt(min),Math.sqrt(max)];
}
export function paintRadial(tri:Tri,center:readonly [number,number],bands:readonly Band[],tolerance:number,budget:Budget):PaintTree{
 if(!Number.isFinite(tolerance)||tolerance<=0||bands.length===0||bands.at(-1)?.hi!==Infinity||bands.some((b,i)=>!(b.hi>0)||(i>0&&b.hi<=bands[i-1].hi)||!Number.isInteger(b.state)||b.state<1||b.state>16))throw Error('Invalid radial paint options');
 const idx=(r:number)=>{let l=0,h=bands.length-1;while(l<h){const m=(l+h)>>1;if(r<=bands[m].hi)h=m;else l=m+1;}return l;};
 function recurse(t:Tri,depth:number):PaintTree{
  if(--budget.remaining<0||depth>24)throw Error('Radial paint complexity budget exceeded; no export');
  const [lo,hi]=radialRange(t,center),a=idx(lo),b=idx(hi);
  if(a===b)return {state:bands[a].state};
  if(hi-lo<=tolerance){const r=Math.hypot((t[0][0]+t[1][0]+t[2][0])/3-center[0],(t[0][1]+t[1][1]+t[2][1])/3-center[1]);return {state:bands[idx(r)].state};}
  const children=splitPaintTriangle(t,3,0).map(c=>recurse(c,depth+1));
  if(children.every(c=>'state' in c&&c.state===(children[0] as {state:number}).state))return children[0];
  return {side:0,children};
 }
 return recurse(tri,0);
}
