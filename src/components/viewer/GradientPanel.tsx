import {mappingKey,type PartCatalog,type PartRequest} from "@/lib/gradient/perPart";
import type {Dispatch,SetStateAction} from "react";
import {buildPhysicalPreview} from "@/lib/gradient/physicalPreview";
import type {PhysicalAssignment,PhysicalRingsOptions} from "@/lib/gradient/physicalRings";
import {buildSmoothPreview} from "@/lib/gradient/smoothPreview";
import type {SmoothField} from "@/lib/gradient/smoothField";
import {useEffect,useMemo,useRef,useState} from "react";
import {filamentRecipes,type PhysicalFilament,type FilamentStop} from "@/lib/gradient/filamentRecipes";
import {assessPrintResolution} from "@/lib/gradient/printResolution";
import {Group} from "three";
import {buildColoredGroupFromOff,disposeColoredGroup} from "@/utils/coloredOffMesh";
import type {ParsedOff} from "@/utils/offParser";
type Vec=[number,number,number];
const defaultFilaments:PhysicalFilament[]=[{id:"f1",color:"#ff3050"},{id:"f2",color:"#3060ff"}];
const defaults:FilamentStop[]=[{position:0,filamentId:"f1"},{position:1,filamentId:"f2"}];
const initialConfig={anchors:defaults,axis:[1,0,0] as Vec,radialMetric:'legacy' as 'legacy'|'spherical'|'cylindrical',radialAxis:[0,0,1] as Vec,kind:'linear' as 'linear'|'radial'|'circular',centerOffset:[0,0,0] as Vec,rotation:0,reverse:false,count:8,mode:'smooth' as 'smooth'|'step',pattern:'rings' as PhysicalRingsOptions['pattern'],ditherPitch:null as number|null};
type Config=typeof initialConfig;
export function GradientPanel({source,onPreview,title,pickedPoints,onStartPick,onCancelPick}:{source:Blob|undefined;onPreview:(group:Group|null)=>void;title:string;pickedPoints:Vec[]|null;onStartPick:(bounds?:{lo:Vec;hi:Vec})=>void;onCancelPick:()=>void}){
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
 const [mode,setMode]=configState('mode');
 const [enabled,setEnabled]=useState(false);
 const [previewMode,setPreviewMode]=useState<"ideal"|"physical">("ideal");
 const [pattern,setPattern]=configState('pattern');
 const [ditherPitch,setDitherPitch]=configState('ditherPitch');
 const [error,setError]=useState("");
 const [exporting,setExporting]=useState(false);
 const [profile,setProfile]=useState({nozzle:0.4,lineWidth:0.42,layerHeight:0.2});
 const [printField,setPrintField]=useState<SmoothField|null>(null);
 useEffect(()=>{
  let active=true;
  pickTarget.current=null;onCancelPick();setCatalogState(null);setSelectedPart('');setSelectedStop(0);setAssigned([]);setUnassigned({});
  setConfigs(old=>({whole:old.whole}));
  if(catalogState)setSourceNotice('Source changed: per-part assignments and original-color mappings were reset. Select and assign parts again.');
  if(!source)return;
  const worker=new Worker(new URL('../../lib/gradient/physicalRingsWorker.ts',import.meta.url),{type:'module'});
  worker.onmessage=(e:MessageEvent<{catalog?:PartCatalog;error?:string}>)=>{if(!active)return;worker.terminate();if(e.data.catalog){setCatalogState({source,catalog:e.data.catalog});setSelectedPart(e.data.catalog.parts[0]?.id??'');}else setSourceNotice(e.data.error??'Cannot identify connected parts.');};
  worker.onerror=()=>{if(active)setSourceNotice('Cannot identify connected parts. Whole model mode remains available.');worker.terminate();};
  worker.postMessage({source,catalogOnly:true});
  return()=>{active=false;worker.terminate();};
  // Only an actual input change invalidates source-relative component ownership.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[source]);
 const partRequest=useMemo<PartRequest|undefined>(()=>scope==='part'&&catalog?{sourceKey:catalog.sourceKey,assignments:Object.fromEntries(assigned.filter(id=>catalog.parts.some(p=>p.id===id)).map(id=>{
  const c=configs[id]??freshConfig;
  return [id,{filaments,stops:c.anchors,steps:Math.max(c.count,c.anchors.length),kind:c.kind,pattern:c.pattern,radialMetric:c.radialMetric==='legacy'?undefined:c.radialMetric,axis:c.kind==='radial'?c.radialAxis:c.axis,rotation:c.rotation,mode:c.mode,centerOffset:c.centerOffset,reverse:c.reverse,profile,ditherPitch:c.ditherPitch??4*Math.max(profile.nozzle,profile.lineWidth)}];
 })),unassigned}:undefined,[scope,catalog,assigned,configs,filaments,profile,unassigned,freshConfig]);
 const physicalRequest=useMemo(()=>({source,title,...(partRequest?{perPart:partRequest}:{}),options:{filaments,stops:anchors,steps:Math.max(count,anchors.length),kind,pattern,radialMetric:radialMetric==='legacy'?undefined:radialMetric,axis:kind==='radial'?radialAxis:axis,rotation,mode,centerOffset,reverse,profile,ditherPitch:ditherPitch??4*Math.max(profile.nozzle,profile.lineWidth)} satisfies PhysicalRingsOptions & {ditherPitch:number;rotation:number}}),[source,title,filaments,anchors,count,kind,pattern,axis,radialAxis,radialMetric,rotation,mode,centerOffset,reverse,profile,ditherPitch,partRequest]);
 const liveRequest=useRef(physicalRequest);liveRequest.current=physicalRequest;
 const [physical,setPhysical]=useState<{request:typeof physicalRequest;result:PhysicalAssignment;blob:Blob|null;exportIssue:string|null}|null>(null);
 const currentPhysical=enabled&&previewMode==="physical"&&physical?.request===physicalRequest?physical:null;
 useEffect(()=>{
  if(!source||!enabled||previewMode!=="physical"||scope==='part'&&!partRequest)return;
  const worker=new Worker(new URL("../../lib/gradient/physicalRingsWorker.ts",import.meta.url),{type:"module"});
  let group:Group|null=null;let active=true;
  setError("");setPhysical(null);
  const timer=setTimeout(()=>worker.postMessage(physicalRequest),120);
  const timeout=setTimeout(()=>{worker.terminate();setError("Physical preview exceeded 60 seconds; reduce mesh size or steps.");onPreview(null);},60000);
  worker.onmessage=(e:MessageEvent<{result?:PhysicalAssignment;blob:Blob|null;exportIssue:string|null;error?:string}>)=>{
   if(!active||liveRequest.current!==physicalRequest)return;clearTimeout(timeout);worker.terminate();
   if(e.data.error){setError(e.data.error);onPreview(null);return;}
   if(e.data.result){group=buildPhysicalPreview(e.data.result);setPhysical({request:physicalRequest,result:e.data.result,blob:e.data.blob,exportIssue:e.data.exportIssue});onPreview(group);}
  };
  worker.onerror=()=>{if(!active||liveRequest.current!==physicalRequest)return;clearTimeout(timeout);worker.terminate();setError("Physical preview worker failed.");onPreview(null);};
  return()=>{active=false;clearTimeout(timer);clearTimeout(timeout);worker.terminate();setPhysical(null);onPreview(null);if(group)disposeColoredGroup(group);};
 },[source,enabled,previewMode,physicalRequest,onPreview,scope,partRequest]);
 const exportPhysical=()=>{
  if(!currentPhysical?.blob)return;
  const url=URL.createObjectURL(currentPhysical.blob),a=document.createElement("a");
  a.href=url;a.download=title+"-physical-"+(scope==='part'?'parts':pattern)+".3mf";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const assessment=printField&&enabled&&previewMode==="ideal"?assessPrintResolution(printField,Math.max(count,stops.length),mode,profile):null;
 const previewCount=mode==="smooth"?0:Math.max(count,stops.length);
 const recipes=useMemo(()=>{
  const physicalDither=previewMode==="physical"&&pattern==="dither";
  const ordered=physicalDither&&reverse?anchors.slice().reverse().map(s=>({...s,position:1-s.position})):anchors;
  return filamentRecipes(filaments,ordered,physicalDither&&mode==="step"?anchors.length:Math.max(count,anchors.length));
 },[filaments,anchors,count,previewMode,pattern,reverse,mode]);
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
  if(!source||!enabled||scope==='part'&&!partRequest){setPrintField(null);onPreview(null);return;}
  const worker=new Worker(new URL("../../worker/gradientWorker.ts",import.meta.url),{type:"module"});
  let group:Group|null=null;let active=true;
  const timer=setTimeout(()=>{
   setError("");setPrintField(null);
   worker.postMessage({source,...(partRequest?{perPart:partRequest,filaments}:{}),radialMetric:radialMetric==='legacy'?undefined:radialMetric,axis:kind==='radial'?radialAxis:axis,kind,centerOffset,rotation,reverse,stops:stops.map(s=>({position:s.position,color:[parseInt(s.color.slice(1,3),16)/255,parseInt(s.color.slice(3,5),16)/255,parseInt(s.color.slice(5,7),16)/255,1]})),count:previewCount,mode,title,exportFile:false});
  },120);
  worker.onmessage=(e:MessageEvent<{mesh?:ParsedOff;smooth?:SmoothField;printField?:SmoothField;error?:string;parts?:{id:string;mesh:ParsedOff;field?:SmoothField;original?:boolean}[]}>)=>{
   if(!active||liveRequest.current!==physicalRequest)return;
   if(e.data.error){setError(e.data.error);onPreview(null);return;}
   if(e.data.parts){group=new Group();for(const part of e.data.parts){const child=part.field?buildSmoothPreview(part.mesh,part.field):buildColoredGroupFromOff("",0x00a6ff,{...part.mesh,faces:part.mesh.faces.map(f=>({...f}))},!part.original);if(child){child.userData.gradientPartId=part.id;group.add(child);}}setPrintField(null);onPreview(group);}
   if(e.data.mesh){setPrintField(e.data.smooth??e.data.printField??null);group=e.data.smooth?buildSmoothPreview(e.data.mesh,e.data.smooth):buildColoredGroupFromOff("",0x00a6ff,e.data.mesh,true);onPreview(group);}
   worker.terminate();
  };
  worker.onerror=()=>{if(!active||liveRequest.current!==physicalRequest)return;setError("Gradient worker failed.");onPreview(null);worker.terminate();};
  return()=>{active=false;clearTimeout(timer);worker.terminate();onPreview(null);if(group)disposeColoredGroup(group);};
 },[source,axis,radialAxis,radialMetric,kind,centerOffset,rotation,reverse,stops,previewCount,mode,title,enabled,previewMode,onPreview,scope,partRequest,filaments,physicalRequest]);
 const exportJob=useRef<Worker|null>(null);
 const exportTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{if(exportTimer.current)clearTimeout(exportTimer.current);exportJob.current?.terminate();exportJob.current=null;setExporting(false);},[physicalRequest]);
 const exportFile=()=>{
  if(!source||exporting)return;
  setExporting(true);setError("");
  const worker=new Worker(new URL("../../worker/gradientWorker.ts",import.meta.url),{type:"module"});
  exportJob.current=worker;
  const timer=setTimeout(()=>{worker.terminate();setExporting(false);setError("Gradient export timed out.");},60000);
  exportTimer.current=timer;
  const done=()=>{clearTimeout(timer);exportTimer.current=null;worker.terminate();setExporting(false);};
  worker.onmessage=(e:MessageEvent<{blob?:Blob;error?:string}>)=>{
   if(exportJob.current!==worker||liveRequest.current!==physicalRequest)return;done();exportJob.current=null;if(e.data.error){setError(e.data.error);return;}
   if(e.data.blob){const url=URL.createObjectURL(e.data.blob);const a=document.createElement("a");a.href=url;a.download=title+"-gradient.3mf";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  };
  worker.onerror=()=>{if(exportJob.current!==worker||liveRequest.current!==physicalRequest)return;done();exportJob.current=null;setError("Gradient export failed.");};
  worker.postMessage({source,...(partRequest?{perPart:partRequest,filaments}:{}),radialMetric:radialMetric==='legacy'?undefined:radialMetric,axis:kind==='radial'?radialAxis:axis,kind,centerOffset,rotation,reverse,stops:stops.map(s=>({position:s.position,color:[parseInt(s.color.slice(1,3),16)/255,parseInt(s.color.slice(3,5),16)/255,parseInt(s.color.slice(5,7),16)/255,1]})),count:Math.max(count,stops.length),mode,title,exportFile:true});
 };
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
 const move=(i:number,value:number)=>{
  if(i<=0||i>=anchors.length-1)return;
  const a=anchors[i-1].position,b=anchors[i+1].position,gap=Math.min(0.0001,(b-a)/4);
  update(i,{position:Math.max(a+gap,Math.min(b-gap,value))});
 };
 const barRef=useRef<HTMLDivElement>(null);
 const exportRecipes=()=>{
  const payload={format:"brepia-gradient-recipes-v1",...(partRequest?{scope:"per-part",perPart:partRequest}:{}),physicalFilaments:filaments,anchors,gradientSteps:recipes.length,recipes,kind,radialMetric,axis:kind==='radial'?radialAxis:axis,centerOffset,rotation,reverse,mode,profile,notice:"Illustrative proportions; not a slicer profile or verified physical mixing."};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=title+"-gradient-recipes.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 return <details className="z-10 shrink-0 border-t border-white/15 bg-adam-neutral-800 text-adam-text-primary" data-testid="gradient-panel">
 <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Gradient Colors</summary>
 <div className="max-h-48 space-y-2 overflow-auto px-3 pb-3 text-xs">
 <label>Gradient scope <select aria-label="Gradient scope" value={scope} onChange={e=>{cancelPick();setScope(e.target.value as typeof scope);setSelectedStop(0);}}><option value="whole">Whole model</option><option value="part">Per part</option></select></label>
 {sourceNotice&&<p role="status">{sourceNotice}</p>}
 {scope==='part'&&<div data-testid="per-part-controls">
 <p>Parts are existing OFF edge-connected components. Bounds and directions use original model coordinates. Whole model settings are retained. Assign each part explicitly; reload persistence is a later step.</p>
 <label>Part <select aria-label="Gradient part" value={selectedPart} disabled={!catalog} onChange={e=>{cancelPick();setSelectedPart(e.target.value);setSelectedStop(0);}}>{catalog?.parts.map(p=><option key={p.id} value={p.id}>Part {p.index+1}{assigned.includes(p.id)?' — assigned':' — original'}</option>)}</select></label>
 {currentPart&&<><p data-testid="gradient-part-bounds">Local bounds: {currentPart.lo.join(', ')} → {currentPart.hi.join(', ')} mm. Center offsets are relative to this part's bounds.</p>{currentPart.issue&&<p role="alert">{currentPart.issue}</p>}</>}
 <button type="button" disabled={!currentPart||!!currentPart.issue} onClick={()=>{cancelPick();setAssigned(old=>old.includes(selectedPart)?old:[...old,selectedPart]);setConfigs(old=>({...old,[selectedPart]:old[selectedPart]??freshConfig}));setEnabled(true);}}>Assign selected gradient</button>
 <button type="button" disabled={!currentPart} onClick={()=>{cancelPick();setAssigned(old=>old.filter(id=>id!==selectedPart));setConfigs(old=>({...old,[selectedPart]:freshConfig}));setSelectedStop(0);}}>Reset selected gradient</button>
 <p>{assigned.length} assigned components. Unassigned parts keep their original preview colors. Combined physical export requires an explicit real spool for every unassigned original color.</p>
 {catalog?.parts.filter(p=>!assigned.includes(p.id)).flatMap(p=>p.originalColors.map((color,i)=><label className="block" key={mappingKey(p.id,color)}>Part {p.index+1} original {color==='uncolored'?'uncolored':color} <select aria-label={'Part '+(p.index+1)+' original color '+(i+1)+' filament'} value={unassigned[mappingKey(p.id,color)]??''} onChange={e=>setUnassigned(old=>({...old,[mappingKey(p.id,color)]:e.target.value}))}><option value="">Choose real filament</option>{filaments.map((f,i)=><option key={f.id} value={f.id}>F{i+1} {f.color}</option>)}</select></label>))}
 </div>}
 <div className="flex flex-wrap gap-2"><button className="rounded border px-2 py-1" type="button" disabled={!source} onClick={()=>{cancelPick();setEnabled(v=>!v);}}>{enabled?"Restore original":"Apply gradient"}</button>
 {kind!=="radial"&&(["X","Y","Z"] as const).map((a,i)=><button type="button" key={a} aria-pressed={axis[i]===1&&axis.every((n,j)=>j===i||n===0)} className="rounded border px-2 py-1" onClick={()=>{cancelPick();setAxis([i===0?1:0,i===1?1:0,i===2?1:0]);}}>{a}</button>)}
 <button className="rounded border px-2 py-1" type="button" aria-pressed={reverse} onClick={()=>setReverse(v=>!v)}>Reverse</button>
 </div>
 <label className="flex items-center gap-2">Preview <select aria-label="Gradient preview" value={previewMode} onChange={e=>setPreviewMode(e.target.value as typeof previewMode)}><option value="ideal">Ideal Gradient</option><option value="physical">Physical Filament Preview</option></select></label>
 {previewMode==="physical"&&<div className="space-y-1" data-testid="physical-gradient-status" aria-live="polite">
 <label>Physical pattern <select aria-label="Physical pattern" value={pattern} onChange={e=>setPattern(e.target.value as typeof pattern)}><option value="rings">Rings</option><option value="lines">Lines</option><option value="dither">Spatial Dither</option></select></label>
 <table className="w-full text-left" aria-label="Physical gradient support"><thead><tr><th>Pattern / field</th><th>Source geometry / direction</th><th>Transition</th></tr></thead><tbody>
 <tr><td>Rings / Radial</td><td>Closed flat XY extrusion</td><td>Smooth</td></tr>
 <tr><td>Lines / Linear</td><td>Closed flat XY extrusion / nonzero XY</td><td>Smooth</td></tr>
 <tr><td>Spatial Dither / Linear</td><td>Closed oriented 3D mesh / finite nonzero XYZ</td><td>Smooth, Stepped</td></tr>
 <tr><td>Spatial Dither / Radial</td><td>Closed oriented 3D mesh / spherical or cylindrical XYZ; legacy flat XY radius</td><td>Smooth, Stepped</td></tr>
 <tr><td>Spatial Dither / Circular</td><td>Closed oriented 3D mesh / XYZ axis</td><td>Smooth, Stepped</td></tr>
 </tbody></table>
 <p>Linear recipes describe surface paint area, not internal volume fractions. New 3D/XYZ Linear Stepped uses exact explicit stop midpoint planes without mix cells; accepted flat XY Linear keeps its existing cell partition. Radial Stepped refines true midpoint boundaries and ignores pitch. Circular on general 3D meshes uses exact midpoint rays about the XYZ axis, preserving orientation; Stepped ignores pitch and step count. Near-axis widths approach zero. Stepped uses only explicit stops; Gradient steps adds interpolated mix recipes only in Smooth. Smooth uses occupied surface patches; curved surfaces, small features and slicer propagation require native toolpath verification.</p>
 {kind==="radial"&&radialMetric!=="legacy"&&pattern!=="dither"&&<p role="alert" data-testid="radial-pattern-recovery">{pattern==="rings"?"Rings":"Lines"} does not support explicit {radialMetric} distance. Your distance is retained. Choose Spatial Dither for this metric, or explicitly select Legacy default for flat XY Rings.</p>}
 <label hidden={pattern!=="dither"||kind==="radial"&&mode==="step"}>Dither pitch (mm) <input aria-label="Dither pitch" type="number" min={2*Math.max(profile.nozzle,profile.lineWidth)} step="0.1" value={ditherPitch??4*Math.max(profile.nozzle,profile.lineWidth)} onChange={e=>setDitherPitch(Number(e.target.value))} className="w-20"/> (default: 4 × max nozzle/line width)</label>
 <p>Preview and physical 3MF share identical assigned triangles and spool identities. No virtual RGB spools. Map slots to actual spools and profiles in the slicer.</p>
 {enabled&&!currentPhysical&&!error&&<p>Computing physical assignment…</p>}
 {currentPhysical&&<><p>{currentPhysical.result.mesh.faces.length.toLocaleString()} triangles · {currentPhysical.result.recipes.length} recipe zones · nominal minimum band {currentPhysical.result.minimumNominalWidth.toFixed(3)} mm · maximum mesh edge {currentPhysical.result.maxEdge.toFixed(3)} mm.</p>
 {currentPhysical.result.warnings.map((w,i)=><p key={i} className="text-amber-300" data-testid="physical-recipe-warning">{w}</p>)}
 {currentPhysical.exportIssue&&<p role="alert" className="text-amber-300">{currentPhysical.exportIssue}</p>}</>}
 <p className="text-amber-300">Nominal band widths and geometric resolution do not establish printability. Layer height limits vertical resolution; inspect oblique transitions and slicer paint propagation. Verify actual toolpaths before printing.</p>
 <button className="rounded border px-2 py-1" type="button" disabled={!currentPhysical?.blob} onClick={exportPhysical}>{scope==='part'?'Export combined physical 3MF':<>Export physical {pattern==="dither" ? "Spatial Dither" : pattern=== "lines" ? "Lines" : "Rings"} 3MF</>}</button>
 </div>}
 <label className="flex items-center gap-2">Type <select aria-label="Gradient type" value={kind} onChange={e=>{cancelPick();setKind(e.target.value as typeof kind);}}><option value="linear">Linear</option><option value="radial">Radial</option><option value="circular">Circular{previewMode==="physical"&&pattern!=="dither"?" — physical unavailable":""}</option></select></label>
 {(kind!=="radial"||radialMetric==="cylindrical")&&<div className="flex flex-wrap items-center gap-2"><button type="button" className="rounded border px-2 py-1" disabled={!source||scope==='part'&&(!currentPart||!!currentPart.issue)} onClick={startPick}>Pick direction</button>{pickedPoints!==null&&pickedPoints.length<2&&<button type="button" onClick={cancelPick}>Cancel</button>}<span role="status" data-testid="gradient-pick-status">{pickedPoints===null?"":pickedPoints.length===2?"2/2 points selected":pickedPoints.length===1?"1/2 — select second point":"0/2 — select first point"}</span></div>}
 {kind!=="radial"&&<div className="flex flex-wrap items-center gap-2"><span>Direction</span>{(["X","Y","Z"] as const).map((label,i)=><label key={label}>{label} <input className="w-14" aria-label={"Direction "+label} type="number" step="0.1" value={axis[i]} onChange={e=>{cancelPick();setAxis(v=>v.map((x,j)=>j===i?Number(e.target.value):x) as Vec);}}/></label>)}</div>}
 {kind==="radial"&&<><label>Radial distance <select aria-label="Radial distance" value={radialMetric} onChange={e=>{cancelPick();setRadialMetric(e.target.value as typeof radialMetric);}}><option value="legacy">Legacy default (ideal sphere / physical XY radius)</option><option value="spherical">Spherical (distance to center)</option><option value="cylindrical">Cylindrical (distance to axis)</option></select></label><p>Existing default: ideal uses spherical distance; physical flat XY uses XY radius, general 3D Spatial Dither uses spherical distance. Rings requires legacy distance and a flat XY extrusion. Select an explicit distance for matching ideal and physical fields. Radial rotation has no effect.</p>{radialMetric==="cylindrical"&&<div>Radial axis {(["X","Y","Z"] as const).map((label,i)=><label key={label}>{label} <input className="w-14" aria-label={"Radial axis "+label} type="number" step="0.1" value={radialAxis[i]} onChange={e=>{cancelPick();setRadialAxis(v=>v.map((x,j)=>j===i?Number(e.target.value):x) as Vec);}}/></label>)}</div>}</>}
 {kind!=="linear"&&<div className="flex flex-wrap items-center gap-2"><span>Center offset (mm)</span>{(["X","Y","Z"] as const).map((label,i)=><label key={label}>{label} <input className="w-14" aria-label={"Center offset "+label} type="number" step="0.5" value={centerOffset[i]} onChange={e=>setCenterOffset(v=>v.map((x,j)=>j===i?Number(e.target.value):x) as Vec)}/></label>)}</div>}
 {kind==="circular"&&<label>Rotation (°) <input className="w-20" aria-label="Gradient rotation" type="number" step="1" value={rotation} onChange={e=>setRotation(Number(e.target.value))}/></label>}
 <details className="rounded border border-white/15 p-2" open><summary className="cursor-pointer font-medium">Physical filaments ({filaments.length})</summary>
 <div className="flex flex-wrap gap-2 py-2">{filaments.map((f,i)=><div key={f.id} className="flex items-center gap-1 rounded border px-1 py-1"><label>F{i+1} <input aria-label={"Filament "+(i+1)+" color"} type="color" value={f.color} onChange={e=>setFilaments(old=>old.map(x=>x.id===f.id?{...x,color:e.target.value}:x))}/></label><button type="button" aria-label={"Remove filament "+(i+1)} disabled={filaments.length<=2||anchors.some(a=>a.filamentId===f.id)||Object.values(configs).some(c=>c.anchors.some(a=>a.filamentId===f.id))||Object.values(unassigned).includes(f.id)} onClick={()=>setFilaments(old=>old.filter(x=>x.id!==f.id))}>×</button></div>)}</div>
 <button type="button" className="rounded border px-2 py-1" disabled={filaments.length>=30} onClick={()=>{const id="f"+nextFilamentId.current++;setFilaments(old=>[...old,{id,color:"#ffffff"}]);}}>+ Filament</button>
 </details>
 <div className="px-3 py-1">
 <div ref={barRef} data-testid="gradient-stop-bar" className="relative h-10 select-none">
 <div className="absolute inset-x-0 top-2 h-4 rounded" style={{background:"linear-gradient(to right,"+stops.map(s=>s.color+" "+s.position*100+"%").join(",")+")"}}/>
 {stops.map((s,i)=><button key={i} type="button" aria-label={"Select gradient stop "+(i+1)} aria-pressed={selectedStop===i} className="absolute top-4 h-6 w-5 touch-none rounded border-2 border-white shadow" style={{left:s.position*100+"%",transform:"translateX(-50%)",background:s.color,zIndex:selectedStop===i?3:1}} onPointerDown={e=>{setSelectedStop(i);e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId)||!barRef.current)return;const rect=barRef.current.getBoundingClientRect();if(rect.width>0)move(i,(e.clientX-rect.left)/rect.width);}} onClick={()=>setSelectedStop(i)} />)}
 </div>
 </div>
 <div className="flex flex-wrap items-center gap-2"><label>Stop <select aria-label="Selected gradient stop" value={selectedStop} onChange={e=>setSelectedStop(Number(e.target.value))}>{anchors.map((s,i)=><option key={i} value={i}>{i+1} ({Math.round(s.position*100)}%)</option>)}</select></label>
 <label>Filament <select aria-label="Stop filament" value={anchors[selectedStop].filamentId} onChange={e=>update(selectedStop,{filamentId:e.target.value})}>{filaments.map((f,i)=><option key={f.id} value={f.id}>F{i+1} {f.color}</option>)}</select></label>
 <label>Position % <input aria-label="Stop position percent" className="w-16" type="number" step="0.1" min="0" max="100" disabled={selectedStop===0||selectedStop===anchors.length-1} value={Number((anchors[selectedStop].position*100).toFixed(3))} onChange={e=>move(selectedStop,Number(e.target.value)/100)}/></label>
 <button type="button" aria-label="Remove selected stop" disabled={selectedStop===0||selectedStop===anchors.length-1} onClick={remove}>Remove stop</button></div>
 <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={stops.length>=30} onClick={add}>+ Stop</button><select aria-label="Gradient transition" value={mode} onChange={e=>setMode(e.target.value as "smooth"|"step")}><option value="smooth">Smooth</option><option value="step">Stepped{previewMode==="physical"&&pattern!=="dither"?" — physical unavailable":""}</option></select><label>Gradient steps <input aria-label="Gradient steps" type="number" min={stops.length} max={30} value={Math.max(count,stops.length)} onChange={e=>setCount(Math.max(2,Math.min(30,Math.floor(Number(e.target.value)||2))))} className="w-12"/></label></div>
 <details className="rounded border border-white/15 p-2"><summary className="cursor-pointer font-medium" data-testid="gradient-recipe-summary">{filaments.length} physical filaments · {recipes.length} virtual steps</summary>
 <div className="max-h-32 overflow-auto">{recipes.map((r,i)=><div key={i} className="flex gap-2 items-center"><span className="inline-block h-4 w-4 rounded border" style={{background:"rgb("+r.estimatedRgb.map(Math.round).join(",")+")"}}/><span>{Math.round(r.position*100)}%: {Object.entries(r.weights).map(([id,w])=>"F"+(filaments.findIndex(f=>f.id===id)+1)+" "+(w*100).toFixed(1)+"%").join(" / ")}</span></div>)}</div>
 <button type="button" className="rounded border px-2 py-1" onClick={exportRecipes}>Export mix recipes JSON</button>
 <p>Estimated proportions, not yet a verified slicer mixing format.</p></details>
 {scope==='part'&&<p>Use Export combined physical 3MF for per-part assignments. Target-color export is available in Whole model mode.</p>}
 <p className="text-amber-300">Target-color export uses one palette slot per distinct digital color, not a verified physical filament mix.</p>
 <details className="rounded border border-white/15 p-2"><summary className="cursor-pointer font-medium">Print resolution (advisory)</summary>
 <div className="mt-2 flex flex-wrap gap-2">{([["nozzle","Nozzle diameter"],["lineWidth","Line width"],["layerHeight","Layer height"]] as const).map(([key,label])=><label key={key}>{label} (mm) <input className="w-16 rounded border" type="number" aria-label={label} min="0.01" step="0.01" value={profile[key]||""} onChange={e=>setProfile(old=>({...old,[key]:Number(e.target.value)}))}/></label>)}</div>
 <p className="mt-1 text-adam-neutral-300">Assumes the model is printed in its current XYZ orientation. Slicer settings are not changed.</p>
 {assessment?.valid?<div data-testid="gradient-print-assessment" className="mt-1" aria-live="polite">
 <p>Palette: {assessment.paletteCount} colors. {assessment.minBand!==null&&"Narrowest nominal band: "+assessment.minBand.toFixed(3)+" mm. "}Reference: {assessment.reference.toFixed(3)} mm.</p>
 {assessment.risk&&<p data-testid="gradient-print-warning" className="text-red-400">Some nominal color bands are narrower than the print resolution estimate. Colors retained; check in slicer.</p>}
 {assessment.nonlinear&&<p className="text-amber-300">{assessment.circular?"Circular bands narrow near the axis; a global minimum cannot be guaranteed.":"Radial band width varies across the surface."} Verify local color features in the slicer.</p>}
 </div>:assessment&&!assessment.valid?<p className="text-red-400">Enter positive print dimensions.</p>:null}
 </details>
 <button className="rounded border px-2 py-1" type="button" disabled={!enabled||!source||exporting||scope==='part'} onClick={exportFile}>{exporting?"Exporting…":"Export target-color 3MF"}</button>
 {!source&&<p>Color mesh unavailable. Disable Fast STL preview.</p>}{error&&<p role="alert" className="text-red-400">{error}</p>}
 </div></details>;
}
