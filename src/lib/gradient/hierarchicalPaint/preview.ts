import {Group,Mesh,BufferGeometry,BufferAttribute,MeshStandardMaterial} from 'three';
import {decodePaint,visitPaint,type Tri} from './paintTree';
import type {HierarchicalRingsAssignment} from './rings';

/** Preview uses exactly the decoded paint leaves that the archive contains.
 * The leaf triangles are render-only, not a replacement printable mesh. */
export function buildHierarchicalRingsPreview(result:HierarchicalRingsAssignment):Group{
 if(result.facePaintCodes.length!==result.mesh.faces.length||result.leafCounts.length!==result.filaments.length||result.leafCounts.some(n=>!Number.isSafeInteger(n)||n<0)||result.leafCounts.reduce((a,b)=>a+b,0)>1_500_000)throw Error('Invalid hierarchical preview payload.');
 const positions=result.leafCounts.map(n=>new Float32Array(n*9)),offsets=result.leafCounts.map(()=>0);
 for(let i=0;i<result.mesh.faces.length;i++){
  const t=result.mesh.faces[i].vertices.map(j=>result.mesh.vertices[j]) as unknown as Tri;
  visitPaint(decodePaint(result.facePaintCodes[i]),t,(state,tri)=>{
   const k=state-1;
   if(!positions[k]||offsets[k]+9>positions[k].length)throw Error('Hierarchical preview leaf count mismatch.');
   for(const v of tri)for(const x of v)positions[k][offsets[k]++]=x;
  });
 }
 if(offsets.some((n,i)=>n!==positions[i].length))throw Error('Hierarchical preview leaf count mismatch.');
 const group=new Group();
 for(let i=0;i<result.filaments.length;i++){
  if(!positions[i].length)continue;
  const f=result.filaments[i],geometry=new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(positions[i],3));geometry.computeVertexNormals();
  const mesh=new Mesh(geometry,new MeshStandardMaterial({color:f.color,metalness:0.05,roughness:0.7,envMapIntensity:0.15}));
  mesh.name=f.id;mesh.userData.filamentId=f.id;group.add(mesh);
 }
 return group;
}
