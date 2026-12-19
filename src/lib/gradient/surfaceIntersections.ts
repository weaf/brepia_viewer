import {Vector3} from 'three';
import type {ParsedOff} from '../../utils/offParser';
import {triangleContactClassifier} from './triangleContact';
// nextDown/nextUp enclose the exact sum, including subnormal/overflow cases.
const buffer=new DataView(new ArrayBuffer(8));
function next(x:number,up:boolean){
 if(x===0)return up?Number.MIN_VALUE:-Number.MIN_VALUE;
 if(x===(up?Infinity:-Infinity))return x;
 buffer.setFloat64(0,x);buffer.setBigUint64(0,buffer.getBigUint64(0)+((x>0)===up?1n:-1n));return buffer.getFloat64(0);
}
const directions=[[0,1,1],[0,1,-1],[0,2,1],[0,2,-1],[1,2,1],[1,2,-1]];
/** Every surviving leaf pair is classified on its actual binary64 coordinates.
 * Extra linear projection bounds only exclude provably disjoint convex hulls.
 * Leaf and internal bounds share one fixed array (72 MB at 250k faces;
 * 288 MB at the 1M face limit).
 * Existing 4m pair/shell and 1m exact predicate limits remain in force. */
export function assertEmbeddedSurface(mesh:ParsedOff,experimentalBroadPhase=false,faceBudget=250000){
 const classifier=triangleContactClassifier(mesh,undefined,undefined,faceBudget,Math.max(300000,faceBudget*2)),n=mesh.faces.length;
 if(!n)throw Error('Empty physical surface.');
 const bounds=new Float64Array((2*n-1)*18),left=new Uint32Array(2*n-1),right=new Uint32Array(2*n-1);
 for(let i=0;i<n;i++){
  const points=mesh.faces[i].vertices.map(v=>mesh.vertices[v]),offset=i*18;
  for(let k=0;k<3;k++){bounds[offset+2*k]=Math.min(...points.map(p=>p[k]));bounds[offset+2*k+1]=Math.max(...points.map(p=>p[k]));}
  for(let k=0;k<6;k++){
   const [a,b,s]=directions[k],values=points.map(p=>p[a]+s*p[b]);
   bounds[offset+6+2*k]=next(Math.min(...values),false);bounds[offset+7+2*k]=next(Math.max(...values),true);
  }
 }
 let nextNode=n;
 const build=(ids:number[]):number=>{
  if(ids.length===1)return ids[0];
  const node=nextNode++,lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const id of ids)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],bounds[id*18+2*k]);hi[k]=Math.max(hi[k],bounds[id*18+2*k+1]);}
  if(experimentalBroadPhase){
   lo.fill(Infinity);hi.fill(-Infinity);
   for(const id of ids)for(let k=0;k<3;k++){
    const c=bounds[id*18+2*k]/2+bounds[id*18+2*k+1]/2;
    lo[k]=Math.min(lo[k],c);hi[k]=Math.max(hi[k],c);
   }
  }
  const span=hi.map((v,k)=>v-lo[k]),axis=span[0]>=span[1]&&span[0]>=span[2]?0:span[1]>=span[2]?1:2;
  ids.sort((a,b)=>(bounds[a*18+axis*2]+bounds[a*18+axis*2+1])-(bounds[b*18+axis*2]+bounds[b*18+axis*2+1])||a-b);
  const mid=Math.floor(ids.length/2),a=build(ids.slice(0,mid)),b=build(ids.slice(mid));left[node]=a;right[node]=b;
  for(let k=0;k<18;k+=2){bounds[node*18+k]=Math.min(bounds[a*18+k],bounds[b*18+k]);bounds[node*18+k+1]=Math.max(bounds[a*18+k+1],bounds[b*18+k+1]);}
  return node;
 };
 let work=0,broadWork=0;
 const span=(i:number)=>Math.max(bounds[i*18+1]-bounds[i*18],bounds[i*18+3]-bounds[i*18+2],bounds[i*18+5]-bounds[i*18+4]);
 const cross=(a:number,b:number):void=>{
  if(experimentalBroadPhase&&++broadWork>20000000)throw Error('Surface broad phase work budget exceeded; no export generated.');
  if(!experimentalBroadPhase&&a<n&&b<n&&++work>4000000)throw Error('Surface intersection validation work budget exceeded; no export generated.');
  for(let k=0;k<18;k+=2)if(bounds[a*18+k]>bounds[b*18+k+1]||bounds[b*18+k]>bounds[a*18+k+1])return;
  if(a<n&&b<n){
   if(experimentalBroadPhase&&++work>4000000)throw Error('Surface intersection validation work budget exceeded; no export generated.');
   if(classifier.penetrates(a,b))throw Error('Physical surface self-intersects; no repair applied.');return;
  }
  if(a<n||b>=n&&span(b)>span(a)){cross(a,left[b]);cross(a,right[b]);}else{cross(left[a],b);cross(right[a],b);}
 };
 const self=(node:number):void=>{if(node<n)return;self(left[node]);self(right[node]);cross(left[node],right[node]);};
 self(build(mesh.faces.map((_,i)=>i)));
 // The shell calculation retains the previous Vector3 operation order.
 const parent=mesh.vertices.map((_,i)=>i),find=(i:number):number=>{let r=i;while(parent[r]!==r)r=parent[r];while(parent[i]!==i){const v=parent[i];parent[i]=r;i=v;}return r;};
 for(const f of mesh.faces)for(let k=1;k<3;k++)parent[find(f.vertices[k])]=find(f.vertices[0]);
 const components=new Map<number,number[]>();mesh.faces.forEach((f,i)=>{const root=find(f.vertices[0]),group=components.get(root)??[];group.push(i);components.set(root,group);});
 for(const group of components.values()){
  const own=new Set(group),point=new Vector3(...mesh.vertices[mesh.faces[group[0]].vertices[0]]);let volume=0,winding=0;
  for(let i=0;i<n;i++){
   if(++work>4000000)throw Error('Surface shell validation work budget exceeded; no export generated.');
   const [a,b,c]=mesh.faces[i].vertices.map(id=>new Vector3(...mesh.vertices[id]).sub(point)),det=a.dot(b.clone().cross(c));
   if(own.has(i)){volume+=det/6;continue;}
   const denominator=a.length()*b.length()*c.length()+a.dot(b)*c.length()+b.dot(c)*a.length()+c.dot(a)*b.length();
   winding+=2*Math.atan2(det,denominator);
  }
  if(volume===0||!Number.isFinite(volume)||Math.abs(winding/(4*Math.PI)-(volume>0?0:1))>1e-6)throw Error('Physical surface shell orientation/nesting is invalid; no repair applied.');
 }
}
