import {describe,it,expect,vi,beforeAll,afterAll} from 'vitest';
import {unzipSync} from 'fflate';
import {validateGradientArchive} from './gradientDownload';
import {adaptOrca3mfToSnapmakerU1} from '../../utils/snapmakerU1ThreeMf';
import type {ParsedOff} from '../../utils/offParser';

/**
 * Model x pattern x export matrix through the production worker.
 *
 * The only substituted piece is the OpenSCAD WASM runtime loader: in Node
 * there is no URL to fetch the .wasm from, so the same vendored build is fed
 * the binary from disk. Worker routing, planning, CSG scripts and the 3MF
 * exporters are the production code paths, with request shapes copied from
 * GradientPanel (default Dither, progressive Rings + Fade, Lines + Fade,
 * plus the established standard/high Rings, plain Lines and planar Dither).
 */
vi.mock('../../vendor/openscad-wasm/runtime',()=>({
 default:async(options:Record<string,unknown>)=>{
  const {readFileSync}=await import('node:fs');
  const generated=(await import('../../vendor/openscad-wasm/openscad.js')).default as unknown as (o:Record<string,unknown>)=>Promise<unknown>;
  const wasmBinary=readFileSync(new URL('../../vendor/openscad-wasm/openscad.wasm',import.meta.url));
  return generated({...options,wasmBinary});
 },
}));

type V=[number,number,number];
const soup=(tris:V[][]):ParsedOff=>{
 const vertices:V[]=[],ids=new Map<string,number>();
 const id=(v:V)=>{const k=v.join(',');let i=ids.get(k);if(i===undefined){i=vertices.length;vertices.push(v);ids.set(k,i);}return i;};
 return {vertices,faces:tris.map(t=>({vertices:t.map(id) as V,color:null}))};
};
const box=(x0:number,x1:number,y0:number,y1:number,z0:number,z1:number):ParsedOff=>{
 const c:V[]=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
 const f=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[2,3,7],[2,7,6],[0,4,7],[0,7,3],[1,2,6],[1,6,5]];
 return soup(f.map(t=>t.map(i=>c[i])));
};
const sphere=(r:number,w:number,h:number,cx=0,cy=0,cz=r):ParsedOff=>{
 const tris:V[][]=[];
 const pt=(i:number,j:number):V=>{
  if(j===0)return [cx,cy,cz+r];
  if(j===h)return [cx,cy,cz-r];
  const phi=Math.PI*j/h,theta=2*Math.PI*(i%w)/w;
  return [cx+r*Math.sin(phi)*Math.cos(theta),cy+r*Math.sin(phi)*Math.sin(theta),cz+r*Math.cos(phi)];
 };
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const a=pt(i,j),b=pt(i+1,j),c=pt(i+1,j+1),d=pt(i,j+1);
  if(j>0)tris.push([a,c,b]);
  if(j<h-1)tris.push([a,d,c]);
 }
 return soup(tris);
};
const combine=(...meshes:ParsedOff[]):ParsedOff=>{
 const out:ParsedOff={vertices:[],faces:[]};
 for(const m of meshes){
  const base=out.vertices.length;
  out.vertices.push(...m.vertices);
  out.faces.push(...m.faces.map(f=>({vertices:f.vertices.map(i=>i+base) as V,color:f.color})));
 }
 return out;
};
// Same-render OpenSCAD pair: OFF keeps six significant digits, STL keeps
// full precision and the OpenSCAD_Model solid name.
const six=(x:number)=>x===0?'0':String(Number(x.toPrecision(6)));
const offText=(m:ParsedOff)=>'OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'
 +m.vertices.map(v=>v.map(six).join(' ')).join('\n')+'\n'
 +m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n')+'\n';
const stlText=(m:ParsedOff)=>{
 const parts=['solid OpenSCAD_Model'];
 for(const f of m.faces){
  parts.push(' facet normal 0 0 0','  outer loop');
  for(const i of f.vertices)parts.push('   vertex '+m.vertices[i].join(' '));
  parts.push('  endloop',' endfacet');
 }
 parts.push('endsolid OpenSCAD_Model');
 return parts.join('\n');
};

