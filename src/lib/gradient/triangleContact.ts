import type {ParsedOff} from '../../utils/offParser';
import {exactPredicateContext, type Point3} from './exactPredicates';

/** No construction of rounded intersection coordinates. A plane crossing uses
 * exact orientation signs around the segment; coplanar contact uses projected
 * signs and closed intervals. Two rules share this code:
 * badContact also rejects geometric contact outside the common indexed simplex
 * (touching edges/vertices, duplicates), penetrates rejects only real overlap:
 * a transversal crossing, or a coplanar area overlap. */
export function triangleContactClassifier(mesh: ParsedOff, fallbackLimit=1000000, predicates=exactPredicateContext(fallbackLimit), maxFaces=250000, maxVertices=300000) {
  if(mesh.vertices.length>maxVertices||mesh.faces.length>maxFaces||mesh.vertices.some(v=>v.length!==3||v.some(x=>!Number.isFinite(x))))throw Error('Invalid or excessive physical contact geometry.');
  const {orient2,orient3}=predicates;
  const points=(ids:number[])=>ids.map(i=>mesh.vertices[i]);
  const project=(p:Point3,drop:number)=>p.filter((_,k)=>k!==drop);
  function projection(ids:number[]) {
    const [a,b,c]=points(ids);
    for(let k=0;k<3;k++)if(orient2(project(a,k),project(b,k),project(c,k))!==0)return k;
    throw Error('Degenerate physical surface triangle; no repair applied.');
  }
  // Validate once, including faces not visited by the BVH narrow phase.
  const drops=mesh.faces.map(f=>projection(f.vertices));
  const sameSide=(s:number[])=>s.every(x=>x>=0)||s.every(x=>x<=0);
  const strictSide=(s:number[])=>s.every(x=>x>0)||s.every(x=>x<0);
  const inInterval=(p:number[],a:number[],b:number[])=>p.every((v,k)=>v>=Math.min(a[k],b[k])&&v<=Math.max(a[k],b[k]));
  // A duplicate face is a zero-area contact: only the strict rule rejects it.
  function contact(i:number,j:number,strict:boolean):boolean {
    const ai=mesh.faces[i].vertices,bi=mesh.faces[j].vertices;
    const shared=ai.filter(v=>bi.includes(v));
    if(shared.length===3)return strict;
    const a=points(ai),b=points(bi);
    // Coincident triangles (same three positions, either winding) cover no new
    // area: only the strict rule reports them.
    if(!strict&&a.every(p=>b.some(q=>p[0]===q[0]&&p[1]===q[1]&&p[2]===q[2])))return false;
    const da=a.map(p=>orient3(b[0],b[1],b[2],p));
    const db=b.map(p=>orient3(a[0],a[1],a[2],p));
    if(da.every(x=>x>0)||da.every(x=>x<0)||db.every(x=>x>0)||db.every(x=>x<0))return false;
    function segment(p:Point3,q:Point3,pi:number,qi:number,t:Point3[],ids:number[],drop:number,d:number,e:number) {
      if(d!==0&&d===e)return false;
      if(d!==0&&e!==0){
        // Opposite plane signs: a contact cannot be an endpoint of this edge
        // and therefore cannot belong to either triangle's shared simplex.
        // Strict rule: a boundary hit is still a contact. Loose rule: only a
        // crossing point strictly inside the other triangle is a penetration.
        return (strict?sameSide:strictSide)([orient3(p,q,t[0],t[1]),orient3(p,q,t[1],t[2]),orient3(p,q,t[2],t[0])]);
      }
      const ps=project(p,drop),qs=project(q,drop),ts=t.map(v=>project(v,drop));
      const inside=(v:number[])=>sameSide(ts.map((x,k)=>orient2(x,ts[(k+1)%3],v)));
      const insideStrict=(v:number[])=>strictSide(ts.map((x,k)=>orient2(x,ts[(k+1)%3],v)));
      if(strict&&d===0&&inside(ps)&&!shared.includes(pi))return true;
      if(strict&&e===0&&inside(qs)&&!shared.includes(qi))return true;
      if(d!==0||e!==0)return false;
      // Entire segment lies in the triangle plane. Proper crossings always
      // exceed the common simplex. For collinear overlaps, interval endpoints
      // suffice; they also catch T junctions and unindexed coincident vertices.
      for(let k=0;k<3;k++){
        const r=ts[k],s=ts[(k+1)%3];
        const x=orient2(ps,qs,r),y=orient2(ps,qs,s),z=orient2(r,s,ps),w=orient2(r,s,qs);
        if(x*y<0&&z*w<0)return true;
        if(strict&&x===0&&inInterval(r,ps,qs)&&!shared.includes(ids[k]))return true;
        if(strict&&y===0&&inInterval(s,ps,qs)&&!shared.includes(ids[(k+1)%3]))return true;
        if(strict&&z===0&&inInterval(ps,r,s)&&!shared.includes(pi))return true;
        if(strict&&w===0&&inInterval(qs,r,s)&&!shared.includes(qi))return true;
      }
      if(strict)return false;
      // Coplanar area overlap without a proper edge crossing: one endpoint
      // lies strictly inside the other triangle.
      return insideStrict(ps)||insideStrict(qs);
    }
    for(let k=0;k<3;k++){
      const l=(k+1)%3;
      if(segment(a[k],a[l],ai[k],ai[l],b,bi,drops[j],da[k],da[l]))return true;
      if(segment(b[k],b[l],bi[k],bi[l],a,ai,drops[i],db[k],db[l]))return true;
    }
    return false;
  }
  const badContact=(i:number,j:number)=>contact(i,j,true);
  const penetrates=(i:number,j:number)=>contact(i,j,false);
  return {badContact,penetrates,predicates};
}
