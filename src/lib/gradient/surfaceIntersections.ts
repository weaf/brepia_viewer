import {Box3,Vector3,Triangle,Line3,Plane} from 'three';
import type {ParsedOff} from './offParser';
/** Bounded BVH broad phase and triangle contacts. Shared source vertices/edges
 * are the only permitted contacts; intersecting shells fail closed. */
export function assertEmbeddedSurface(mesh:ParsedOff){
 const triangles=mesh.faces.map(f=>new Triangle(...f.vertices.map(i=>new Vector3(...mesh.vertices[i])) as [Vector3,Vector3,Vector3]));
 const boxes=triangles.map(t=>new Box3().setFromPoints([t.a,t.b,t.c]));
 const bounds=boxes.reduce((b,x)=>b.union(x),new Box3()),size=bounds.getSize(new Vector3());
 const epsilon=128*Number.EPSILON*Math.max(size.length(),...bounds.min.toArray().map(Math.abs),...bounds.max.toArray().map(Math.abs));
 type Node={box:Box3;indices?:number[];left?:Node;right?:Node};
 const build=(indices:number[]):Node=>{
  const box=indices.reduce((b,i)=>b.union(boxes[i]),new Box3());if(indices.length<=8)return {box,indices};
  const span=box.getSize(new Vector3()),axis=span.x>=span.y&&span.x>=span.z?'x':span.y>=span.z?'y':'z';
  indices.sort((a,b)=>(boxes[a].min[axis]+boxes[a].max[axis])-(boxes[b].min[axis]+boxes[b].max[axis])||a-b);
  const mid=Math.floor(indices.length/2);return {box,left:build(indices.slice(0,mid)),right:build(indices.slice(mid))};
 };
 let work=0;
 const pair=(i:number,j:number)=>{
  if(++work>4000000)throw Error('Surface intersection validation work budget exceeded; no export generated.');
  if(!boxes[i].clone().expandByScalar(epsilon).intersectsBox(boxes[j]))return;
  const a=triangles[i],b=triangles[j],shared=mesh.faces[i].vertices.filter(v=>mesh.faces[j].vertices.includes(v)).map(v=>new Vector3(...mesh.vertices[v]));
  const permitted=(p:Vector3)=>shared.length===1?p.distanceTo(shared[0])<=epsilon:shared.length===2?new Line3(shared[0],shared[1]).closestPointToPoint(p,true,new Vector3()).distanceTo(p)<=epsilon:false;
  const contact=(p:Vector3)=>{if(!permitted(p))throw Error('Physical surface self-intersects or has an unshared geometric contact; no repair applied.');};
  const pa=a.getPlane(new Plane()),pb=b.getPlane(new Plane());
  const av=[a.a,a.b,a.c],bv=[b.a,b.b,b.c];
  const da=av.map(p=>pb.distanceToPoint(p)),db=bv.map(p=>pa.distanceToPoint(p));
  if(da.every(d=>d>epsilon)||da.every(d=>d< -epsilon)||db.every(d=>d>epsilon)||db.every(d=>d< -epsilon))return;
  const coplanar=da.every(d=>Math.abs(d)<=epsilon)&&db.every(d=>Math.abs(d)<=epsilon);
  if(coplanar){
   const normal=pa.normal.toArray().map(Math.abs),drop=normal.indexOf(Math.max(...normal)),xy=(p:Vector3)=>p.toArray().filter((_,k)=>k!==drop),orient=(a:number[],b:number[],c:number[])=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
   const inside=(p:Vector3,t:Triangle)=>t.closestPointToPoint(p,new Vector3()).distanceTo(p)<=epsilon;
   for(const p of av)if(inside(p,b))contact(p);for(const p of bv)if(inside(p,a))contact(p);
   for(let k=0;k<3;k++)for(let l=0;l<3;l++){
    const p=av[k],q=av[(k+1)%3],r=bv[l],s=bv[(l+1)%3],p2=xy(p),q2=xy(q),r2=xy(r),s2=xy(s),den=(q2[0]-p2[0])*(s2[1]-r2[1])-(q2[1]-p2[1])*(s2[0]-r2[0]);
    if(den===0)continue;const t=orient(r2,s2,p2)/den,u=-orient(p2,q2,r2)/den;
    if(t>=0&&t<=1&&u>=0&&u<=1)contact(p.clone().lerp(q,t));
   }
   return;
  }
  for(const [vs,plane,t] of [[av,pb,b],[bv,pa,a]] as [Vector3[],Plane,Triangle][]){
   for(let k=0;k<3;k++){
    const p=vs[k],q=vs[(k+1)%3],d=plane.distanceToPoint(p),e=plane.distanceToPoint(q);
    if(Math.abs(d)<=epsilon&&t.closestPointToPoint(p,new Vector3()).distanceTo(p)<=epsilon)contact(p);
    if((d<0&&e>0)||(d>0&&e<0)){const v=p.clone().lerp(q,d/(d-e));if(t.closestPointToPoint(v,new Vector3()).distanceTo(v)<=epsilon)contact(v);}
   }
  }
 };
 const cross=(a:Node,b:Node):void=>{
  if(!a.box.clone().expandByScalar(epsilon).intersectsBox(b.box))return;
  if(a.indices&&b.indices){for(const i of a.indices)for(const j of b.indices)pair(i,j);return;}
  if(a.indices){cross(a,b.left!);cross(a,b.right!);}else {cross(a.left!,b);cross(a.right!,b);}
 };
 const self=(n:Node):void=>{if(n.indices){for(let i=0;i<n.indices.length;i++)for(let j=i+1;j<n.indices.length;j++)pair(n.indices[i],n.indices[j]);}else{self(n.left!);self(n.right!);cross(n.left!,n.right!);}};
 self(build(triangles.map((_,i)=>i)));
 // Validate shell orientation against nesting, including cavities. Positive
 // total volume alone cannot reject an inward disconnected shell or nested
 // overlapping solids. Solid angles avoid ambiguous ray/edge hits.
 const parent=mesh.vertices.map((_,i)=>i),find=(i:number):number=>{let r=i;while(parent[r]!==r)r=parent[r];while(parent[i]!==i){const n=parent[i];parent[i]=r;i=n;}return r;};
 for(const f of mesh.faces)for(let k=1;k<3;k++)parent[find(f.vertices[k])]=find(f.vertices[0]);
 const components=new Map<number,number[]>();mesh.faces.forEach((f,i)=>{const root=find(f.vertices[0]),group=components.get(root)??[];group.push(i);components.set(root,group);});
 for(const group of components.values()){
  const own=new Set(group),point=triangles[group[0]].a;let volume=0,winding=0;
  for(let i=0;i<triangles.length;i++){
   if(++work>4000000)throw Error('Surface shell validation work budget exceeded; no export generated.');
   const t=triangles[i],a=t.a.clone().sub(point),b=t.b.clone().sub(point),c=t.c.clone().sub(point),det=a.dot(b.clone().cross(c));
   if(own.has(i)){volume+=det/6;continue;}
   const denominator=a.length()*b.length()*c.length()+a.dot(b)*c.length()+b.dot(c)*a.length()+c.dot(a)*b.length();
   winding+=2*Math.atan2(det,denominator);
  }
  if(volume===0||!Number.isFinite(volume)||Math.abs(winding/(4*Math.PI)-(volume>0?0:1))>1e-6)throw Error('Physical surface shell orientation/nesting is invalid; no repair applied.');
 }

}
