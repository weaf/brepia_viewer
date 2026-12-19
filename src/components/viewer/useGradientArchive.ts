import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type Dispatch,type RefObject,type SetStateAction} from "react";
import {validateGradientArchive,type GradientThreeMfExport} from "@/lib/gradient/gradientDownload";

/**
 * Physical-gradient 3MF archive preparation and publication to the
 * standard export menu. There is deliberately no download action here:
 * the export menu is the single 3MF export route.
 * Extracted from GradientPanel; behaviour is unchanged.
 */
export function useGradientArchive<TRequest>({
 persistenceReady,source,physicalStl,enabled,physicalIssue,stepsDraftValue,scope,partRequest,previewMode,physicalRequest,liveRequest,currentPhysical,profile,onThreeMfExportChange,setError,
}:{
 persistenceReady:boolean;
 source:Blob|undefined;
 physicalStl?:Blob|null;
 enabled:boolean;
 physicalIssue:unknown;
 stepsDraftValue:string|undefined;
 scope:'whole'|'part';
 partRequest:unknown;
 previewMode:"ideal"|"physical";
 physicalRequest:TRequest;
 liveRequest:RefObject<TRequest>;
 currentPhysical:{request:TRequest;blob:Blob|null}|null;
 profile:{nozzle:number;lineWidth:number};
 onThreeMfExportChange:(state:GradientThreeMfExport|null)=>void;
 setError:Dispatch<SetStateAction<string>>;
}){
 const [exporting,setExporting]=useState(false);
 const exportJob=useRef<Worker|null>(null);
 const exportTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const exportReject=useRef<((reason:Error)=>void)|null>(null);
 const [readyExport,setReadyExport]=useState<{request:typeof physicalRequest;blob:Blob}|null>(null);
 const currentExport=enabled&&!physicalIssue&&readyExport?.request===physicalRequest?readyExport:null;
 useEffect(()=>{setReadyExport(null);setExporting(false);return()=>{
  if(exportTimer.current)clearTimeout(exportTimer.current);exportTimer.current=null;
  exportJob.current?.terminate();exportJob.current=null;
   const reject=exportReject.current;exportReject.current=null;reject?.(Error("Gradient settings changed. Export again."));
 };},[persistenceReady,physicalRequest,enabled,previewMode,stepsDraftValue]);
 const exportValid=persistenceReady&&!!source&&enabled&&!physicalIssue&&stepsDraftValue===undefined&&(scope!=='part'||!!partRequest);
 const exportAvailable=exportValid&&!exporting&&(previewMode!=="physical"||!!currentPhysical?.blob);
 const prepareArchive=():Promise<Blob>=>{
  if(!exportValid||exporting||exportJob.current)return Promise.reject(Error("The current physical gradient is not ready to export."));
  if(currentPhysical?.blob&&liveRequest.current===currentPhysical.request)return Promise.resolve(currentPhysical.blob);
  if(currentExport&&liveRequest.current===currentExport.request)return Promise.resolve(currentExport.blob);
  if(previewMode==="physical")return Promise.reject(Error("Wait for the physical gradient preview."));
  setExporting(true);setReadyExport(null);setError("");
  return new Promise<Blob>((resolve,reject)=>{
   let worker:Worker;
   try{worker=new Worker(new URL("../../lib/gradient/physicalRingsWorker.ts",import.meta.url),{type:"module"});}
   catch{const message="Gradient export worker could not start. Try again.";setExporting(false);setError(message);reject(Error(message));return;}
   exportJob.current=worker;exportReject.current=reject;
   const current=()=>exportJob.current===worker&&liveRequest.current===physicalRequest;
   const done=()=>{clearTimeout(timer);exportTimer.current=null;worker.terminate();exportJob.current=null;exportReject.current=null;setExporting(false);};
   const fail=(message:string)=>{if(!current())return;done();setError(message);reject(Error(message));};
   const timer=setTimeout(()=>fail("Gradient export timed out. Reduce mesh size or steps and try again."),180_000);
   exportTimer.current=timer;
   worker.onmessage=async(e:MessageEvent<{blob?:Blob;error?:string;exportIssue?:string|null}>)=>{
    if(!current())return;
    try{
     if(e.data?.error||e.data?.exportIssue)throw Error(e.data.error||e.data.exportIssue!);
     await validateGradientArchive(e.data?.blob);
     if(!current())return;
     done();setReadyExport({request:physicalRequest,blob:e.data.blob!});
     resolve(e.data.blob!);
    }catch(e){fail(e instanceof Error?e.message:"Invalid gradient export response.");}
   };
   worker.onerror=worker.onmessageerror=()=>fail("Gradient export worker failed. Try again.");
   try{worker.postMessage(physicalRequest);}
   catch{fail("Gradient export request failed. Try again.");}
  });
 };
 // Publish the current physical archive to the standard model export route.
 // The stable accessor checks the live request before AND after async work,
 // so an old toolbar callback cannot export stale settings or source data.
 const sharedExportRef=useRef({request:physicalRequest,mode:previewMode,valid:exportValid,available:exportAvailable,prepareArchive});
 sharedExportRef.current={request:physicalRequest,mode:previewMode,valid:exportValid,available:exportAvailable,prepareArchive};
 const sharedMounted=useRef(true);
 const getArchive=useCallback(async()=>{
  const current=sharedExportRef.current;
  if(!sharedMounted.current||!current.available)throw Error("The current physical gradient is not ready to export.");
  const blob=await current.prepareArchive();
  const live=sharedExportRef.current;
  if(!sharedMounted.current||!live.valid||live.request!==current.request||live.mode!==current.mode)throw Error("Gradient settings changed. Export again.");
  return blob;
 },[]);
 const sharedExport=useMemo<GradientThreeMfExport|null>(()=>enabled?{source,physicalStl,available:exportAvailable,nozzle:profile.nozzle,lineWidth:profile.lineWidth,getArchive}:null,[enabled,source,physicalStl,exportAvailable,profile.nozzle,profile.lineWidth,getArchive]);
 useLayoutEffect(()=>{sharedMounted.current=true;return()=>{sharedMounted.current=false;onThreeMfExportChange(null);};},[onThreeMfExportChange]);
 useLayoutEffect(()=>{onThreeMfExportChange(sharedExport);},[onThreeMfExportChange,sharedExport]);

 return {exporting};
}
