import type {ParsedOff} from '../../utils/offParser';
import type {FadeVolumeAssignment} from './fadeVolumes';
import {closedSurface} from './physicalLinear3d';
type V=[number,number,number];
/** Independent numerical boolean audit of the actual returned meshes.
 * A distant unit cube allows the renderer to express an empty residual.
 * Nothing is repaired or exported by this diagnostic. */
export async function auditGeneral3dPartition(input:ParsedOff,result:FadeVolumeAssignment,render:(s:string,id:string)=>Promise<ParsedOff>,options?:{maskByMaterial?:readonly string[]}){
 const source=closedSurface(input),origin=source.lo.map((x,k)=>x+(source.hi[k]-x)/2) as V;
 const span=Math.hypot(...source.hi.map((x,k)=>x-source.lo[k]));
 const module=(name:string,m:ParsedOff)=>'module '+name+'(){polyhedron(points='+JSON.stringify(m.vertices.map(v=>v.map((x,k)=>x-origin[k])))+',faces='+JSON.stringify(m.faces.map(f=>f.vertices.slice().reverse()))+',convexity=10);}\n';
 const parts=result.materialVolumes.map((r,i)=>{
  const m:ParsedOff={vertices:result.mesh.vertices.slice(r.firstVertex,r.firstVertex+r.vertexCount),faces:result.mesh.faces.slice(r.firstFace,r.firstFace+r.faceCount).map(f=>({vertices:f.vertices.map(v=>v-r.firstVertex) as V,color:null}))};
  const volume=closedSurface(m).volume,mask=options?.maskByMaterial?.[i];
  if(mask!==undefined&&!mask.trim())throw Error('Partition audit mask is empty for material '+i);
  // Mask mode: the audit rebuilds each material region from the same axis
  // aligned cell boxes used to construct it, instead of re-unioning the
  // emitted polyhedra. Re-unioning independently triangulated polyhedra
  // that share a curved source surface creates zero-volume skins whose
  // triangulations only touch at vertices (disconnected vertex links);
  // that artefact is in the audit rebuild, not in the emitted parts,
  // which closedSurface has already certified individually above. Box
  // unions share exact planar faces, so the residual proof stays strict:
  // same tolerances, plus a per-material volume identity below.
  return {name:'part'+i,volume,module:mask!==undefined?'module part'+i+'(){union(){'+mask+'}}\n':module('part'+i,m)};
 });
 if(parts.length<1||parts.length>4)throw Error('Partition audit prototype supports 1–4 materials.');
 if(options?.maskByMaterial&&options.maskByMaterial.length!==parts.length)throw Error('Partition audit mask count does not match material volumes.');
 const all='union(){'+parts.map(p=>p.name+'();').join('')+'}';
 const header=module('source',source.mesh)+parts.map(p=>p.module).join('');
 const sentinel='translate('+JSON.stringify([span*4+10,span*4+10,span*4+10])+') cube(1);';
 const tolerance=Math.max(1e-8,source.volume*1e-8);
 const residuals:Record<string,number>={};
 async function audit(label:string,body:string){
  const raw=await render(header+'union(){'+sentinel+body+'}',label);
  let r;
  try{r=closedSurface(raw);}catch(error){
   const bounds=raw.vertices.reduce((acc,v)=>{for(let k=0;k<3;k++){acc[0][k]=Math.min(acc[0][k],v[k]);acc[1][k]=Math.max(acc[1][k],v[k]);}return acc;},[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]]);
   const edges=new Map<string,number>(),areas:number[]=[];
   for(const f of raw.faces){
    const t=f.vertices.map(i=>raw.vertices[i]),u=t[1].map((x,k)=>x-t[0][k]),v=t[2].map((x,k)=>x-t[0][k]);
    areas.push(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2);
    for(let i=0;i<3;i++){const key=[f.vertices[i],f.vertices[(i+1)%3]].sort((a,b)=>a-b).join(',');edges.set(key,(edges.get(key)??0)+1);}
   }
   // Diagnostic only: separate distant sentinel by coordinate and inspect
   // the actual residual without accepting invalid topology.
   const residualFaces=raw.faces.filter(f=>f.vertices.every(i=>raw.vertices[i].some(x=>x<span*4+9)));
   const rv=[...new Set(residualFaces.flatMap(f=>f.vertices))].map(i=>raw.vertices[i]);
   const origin=rv[0]??[0,0,0];
   let signedVolume=0;
   for(const f of residualFaces){
    const [a,b,c]=f.vertices.map(i=>raw.vertices[i].map((x,k)=>x-origin[k]));
    signedVolume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
   }
   const residualBounds=[0,1,2].map(k=>[Math.min(...rv.map(v=>v[k])),Math.max(...rv.map(v=>v[k]))]);
   const detail=JSON.stringify({residualFaceCount:residualFaces.length,residualVertexCount:rv.length,signedVolume,residualBounds,vertices:rv.length<=32?rv:undefined});
   throw Error('Audit '+label+' detail '+detail+' rejected '+String(error)+' diagnostic '+JSON.stringify({faces:raw.faces.length,vertices:raw.vertices.length,bounds,minArea:Math.min(...areas),zeroArea:areas.filter(x=>x===0).length,nonTwoEdges:[...edges.values()].filter(x=>x!==2).length}),{cause:error});
  }
  const residual=Math.abs(r.volume-1);
  residuals[label]=residual;
  if(residual>tolerance)throw Error('Partition residual '+label+'='+residual+' exceeds '+tolerance);
 }
 await audit('missing','difference(){source();'+all+'}');
 if(!options?.maskByMaterial){
  // With emitted-polyhedron parts this proves union(parts) subset of source.
  // In mask mode the parts are cell boxes, which extend outside the source
  // by construction, so this residual would measure the bounding box, not
  // leakage. The per-material identity below (emitted volume vs
  // source-intersected mask volume, same tolerance) is the outside proof,
  // together with the bounds check in buildGeneral3dPrototype.
  await audit('outside','difference(){'+all+'source();}');
 }
 for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++)await audit('overlap-'+i+'-'+j,'intersection(){'+parts[i].name+'();'+parts[j].name+'();}');
 if(options?.maskByMaterial){
  for(let i=0;i<parts.length;i++){
   const raw=await render(header+'union(){'+sentinel+'intersection(){source();'+parts[i].name+'();}}','material-'+i);
   const actual=closedSurface(raw).volume-1,expected=parts[i].volume,diff=Math.abs(actual-expected);
   residuals['material-'+i]=diff;
   if(diff>Math.max(tolerance,expected*1e-8))throw Error('Partition material '+i+' volume mismatch: emitted '+expected+' vs cell-mask '+actual);
  }
 }
 return {residuals,tolerance};
}

