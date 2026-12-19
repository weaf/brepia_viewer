import {describe,it,expect} from 'vitest';
import fixture from './generatedTopology.fixture.json';
import {correspondingPhysicalOff} from './precisionTransport';
import {assignPhysicalDither,type DitherOptions} from './physicalDither';
import {assignPhysicalLinear3d,closedSurface} from './physicalLinear3d';
import {assertEmbeddedSurface} from './surfaceIntersections';
import {clipScalar} from './gradientScalarPrototype';
import type {ParsedOff} from '../../utils/offParser';
type V=[number,number,number];
const options=():DitherOptions=>({filaments:[{id:'f1',color:'#ff0000'},{id:'f2',color:'#0000ff'}],stops:[{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}],steps:2,kind:'linear',pattern:'dither',ditherPitch:1.68,mode:'smooth',axis:[1,0,0],centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
const cube=()=>correspondingPhysicalOff(fixture.cube.off,fixture.cube.stl);
function geometry(before:ParsedOff,after:ParsedOff){
 const a=closedSurface(before),b=closedSurface(after);assertEmbeddedSurface(b.mesh);
 // Validate the ACTUAL exported indices, independently of closedSurface's
 // exact-position validation remapping.
 expect(new Set(after.vertices.map(v=>v.join(','))).size).toBe(after.vertices.length);
 const edges=new Map<string,number[]>();
 for(const f of after.faces)for(let k=0;k<3;k++){const x=f.vertices[k],y=f.vertices[(k+1)%3],key=Math.min(x,y)+','+Math.max(x,y),e=edges.get(key)??[];e.push(x<y?1:-1);edges.set(key,e);}
 for(const e of edges.values())expect(e).toEqual(expect.arrayContaining([-1,1]));
 expect([...edges.values()].every(e=>e.length===2&&e[0]+e[1]===0)).toBe(true);
 expect(b.lo).toEqual(a.lo);expect(b.hi).toEqual(a.hi);
 expect(Math.abs(b.area-a.area)).toBeLessThan(a.area*1e-8);expect(Math.abs(b.volume-a.volume)).toBeLessThan(a.volume*1e-8);
 // Each generated point remains on one of the original cube planes.
 for(const v of b.mesh.vertices)expect(v.some((x,k)=>x===a.lo[k]||x===a.hi[k])).toBe(true);
}
describe('generated physical boundary topology',()=>{
 it('retains the exact native high-coordinate X/two-step/pitch1.68 case and paint',()=>{
  const m=cube(),before=JSON.stringify(m),r=assignPhysicalDither(m,options());
  // 182, not 186: four cut triangles have two corners within binary64 precision
  // of each other at these high coordinates, so they have no area and are not
  // geometry. Area and volume below are unchanged to machine precision.
  expect(JSON.stringify(m)).toBe(before);expect(r.mesh.faces).toHaveLength(182);geometry(m,r.mesh);
  expect([...new Set(r.faceFilamentIds)].sort()).toEqual(['f1','f2']);
  r.mesh.faces.forEach((f,i)=>expect(f.color).toEqual(r.faceFilamentIds[i]==='f1'?[1,0,0,1]:[0,0,1,1]));
 });
 it.each([false,true])('preserves translated/centered, oblique/reverse and axis boundary geometry (reverse=%s)',reverse=>{
  for(const shift of [[0,0,0],[1048576,1048576,0],[-123457.5,123455.5,-1.00000001]])for(const axis of [[1,0,0],[-1,0,0],[1,1,1],[1,2,-3],[0,0,1]] as V[]){
   const src=cube(),m={...src,vertices:src.vertices.map(v=>v.map((x,k)=>x+shift[k]) as V)};
   const r=assignPhysicalLinear3d(m,{...options(),axis,reverse});geometry(m,r.mesh);
  }
 });
 it('classifies the unchanged manually authored adjacent native pair as inward, without repairing it',()=>{
  const m=correspondingPhysicalOff(fixture.adjacent.off,fixture.adjacent.stl);
  expect(()=>closedSurface(m)).toThrow(/outward/);expect(()=>assignPhysicalDither(m,options())).toThrow(/outward/);
 });
 it('separately retains adjacent collinear face boundaries on an explicitly outward diagnostic',()=>{
  const inward=correspondingPhysicalOff(fixture.adjacent.off,fixture.adjacent.stl),m={...inward,faces:inward.faces.map(f=>({...f,vertices:[f.vertices[0],f.vertices[2],f.vertices[1]] as V}))};
  const r=assignPhysicalLinear3d(m,options());geometry(m,r.mesh);expect(r.faceFilamentIds).toContain('f1');expect(r.faceFilamentIds).toContain('f2');
 });
 it('keeps distinct collinear vertices of the actual first offending clipped polygon',()=>{
  const m:ParsedOff={vertices:[[123458.18,-123457.5,1.36000000998603],[123458.5,-123457.5,2.00000001],[123458.18,-123457.5,1.680000009993015]],faces:[{vertices:[0,1,2],color:null}]};
  const cut=1.6800000099999999,r=clipScalar(m,m.vertices.map(v=>v[2]),[cut],[[1,0,0,1],[0,0,1,1]],100,true);
  // Vertex 2 must still segment the boundary: it must not be bypassed by an
  // unsplit edge from vertex 0 to a new point farther along that same line.
  const edges=new Map<string,number>();
  for(const f of r.faces)for(let k=0;k<3;k++){const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b);edges.set(key,(edges.get(key)??0)+(a<b?1:-1));}
  expect([...edges].filter(([key,n])=>n!==0&&key.split(',').includes('2')).length).toBe(2);
  expect(r.faces.length).toBeGreaterThan(clipScalar(m,m.vertices.map(v=>v[2]),[cut],[[1,0,0,1],[0,0,1,1]],100).faces.length);
 });
 it('retains source/cell coincidence and scalar endpoint cuts without zero-area triangles',()=>{
  const m=cube();for(const ditherPitch of [1,2])for(const axis of [[1,0,0],[0,0,1]] as V[]){const r=assignPhysicalLinear3d(m,{...options(),ditherPitch,axis});geometry(m,r.mesh);}
  const t:ParsedOff={vertices:[[0,0,0],[2,0,0],[0,2,0]],faces:[{vertices:[0,1,2],color:null}]};
  for(const cut of [0,1,2]){const r=clipScalar(t,[0,2,0],[cut],[[1,0,0,1],[0,0,1,1]],100,true);expect(r.faces.length).toBeGreaterThan(0);}
 });
 it('refuses open, genuinely degenerate, inward, disconnected-link and unresolved-area input',()=>{
  const m=cube();for(const bad of [{...m,faces:m.faces.slice(1)},{...m,faces:[...m.faces,{vertices:[0,0,1] as V,color:null}]},{...m,faces:m.faces.map(f=>({...f,vertices:[f.vertices[0],f.vertices[2],f.vertices[1]] as V}))}])expect(()=>assignPhysicalDither(bad,options())).toThrow();
  const conflict:ParsedOff={vertices:[[0,0,0],[2,0,0],[0,2,0],[1,0,0]],faces:[{vertices:[0,1,2],color:null}]};
  expect(()=>clipScalar(conflict,[0,2,0,9],[1],[[1,0,0,1],[0,0,1,1]],100,true)).toThrow(/conflicting/);
  const tiny:ParsedOff={vertices:[[0,0,0],[Number.MIN_VALUE,0,0],[0,Number.MIN_VALUE,0]],faces:[{vertices:[0,1,2],color:null}]};
  expect(()=>clipScalar(tiny,[0,0,0],[],[[1,0,0,1]],100,true)).toThrow(/unresolved/);
  const a=closedSurface(m).mesh,other={vertices:a.vertices.map(v=>v.map((x,k)=>x+(k===0?2:0)) as V),faces:a.faces};
  const joined={vertices:[...a.vertices,...other.vertices],faces:[...a.faces,...other.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+a.vertices.length) as V}))]};
  expect(()=>assignPhysicalLinear3d(joined,options())).toThrow();
  const corner={vertices:a.vertices.map(v=>v.map((x,k)=>x+[2,4,2][k]) as V),faces:a.faces};
  const pinched={vertices:[...a.vertices,...corner.vertices],faces:[...a.faces,...corner.faces.map(f=>({...f,vertices:f.vertices.map(i=>i+a.vertices.length) as V}))]};
  expect(()=>closedSurface(pinched)).toThrow(/disconnected surface vertex link/);
 });
});
