import {gradientPartCatalog,idealGradientParts,type PartRequest} from '../lib/gradient/perPart';
import type {PhysicalFilament} from '../lib/gradient/filamentRecipes';
import {smoothField} from "../lib/gradient/smoothField";
import {physicalSourceMesh,SOURCE_TEXT_BUDGET,sourceBudgetLabel} from '../lib/gradient/precisionTransport';
import {progressiveRingIdealField,progressiveLinearIdealField} from '../lib/gradient/progressiveRingIdeal';
import type {RingRange} from '../lib/gradient/progressiveRingBands';
import {parseColoredOff} from "../lib/gradient/offParser";
import {radialGradient,circularGradient} from "../lib/gradient/gradientNonlinearPrototype";
import {linearGradientMesh} from "../lib/gradient/gradientLinearPrototype";
import {printPalette} from "../lib/gradient/gradientPalettePrototype";
import {exportColoredOffAsOrcaThreeMf} from "../lib/gradient/orcaThreeMfExport";
type Vec=[number,number,number];
type Stop={position:number;color:[number,number,number,number]};
self.onmessage = async (event: MessageEvent<{source:Blob; physicalStl?:Blob|null; ringRange?:RingRange; perPart?:PartRequest;filaments?:PhysicalFilament[]; radialMetric?:'spherical'|'cylindrical'; axis:Vec; kind:"linear"|"radial"|"circular"; centerOffset:Vec; rotation:number; reverse:boolean; stops:Stop[]; count:number; mode:"smooth"|"step"; title:string; exportFile:boolean}>)=>{
 try {
 const {source,radialMetric,axis,kind,centerOffset,rotation,reverse,stops,count,mode,title,exportFile}=event.data;
 if(source.size>SOURCE_TEXT_BUDGET) throw Error(`Gradient input exceeds ${sourceBudgetLabel} safety budget; original preview is unchanged.`);
 if(event.data.ringRange!==undefined){
  if(exportFile||event.data.perPart||(kind!=='radial'&&kind!=='linear')||mode!=='smooth'||kind==='radial'&&radialMetric!==undefined)throw Error('Progressive reference requires whole-model Smooth Rings or Lines.');
  const mesh=await physicalSourceMesh(source,event.data.physicalStl);
  const result=kind==='linear'?progressiveLinearIdealField(mesh,axis,stops,reverse,event.data.ringRange):progressiveRingIdealField(mesh,centerOffset,stops,reverse,event.data.ringRange);
  self.postMessage({mesh:result.mesh,smooth:result.field});return;
 }
 if(event.data.perPart){if(exportFile)throw Error('Use physical export for combined per-part gradients.');self.postMessage({parts:idealGradientParts(await gradientPartCatalog(await source.text()),event.data.perPart,event.data.filaments!)});return;}
 const input=parseColoredOff(await source.text());
 if(input.faces.length>100000) throw Error("Gradient input exceeds 100,000 triangles; original preview is unchanged.");
 const lo:Vec=[Infinity,Infinity,Infinity],hi:Vec=[-Infinity,-Infinity,-Infinity];
 for(const v of input.vertices)for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],v[i]);hi[i]=Math.max(hi[i],v[i]);}
 const center=lo.map((x,i)=>(x+hi[i])/2+centerOffset[i]) as Vec;
 const extent=Math.hypot(...hi.map((x,i)=>x-lo[i]));
 const limit=250000;
 if(!exportFile&&mode==="smooth"){self.postMessage({mesh:input,smooth:smoothField(input,kind,axis,center,rotation,stops,reverse,radialMetric)});return;}
 const palette=printPalette(stops,count,mode);
 const ordered=reverse?palette.slice().reverse().map(s=>({...s,position:1-s.position})):palette;
 const mesh=kind==="radial"?radialGradient(input,center,ordered,extent/Math.max(12,Math.min(32,count)),limit,radialMetric,axis):
 kind==="circular"?circularGradient(input,center,axis,rotation,ordered,limit):
 linearGradientMesh(input,axis,ordered,limit);
 if(exportFile){
 const text=["OFF",mesh.vertices.length+" "+mesh.faces.length+" 0",...mesh.vertices.map(v=>v.join(" ")),...mesh.faces.map(f=>"3 "+f.vertices.join(" ")+(f.color?" "+f.color.map(v=>Math.round(v*255)).join(" "):""))].join("\n");
 const blob=exportColoredOffAsOrcaThreeMf(text,title,true);
 self.postMessage({blob});
 }else self.postMessage({mesh,printField:smoothField(input,kind,axis,center,rotation,stops,reverse,radialMetric)});
 }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
