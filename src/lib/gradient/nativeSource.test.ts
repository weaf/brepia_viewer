import {describe,it,expect} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {correspondingGeneral3dOff,correspondingPhysicalOff,sixDigitCoordinate} from './precisionTransport';
import {closedSurface} from './physicalLinear3d';
import {assertEmbeddedSurface} from './surfaceIntersections';
const stl=(v:number[][],f:number[][])=>['solid OpenSCAD_Model',...f.flatMap(t=>['facet normal 0 0 1','outer loop',...t.map(i=>'vertex '+v[i].join(' ')),'endloop','endfacet']),'endsolid OpenSCAD_Model'].join('\n');
const off=(v:number[][],f:number[][])=>['OFF '+v.length+' '+f.length+' 0',...v.map(p=>p.map(sixDigitCoordinate).join(' ')),...f.map(t=>t.length+' '+t.join(' '))].join('\n');
describe('experimental native triangulated solid correspondence',()=>{
 it('uses the exact native diagonal for a noncoplanar polygon, not an approximated planar mesh',()=>{
  const v=[[0,0,0],[1,0,0],[1,1,1e-10],[0,1,0]],f=[[0,1,2,3]],t=[[0,1,3],[1,2,3]];
  expect(()=>correspondingPhysicalOff(off(v,f),stl(v,t))).toThrow();
  expect(correspondingGeneral3dOff(off(v,f),stl(v,t)).faces.map(f=>f.vertices)).toEqual(t);
 });
 it('rejects reversed, duplicate, missing, ambiguous or different native geometry',()=>{
  const v=[[0,0,0],[1,0,0],[1,1,1e-10],[0,1,0]],f=[[0,1,2,3]],t=[[0,1,3],[1,2,3]];
  for(const bad of [[[0,3,1],[1,2,3]],[[0,1,3],[0,1,3]],[[0,1,3]]])expect(()=>correspondingGeneral3dOff(off(v,f),stl(v,bad))).toThrow();
  expect(()=>correspondingGeneral3dOff(off(v,f),stl(v.map((p,i)=>i===2?[2,1,1e-10]:p),t))).toThrow();
 });
 it.skipIf(!process.env.G58_SOURCE_DIR)('accepts actual native paired sources and independently checks closed embedded meshes',()=>{
  const dir=process.env.G58_SOURCE_DIR!,out=process.env.G58_RESULT!,rows:unknown[]=[];
  for(const name of ['disc','cube','sphere','slope','hollow','rotated','disjoint','flatHole']){
   const o=readFileSync(dir+'/'+name+'.off','utf8'),s=readFileSync(dir+'/'+name+'.stl','utf8');
   try{
    const m=correspondingGeneral3dOff(o,s),checked=closedSurface(m);assertEmbeddedSurface(checked.mesh);
    const nt=(s.trim().split(/\r?\n/).filter(l=>l.trim().startsWith('facet normal')).length);
    expect(m.faces.length).toBe(nt);
    // Compare canonical oriented facet coordinates against original native STL, including every triangle.
    const expected=s.split(/\r?\n/).filter(l=>l.trim().startsWith('vertex ')).map(l=>l.trim().split(/\s+/).slice(1).map(Number).join(','));
    const cyclic=(a:string[])=>[a.join('|'),[a[1],a[2],a[0]].join('|'),[a[2],a[0],a[1]].join('|')].sort()[0];
    const native=[];for(let i=0;i<expected.length;i+=3)native.push(cyclic(expected.slice(i,i+3)));
    const actual=m.faces.map(f=>cyclic(f.vertices.map(i=>m.vertices[i].join(','))));
    expect(actual.sort()).toEqual(native.sort());
    rows.push({name,status:'PASS',faces:m.faces.length,volume:checked.volume});
   }catch(e){rows.push({name,status:'FAIL',error:String(e)});}
   writeFileSync(out,JSON.stringify(rows,null,2));console.log(JSON.stringify(rows.at(-1)));
  }
  expect(rows.every(r=>(r as {status:string}).status==='PASS')).toBe(true);
 },120000);
});

