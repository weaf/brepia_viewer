import type {ParsedOff} from '../../utils/offParser';
type Vec=[number,number,number];
const edgeKey=(a:number,b:number)=>Math.min(a,b)+','+Math.max(a,b);
const cross=(a:number[],b:number[]):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
/** Edges used by more than two faces, the defect the split repairs. */
export function pinchedEdges(input:ParsedOff){
 const uses=new Map<string,number>();
 for(const f of input.faces)for(let k=0;k<3;k++){const key=edgeKey(f.vertices[k],f.vertices[(k+1)%3]);uses.set(key,(uses.get(key)??0)+1);}
 let count=0;for(const n of uses.values())if(n>2)count++;
 return count;
}
/** Two sheets can touch along one exact edge; OpenSCAD then writes four faces on
 * that edge and no cutter can decide which pair belongs together. Group the
 * faces into sheets: two faces join across an edge that exactly two faces use,
 * and faces on a shared edge join by angle around that edge. Every sheet then
 * gets its own copy of each shared vertex, so each sheet is a closed shell.
 * Positions never move and no face is added, removed or reordered, so paint
 * order and export stay aligned. */
export function splitTouchingSheets(input:ParsedOff){
 const vertices=input.vertices.map(v=>[...v] as Vec);
 const faces=input.faces.map(f=>({...f,vertices:[...f.vertices] as [number,number,number]}));
 const uses=new Map<string,number[]>(),directions=new Map<string,boolean[]>();
 for(let i=0;i<faces.length;i++){
  const v=faces[i].vertices;
  for(let k=0;k<3;k++){
   const a=v[k],b=v[(k+1)%3],key=edgeKey(a,b),list=uses.get(key),dirs=directions.get(key);
   if(list){list.push(i);dirs!.push(a<b);}else{uses.set(key,[i]);directions.set(key,[a<b]);}
  }
 }
 const parent=faces.map((_,i)=>i);
 const find=(i:number):number=>{let root=i;while(parent[root]!==root)root=parent[root];while(parent[i]!==i){const next=parent[i];parent[i]=root;i=next;}return root;};
 const union=(a:number,b:number)=>{const x=find(a),y=find(b);if(x!==y)parent[y]=x;};
 for(const list of uses.values())if(list.length===2)union(list[0],list[1]);
 // Faces on a shared edge belong together when they run the edge in opposite
 // directions and sit next to each other around it.
 for(const [key,list] of uses){
  if(list.length<=2)continue;
  const [p,q]=key.split(',').map(Number),P=vertices[p],Q=vertices[q],axis=[Q[0]-P[0],Q[1]-P[1],Q[2]-P[2]],length=Math.hypot(...axis);
  if(!(length>0))continue;
  const n=axis.map(x=>x/length),seed=Math.abs(n[0])<0.9?[1,0,0]:[0,1,0],e1=cross(n,seed),l1=Math.hypot(...e1);
  if(!(l1>0))continue;
  const u1=e1.map(x=>x/l1),u2=cross(n,u1),dirs=directions.get(key)!;
  const order=list.map((face,index)=>{
   const third=faces[face].vertices.find(id=>id!==p&&id!==q);
   if(third===undefined)return {face,forward:dirs[index],angle:0};
   const w=vertices[third].map((x,k)=>x-P[k]),depth=n[0]*w[0]+n[1]*w[1]+n[2]*w[2],flat=w.map((x,k)=>x-depth*n[k]);
   return {face,forward:dirs[index],angle:Math.atan2(flat[0]*u2[0]+flat[1]*u2[1]+flat[2]*u2[2],flat[0]*u1[0]+flat[1]*u1[1]+flat[2]*u1[2])};
  }).sort((a,b)=>a.angle-b.angle);
  const taken=new Array(order.length).fill(false);
  for(let i=0;i<order.length;i++){
   if(taken[i])continue;
   for(let step=1;step<order.length;step++){
    const j=(i+step)%order.length;
    if(taken[j]||order[j].forward===order[i].forward)continue;
    taken[i]=taken[j]=true;union(order[i].face,order[j].face);break;
   }
  }
 }
 // One vertex copy per sheet that meets at that vertex.
 const incident=new Map<number,number[]>();
 faces.forEach((f,i)=>{for(const v of f.vertices){const list=incident.get(v);if(list)list.push(i);else incident.set(v,[i]);}});
 const plans:{vertex:number;sheets:number[][]}[]=[];
 for(const [vertex,list] of incident){
  if(list.length<2)continue;
  const sheets=new Map<number,number[]>();
  for(const i of list){const root=find(i);const sheet=sheets.get(root);if(sheet)sheet.push(i);else sheets.set(root,[i]);}
  if(sheets.size>1)plans.push({vertex,sheets:[...sheets.values()]});
 }
 let splitVertices=0;
 for(const {vertex,sheets} of plans){
  let first=true;
  for(const sheet of sheets){
   if(first){first=false;continue;}
   const copy=vertices.length;
   vertices.push([...vertices[vertex]]);
   for(const i of sheet)faces[i].vertices=faces[i].vertices.map(id=>id===vertex?copy:id) as [number,number,number];
  }
  splitVertices++;
 }
 const mesh={vertices,faces} as ParsedOff;
 return {mesh,splitVertices,unresolved:pinchedEdges(mesh)};
}
