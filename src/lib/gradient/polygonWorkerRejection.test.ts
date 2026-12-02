import {beforeAll,afterAll,it,expect,vi} from 'vitest';
import type {PhysicalAssignment} from './physicalRings';
import {sixDigitCoordinate} from './precisionTransport';
type V=[number,number,number];type T=[number,number,number];
let handle:(e:{data:unknown})=>Promise<void>,reply:{result?:PhysicalAssignment;blob?:Blob;error?:string};
beforeAll(async()=>{const worker={onmessage:null,postMessage:(r:typeof reply)=>{reply=r;}};vi.stubGlobal('self',worker);await import('./physicalRingsWorker');handle=worker.onmessage!;});
afterAll(()=>vi.unstubAllGlobals());
const vertices:V[]=[[0,0,0],[4,0,0],[4,4,0],[0,4,0],[0,0,2],[4,0,2],[4,4,2],[0,4,2]];
const rings=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];
const triangles:T[]=rings.flatMap(r=>[[r[1],r[2],r[3]],[r[1],r[3],r[0]]] as T[]);
const off=(v=vertices,rs=rings)=>['OFF '+v.length+' '+rs.length+' 0',...v.map(p=>p.map(sixDigitCoordinate).join(' ')),...rs.map(r=>r.length+' '+r.join(' ')+' 20 40 60 128')].join('\n');
const stl=(v=vertices,ts=triangles)=>['solid OpenSCAD_Model',...ts.flatMap(t=>['facet normal 0 0 1','outer loop',...t.map(i=>'vertex '+v[i].join(' ')),'endloop','endfacet']),'endsolid OpenSCAD_Model'].join('\n');
const options={filaments:[{id:'a',color:'#ff0000'},{id:'b',color:'#0000ff'}],stops:[{position:0,filamentId:'a'},{position:1,filamentId:'b'}],steps:2,kind:'linear',pattern:'dither',ditherPitch:4.2,mode:'smooth',axis:[0,0,1],centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};
async function request(source:string,companion:string|null){await handle({data:{source:new Blob([source]),physicalStl:companion===null?null:new Blob([companion]),options,title:'polygon-rejection'}});}
it('actual worker emits no result/archive on malformed or malicious polygon pairs after a valid export',async()=>{
 await request(off(),stl());expect(reply.blob).toBeInstanceOf(Blob);
 const shifted=vertices.map(p=>[...p] as V);shifted[6][2]+=Number.EPSILON*2;
 const cases:[string,string,string|null][]=[
  ['missing triangle',off(),stl(vertices,triangles.slice(1))],
  ['duplicate and omit',off(),stl(vertices,[triangles[1],...triangles.slice(1)])],
  ['reversed triangle',off(),stl(vertices,[[0,2,3],...triangles.slice(1)])],
  ['opposite duplicate sheets',off(),stl(vertices,[...triangles,...triangles.map(t=>[t[0],t[2],t[1]] as T)])],
  ['different color overlap',off(vertices,[...rings,rings[0]]).replace(/20 40 60 128$/, '255 0 0'),stl(vertices,[...triangles,triangles[0],triangles[1]])],
  ['same color overlap',off(vertices,[...rings,rings[0]]),stl(vertices,[...triangles,triangles[0],triangles[1]])],
  ['precise nonplanarity',off(shifted),stl(shifted)],
  ['self-crossing ring',off(vertices,[[0,2,3,1],...rings.slice(1)]),stl()],
  ['repeated ID',off(vertices,[[0,3,2,1,0],...rings.slice(1)]),stl()],
  ['unindexed equal position',off([...vertices,[0,0,0]],[[8,3,2,1],...rings.slice(1)]),stl()],
  ['unused OFF vertex',off([...vertices,[10,10,10]]),stl()],
  ['missing companion',off(),null],
  ['unknown vertex',off(),stl().replace('vertex 4 4 2','vertex 5 4 2')],
  ['conflicting precise occurrence',off(),stl().replace('vertex 4 4 2','vertex 4.0000001 4 2')],
  ['malformed OFF count',off().replace('8 6 0','8 7 0'),stl()],
  ['unsupported multi-loop record',off().replace('4 0 3 2 1','4 0 3 2 1 4 4 5 6 7'),stl()],
  ['nonfinite STL',off(),stl().replace('vertex 4 4 2','vertex NaN 4 2')],
  ['underflow STL',off(),stl().replace('vertex 4 4 2','vertex 1e-999 4 2')],
 ];
 for(const [name,source,companion] of cases){await request(source,companion);expect(reply.error,name).toBeTypeOf('string');expect(reply.result,name).toBeUndefined();expect(reply.blob,name).toBeUndefined();}
});