const MODELS:Record<string,ParsedOff>={
 flatPlate:box(-12,12,-12,12,0,2),
 tallBox:box(-8,8,-8,8,0,30),
 sphere:sphere(8,32,16),
 multiPart:combine(box(-16,-4,-6,6,0,8),box(4,16,-6,6,0,14),sphere(5,24,12,0,14,5)),
};
const filaments=[{id:'f1',color:'#ff3050'},{id:'f2',color:'#3060ff'}];
const stops=[{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}];
const profile={nozzle:0.4,lineWidth:0.42,layerHeight:0.2};
const base={filaments,stops,centerOffset:[0,0,0] as V,reverse:false,profile,rotation:0};
// Dither pitch is quadrupled versus the panel default only to bound the cell
// count (one CSG render per occupied cell) in CI; routing is unchanged.
const PATHS:Record<string,Record<string,unknown>>={
 'dither-default':{general3d:true,ditherCellProbe:true,ditherUnionProbe:true,ditherTopologyProbe:true,options:{...base,kind:'linear',pattern:'dither',mode:'smooth',axis:[1,0,0],steps:8,ditherPitch:6.72}},
 'rings-progressive-fade':{general3d:true,options:{...base,kind:'radial',pattern:'rings',mode:'smooth',axis:[0,0,1],steps:2,preciseRings:true,ringSpacing:'progressive',ringRange:{start:0,end:1},fadeSettings:{thickness:1,fade:100}}},
 'lines-fade':{general3d:true,options:{...base,kind:'linear',pattern:'lines',mode:'smooth',axis:[1,0,0],steps:2,ringRange:{start:0,end:1},fadeSettings:{thickness:1,fade:100}}},
 'rings-standard':{options:{...base,kind:'radial',pattern:'rings',mode:'smooth',axis:[0,0,1],steps:8}},
 'lines-plain':{options:{...base,kind:'linear',pattern:'lines',mode:'smooth',axis:[1,0,0],steps:8}},
 'dither-planar':{options:{...base,kind:'linear',pattern:'dither',mode:'smooth',axis:[0,1,0],steps:8,ditherPitch:1.68}},
};
// Standard Rings is a flat-extrusion route by design; every other cell must
// produce a valid archive (fallbacks included) instead of an error.
const EXPECTED_ERRORS:Record<string,RegExp>={
 'tallBox/rings-standard':/flat XY extrusion/,
 'sphere/rings-standard':/flat XY extrusion/,
 'multiPart/rings-standard':/flat XY extrusion/,
};

let handle:(event:{data:unknown})=>Promise<void>;
let reply:Record<string,unknown>|undefined;
let notify:(()=>void)|undefined;
beforeAll(async()=>{
 const worker={onmessage:null as typeof handle|null,postMessage:(msg:Record<string,unknown>)=>{reply=msg;notify?.();}};
 vi.stubGlobal('self',worker);
 await import('./physicalRingsWorker');
 handle=worker.onmessage!;
});
afterAll(()=>vi.unstubAllGlobals());

async function callWorker(data:Record<string,unknown>){
 reply=undefined;
 const done=new Promise<void>(resolve=>{notify=resolve;});
 await Promise.race([handle({data}),done]);
 // The handler resolves after postMessage; reply is set either way.
 return reply!;
}
async function expectValidArchive(blob:Blob){
 await validateGradientArchive(blob);
 const files=unzipSync(new Uint8Array(await blob.arrayBuffer()));
 const xml=new TextDecoder().decode(files['3D/3dmodel.model']);
 expect((xml.match(/<triangle /g)??[]).length).toBeGreaterThan(0);
 const settings=JSON.parse(new TextDecoder().decode(files['Metadata/project_settings.config']));
 expect(settings.filament_colour).toEqual(['#FF3050','#3060FF']);
 const u1=await adaptOrca3mfToSnapmakerU1(blob,'0.4');
 const u1Files=unzipSync(new Uint8Array(await u1.arrayBuffer()));
 expect(u1Files['3D/3dmodel.model']).toBeTruthy();
}

describe('gradient model matrix (production worker)',()=>{
 for(const [modelName,mesh] of Object.entries(MODELS)){
  it(modelName+' across patterns and export',async()=>{
   for(const [pathName,request] of Object.entries(PATHS)){
    const msg=await callWorker({
     source:new Blob([offText(mesh)]),
     physicalStl:new Blob([stlText(mesh)]),
     title:modelName,
     ...request,
    });
    const expectedError=EXPECTED_ERRORS[modelName+'/'+pathName];
    if(expectedError){
     expect(msg.error,modelName+'/'+pathName).toMatch(expectedError);
     expect(msg.blob).toBeUndefined();
    }else{
     expect(msg.error,modelName+'/'+pathName).toBeUndefined();
     expect(msg.exportIssue,modelName+'/'+pathName).toBeFalsy();
     expect(msg.blob,modelName+'/'+pathName).toBeInstanceOf(Blob);
     await expectValidArchive(msg.blob as Blob);
    }
   }
  },180_000);
 }
});
