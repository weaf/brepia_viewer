import type {ParsedOff} from '../../utils/offParser';

type Vec = [number, number, number];
const cross = (a: Vec, b: Vec, c: Vec): Vec => {
  const u=b.map((x,i)=>x-a[i]), v=c.map((x,i)=>x-a[i]);
  return [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
};
/** Weld exact shared positions only. Validate a closed, oriented XY extrusion;
 * no tolerance-based welding, repair, face removal or source mutation. */
export function flatMesh(input: ParsedOff): {mesh: ParsedOff; lo: Vec; hi: Vec} {
  if (!input.vertices.length || !input.faces.length || input.faces.length>100_000) throw Error('Physical input must contain 1–100,000 triangles.');
  const vertices: Vec[]=[], ids=new Map<string,number>();
  const remap=input.vertices.map(v=>{
    if(v.length!==3 || v.some(x=>!Number.isFinite(x))) throw Error('Invalid physical mesh coordinate.');
    const key=v.join(','); let i=ids.get(key);
    if(i===undefined){i=vertices.length;vertices.push([...v]);ids.set(key,i);}return i;
  });
  const lo:Vec=[Infinity,Infinity,Infinity],hi:Vec=[-Infinity,-Infinity,-Infinity];
  for(const v of vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}
  const height=hi[2]-lo[2], span=Math.max(hi[0]-lo[0],hi[1]-lo[1]);
  if(!(height>0 && span>0 && height<=span/4)) throw Error('Physical Rings require a flat XY extrusion (height ≤ one quarter of XY span).');
  const edges=new Map<string,{count:number;balance:number}>();
  let top=0,bottom=0,volume=0;
  const faces=input.faces.map(f=>{
    if(f.vertices.length!==3 || f.vertices.some(i=>!Number.isInteger(i)||i<0||i>=remap.length)) throw Error('Invalid physical mesh face.');
    const vv=f.vertices.map(i=>remap[i]) as Vec;
    const [a,b,c]=vv.map(i=>vertices[i]),n=cross(a,b,c);
    if(Math.hypot(...n)===0)throw Error('Physical mesh contains a degenerate face.');
    const atTop=[a,b,c].every(v=>v[2]===hi[2]),atBottom=[a,b,c].every(v=>v[2]===lo[2]);
    if(atTop && n[2]>0)top+=n[2]/2;
    else if(atBottom && n[2]<0)bottom-=n[2]/2;
    else if(!atTop&&!atBottom&&[a,b,c].every(v=>v[2]===lo[2]||v[2]===hi[2])&&Math.abs(n[2])<=1e-12*Math.hypot(...n)) { /* vertical wall */ }
    else throw Error('Physical Rings unavailable: mesh must have flat, outward-facing top/bottom and vertical walls in current XY orientation.');
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
    for(let k=0;k<3;k++){
      const x=vv[k],y=vv[(k+1)%3],key=Math.min(x,y)+','+Math.max(x,y),e=edges.get(key)??{count:0,balance:0};
      e.count++;e.balance+=x<y?1:-1;edges.set(key,e);
    }
    return {vertices:vv,color:f.color};
  });
  if([...edges.values()].some(e=>e.count!==2||e.balance!==0)||!(top>0)||Math.abs(top-bottom)>top*1e-7||Math.abs(volume-top*height)>top*height*1e-7) throw Error('Physical Rings require a verified closed, consistently oriented XY extrusion; no automatic repair is applied.');
  return {mesh:{vertices,faces},lo,hi};
}

/**
 * Whether catalog parts together form the flat XY extrusion the standard
 * and high Rings routes require, using the exact same validation the
 * worker applies at run time. Returns null when the geometry is not
 * known yet (no catalog, or parts without meshes), so callers can stay
 * silent instead of warning on a guess.
 */
export function partsFormFlatXyExtrusion(
  parts: readonly {mesh?: ParsedOff}[],
): boolean | null {
  if (!parts.length || parts.some((part) => !part.mesh?.faces.length)) return null;
  // Cheap exact pre-checks first, mirroring flatMesh's own limits, so a
  // tall or oversized model is answered without welding every vertex on
  // the main thread. Anything passing them still gets the full check.
  let faceCount = 0;
  const lo: Vec = [Infinity, Infinity, Infinity];
  const hi: Vec = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    faceCount += part.mesh!.faces.length;
    for (const vertex of part.mesh!.vertices) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], vertex[k]);
        hi[k] = Math.max(hi[k], vertex[k]);
      }
    }
  }
  const height = hi[2] - lo[2];
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1]);
  if (faceCount > 100_000 || !(height > 0 && span > 0 && height <= span / 4)) {
    return false;
  }
  const vertices: Vec[] = [];
  const faces: ParsedOff['faces'] = [];
  for (const part of parts) {
    const offset = vertices.length;
    vertices.push(...part.mesh!.vertices);
    for (const face of part.mesh!.faces) {
      faces.push({...face, vertices: face.vertices.map((i) => i + offset) as Vec});
    }
  }
  try {
    flatMesh({vertices, faces});
    return true;
  } catch {
    return false;
  }
}
