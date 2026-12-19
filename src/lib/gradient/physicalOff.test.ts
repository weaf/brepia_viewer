import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {parsePhysicalOff} from './physicalOff';
import {assignPhysicalRings} from './physicalRings';
const options={filaments:[{id:'b',color:'#164FCA'},{id:'w',color:'#FFFFFF'},{id:'r',color:'#D73739'}],stops:[{position:0,filamentId:'b'},{position:.5,filamentId:'w'},{position:1,filamentId:'r'}],steps:9,kind:'radial' as const,pattern:'rings' as const,mode:'smooth' as const,centerOffset:[0,0,0] as [number,number,number],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};
describe('physical OFF adapter',()=>{
 it.skipIf(!process.env.PHYSICAL_WASM_OFF)('accepts captured browser polygonal cylinder and preserves every face',()=>{
  const f=readFileSync(process.env.PHYSICAL_WASM_OFF!,'utf8');
  const m=parsePhysicalOff(f);expect(m.vertices).toHaveLength(192);expect(m.faces).toHaveLength(380);
  const r=assignPhysicalRings(m,options);console.log('ACTUAL_WASM_MESH',JSON.stringify({sourceFaces:m.faces.length,resultFaces:r.mesh.faces.length,bands:r.bands,warnings:r.warnings,maxEdge:r.maxEdge}));expect(new Set(r.faceFilamentIds)).toEqual(new Set(['b','w','r']));
  const volume=(mesh:typeof m)=>mesh.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>mesh.vertices[i]);return s+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
  expect(volume(r.mesh)).toBeCloseTo(volume(m),6);
  const edges=new Map<string,number>();for(const f of r.mesh.faces)for(let i=0;i<3;i++){const a=f.vertices[i],b=f.vertices[(i+1)%3],k=Math.min(a,b)+','+Math.max(a,b);edges.set(k,(edges.get(k)??0)+1);}
  expect([...edges.values()].every(x=>x===2)).toBe(true);
 },300000);
 it('triangulates a simple concave face without losing its area',()=>{
  const m=parsePhysicalOff('OFF 5 1 0\n0 0 0\n4 0 0\n4 4 0\n2 2 0\n0 4 0\n5 0 1 2 3 4 0 128 0');
  expect(m.faces).toHaveLength(3);
  const area=m.faces.reduce((s,f)=>{const [a,b,c]=f.vertices.map(i=>m.vertices[i]);return s+((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;},0);
  expect(area).toBeCloseTo(12);expect(m.faces.every(f=>f.color?.[1]===128/255)).toBe(true);
 });
 it('rejects malformed, nonplanar and self-intersecting polygons',()=>{
  for(const f of ['OFF 4 1 0\n0 0 0\n1 0 0\n1 1 1\n0 1 0\n4 0 1 2 3','OFF 4 1 0\n0 0 0\n1 1 0\n0 1 0\n1 0 0\n4 0 1 2 3','OFF 3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 9'])expect(()=>parsePhysicalOff(f)).toThrow();
 });
});
