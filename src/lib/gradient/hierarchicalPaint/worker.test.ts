import {describe,it,expect,vi} from 'vitest';
import {unzipSync,strFromU8} from 'fflate';
import {buildPhysicalPreview} from '../physicalPreview';
import {disposeColoredGroup} from '../../../utils/coloredOffMesh';
import type {PhysicalRingsOptions,PhysicalAssignment} from '../physicalRings';
import type {HierarchicalRingsAssignment} from './rings';

const off=['OFF','8 12 0','-20 -20 0','20 -20 0','20 20 0','-20 20 0','-20 -20 2','20 -20 2','20 20 2','-20 20 2','3 0 2 1','3 0 3 2','3 4 5 6','3 4 6 7','3 0 1 5','3 0 5 4','3 1 2 6','3 1 6 5','3 2 3 7','3 2 7 6','3 3 0 4','3 3 4 7'].join('\n');
const options:PhysicalRingsOptions={filaments:[{id:'f1',color:'#1c71d8'},{id:'f2',color:'#f0fff7'}],stops:[{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}],steps:7,kind:'radial',pattern:'rings',mode:'smooth',centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};
type Reply={error?:string;result?:PhysicalAssignment|HierarchicalRingsAssignment;blob?:Blob;exportIssue?:string|null};
describe('actual worker and preview precision route',()=>{
 it('uses the opt-in hierarchy for whole model only; existing Rings route stays unchanged',async()=>{
  const receive=vi.fn<(r:Reply)=>void>();
  const worker={postMessage:receive,onmessage:undefined as unknown as (e:MessageEvent)=>Promise<void>};
  vi.stubGlobal('self',worker);
  try{
   await import('../physicalRingsWorker');
   const request={source:new Blob([off]),title:'cube',options};
   await worker.onmessage({data:request} as MessageEvent);
   const legacy=receive.mock.calls.at(-1)![0];expect(legacy.error).toBeUndefined();expect(legacy.blob).toBeInstanceOf(Blob);expect(legacy.result).not.toHaveProperty('facePaintCodes');
   await worker.onmessage({data:{...request,options:{...options,preciseRings:true}}} as MessageEvent);
   const precise=receive.mock.calls.at(-1)![0];expect(precise.error).toBeUndefined();expect(precise.exportIssue).toBeNull();expect(precise.blob).toBeInstanceOf(Blob);
   const result=precise.result as HierarchicalRingsAssignment;
   expect(result.mesh.faces).toHaveLength(12);expect(result.mesh.vertices).toHaveLength(8);
   expect(result.facePaintCodes.some(c=>c.length>1)).toBe(true);
   const xml=strFromU8(unzipSync(new Uint8Array(await precise.blob!.arrayBuffer()))['3D/3dmodel.model']);
   expect(Array.from(xml.matchAll(/paint_color="([0-9A-F]+)"/g),m=>m[1])).toEqual(result.facePaintCodes);
   const group=buildPhysicalPreview(result);
   expect(group.children.map(c=>c.name)).toEqual(['f1','f2']);
   disposeColoredGroup(group);
   await worker.onmessage({data:{...request,options:{...options,pattern:'dither',preciseRings:true}}} as MessageEvent);
   expect(receive.mock.calls.at(-1)![0].error).toMatch(/Rings/);
   await worker.onmessage({data:{...request,options:{...options,preciseRings:true},perPart:{sourceKey:'unused',assignments:{},unassigned:{}}}} as MessageEvent);
   expect(receive.mock.calls.at(-1)![0].error).toMatch(/whole model/);
  }finally{vi.unstubAllGlobals();}
 },300000);
});
