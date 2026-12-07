import {closedSurface} from './physicalLinear3d';
import {assertEmbeddedSurface} from './surfaceIntersections';
import {gradientPartCatalog,assignPhysicalParts,type PartRequest} from './perPart';
import {physicalSourceMesh} from './precisionTransport';
import {assignPhysicalRings, type PhysicalRingsOptions} from './physicalRings';
import {assignHierarchicalRings} from './hierarchicalPaint/rings';
import {assignPhysicalDither} from './physicalDither';
import {assignPhysicalLines} from './physicalLines';
import {validFadeSettings} from './fadeBandPlan';
import {planFadeVolumes,buildFadeVolumeAssignment} from './fadeVolumes';
import {renderFadeVolume} from './fadeVolumeRenderer';
import {exportPhysicalMeshAsOrcaThreeMf,exportPhysicalVolumeThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
self.onmessage=async(event:MessageEvent<{source:Blob;physicalStl?:Blob|null;options:PhysicalRingsOptions;title:string;perPart?:PartRequest;catalogOnly?:boolean}>)=>{
  try{
    const {source,options,title}=event.data;
    if(source.size>24*1024*1024)throw Error('Physical input exceeds 24 MiB safety budget.');
    const text=await source.text();
    if(event.data.catalogOnly){self.postMessage({catalog:await gradientPartCatalog(text)});return;}
    const mesh=await physicalSourceMesh(source,event.data.physicalStl);
    if(event.data.physicalStl!==undefined)assertEmbeddedSurface(closedSurface(mesh).mesh);
    if(options.preciseRings!==undefined&&typeof options.preciseRings!=='boolean')throw Error('Invalid Rings precision option.');
    if(event.data.perPart&&(options.preciseRings||options.ringSpacing!==undefined||options.ringRange!==undefined||options.fadeSettings!==undefined||Object.values(event.data.perPart.assignments).some(o=>o.preciseRings||o.ringSpacing!==undefined||o.ringRange!==undefined||o.fadeSettings!==undefined)))throw Error('High precision Rings is available for whole model only.');
    if(options.fadeSettings!==undefined&&(!validFadeSettings(options.fadeSettings)||options.mode!=='smooth'||!(options.pattern==='lines'&&options.kind==='linear'&&!options.preciseRings&&options.ringSpacing===undefined||options.pattern==='rings'&&options.kind==='radial'&&options.preciseRings===true&&options.ringSpacing==='progressive')))throw Error('Fade requires whole-model Smooth Rings or Lines.');
    if((options.ringSpacing!==undefined||options.ringRange!==undefined)&&!options.preciseRings&&!(options.pattern==='lines'&&options.fadeSettings&&options.ringSpacing===undefined))throw Error('Progressive Rings requires high precision Rings.');
    if(options.fadeSettings!==undefined){
      const result=await buildFadeVolumeAssignment(planFadeVolumes(mesh,options),renderFadeVolume);
      const exportIssue=physicalPaintExportIssue(result.filaments);
      const blob=exportIssue?null:exportPhysicalVolumeThreeMf(result,title);
      self.postMessage({result,blob,exportIssue});return;
    }
    if(options.preciseRings){
      const result=assignHierarchicalRings(mesh,options);
      const exportIssue=physicalPaintExportIssue(result.filaments);
      const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds,facePaintCodes:result.facePaintCodes});
      self.postMessage({result,blob,exportIssue});return;
    }
    if(event.data.perPart){
      const result=assignPhysicalParts(await gradientPartCatalog(text,mesh),event.data.perPart,options.filaments);
      const exportIssue=result.exportIssue;
      const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds});
      self.postMessage({result,blob,exportIssue});return;
    }
    const result=options.pattern==='dither'?assignPhysicalDither(mesh,options):options.pattern==='lines'?assignPhysicalLines(mesh,options):assignPhysicalRings(mesh,options);
    const exportIssue=physicalPaintExportIssue(result.filaments);
    const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds});
    self.postMessage({result,blob,exportIssue});
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
