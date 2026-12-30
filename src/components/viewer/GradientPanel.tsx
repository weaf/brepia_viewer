import {defaultFilaments,initialConfig,validateGradientSettings,matchingGradientParts,nextFilamentColor,anchorsWithFilamentStop,anchorsWithoutFilament,filamentsInGradientOrder,type Config,type GradientSettings} from '@/lib/gradient/gradientConfig';
import {getModelGradientSettings,saveModelGradientSettings} from '@/services/localModelLibrary';
import {validateGradientArchive,type GradientThreeMfExport} from "@/lib/gradient/gradientDownload";
import {mappingKey,type PartCatalog,type PartRequest} from "@/lib/gradient/perPart";
import type {Dispatch,SetStateAction} from "react";
import {buildPhysicalPreview} from "@/lib/gradient/physicalPreview";
import type {PhysicalAssignment,PhysicalRingsOptions} from "@/lib/gradient/physicalRings";
import type {HierarchicalRingsAssignment} from "@/lib/gradient/hierarchicalPaint/rings";
import type {FadeVolumeAssignment} from '@/lib/gradient/fadeVolumes';
type WorkerAssignment=PhysicalAssignment|HierarchicalRingsAssignment|FadeVolumeAssignment;
import {buildSmoothPreview} from "@/lib/gradient/smoothPreview";
import type {SmoothField} from "@/lib/gradient/smoothField";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {filamentRecipes,type FilamentStop} from "@/lib/gradient/filamentRecipes";
import {nozzlePresets,matchingNozzlePreset,withNozzlePreset} from '@/lib/gradient/printProfilePresets';
import {bandWidthFactors,steppedBandSettings,type BandWidthFactor} from '@/lib/gradient/bandWidthFactor';
import {physicalPatternIssue} from '@/lib/gradient/physicalPatternSupport';
import {partsFormFlatXyExtrusion} from '@/lib/gradient/flatExtrusion';
import {validRingRange,type RingRange} from '@/lib/gradient/progressiveRingBands';
import {defaultFadeSettings} from '@/lib/gradient/fadeBandPlan';
import {assessPrintResolution} from "@/lib/gradient/printResolution";
import {Group} from "three";
import {useGradientArchive} from "./useGradientArchive";
import {downloadFile} from "@/utils/downloadUtils";
import {GradientPatternTiles,GradientRangeAndFadeControls} from "./GradientPanelSections";
import {buildColoredGroupFromOff,disposeColoredGroup} from "@/utils/coloredOffMesh";
import type {ParsedOff} from "@/utils/offParser";
type Vec=[number,number,number];
const fullRingRange:RingRange={start:0,end:1};
export function GradientPanel({modelId,active=false,source,physicalStl,onPreview,onThreeMfExportChange,title,pickedPoints,onStartPick,onCancelPick }:{modelId?:string;active?:boolean;source:Blob|undefined;physicalStl?:Blob|null;onPreview:(group:Group|null)=>void;onThreeMfExportChange:(state:GradientThreeMfExport|null)=>void;title:string;pickedPoints:Vec[]|null;onStartPick:(bounds?:{lo:Vec;hi:Vec})=>void;onCancelPick:()=>void}){
 const [storageLoaded,setStorageLoaded]=useState(!modelId);
 const [editingStarted,setEditingStarted]=useState(false);
 const [catalogUnavailable,setCatalogUnavailable]=useState<Blob|null>(null);
 const savedSettings=useRef<GradientSettings|null>(null);
 const [hydratedSource,setHydratedSource]=useState<Blob|null>(null);
 const persistenceReady=!modelId||storageLoaded&&hydratedSource===source;
 const [storageNotice,setStorageNotice]=useState('');
 const [scope,setScope]=useState<'whole'|'part'>('whole');
 const [selectedPart,setSelectedPart]=useState('');
 const [configs,setConfigs]=useState<Record<string,Config>>({whole:initialConfig});
 const [assigned,setAssigned]=useState<string[]>([]);
 const [unassigned,setUnassigned]=useState<Record<string,string>>({});
 const [catalogState,setCatalogState]=useState<{source:Blob;catalog:PartCatalog}|null>(null);
 const [sourceNotice,setSourceNotice]=useState('');
 const catalog=source&&catalogState?.source===source?catalogState.catalog:null;
 const currentPart=catalog?.parts.find(p=>p.id===selectedPart);
 const configKey=scope==='whole'?'whole':selectedPart;
 const [filaments,setFilaments]=useState(defaultFilaments);
 const freshConfig=useMemo(()=>({...initialConfig,anchors:[{position:0,filamentId:filaments[0].id},{position:1,filamentId:filaments[1].id}]}),[filaments]);
 const config=configs[configKey]??freshConfig;
 function configState<K extends keyof Config>(key:K):[Config[K],Dispatch<SetStateAction<Config[K]>>]{
  return [config[key],value=>setConfigs(old=>{const before=old[configKey]??freshConfig;return {...old,[configKey]:{...before,[key]:typeof value==='function'?(value as (v:Config[K])=>Config[K])(before[key]):value}};})];
 }
 const nextFilamentId=useRef(3);
 const [anchors,setAnchors]=configState('anchors');
 const [selectedStop,setSelectedStop]=useState(0);
 const stops=useMemo(()=>anchors.map(s=>({position:s.position,color:filaments.find(f=>f.id===s.filamentId)!.color})),[anchors,filaments]);
 const [axis,setAxis]=configState('axis');
 const [radialMetric,setRadialMetric]=configState('radialMetric');
 const [radialAxis,setRadialAxis]=configState('radialAxis');
 const pickTarget=useRef<'linear'|'radial'|null>(null);
 const cancelPick=()=>{pickTarget.current=null;onCancelPick();};
 const startPick=()=>{pickTarget.current=kind==='radial'?'radial':'linear';onStartPick(scope==='part'&&currentPart?{lo:currentPart.lo,hi:currentPart.hi}:undefined);};
 const [kind,setKind]=configState('kind');
 const [centerOffset,setCenterOffset]=configState('centerOffset');
 const [rotation,setRotation]=configState('rotation');
 const [reverse,setReverse]=configState('reverse');
 const [count,setCount]=configState('count');
 // The committed count remains valid while the user edits a partial number.
 // In particular, clearing 8 and typing 1 then 5 must not coerce 1 to 2.
 const [stepsDraft,setStepsDraft]=useState<{key:string;source:Blob|undefined;modelId:string|undefined;value:string}|null>(null);
 const stepsDraftValue=stepsDraft?.key===configKey&&stepsDraft.source===source&&stepsDraft.modelId===modelId?stepsDraft.value:undefined;
 useEffect(()=>setStepsDraft(null),[configKey,source,modelId]);
 const updateSteps=(value:string)=>{
  const n=Number(value);
  if(value!==''&&Number.isInteger(n)&&n>=stops.length&&n<=30){
   setStepsDraft(null);setCount(n);
  }else{
   setStepsDraft({key:configKey,source,modelId,value});
  }
 };

 const [mode,setMode]=configState('mode');
 const [enabled,setEnabled]=useState(false);
 const editingIntent=useRef(false);
 useEffect(()=>{
  if(storageLoaded&&active&&!editingIntent.current){editingIntent.current=true;setEditingStarted(true);setEnabled(savedSettings.current?.enabled??true);}
  if(!active){pickTarget.current=null;onCancelPick();}
  // The first explicit tab entry enables preview; switching tabs retains it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[active,storageLoaded]);
 const [previewStatus,setPreviewStatus]=useState("");
 const ownedPreview=useRef<Group|null>(null);
 const replacePreview=useCallback((next:Group|null)=>{
  const previous=ownedPreview.current;ownedPreview.current=next;onPreview(next);
  if(previous&&previous!==next)disposeColoredGroup(previous);
 },[onPreview]);
 // Only compatible settings changes may retain the last valid scene. Source,
 // scope, preview mode, restore and unmount relinquish ownership immediately.

 const [previewMode,setPreviewMode]=useState<"ideal"|"physical">("physical");
 useEffect(()=>()=>{replacePreview(null);},[persistenceReady,source,physicalStl,enabled,previewMode,scope,replacePreview]);
 const pattern=config.pattern;
 const preciseRings=config.preciseRings;
 const updateConfig=(fn:(before:Config)=>Partial<Config>)=>setConfigs(old=>{
  const before=old[configKey]??freshConfig;
  return {...old,[configKey]:{...before,...fn(before)}};
 });
 // Advanced choices retain legacy behavior. Explicitly choosing another pattern
 // leaves progressive mode; hydration never invokes any of these handlers.
 const setPattern=(next:Config['pattern'])=>updateConfig(before=>next===before.pattern?{}:next==='rings'?{pattern:next,fadeSettings:undefined,ringRange:undefined}:{pattern:next,ringSpacing:undefined,ringRange:undefined,fadeSettings:undefined});
 const progressivePatch=(before:Config):Partial<Config>=>({pattern:'rings',kind:'radial',radialMetric:'legacy',mode:'smooth',centerOffset:[before.centerOffset[0],before.centerOffset[1],0],preciseRings:true,ringSpacing:'progressive',ringRange:before.ringRange??fullRingRange,fadeSettings:before.fadeSettings??defaultFadeSettings});
 const selectPattern=(next:Config['pattern'])=>{
  cancelPick();setStepsDraft(null);
  updateConfig(before=>{
   if(next==='rings')return scope==='whole'?progressivePatch(before):{pattern:next,kind:'radial',radialMetric:'legacy',mode:'smooth',centerOffset:[before.centerOffset[0],before.centerOffset[1],0],preciseRings:undefined,ringSpacing:undefined,ringRange:undefined,fadeSettings:undefined};
   if(next==='lines')return {pattern:next,kind:'linear',mode:'smooth',axis:before.axis[2]===0&&Math.hypot(before.axis[0],before.axis[1])>0?before.axis:[1,0,0],centerOffset:[before.centerOffset[0],before.centerOffset[1],0],preciseRings:undefined,ringSpacing:undefined,ringRange:scope==='whole'?before.ringRange??fullRingRange:undefined,fadeSettings:scope==='whole'?before.fadeSettings??defaultFadeSettings:undefined};
   return {pattern:next,kind:'linear',mode:'smooth',radialMetric:'legacy',ringSpacing:undefined,ringRange:undefined,fadeSettings:undefined};
  });
  setPreviewMode('physical');
 };
 const setRingPrecision=(next:string)=>{
  cancelPick();
  updateConfig(before=>next==='progressive'?progressivePatch(before):{preciseRings:next==='high'?true:undefined,ringSpacing:undefined,ringRange:undefined,fadeSettings:undefined});
 };
 const usePreciseRings=scope==='whole'&&pattern==='rings'&&preciseRings===true;
 const useProgressiveRings=usePreciseRings&&config.ringSpacing==='progressive';
 const fadeSettings=scope==='whole'&&(useProgressiveRings||pattern==='lines')?config.fadeSettings:undefined;
 const progressiveRange=useProgressiveRings||fadeSettings?(config.ringRange??fullRingRange):undefined;
 const updateRange=(edge:keyof RingRange,value:string)=>{
  const raw=Number(value)/100;
  if(value===''||!Number.isFinite(raw))return;
  const position=Math.max(0,Math.min(1,raw));
  updateConfig(before=>{
   const range=before.ringRange??fullRingRange;
   const gap=Math.min(.001,(range.end-range.start)/2);
   const next=edge==='start'?{start:Math.min(position,range.end-gap),end:range.end}:{start:range.start,end:Math.max(position,range.start+gap)};
   return validRingRange(next)?{ringRange:next}:{};
  });
 };
 const [ditherPitch,setDitherPitch]=configState('ditherPitch');
 const [minimumBandWidthFactor,setMinimumBandWidthFactor]=configState('minimumBandWidthFactor');
 const steppedBands=kind==='linear'&&pattern==='lines'&&mode==='step'&&filaments.length===2&&Number.isFinite(axis[0])&&axis[0]!==0&&axis[1]===0&&axis[2]===0;
 const [error,setError]=useState("");
 const [profile,setProfile]=useState({nozzle:0.4,lineWidth:0.42,layerHeight:0.2});
 const [printField,setPrintField]=useState<SmoothField|null>(null);
 useEffect(()=>{
  let active=true;
  pickTarget.current=null;onCancelPick();setCatalogState(null);setCatalogUnavailable(null);setSelectedPart('');setSelectedStop(0);setAssigned([]);setUnassigned({});
  setConfigs(old=>({whole:old.whole}));
  if(modelId)setScope('whole');
  if(catalogState)setSourceNotice('Source changed: per-part assignments and original-color mappings were reset. Select and assign parts again.');
  if(!source)return;
  let worker:Worker;
  try{worker=new Worker(new URL('../../lib/gradient/physicalRingsWorker.ts',import.meta.url),{type:'module'});}
  catch{setCatalogUnavailable(source);setSourceNotice('Cannot identify connected parts. Whole model mode remains available.');return;}
  const fail=()=>{if(!active)return;active=false;clearTimeout(timeout);setCatalogUnavailable(source);setSourceNotice('Cannot identify connected parts. Whole model mode remains available.');worker.terminate();};
  const timeout=setTimeout(fail,60000);
  worker.onmessage=(e:MessageEvent<{catalog?:PartCatalog;error?:string}>)=>{if(!active)return;active=false;clearTimeout(timeout);worker.terminate();if(e.data?.catalog){setCatalogState({source,catalog:e.data.catalog});setSelectedPart(e.data.catalog.parts[0]?.id??'');}else {setCatalogUnavailable(source);setSourceNotice(e.data?.error??'Cannot identify connected parts. Whole model mode remains available.');}};
  worker.onerror=worker.onmessageerror=fail;
  try{worker.postMessage({source,catalogOnly:true});}catch{fail();}
  return()=>{active=false;clearTimeout(timeout);worker.terminate();};
  // Only an actual input change invalidates source-relative component ownership.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[source]);
 // Model identity comes from the existing local library record, never a filename.
 useEffect(()=>{
  if(!modelId)return;
  let current=true;
  getModelGradientSettings(modelId).then(raw=>{
   if(!current)return;
   const saved=validateGradientSettings(raw,modelId);savedSettings.current=saved;
   if(saved){setFilaments(saved.filaments);setConfigs({whole:saved.configs.whole});setProfile(saved.profile);setPreviewMode(saved.previewMode);nextFilamentId.current=Math.max(...saved.filaments.map(f=>Number(f.id.slice(1))))+1;}
   else if(raw!==undefined)setStorageNotice('Saved gradient settings use an unsupported format. Defaults are shown.');
   setStorageLoaded(true);
  }).catch(()=>{if(current){setStorageNotice('Gradient settings are available for this session only.');setStorageLoaded(true);}});
  return()=>{current=false;};
 },[modelId]);
 useEffect(()=>{
  if(!modelId||!storageLoaded||!source||(!catalog&&catalogUnavailable!==source)||hydratedSource===source)return;
  const saved=savedSettings.current;
  if(saved&&catalog){const parts=matchingGradientParts(saved,catalog);setConfigs(parts.configs);setAssigned(parts.assigned);setUnassigned(parts.unassigned);setSelectedPart(parts.selectedPart);setScope(parts.scope);
   if(saved.sourceKey!==catalog.sourceKey)setSourceNotice('Source changed: per-part assignments and original-color mappings were reset. Select and assign parts again.');
  }
  if(!catalog)setScope('whole');
  setHydratedSource(source);
 },[modelId,storageLoaded,source,catalog,catalogUnavailable,hydratedSource]);
 useEffect(()=>{
  if(!modelId||!editingStarted||!persistenceReady||!catalog)return;
  const mappings=Object.fromEntries(Object.entries(unassigned).filter(([,id])=>id!==''));
  const saved=validateGradientSettings({version:2,modelId,sourceKey:catalog.sourceKey,configs,filaments,assigned,unassigned:mappings,scope,selectedPart,previewMode,enabled,profile},modelId);
  // Invalid intermediate numeric edits never replace the last safe snapshot.
  if(saved){savedSettings.current=saved;void saveModelGradientSettings(modelId,saved).catch(()=>setStorageNotice('Gradient settings could not be saved. Current settings remain available for this session.'));}
 },[modelId,editingStarted,persistenceReady,catalog,configs,filaments,assigned,unassigned,scope,selectedPart,previewMode,enabled,profile]);
 const partRequest=useMemo<PartRequest|undefined>(()=>scope==='part'&&catalog?{sourceKey:catalog.sourceKey,assignments:Object.fromEntries(assigned.filter(id=>catalog.parts.some(p=>p.id===id)).map(id=>{
  const c=configs[id]??freshConfig;
  return [id,{...steppedBandSettings(c),filaments,stops:c.anchors,steps:Math.max(c.count,c.anchors.length),kind:c.kind,pattern:c.pattern,radialMetric:c.radialMetric==='legacy'?undefined:c.radialMetric,axis:c.kind==='radial'?c.radialAxis:c.axis,rotation:c.rotation,mode:c.mode,centerOffset:c.centerOffset,reverse:c.reverse,profile,ditherPitch:c.ditherPitch??4*Math.max(profile.nozzle,profile.lineWidth)}];
 })),unassigned}:undefined,[scope,catalog,assigned,configs,filaments,profile,unassigned,freshConfig]);
 // Standard General 3D path for whole-model Rings, Lines and Dither. Other
 // modes keep the established planar and per-part routes.
 const useGeneral3d=!partRequest&&scope==='whole'&&(
  pattern==='dither'?kind==='linear'&&axis[0]!==0&&axis[1]===0&&axis[2]===0&&centerOffset.every(v=>v===0)&&rotation===0
  :pattern==='rings'?useProgressiveRings&&fadeSettings!==undefined&&kind==='radial'&&mode==='smooth'
  :fadeSettings!==undefined&&kind==='linear'&&mode==='smooth'
 );
 const physicalRequest=useMemo(()=>({source,title,...(physicalStl!==undefined?{physicalStl}:{}),...(partRequest?{perPart:partRequest}:{}),...(useGeneral3d?{general3d:true,...(pattern==='dither'?{ditherCellProbe:true,ditherUnionProbe:true,ditherTopologyProbe:true}:{})}:{}),options:{...steppedBandSettings({kind,pattern,mode,minimumBandWidthFactor}),...(usePreciseRings?{preciseRings:true}:{}),...(useProgressiveRings?{ringSpacing:'progressive' as const}:{}),...(progressiveRange?{ringRange:progressiveRange}:{}),...(fadeSettings?{fadeSettings}:{}),filaments,stops:anchors,steps:fadeSettings?anchors.length:Math.max(count,anchors.length),kind,pattern,radialMetric:radialMetric==='legacy'?undefined:radialMetric,axis:kind==='radial'?radialAxis:axis,rotation,mode,centerOffset,reverse,profile,ditherPitch:ditherPitch??4*Math.max(profile.nozzle,profile.lineWidth)} satisfies PhysicalRingsOptions & {ditherPitch:number;rotation:number}}),[source,physicalStl,title,filaments,anchors,count,kind,pattern,axis,radialAxis,radialMetric,rotation,mode,centerOffset,reverse,profile,ditherPitch,partRequest,minimumBandWidthFactor,usePreciseRings,useProgressiveRings,progressiveRange,fadeSettings,useGeneral3d]);
 const liveRequest=useRef(physicalRequest);liveRequest.current=physicalRequest;
 const selectedPatternIssue=physicalPatternIssue(physicalRequest.options);
 const patternOptions=(next:Config['pattern'])=>({...physicalRequest.options,pattern:next,...(next!==pattern?{preciseRings:undefined,ringSpacing:undefined,ringRange:undefined,fadeSettings:undefined}:{})});
 const physicalIssue=useMemo(()=>{
  if(partRequest){
   for(const [id,options] of Object.entries(partRequest.assignments)){
    const message=physicalPatternIssue(options);
    if(message)return {message:'Part '+((catalog?.parts.find(p=>p.id===id)?.index??0)+1)+': '+message,partId:id};
   }
   return null;
  }
  return scope==='whole'&&selectedPatternIssue?{message:selectedPatternIssue,partId:null}:null;
 },[partRequest,scope,catalog,selectedPatternIssue]);
 const shownPatternIssue=physicalIssue??(selectedPatternIssue?{message:selectedPatternIssue,partId:null}:null);
 // Standard/high Rings are flat-extrusion routes and only fail once the
 // worker runs. The catalog already carries the geometry, so warn before
 // the user runs anything, using the worker's own flat-extrusion check.
 // Progressive Rings takes the general 3D route and needs no warning.
 const flatXyExtrusion=useMemo(()=>catalog?partsFormFlatXyExtrusion(catalog.parts):null,[catalog]);
 const ringsGeometryWarning=scope==='whole'&&pattern==='rings'&&!useProgressiveRings&&!selectedPatternIssue&&flatXyExtrusion===false;
 const [physical,setPhysical]=useState<{request:typeof physicalRequest;result:WorkerAssignment;blob:Blob|null;exportIssue:string|null}|null>(null);
 const currentPhysical=enabled&&!physicalIssue&&previewMode==="physical"&&physical?.request===physicalRequest?physical:null;
 useEffect(()=>{
  if(!persistenceReady||!source||!enabled||previewMode!=="physical"||scope==='part'&&!partRequest)return;
  if(physicalIssue){setPhysical(null);setError('');setPreviewStatus('');replacePreview(null);return;}
  let worker:Worker;
  try{worker=new Worker(new URL("../../lib/gradient/physicalRingsWorker.ts",import.meta.url),{type:"module"});}
  catch{setError("Physical preview worker could not start.");setPreviewStatus("");replacePreview(null);return;}
  let active=true;
  const current=()=>active&&liveRequest.current===physicalRequest;
  const fail=(message:string)=>{if(!current())return;active=false;clearTimeout(timeout);worker.terminate();setError(message);setPreviewStatus("");replacePreview(null);};
  setError("");setPhysical(null);setPreviewStatus(ownedPreview.current?"Calculating… Showing last valid preview.":"Calculating…");
  const timer=setTimeout(()=>{try{worker.postMessage(physicalRequest);}catch{fail("Physical preview request failed.");}},120);
  const timeout=setTimeout(()=>fail("Physical preview exceeded 180 seconds; reduce mesh size or steps."),180_000);
  worker.onmessage=async(e:MessageEvent<{result?:WorkerAssignment;blob:Blob|null;exportIssue:string|null;error?:string}>)=>{
   if(!current())return;
   try{
    if(e.data?.error)throw Error(e.data.error);
    if(!e.data?.result)throw Error("Physical preview returned no assignment.");
    if(e.data.blob)await validateGradientArchive(e.data.blob);
    else if(!e.data.exportIssue)throw Error("Physical export returned no 3MF archive.");
    if(!current())return;
    const group=buildPhysicalPreview(e.data.result);
    active=false;clearTimeout(timeout);worker.terminate();
    setPhysical({request:physicalRequest,result:e.data.result,blob:e.data.blob,exportIssue:e.data.exportIssue});replacePreview(group);setPreviewStatus("Preview ready.");
   }catch(e){fail(e instanceof Error?e.message:"Invalid physical preview response.");}
  };
  worker.onerror=worker.onmessageerror=()=>fail("Physical preview worker failed.");
  return()=>{active=false;clearTimeout(timer);clearTimeout(timeout);worker.terminate();};
 },[persistenceReady,source,enabled,previewMode,physicalRequest,onPreview,scope,partRequest,replacePreview,physicalIssue]);
 const assessment=printField&&enabled&&previewMode==="ideal"?assessPrintResolution(printField,Math.max(count,stops.length),mode,profile):null;
 const previewCount=mode==="smooth"?0:Math.max(count,stops.length);
 const recipes=useMemo(()=>{
  const ordered=reverse?anchors.slice().reverse().map(s=>({...s,position:1-s.position})):anchors;
  return filamentRecipes(filaments,ordered,fadeSettings?anchors.length:Math.max(count,anchors.length));
 },[filaments,anchors,count,reverse,fadeSettings]);
 useEffect(()=>{
  if(pickedPoints?.length!==2||!pickTarget.current)return;
  if(scope==='part'&&(!currentPart||pickedPoints.some(p=>p.some((v,i)=>v<currentPart.lo[i]-1e-5||v>currentPart.hi[i]+1e-5)))){cancelPick();setError('Pick both points on the selected original component.');return;}
  const a=pickedPoints[0],b=pickedPoints[1],d=b.map((v,i)=>v-a[i]) as Vec;
  const n=Math.hypot(...d);
  if(Number.isFinite(n)&&n>0)(pickTarget.current==='radial'?setRadialAxis:setAxis)(d.map(v=>v/n) as Vec);
  pickTarget.current=null;
  // Pick ownership is cancelled synchronously by source/selection/manual edits.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[pickedPoints]);
 useEffect(()=>{
  if(previewMode!=="ideal")return;
  if(!persistenceReady||!source||!enabled||scope==='part'&&!partRequest||(useProgressiveRings||fadeSettings)&&physicalIssue){setPrintField(null);setPreviewStatus("");replacePreview(null);return;}
  let worker:Worker;
  try{worker=new Worker(new URL("../../worker/gradientWorker.ts",import.meta.url),{type:"module"});}
  catch{setError("Gradient preview worker could not start.");setPreviewStatus("");replacePreview(null);return;}
  let active=true;
  const current=()=>active&&liveRequest.current===physicalRequest;
  const fail=(message:string)=>{if(!current())return;active=false;clearTimeout(timeout);worker.terminate();setError(message);setPreviewStatus("");setPrintField(null);replacePreview(null);};
  setError("");setPrintField(null);setPreviewStatus(ownedPreview.current?"Calculating… Showing last valid preview.":"Calculating…");
  const timer=setTimeout(()=>{
   try{worker.postMessage({source,...(progressiveRange?{ringRange:progressiveRange,...(physicalStl!==undefined?{physicalStl}:{})}:{}),...(partRequest?{perPart:partRequest,filaments}:{}),radialMetric:radialMetric==='legacy'?undefined:radialMetric,axis:kind==='radial'?radialAxis:axis,kind,centerOffset,rotation,reverse,stops:stops.map(s=>({position:s.position,color:[parseInt(s.color.slice(1,3),16)/255,parseInt(s.color.slice(3,5),16)/255,parseInt(s.color.slice(5,7),16)/255,1]})),count:previewCount,mode});}
   catch{fail("Gradient preview request failed.");}
  },120);
  const timeout=setTimeout(()=>fail("Gradient preview exceeded 60 seconds; reduce mesh size or steps."),60000);
  worker.onmessage=(e:MessageEvent<{mesh?:ParsedOff;smooth?:SmoothField;printField?:SmoothField;error?:string;parts?:{id:string;mesh:ParsedOff;field?:SmoothField;original?:boolean}[]}>)=>{
   if(!current())return;
   let group:Group|null=null;
   try{
    if(e.data?.error)throw Error(e.data.error);
    if(e.data?.parts?.length){group=new Group();for(const part of e.data.parts){const child=part.field?buildSmoothPreview(part.mesh,part.field):buildColoredGroupFromOff("",0x00a6ff,{...part.mesh,faces:part.mesh.faces.map(f=>({...f}))},!part.original);if(child){child.userData.gradientPartId=part.id;group.add(child);}}setPrintField(null);}
    else if(e.data?.mesh){group=e.data.smooth?buildSmoothPreview(e.data.mesh,e.data.smooth):buildColoredGroupFromOff("",0x00a6ff,e.data.mesh,true);setPrintField(e.data.smooth??e.data.printField??null);}
    if(!group||!group.children.length)throw Error("Gradient preview returned no mesh.");
    active=false;clearTimeout(timeout);worker.terminate();replacePreview(group);setPreviewStatus("Preview ready.");
   }catch(e){if(group)disposeColoredGroup(group);fail(e instanceof Error?e.message:"Invalid gradient preview response.");}
  };
  worker.onerror=worker.onmessageerror=()=>fail("Gradient preview worker failed.");
  return()=>{active=false;clearTimeout(timer);clearTimeout(timeout);worker.terminate();};
 },[persistenceReady,source,axis,radialAxis,radialMetric,kind,centerOffset,rotation,reverse,stops,previewCount,mode,enabled,previewMode,onPreview,scope,partRequest,filaments,physicalRequest,replacePreview,useProgressiveRings,progressiveRange,physicalIssue,physicalStl,fadeSettings]);
 const {exporting}=useGradientArchive({persistenceReady,source,physicalStl,enabled,physicalIssue,stepsDraftValue,scope,partRequest,previewMode,physicalRequest,liveRequest,currentPhysical,profile,onThreeMfExportChange,setError});
 const update=(i:number,patch:Partial<FilamentStop>)=>setAnchors(old=>old.map((s,j)=>i===j?{...s,...patch}:s));
 const add=()=>{
  if(anchors.length>=30)return;
  let k=0;for(let i=1;i<anchors.length-1;i++)if(anchors[i+1].position-anchors[i].position>anchors[k+1].position-anchors[k].position)k=i;
  const a=anchors[k],b=anchors[k+1];const position=(a.position+b.position)/2;
  if(!(position>a.position&&position<b.position))return;
  setAnchors([...anchors.slice(0,k+1),{position,filamentId:a.filamentId},...anchors.slice(k+1)]);
  setSelectedStop(k+1);
 };
 const remove=()=>{
  if(anchors.length<=2||selectedStop===0||selectedStop===anchors.length-1)return;
  setAnchors(old=>old.filter((_,i)=>i!==selectedStop));setSelectedStop(i=>Math.max(0,i-1));
 };
 const [filamentNotice,setFilamentNotice]=useState('');
 // Adding a filament must change the gradient visibly: give it a color
 // stop in the current config right away (stops otherwise hide under
 // Advanced settings) and say where it landed.
 const addFilament=()=>{
  const id="f"+nextFilamentId.current++;
  const inserted=anchorsWithFilamentStop(anchors,id);
  // Renumber by gradient position: the new filament takes the label of
  // where its stop landed, so labels read F1, F2, F3 along the bar.
  const ordered=filamentsInGradientOrder(
    [...filaments,{id,color:nextFilamentColor(filaments.map(f=>f.color))}],
    inserted?inserted.anchors:anchors,
  );
  const label="F"+(ordered.findIndex(f=>f.id===id)+1);
  setFilaments(ordered);
  if(inserted){
   setAnchors(inserted.anchors);setSelectedStop(inserted.index);
   setFilamentNotice(label+" added as a color stop at "+Math.round(inserted.anchors[inserted.index].position*100)+"%. Change its color above, or move/remove the stop under Advanced settings → Color stops.");
  }else{
   setFilamentNotice(label+" added. Give it a color stop under Advanced settings → Color stops to use it in the gradient.");
  }
 };
 // Why a filament cannot be removed, or null when it can. Removing a
 // filament also removes its interior color stops in the current
 // config, so adding one by mistake is one click to undo.
 const filamentRemoveBlocker=(id:string):string|null=>{
  if(filaments.length<=2)return "At least two filaments are needed";
  if(Object.entries(configs).some(([key,c])=>key!==configKey&&c.anchors.some(a=>a.filamentId===id)))
   return "Used by another gradient's color stop — remove that stop first";
  if(Object.values(unassigned).includes(id))
   return "Mapped to an original part color — change that mapping first";
  if(anchorsWithoutFilament(anchors,id)===null)
   return "Used by an end color stop — change that stop to another filament first (Advanced settings → Color stops)";
  return null;
 };
 const removeFilament=(id:string,index:number)=>{
  if(filamentRemoveBlocker(id))return;
  const rest=anchorsWithoutFilament(anchors,id);
  if(rest&&rest.length!==anchors.length){setAnchors(rest);setSelectedStop(i=>Math.min(i,rest.length-1));}
  setFilaments(old=>old.filter(f=>f.id!==id));
  setFilamentNotice("F"+(index+1)+" removed"+(rest&&rest.length!==anchors.length?" with its color stop":"")+".");
 };
 const move=(i:number,value:number)=>{
  if(i<=0||i>=anchors.length-1)return;
  const a=anchors[i-1].position,b=anchors[i+1].position,gap=Math.min(0.0001,(b-a)/4);
  update(i,{position:Math.max(a+gap,Math.min(b-gap,value))});
 };
 const barRef=useRef<HTMLDivElement>(null);
 const exportRecipes=()=>{
  if(stepsDraftValue!==undefined)return;
  const payload={format:"brepia-gradient-recipes-v1",...(partRequest?{scope:"per-part",perPart:partRequest}:{}),physicalFilaments:filaments,anchors,gradientSteps:recipes.length,recipes,kind,radialMetric,axis:kind==='radial'?radialAxis:axis,centerOffset,rotation,reverse,mode,profile,...(useProgressiveRings?{ringSpacing:'progressive'}:{}),...(progressiveRange?{ringRange:progressiveRange}:{}),...(fadeSettings?{fadeSettings}:{}),notice:"Illustrative proportions; not a slicer profile or verified physical mixing."};
  void downloadFile({content:JSON.stringify(payload,null,2),filename:title+"-gradient-recipes.json",mimeType:"application/json"});
 };
 const displayStops=reverse?stops.slice().reverse().map(s=>({...s,position:1-s.position})):stops;
 const displayAnchors=reverse?anchors.slice().reverse().map(a=>({...a,position:1-a.position})):anchors;
 const markerTextColor=(color:string)=>{const n=parseInt(color.slice(1),16);const luminance=(0.2126*(n>>16&255)+0.7152*(n>>8&255)+0.0722*(n&255))/255;return luminance>0.6?"#111":"#fff";};
 const range=progressiveRange??fullRingRange;
 const colorStrip="linear-gradient(to right,"+displayStops.map(s=>s.color+" "+(range.start+(range.end-range.start)*s.position)*100+"%").join(",")+")";
 const firstColor=displayStops[0].color,lastColor=displayStops.at(-1)!.color;
 const colorAt=(position:number)=>displayStops.reduce((best,s)=>Math.abs(s.position-position)<Math.abs(best.position-position)?s:best).color;
 return <section aria-label="Gradient controls" data-testid="gradient-panel" className="gradient-controls space-y-3 p-3 text-xs text-adam-text-primary">
 <fieldset disabled={!persistenceReady} className="min-w-0 space-y-3">
 <div data-testid="gradient-simple-intro" className="space-y-1">
 <p className="font-medium">Color gradient (advanced): paint this model in several filament colors</p>
 <p className="text-adam-neutral-300">Optional. Your model keeps its own colors until you apply a pattern here.</p>
 <ol className="list-decimal space-y-0.5 pl-4 text-adam-neutral-300">
 <li>Pick a pattern</li>
 <li>Choose your filament colors</li>
 <li>Download with Download → .3MF, or order a print</li>
 </ol>
 </div>
 <GradientPatternTiles pattern={pattern} scope={scope} currentPartIndex={currentPart?.index??0} useProgressiveRings={useProgressiveRings} usePreciseRings={usePreciseRings} hasFadeSettings={!!fadeSettings} firstColor={firstColor} lastColor={lastColor} colorAt={colorAt} onSelectPattern={selectPattern}/>
 <div data-testid="gradient-colors" className="space-y-2">
 <div className="flex items-center justify-between gap-2"><span className="font-medium">Colors</span><span className="text-adam-neutral-300">{`${filaments.length} filaments`}</span></div>
 <div className="flex flex-wrap gap-2">{filaments.map((f,i)=>{const blocker=filamentRemoveBlocker(f.id);return <div key={f.id} className="flex items-center gap-1 rounded border px-1 py-1"><label>F{i+1} <input aria-label={"Filament "+(i+1)+" color"} type="color" className="h-10 w-12 cursor-pointer" value={f.color} onChange={e=>setFilaments(old=>old.map(x=>x.id===f.id?{...x,color:e.target.value}:x))}/></label><button type="button" aria-label={"Remove filament "+(i+1)} title={blocker??("Remove filament "+(i+1)+(anchors.some(a=>a.filamentId===f.id)?" and its color stop":""))} disabled={blocker!==null} onClick={()=>removeFilament(f.id,i)}>×</button></div>;})}</div>
 <button type="button" className="rounded border px-2 py-1" disabled={filaments.length>=30} title={filaments.length>=30?"At most 30 filaments":"Add a filament with its own color stop in the gradient"} onClick={addFilament}>+ Filament</button>
 {filamentNotice&&<p role="status" data-testid="gradient-filament-notice" className="text-adam-neutral-300">{filamentNotice}</p>}

 <div role="img" aria-label={"Gradient stops: "+displayAnchors.map(a=>"F"+(filaments.findIndex(f=>f.id===a.filamentId)+1)+" at "+Math.round(a.position*100)+"%").join(", ")} data-testid="gradient-stop-markers" className="relative h-7">
 <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 rounded-sm border border-brepia-overlay-border/10" style={{background:colorStrip}}/>
 {displayAnchors.map((a,i)=>{const filamentIndex=filaments.findIndex(f=>f.id===a.filamentId);const color=filaments[filamentIndex]?.color??"#888";const left=(range.start+(range.end-range.start)*a.position)*100;return <span key={i} aria-hidden="true" className="absolute top-1/2 flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white px-0.5 text-[9px] font-bold leading-none shadow-[0_1px_4px_rgba(0,0,0,0.6)]" style={{left:`clamp(12px, ${left}%, calc(100% - 12px))`,background:color,color:markerTextColor(color)}}>F{filamentIndex+1}</span>;})}
 </div>
 </div>
 <div className="flex flex-wrap gap-2"><button className="rounded border px-2 py-1" type="button" disabled={!source} onClick={()=>{cancelPick();setEnabled(v=>!v);}}>{enabled?"Restore original":"Apply gradient"}</button>
 <button className="rounded border px-2 py-1" type="button" aria-pressed={reverse} onClick={()=>setReverse(v=>!v)}>Reverse</button>
 </div>

 {previewMode==='ideal'&&<p className="text-adam-neutral-300">Ideal reference · export uses the physical pattern.</p>}
 {error&&<p role="alert" className="text-red-400">{/self-intersect|manifold|surface/i.test(error) ? "This pattern does not work on this model shape and could give a faulty print. Choose another pattern, or restore the original colors below." : error}</p>}
  {storageNotice&&<p role="status">{storageNotice}</p>}
 {sourceNotice&&<p role="status">{sourceNotice}</p>}
 {enabled&&<p role="status" aria-live="polite" data-testid="gradient-preview-status">{previewStatus}</p>}
 <div className="space-y-1" data-testid="physical-gradient-status" aria-live="polite">
 {shownPatternIssue&&<div data-testid="physical-pattern-recovery">
 <p role="alert" data-testid={kind==='radial'&&radialMetric!=='legacy'&&pattern!=='dither'?'radial-pattern-recovery':undefined}>{shownPatternIssue.message}</p>
 {physicalIssue?.partId&&physicalIssue.partId!==selectedPart?<button type="button" onClick={()=>{cancelPick();setSelectedPart(physicalIssue.partId!);setSelectedStop(0);}}>Select part with issue</button>:<div className="flex flex-wrap gap-2">
 {pattern!=='rings'&&!physicalPatternIssue(patternOptions('rings'))&&<button type="button" onClick={()=>setPattern('rings')}>Use Rings</button>}
 {mode!=='smooth'&&!physicalPatternIssue({...physicalRequest.options,mode:'smooth'})&&<button type="button" onClick={()=>setMode('smooth')}>Use Smooth</button>}
 <button type="button" onClick={()=>setPattern('dither')}>Use Spatial Dither</button>
 </div>}
 </div>}

 {ringsGeometryWarning&&<div data-testid="rings-geometry-warning" className="space-y-1">
 <p role="status" className="text-brepia-warning">This model is not a flat XY extrusion, so standard/high Rings will fail. Progressive Rings uses the general 3D route instead.</p>
 <button type="button" className="rounded border px-2 py-1" onClick={()=>setRingPrecision('progressive')}>Use Progressive Rings</button>
 </div>}
 {currentPhysical&&currentPhysical.result.warnings.length>0&&<p className="text-brepia-warning" data-testid="physical-warning-summary">{currentPhysical.result.warnings.length} print-width adjustment{currentPhysical.result.warnings.length===1?'':'s'} · see Advanced settings.</p>}
 {currentPhysical?.exportIssue&&<p role="alert" className="text-brepia-warning">{currentPhysical.exportIssue}</p>}
 </div>
 {assessment?.valid&&assessment.risk&&<p role="status" className="text-brepia-warning">Narrow color bands; check in slicer.</p>}
 {enabled&&<p className="text-adam-neutral-300" data-testid="gradient-shared-export">{exporting?"Preparing 3MF…":"Use Export → .3MF to save the physical gradient."}</p>}
 <details className="rounded border border-brepia-overlay-border/15 p-2" data-testid="gradient-advanced"><summary className="cursor-pointer py-1 font-medium">Advanced settings</summary><div className="mt-2 space-y-3 min-w-0">
 <GradientRangeAndFadeControls progressiveRange={progressiveRange} range={range} fadeSettings={fadeSettings} lineWidth={profile.lineWidth} fadeLineCount={currentPhysical?.result.fadeLineCount} pattern={pattern} onUpdateRange={updateRange} updateConfig={updateConfig}/>
 <label className="flex items-center gap-2">Type <select aria-label="Gradient type" value={kind} onChange={e=>{cancelPick();setKind(e.target.value as typeof kind);}}><option value="linear">Linear</option><option value="radial">Radial</option><option value="circular">Circular</option></select></label>
 <label>Scope <select aria-label="Gradient scope" value={scope} onChange={e=>{cancelPick();setScope(e.target.value as typeof scope);setSelectedStop(0);}}><option value="whole">Whole model</option><option value="part" disabled={!catalog}>Per part</option></select></label>
 {scope==='part'&&<div data-testid="per-part-controls">
 <p>Assign each component; unassigned parts keep original colors.</p>
 <label>Part <select aria-label="Gradient part" value={selectedPart} disabled={!catalog} onChange={e=>{cancelPick();setSelectedPart(e.target.value);setSelectedStop(0);}}>{catalog?.parts.map(p=><option key={p.id} value={p.id}>Part {p.index+1}{assigned.includes(p.id)?' — assigned':' — original'}</option>)}</select></label>
 {currentPart&&<><p data-testid="gradient-part-bounds">Local bounds: {currentPart.lo.join(', ')} → {currentPart.hi.join(', ')} mm.</p>{currentPart.issue&&<p role="alert">{currentPart.issue}</p>}</>}
 <button type="button" disabled={!currentPart||!!currentPart.issue} onClick={()=>{cancelPick();setAssigned(old=>old.includes(selectedPart)?old:[...old,selectedPart]);setConfigs(old=>({...old,[selectedPart]:old[selectedPart]??freshConfig}));setEnabled(true);}}>Assign selected gradient</button>
 <button type="button" disabled={!currentPart} onClick={()=>{cancelPick();setAssigned(old=>old.filter(id=>id!==selectedPart));setConfigs(old=>({...old,[selectedPart]:freshConfig}));setSelectedStop(0);}}>Reset selected gradient</button>
 <p>{assigned.length} assigned. Map each original color to a real filament for physical export.</p>
 {catalog?.parts.filter(p=>!assigned.includes(p.id)).flatMap(p=>p.originalColors.map((color,i)=><label className="block" key={mappingKey(p.id,color)}>Part {p.index+1} original {color==='uncolored'?'uncolored':color} <select aria-label={'Part '+(p.index+1)+' original color '+(i+1)+' filament'} value={unassigned[mappingKey(p.id,color)]??''} onChange={e=>setUnassigned(old=>({...old,[mappingKey(p.id,color)]:e.target.value}))}><option value="">Choose real filament</option>{filaments.map((f,i)=><option key={f.id} value={f.id}>F{i+1} {f.color}</option>)}</select></label>))}
 </div>}

 <div className="flex flex-wrap gap-2"> {kind!=="radial"&&(["X","Y","Z"] as const).map((a,i)=><button type="button" key={a} aria-pressed={axis[i]===1&&axis.every((n,j)=>j===i||n===0)} className="rounded border px-2 py-1" onClick={()=>{cancelPick();setAxis([i===0?1:0,i===1?1:0,i===2?1:0]);}}>{a}</button>)}
</div>
 <label className="flex items-center gap-2">Preview <select aria-label="Gradient preview" value={previewMode} onChange={e=>setPreviewMode(e.target.value as typeof previewMode)}><option value="physical">Physical</option><option value="ideal">Ideal · reference only</option></select></label>
 <label>Physical pattern <select aria-label="Physical pattern" value={pattern} onChange={e=>setPattern(e.target.value as typeof pattern)}><option value="rings" disabled={!!physicalPatternIssue(patternOptions('rings'))}>Rings</option><option value="lines" disabled={!!physicalPatternIssue(patternOptions('lines'))}>Physical Bands (Lines)</option><option value="dither">Spatial Dither</option></select></label>
 {scope==='whole'&&pattern==='rings'&&<label>Ring precision <select aria-label="Ring precision" value={useProgressiveRings?'progressive':preciseRings?'high':'standard'} onChange={e=>setRingPrecision(e.target.value)}><option value="standard">Standard</option><option value="high">High · 0.05 mm (Orca)</option><option value="progressive">High · Progressive Rings</option></select></label>}
 {usePreciseRings&&<p>{fadeSettings?"Closed material volumes through the model.":"Orca facet paint; preserves the base mesh."} Verify toolpaths in your slicer.</p>}

 <details className="rounded border border-brepia-overlay-border/15 p-2"><summary className="cursor-pointer font-medium">Color stops · {anchors.length}</summary>
 <div className="px-3 py-1">
 <div ref={barRef} data-testid="gradient-stop-bar" className="relative h-10 select-none">
 <div className="absolute inset-x-0 top-2 h-4 rounded" style={{background:"linear-gradient(to right,"+stops.map(s=>s.color+" "+s.position*100+"%").join(",")+")"}}/>
 {stops.map((s,i)=><button key={i} type="button" aria-label={"Select gradient stop "+(i+1)+", filament F"+(filaments.findIndex(f=>f.id===anchors[i].filamentId)+1)+", "+Math.round(s.position*100)+"%"} aria-pressed={selectedStop===i} className="absolute top-4 flex h-6 min-w-6 touch-none items-center justify-center rounded border-2 border-white px-0.5 text-[9px] font-bold leading-none shadow" style={{left:s.position*100+"%",transform:"translateX(-50%)",background:s.color,color:markerTextColor(s.color),zIndex:selectedStop===i?3:1}} onPointerDown={e=>{setSelectedStop(i);e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId)||!barRef.current)return;const rect=barRef.current.getBoundingClientRect();if(rect.width>0)move(i,(e.clientX-rect.left)/rect.width);}} onClick={()=>setSelectedStop(i)}>F{filaments.findIndex(f=>f.id===anchors[i].filamentId)+1}</button>)}
 </div>
 </div>
 <div className="flex flex-wrap items-center gap-2"><label>Stop <select aria-label="Selected gradient stop" value={selectedStop} onChange={e=>setSelectedStop(Number(e.target.value))}>{anchors.map((s,i)=><option key={i} value={i}>{i+1} ({Math.round(s.position*100)}%)</option>)}</select></label>
 <label>Filament <select aria-label="Stop filament" value={anchors[selectedStop].filamentId} onChange={e=>update(selectedStop,{filamentId:e.target.value})}>{filaments.map((f,i)=><option key={f.id} value={f.id}>F{i+1} {f.color}</option>)}</select></label>
 <label>Position % <input aria-label="Stop position percent" className="w-16" type="number" step="0.1" min="0" max="100" disabled={selectedStop===0||selectedStop===anchors.length-1} value={Number((anchors[selectedStop].position*100).toFixed(3))} onChange={e=>move(selectedStop,Number(e.target.value)/100)}/></label>
 <button type="button" aria-label="Remove selected stop" disabled={selectedStop===0||selectedStop===anchors.length-1} onClick={remove}>Remove stop</button></div>
 <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={stops.length>=30} onClick={add}>+ Stop</button><select aria-label="Gradient transition" value={mode} onChange={e=>{const next=e.target.value as "smooth"|"step";setStepsDraft(null);updateConfig(()=>next==="step"&&pattern==="lines"?{mode:next,fadeSettings:undefined,ringRange:undefined}:{mode:next});}}><option value="smooth">Smooth</option><option value="step">Stepped</option></select>{!fadeSettings&&<label>Gradient steps <input aria-label="Gradient steps" type="number" min={stops.length} max={30} value={stepsDraftValue??Math.max(count,stops.length)} onChange={e=>updateSteps(e.target.value)} onBlur={()=>setStepsDraft(null)} className="w-12"/></label>}</div>

 </details>
 <p className="text-adam-neutral-300">{`${filaments.length} selected real spools`} · up to 16 archive slots. Printer capacity depends on your actual hardware/profile.</p>
 {currentPhysical&&<><p>{currentPhysical.result.mesh.faces.length.toLocaleString("en-US")} triangles · {currentPhysical.result.recipes.length} recipe zones · nominal minimum band {currentPhysical.result.minimumNominalWidth.toFixed(3)} mm · {'materialVolumes' in currentPhysical.result?'through-volume material parts '+currentPhysical.result.materialVolumes.length+' · boundary tolerance '+currentPhysical.result.volumeProof.boundaryTolerance.toFixed(4):'facePaintCodes' in currentPhysical.result?'paint tolerance '+currentPhysical.result.paintTolerance.toFixed(3):'maximum mesh edge '+currentPhysical.result.maxEdge.toFixed(3)} mm.</p>
 {currentPhysical.result.warnings.map((w,i)=><p key={i} className="text-brepia-warning" data-testid="physical-recipe-warning">{w}</p>)}
</>}
 {previewMode==="ideal"&&<p>Ideal is a visual reference. Print export always uses the selected physical pattern and real spools.</p>}

 {previewMode==="physical"&&pattern==="lines"&&<p>{fadeSettings?"Through-volume material bands on a closed flat XY model.":"Surface paint on a closed flat XY model, without separate material volumes. Stepped uses X and two filaments."} Contours and holes can leave fragments narrower than the nominal width; check slicer toolpaths.</p>}
 <div className="space-y-1" data-testid="gradient-width-controls">
 <p>Calculation presets. Use your slicer’s actual line width.</p>
 <div className="flex flex-wrap items-center gap-2">
 <label>Nozzle preset <select aria-label="Nozzle preset" value={matchingNozzlePreset(profile)} onChange={e=>setProfile(old=>withNozzlePreset(old,e.target.value))}><option value="custom">Custom</option>{nozzlePresets.map(p=><option key={p.nozzle} value={p.nozzle.toFixed(2)}>{p.nozzle.toFixed(2)} mm · width {p.lineWidth.toFixed(2)} mm</option>)}</select></label>
 {([["nozzle","Nozzle diameter"],["lineWidth","Line width"]] as const).map(([key,label])=><label key={key}>{label} (mm) <input className="w-16 rounded border" type="number" aria-label={label} min="0.01" step="0.01" value={profile[key]||""} onChange={e=>setProfile(old=>({...old,[key]:Number(e.target.value)}))}/></label>)}
 </div>
 {steppedBands&&<><label>Minimum band <select aria-label="Minimum band factor" value={minimumBandWidthFactor??1} onChange={e=>setMinimumBandWidthFactor(Number(e.target.value) as BandWidthFactor)}>{bandWidthFactors.map(f=><option key={f} value={f}>{f.toFixed(2)}×{f===0.75?' · Experimental':f===1?' · Default':f===2?' · Conservative':''}</option>)}</select></label><p>Nominal minimum: {((minimumBandWidthFactor??1)*profile.lineWidth).toFixed(3)} mm · factor × actual extrusion line width. Actual slicing is still necessary.</p>{minimumBandWidthFactor===0.75&&<p role="alert">0.75× is experimental; nominal widths below one extrusion line do not establish printability. Inspect actual slicer toolpaths.</p>}</>}
 {!steppedBands&&!fadeSettings&&<p>Nominal minimum: {(2*Math.max(profile.nozzle,profile.lineWidth)).toFixed(3)} mm{pattern==='dither'&&' · default pitch: '+(4*Math.max(profile.nozzle,profile.lineWidth)).toFixed(3)+' mm'}.</p>}
 {pattern==='dither'&&ditherPitch!==null&&ditherPitch<2*Math.max(profile.nozzle,profile.lineWidth)&&<p role="alert">Explicit dither pitch is below the nominal minimum for this width. Pitch is retained; choose a compatible pitch to generate a physical result.</p>}
 </div>
 {(kind!=="radial"||radialMetric==="cylindrical")&&<div className="flex flex-wrap items-center gap-2"><button type="button" aria-pressed={pickedPoints!==null&&pickedPoints.length<2} className={"rounded border px-2 py-1 "+(pickedPoints!==null&&pickedPoints.length<2?"border-adam-blue bg-adam-blue/20":"")} disabled={!source||scope==='part'&&(!currentPart||!!currentPart.issue)} onClick={startPick}>Pick direction</button>{pickedPoints!==null&&pickedPoints.length<2&&<button type="button" onClick={cancelPick}>Cancel</button>}<span role="status" data-testid="gradient-pick-status">{pickedPoints===null?"":pickedPoints.length===2?"2/2 points selected":pickedPoints.length===1?"1/2 — select second point":"0/2 — select first point"}</span></div>}
 {kind!=="radial"&&<div className="flex flex-wrap items-center gap-2"><span>Direction</span>{(["X","Y","Z"] as const).map((label,i)=><label key={label}>{label} <input className="w-14" aria-label={"Direction "+label} type="number" step="0.1" value={axis[i]} onChange={e=>{cancelPick();setAxis(v=>v.map((x,j)=>j===i?Number(e.target.value):x) as Vec);}}/></label>)}</div>}
 {kind==="radial"&&<><label>Radial distance <select aria-label="Radial distance" value={radialMetric} onChange={e=>{cancelPick();setRadialMetric(e.target.value as typeof radialMetric);}}><option value="legacy">Legacy default</option><option value="spherical">Spherical</option><option value="cylindrical">Cylindrical</option></select></label>{radialMetric==="cylindrical"&&<div>Radial axis {(["X","Y","Z"] as const).map((label,i)=><label key={label}>{label} <input className="w-14" aria-label={"Radial axis "+label} type="number" step="0.1" value={radialAxis[i]} onChange={e=>{cancelPick();setRadialAxis(v=>v.map((x,j)=>j===i?Number(e.target.value):x) as Vec);}}/></label>)}</div>}</>}

 {kind!=="linear"&&<div className="flex flex-wrap items-center gap-2"><span>Center offset (mm)</span>{(["X","Y","Z"] as const).map((label,i)=><label key={label}>{label} <input className="w-14" aria-label={"Center offset "+label} type="number" step="0.5" value={centerOffset[i]} onChange={e=>setCenterOffset(v=>v.map((x,j)=>j===i?Number(e.target.value):x) as Vec)}/></label>)}</div>}
 {kind==="circular"&&<label>Rotation (°) <input className="w-20" aria-label="Gradient rotation" type="number" step="1" value={rotation} onChange={e=>setRotation(Number(e.target.value))}/></label>}
 {previewMode==="physical"&&<> <label hidden={pattern!=="dither"}>Dither pitch (mm) <input aria-label="Dither pitch" type="number" min={2*Math.max(profile.nozzle,profile.lineWidth)} step="0.1" value={ditherPitch??4*Math.max(profile.nozzle,profile.lineWidth)} onChange={e=>setDitherPitch(Number(e.target.value))} className="w-20"/> (default: 4 × max nozzle/line width)</label> <p className="text-brepia-warning">Nominal band widths and geometric resolution do not establish printability. Layer height limits vertical resolution; inspect oblique transitions and slicer paint propagation. Verify actual toolpaths before printing.</p> <table className="w-full text-left" aria-label="Physical gradient support"><thead><tr><th>Pattern / field</th><th>Source geometry / direction</th><th>Transition</th></tr></thead><tbody>
 <tr><td>Rings / Radial</td><td>Closed flat XY extrusion</td><td>Smooth</td></tr>
 <tr><td>Physical Bands (Lines) / Linear</td><td>Closed flat XY extrusion / nonzero XY</td><td>Smooth; Stepped: X, two filaments</td></tr>
 <tr><td>Spatial Dither / Linear</td><td>Closed oriented 3D mesh / finite nonzero XYZ</td><td>Smooth, Stepped</td></tr>
 <tr><td>Spatial Dither / Radial</td><td>Closed oriented 3D mesh / spherical or cylindrical XYZ; legacy flat XY radius</td><td>Smooth, Stepped</td></tr>
 <tr><td>Spatial Dither / Circular</td><td>Closed oriented 3D mesh / XYZ axis</td><td>Smooth, Stepped</td></tr>
 </tbody></table>
 <p>Recipes describe surface paint area. Gradient steps sets the number of spool-mix recipes; explicit stops remain pure anchors. Whole occupied patches represent intermediate recipes. Verify small features and transitions in the slicer.</p>
</>}
 {kind==='radial'&&<p>Existing default: ideal uses spherical distance; physical flat XY uses XY radius, general 3D Spatial Dither uses spherical distance. Rings requires legacy distance and a flat XY extrusion. Select an explicit distance for matching ideal and physical fields. Radial rotation has no effect.</p>}
 <details className="rounded border border-brepia-overlay-border/15 p-2"><summary className="cursor-pointer font-medium">Print resolution (advisory)</summary>
 <details className="mt-2"><summary>Vertical calculation (optional)</summary><label>Layer height (mm) <input className="w-16 rounded border" type="number" aria-label="Layer height" min="0.01" step="0.01" value={profile.layerHeight||""} onChange={e=>setProfile(old=>({...old,layerHeight:Number(e.target.value)}))}/></label><p>Slicer sets the actual print layer height. This retained value informs vertical calculations; XY band geometry does not use it.</p></details>
 <p className="mt-1 text-adam-neutral-300">Assumes the model is printed in its current XYZ orientation. Slicer settings are not changed.</p>
 {assessment?.valid?<div data-testid="gradient-print-assessment" className="mt-1" aria-live="polite">
 <p>Palette: {assessment.paletteCount} colors. {assessment.minBand!==null&&"Narrowest nominal band: "+assessment.minBand.toFixed(3)+" mm. "}Reference: {assessment.reference.toFixed(3)} mm.</p>
 {assessment.risk&&<p data-testid="gradient-print-warning" className="text-red-400">Some nominal color bands are narrower than the print resolution estimate. Colors retained; check in slicer.</p>}
 {assessment.nonlinear&&<p className="text-brepia-warning">{assessment.circular?"Circular bands narrow near the axis; a global minimum cannot be guaranteed.":"Radial band width varies across the surface."} Verify local color features in the slicer.</p>}
 </div>:assessment&&!assessment.valid?<p className="text-red-400">Enter positive print dimensions.</p>:null}
 </details> <details className="rounded border border-brepia-overlay-border/15 p-2"><summary className="cursor-pointer font-medium" data-testid="gradient-recipe-summary">{`${filaments.length} physical filaments · ${recipes.length} recipe steps`}</summary>
 <div className="space-y-1">{recipes.map((r,i)=><div key={i} className="flex gap-2 items-center"><span className="inline-block h-4 w-4 rounded border" style={{background:"rgb("+r.estimatedRgb.map(Math.round).join(",")+")"}}/><span>{Math.round(r.position*100)}%: {Object.entries(r.weights).map(([id,w])=>"F"+(filaments.findIndex(f=>f.id===id)+1)+" "+(w*100).toFixed(1)+"%").join(" / ")}</span></div>)}</div>
 <button type="button" className="rounded border px-2 py-1" disabled={stepsDraftValue!==undefined} onClick={exportRecipes}>Export mix recipes JSON</button>
 <p>Surface paint proportions; not native filament mixing.</p></details>
  <p>Import geometry and paint into your actual printer profile; keep your printer and filament settings. This archive contains no printer profile or printer G-code. Verify assigned tools and slice before printing.</p>
 </div></details>

 {!source&&<p role="status">Color mesh unavailable. Disable Fast STL preview.</p>}
 </fieldset></section>;
}
