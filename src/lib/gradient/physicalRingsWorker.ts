import {gradientPartCatalog,assignPhysicalParts,type PartRequest} from './perPart';
import {parsePhysicalOff} from './physicalOff';
import {assignPhysicalRings, type PhysicalRingsOptions} from './physicalRings';
import {assignPhysicalDither} from './physicalDither';
import {assignPhysicalLines} from './physicalLines';
import {exportPhysicalMeshAsOrcaThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
self.onmessage=async(event:MessageEvent<{source:Blob;options:PhysicalRingsOptions;title:string;perPart?:PartRequest;catalogOnly?:boolean}>)=>{
  try{
    const {source,options,title}=event.data;
    if(source.size>24*1024*1024)throw Error('Physical input exceeds 24 MiB safety budget.');
    const text=await source.text();
    if(event.data.catalogOnly){self.postMessage({catalog:await gradientPartCatalog(text)});return;}
    if(event.data.perPart){
      const result=assignPhysicalParts(await gradientPartCatalog(text),event.data.perPart,options.filaments);
      const exportIssue=result.exportIssue;
      const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds});
      self.postMessage({result,blob,exportIssue});return;
    }
    const mesh=parsePhysicalOff(text);
    const result=options.pattern==='dither'?assignPhysicalDither(mesh,options):options.pattern==='lines'?assignPhysicalLines(mesh,options):assignPhysicalRings(mesh,options);
    const exportIssue=physicalPaintExportIssue(result.filaments);
    const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds});
    self.postMessage({result,blob,exportIssue});
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
