import type {PhysicalRingsOptions} from './physicalRings';
import type {PhysicalFilament,FilamentStop} from './filamentRecipes';
import {mappingKey,type PartCatalog} from './perPart';
import {isBandWidthFactor,type BandWidthFactor} from './bandWidthFactor';
import {validRingRange,type RingRange} from './progressiveRingBands';
import {validFadeSettings,type FadeSettings} from './fadeBandPlan';
type Vec=[number,number,number];
export const defaultFilaments:PhysicalFilament[]=[{id:"f1",color:"#ff3050"},{id:"f2",color:"#3060ff"}];
const defaults:FilamentStop[]=[{position:0,filamentId:"f1"},{position:1,filamentId:"f2"}];
export const initialConfig={anchors:defaults,axis:[1,0,0] as Vec,radialMetric:'legacy' as 'legacy'|'spherical'|'cylindrical',radialAxis:[0,0,1] as Vec,kind:'linear' as 'linear'|'radial'|'circular',centerOffset:[0,0,0] as Vec,rotation:0,reverse:false,count:8,mode:'smooth' as 'smooth'|'step',pattern:'dither' as PhysicalRingsOptions['pattern'],ditherPitch:null as number|null};
export type Config=typeof initialConfig & {minimumBandWidthFactor?:BandWidthFactor;preciseRings?:boolean;ringSpacing?:'progressive';ringRange?:RingRange;fadeSettings?:FadeSettings};

export type GradientSettings={version:2;modelId:string;sourceKey:string;configs:Record<string,Config>;filaments:PhysicalFilament[];assigned:string[];unassigned:Record<string,string>;scope:'whole'|'part';selectedPart:string;previewMode:'ideal'|'physical';enabled:boolean;profile:{nozzle:number;lineWidth:number;layerHeight:number}};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const vec=(v:unknown)=>Array.isArray(v)&&v.length===3&&v.every(finite);
const direction=(v:unknown)=>{if(!vec(v))return false;const magnitude=Math.hypot(...v as number[]);return Number.isFinite(magnitude)&&magnitude>0;};
const oneOf=(v:unknown,values:unknown[])=>values.includes(v);
function validConfig(v:unknown,ids:Set<string>):v is Config{
 if(!object(v)||!Array.isArray(v.anchors)||v.anchors.length<2||v.anchors.length>30)return false;
 if(v.minimumBandWidthFactor!==undefined&&!isBandWidthFactor(v.minimumBandWidthFactor))return false;
 if(v.preciseRings!==undefined&&typeof v.preciseRings!=='boolean')return false;
 if(v.ringSpacing!==undefined&&(v.ringSpacing!=='progressive'||v.preciseRings!==true||v.pattern!=='rings'))return false;
 if(v.fadeSettings!==undefined&&(!validFadeSettings(v.fadeSettings)||!validRingRange(v.ringRange)||!(v.pattern==='lines'&&v.ringSpacing===undefined&&!v.preciseRings||v.pattern==='rings'&&v.ringSpacing==='progressive'&&v.preciseRings===true)))return false;
 if(v.ringRange!==undefined&&((v.ringSpacing!=='progressive'&&!(v.pattern==='lines'&&v.fadeSettings!==undefined))||!validRingRange(v.ringRange)))return false;
 return v.anchors.every((a,i,all)=>object(a)&&finite(a.position)&&a.position>=0&&a.position<=1&&ids.has(a.filamentId as string)&&(i===0?a.position===0:a.position>all[i-1].position))&&v.anchors.at(-1).position===1&&direction(v.axis)&&direction(v.radialAxis)&&vec(v.centerOffset)&&finite(v.rotation)&&typeof v.reverse==='boolean'&&Number.isInteger(v.count)&&Number(v.count)>=2&&Number(v.count)<=30&&oneOf(v.kind,['linear','radial','circular'])&&oneOf(v.radialMetric,['legacy','spherical','cylindrical'])&&oneOf(v.mode,['smooth','step'])&&oneOf(v.pattern,['rings','lines','dither'])&&(v.ditherPitch===null||finite(v.ditherPitch)&&v.ditherPitch>0);
}
/** Stored data is untrusted. Unknown versions and incomplete/unsafe records are
 * ignored as a unit; neither geometry nor generated archives are persisted. */
