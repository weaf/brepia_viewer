import {afterAll, beforeAll, expect, it, vi} from 'vitest';
import {ExtrudeGeometry,Shape} from 'three';
import {unzipSync,strFromU8} from 'fflate';
import {writeFileSync} from 'node:fs';
import type {PhysicalAssignment,PhysicalRingsOptions} from './physicalRings';
import {buildPhysicalPreview} from './physicalPreview';
import {disposeColoredGroup} from '../../utils/coloredOffMesh';
// Exercise the production worker handler and exporter. Browser Worker transport
// and actual slicer toolpaths remain separate native acceptance gates.
let handle:(e:{data:unknown})=>Promise<void>;
let response:{result?:PhysicalAssignment;blob?:Blob;error?:string};
const output=process.env.PHYSICAL_CONTRACT_EVIDENCE;
beforeAll(async()=>{
 const worker={onmessage:null,postMessage:(data:typeof response)=>{response=data;}};
 vi.stubGlobal('self',worker);await import('./physicalRingsWorker');handle=worker.onmessage!;
});
afterAll(()=>vi.unstubAllGlobals());
const shape=new Shape();shape.moveTo(0,0);shape.lineTo(80,0);shape.lineTo(80,40);shape.lineTo(0,40);shape.closePath();
const geometry=new ExtrudeGeometry(shape,{depth:2,bevelEnabled:false});
const positions=geometry.getAttribute('position');
const off='OFF\n'+positions.count+' '+positions.count/3+' 0\n'+Array.from({length:positions.count},(_,i)=>[positions.getX(i),positions.getY(i),positions.getZ(i)].join(' ')).join('\n')+'\n'+Array.from({length:positions.count/3},(_,i)=>`3 ${3*i} ${3*i+1} ${3*i+2}`).join('\n');geometry.dispose();
const paint=(slot:number)=>slot===1?'4':slot===2?'8':(slot-3).toString(16).toUpperCase()+'C';
for(const n of [2,10])for(const steps of [4,12])for(const sameRgb of [false,true])it(`worker: exactly ${n} selected spools, ${steps} recipes, duplicate RGB ${sameRgb}, unused spools retained`,async()=>{
 const filaments=Array.from({length:n},(_,i)=>({id:'spool-'+i,color:sameRgb?'#888888':i===0?'#FF0000':i===1?'#0000FF':'#FFFFFF'}));
 const options:PhysicalRingsOptions={filaments,stops:[{position:0,filamentId:'spool-0'},{position:1,filamentId:'spool-1'}],steps,kind:'linear',pattern:'lines',mode:'smooth',axis:[1,0,0],centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};
 await handle({data:{source:new Blob([off]),title:'contract',options}});
 expect(response.error).toBeUndefined();expect(response.blob).toBeInstanceOf(Blob);
 const r=response.result!;expect(r.filaments).toEqual(filaments);expect(r.recipes).toHaveLength(steps);
 expect(new Set(r.faceFilamentIds)).toEqual(new Set(['spool-0','spool-1']));
 const zip=unzipSync(new Uint8Array(await response.blob!.arrayBuffer()));
 const settings=JSON.parse(strFromU8(zip['Metadata/project_settings.config']));
 expect(settings.filament_colour).toEqual(filaments.map(f=>f.color));
 expect(settings.filament_type).toHaveLength(n);expect(settings.filament_settings_id).toHaveLength(n);
 expect(Object.keys(settings)).toEqual(['filament_colour','filament_type','filament_settings_id']);
 const slots=JSON.parse(strFromU8(zip['Metadata/brepia_physical_filaments.json'])).slots;
 expect(slots).toEqual(filaments.map((f,i)=>({slot:i+1,filamentId:f.id,color:f.color})));
 const xml=strFromU8(zip['3D/3dmodel.model']);expect([...xml.matchAll(/<m:color /g)]).toHaveLength(n);
 const triangles=[...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)" pid="2" p1="(\d+)" p2="(\d+)" p3="(\d+)" paint_color="([A-F0-9]+)"/g)];
 expect(triangles).toHaveLength(r.mesh.faces.length);
 const edges=new Map<string,number>();let volume=0;
 triangles.forEach((t,i)=>{const index=filaments.findIndex(f=>f.id===r.faceFilamentIds[i]);expect(t.slice(1,4).map(Number)).toEqual(r.mesh.faces[i].vertices);expect(t.slice(4,7).map(Number)).toEqual([index,index,index]);expect(t[7]).toBe(paint(index+1));});
 for(const face of r.mesh.faces){const [a,b,c]=face.vertices.map(i=>r.mesh.vertices[i]);volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;for(let k=0;k<3;k++){const a=face.vertices[k],b=face.vertices[(k+1)%3],key=[Math.min(a,b),Math.max(a,b)].join();edges.set(key,(edges.get(key)??0)+1);}}
 expect([...edges.values()].every(n=>n===2)).toBe(true);expect(volume).toBeCloseTo(6400,7);
 const preview=buildPhysicalPreview(r);expect(preview.children.map(c=>c.userData.filamentId)).toEqual(['spool-0','spool-1']);disposeColoredGroup(preview);
 if(output){const name=`n${n}-steps${steps}-${sameRgb?'same-rgb':'colors'}`;writeFileSync(output+'/'+name+'.3mf',new Uint8Array(await response.blob!.arrayBuffer()));writeFileSync(output+'/'+name+'.json',JSON.stringify({expectedN:n,selectedIds:filaments.map(f=>f.id),usedIds:[...new Set(r.faceFilamentIds)],steps,volume,closed:true,slots,options},null,2));}
});
it('all ten selected identities can receive paint without becoming recipe slots',async()=>{
 const filaments=Array.from({length:10},(_,i)=>({id:'spool-'+i,color:'#888888'}));
 await handle({data:{source:new Blob([off]),title:'all ten',options:{filaments,stops:filaments.map((f,i)=>({position:i/9,filamentId:f.id})),steps:12,kind:'linear',pattern:'lines',mode:'smooth',axis:[1,0,0],centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}}}});
 expect(response.error).toBeUndefined();expect(new Set(response.result!.faceFilamentIds)).toEqual(new Set(filaments.map(f=>f.id)));
 const zip=unzipSync(new Uint8Array(await response.blob!.arrayBuffer()));expect(JSON.parse(strFromU8(zip['Metadata/project_settings.config'])).filament_colour).toHaveLength(10);
 const xml=strFromU8(zip['3D/3dmodel.model']);for(let i=1;i<=10;i++)expect(xml).toContain(`paint_color="${paint(i)}"`);
 if(output)writeFileSync(output+'/n10-all-used-same-rgb.3mf',new Uint8Array(await response.blob!.arrayBuffer()));
});