export function validateGradientSettings(value:unknown,modelId:string):GradientSettings|null{
 try{
 if(!object(value)||value.version!==2||value.modelId!==modelId||typeof value.sourceKey!=='string'||!/[a-f0-9]{64}/.test(value.sourceKey)||value.sourceKey.length!==64)return null;
 if(!Array.isArray(value.filaments)||value.filaments.length<2||value.filaments.length>30)return null;
 const ids=new Set<string>();
 for(const f of value.filaments){if(!object(f)||typeof f.id!=='string'||!/^f[1-9][0-9]{0,8}$/.test(f.id)||ids.has(f.id)||typeof f.color!=='string'||!/^#[a-f0-9]{6}$/i.test(f.color))return null;ids.add(f.id);}
 const partId=(id:string)=>id.startsWith(value.sourceKey+':')&&/^(0|[1-9][0-9]{0,2})$/.test(id.slice(65))&&Number(id.slice(65))<256;
 if(!object(value.configs)||!validConfig(value.configs.whole,ids)||Object.keys(value.configs).length>257||!Object.entries(value.configs).every(([id,c])=>(id==='whole'||partId(id))&&validConfig(c,ids)&&(id==='whole'||c.preciseRings===undefined&&c.ringSpacing===undefined&&c.ringRange===undefined&&c.fadeSettings===undefined)))return null;
 if(!Array.isArray(value.assigned)||value.assigned.length>256||new Set(value.assigned).size!==value.assigned.length||!value.assigned.every(id=>typeof id==='string'&&partId(id)&&Object.prototype.hasOwnProperty.call(value.configs,id)))return null;
 if(!object(value.unassigned)||Object.keys(value.unassigned).length>8192||!Object.entries(value.unassigned).every(([key,id])=>partId(key.split('/')[0])&&ids.has(id as string)))return null;
 if(!oneOf(value.scope,['whole','part'])||typeof value.selectedPart!=='string'||value.selectedPart!==''&&!partId(value.selectedPart)||!oneOf(value.previewMode,['ideal','physical'])||typeof value.enabled!=='boolean')return null;
 if(!object(value.profile)||!['nozzle','lineWidth','layerHeight'].every(k=>finite((value.profile as Record<string,unknown>)[k])&&Number((value.profile as Record<string,unknown>)[k])>0))return null;
 // Copy only known fields. No prototype, extra source, or engine output survives.
 const configs=Object.fromEntries(Object.entries(value.configs).map(([id,c])=>[id,{...Object.fromEntries(Object.keys(initialConfig).map(k=>[k,(c as Record<string,unknown>)[k]])),...((c as Config).minimumBandWidthFactor!==undefined?{minimumBandWidthFactor:(c as Config).minimumBandWidthFactor}:{}),...((c as Config).preciseRings!==undefined?{preciseRings:(c as Config).preciseRings}:{}),...((c as Config).ringSpacing==='progressive'?{ringSpacing:'progressive'}:{}),...((c as Config).ringRange?{ringRange:{start:(c as Config).ringRange!.start,end:(c as Config).ringRange!.end}}:{}),...((c as Config).fadeSettings?{fadeSettings:{thickness:(c as Config).fadeSettings!.thickness,fade:(c as Config).fadeSettings!.fade}}:{})}]));
 return structuredClone({version:2,modelId,sourceKey:value.sourceKey,configs,filaments:value.filaments.map(f=>({id:f.id,color:f.color})),assigned:value.assigned,unassigned:value.unassigned,scope:value.scope,selectedPart:value.selectedPart,previewMode:value.previewMode,enabled:value.enabled,profile:{nozzle:value.profile.nozzle,lineWidth:value.profile.lineWidth,layerHeight:value.profile.layerHeight}}) as GradientSettings;
 }catch{return null;}
}
export function matchingGradientParts(saved:GradientSettings,catalog:PartCatalog){
 const known=new Set(catalog.parts.map(p=>p.id));
 const matches=saved.sourceKey===catalog.sourceKey;
 return {configs:{whole:saved.configs.whole,...(matches?Object.fromEntries(Object.entries(saved.configs).filter(([id])=>known.has(id))):{})},assigned:matches?saved.assigned.filter(id=>known.has(id)):[],unassigned:matches?Object.fromEntries(catalog.parts.flatMap(p=>p.originalColors.map(c=>mappingKey(p.id,c))).filter(k=>saved.unassigned[k]).map(k=>[k,saved.unassigned[k]])):{},selectedPart:matches&&known.has(saved.selectedPart)?saved.selectedPart:catalog.parts[0]?.id??'',scope:matches&&catalog.parts.length?saved.scope:'whole' as const};
}
