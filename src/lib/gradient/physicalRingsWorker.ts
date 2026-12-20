import {topologyVolumeAssignment} from './general3dDitherTopology';
import {planDitherCells,measureDitherCells,buildDitherMaterialProbe} from './general3dDitherCells';
import {filamentRecipes} from './filamentRecipes';
import {auditGeneral3dPartition} from './general3dPartitionAudit';
import {planGeneral3dVolumes,buildGeneral3dPrototype} from './general3dVolumes';
import {correspondingGeneral3dOff} from './precisionTransport';
import {assertEmbeddedParts} from './physicalLinear3d';
import {gradientPartCatalog,assignPhysicalParts,type PartRequest} from './perPart';
import {physicalSourceMesh,SOURCE_TEXT_BUDGET,sourceBudgetLabel} from './precisionTransport';
import {assignPhysicalRings, type PhysicalRingsOptions} from './physicalRings';
import {assignHierarchicalRings,assignHierarchicalRings3d} from './hierarchicalPaint/rings';
import {assignPhysicalDither} from './physicalDither';
import {assignPhysicalLines,assignPhysicalLines3d} from './physicalLines';
import {validFadeSettings} from './fadeBandPlan';
import {planFadeVolumes,buildFadeVolumeAssignment} from './fadeVolumes';
import {renderFadeVolume} from './fadeVolumeRenderer';
import {exportPhysicalMeshAsOrcaThreeMf,exportPhysicalVolumeThreeMf,physicalPaintExportIssue} from '../../utils/orcaThreeMfExport';
self.onmessage=async(event:MessageEvent<{source:Blob;physicalStl?:Blob|null;options:PhysicalRingsOptions;title:string;perPart?:PartRequest;catalogOnly?:boolean;general3d?:boolean;partitionAudit?:boolean;ditherCellProbe?:boolean;ditherUnionProbe?:boolean;ditherTopologyProbe?:boolean}>)=>{
  try{
    const {source,options,title}=event.data;
    let ditherFallbackWarning:string|undefined;
    if(source.size>SOURCE_TEXT_BUDGET)throw Error(`Physical input exceeds ${sourceBudgetLabel} safety budget.`);
    const text=await source.text();
    if(event.data.catalogOnly){self.postMessage({catalog:await gradientPartCatalog(text)});return;}
    if(event.data.general3d===true){
      if(!event.data.physicalStl||event.data.physicalStl.size>SOURCE_TEXT_BUDGET)throw Error(`Missing native STL or it exceeds ${sourceBudgetLabel}.`);
      const native=correspondingGeneral3dOff(text,await event.data.physicalStl.text());
      if(event.data.ditherCellProbe===true){
        const recipes=filamentRecipes(options.filaments,options.stops,options.steps);
        // Print-aware pitch: same principle as the accepted planar/physical paths
        // (2*max(nozzle,lineWidth)). The coarse 30 mm pitch was a probe-only
        // budget guard; ditherCellPitch override exists for matrix evidence.
        const ditherPitch=(event.data as {ditherCellPitch?:number}).ditherCellPitch??(options as {ditherPitch?:number}).ditherPitch??(options.profile?2*Math.max(options.profile.nozzle,options.profile.lineWidth)*2:30);
        let plan:ReturnType<typeof planDitherCells>|undefined;
        let measured:Awaited<ReturnType<typeof measureDitherCells>>|undefined;
        try{
          plan=planDitherCells(native,recipes,ditherPitch);
          measured=await measureDitherCells(plan,renderFadeVolume);
        }catch(error){
          // Standard Dither: a model too large for the 3D cell grid (or too
          // slow to measure cell by cell) falls back to the established
          // planar/physical Dither route below instead of timing out. In the
          // standard route any 3D-cell failure falls back the same way; the
          // probe-only route keeps surfacing its errors.
          if(event.data.ditherUnionProbe!==true&&(!(error instanceof Error)||!/cell budget/i.test(error.message)))throw error;
          plan=undefined;
          ditherFallbackWarning='3D Dither cells were too large or slow for this model; the established surface Dither route was used instead. Verify toolpaths in your slicer.';
        }
        if(plan&&measured){
          const r=measured;
          if(event.data.ditherUnionProbe===true){
           try{
            const topology=event.data.ditherTopologyProbe?topologyVolumeAssignment(r.cells,recipes):undefined;
            const selected=topology?{...r,cells:topology.cells}:r;
            const zones=recipes.map((recipe,zone)=>{
              const cells=selected.cells.filter(c=>c.zone===zone),volume=cells.reduce((sum,c)=>sum+c.volume,0);
              const assigned=Object.fromEntries(Object.keys(recipe.weights).map(id=>[id,cells.filter(c=>c.filamentId===id).reduce((sum,c)=>sum+c.volume,0)]));
              return {volume,maxCell:Math.max(0,...cells.map(c=>c.volume)),shares:Object.fromEntries(Object.entries(assigned).map(([id,v])=>[id,volume?v/volume:0])),residualMm3:Object.fromEntries(Object.entries(assigned).map(([id,v])=>[id,volume*recipe.weights[id]-v]))};
            });
            const material=await buildDitherMaterialProbe(native,plan,selected,options.filaments,renderFadeVolume);
            const cellById=new Map(plan.cells.map(c=>[c.id,c]));
            const maskByMaterial=material.result.materialVolumes.map(r=>selected.cells.filter(c=>c.filamentId===r.filamentId).map(c=>{const box=cellById.get(c.id)!;return 'translate('+JSON.stringify(box.lo)+') cube('+JSON.stringify(box.hi.map((v,k)=>v-box.lo[k]))+');';}).join(''));
            const audit=await auditGeneral3dPartition(native,material.result,renderFadeVolume,{maskByMaterial});
            const ditherExportIssue=physicalPaintExportIssue(material.result.filaments);
            const ditherBlob=ditherExportIssue?null:exportPhysicalVolumeThreeMf(material.result,title);
            self.postMessage({result:material.result,blob:ditherBlob,exportIssue:ditherExportIssue,ditherProbe:{totalVolume:r.totalVolume,sourceVolume:r.sourceVolume,emptyCells:r.emptyCells,cells:selected.cells.map(c=>({id:c.id,zone:c.zone,volume:c.volume,filamentId:c.filamentId})),zones,diagnostics:material.diagnostics,audit,faces:material.result.mesh.faces.length,topology:topology?{before:topology.before,after:topology.after,changed:topology.changed,cells:topology.cells.map(c=>({id:c.id,zone:c.zone,volume:c.volume,filamentId:c.filamentId}))}:undefined}});return;
           }catch(error){
            // The 3D cell assignment can produce material regions that only
            // touch at edges or vertices, which no manifold volume export
            // can represent. Fall back to the established surface Dither
            // route below instead of failing the whole gradient.
            ditherFallbackWarning='3D Dither volumes could not be built for this model ('+(error instanceof Error?error.message:String(error))+'); the established surface Dither route was used instead. Verify toolpaths in your slicer.';
           }
          }
          if(event.data.ditherUnionProbe!==true){self.postMessage({ditherProbe:{totalVolume:r.totalVolume,sourceVolume:r.sourceVolume,emptyCells:r.emptyCells,cells:r.cells.map(c=>({id:c.id,zone:c.zone,volume:c.volume,filamentId:c.filamentId})),zones:r.zones},blob:null});return;}
          // Union-probe failure above falls through to the surface route.
        }
      }else{
        try{
          const plan=planGeneral3dVolumes(native,options);
          const result=await buildGeneral3dPrototype(plan,renderFadeVolume);
          // Mask-mode audit (same principle as Dither): rebuild each material
          // from the exact CSG masks used in construction instead of re-unioning
          // emitted polyhedra, whose independent triangulations on shared curved
          // surfaces create zero-volume skins in the audit rebuild only.
          const maskByMaterial=result.materialVolumes.map(r=>plan.masksByFilament.find(m=>m.filamentId===r.filamentId)?.mask??'');
          const audit=event.data.partitionAudit===true?await auditGeneral3dPartition(native,result,renderFadeVolume,maskByMaterial.every(m=>m.trim())?{maskByMaterial}:undefined):undefined;
          const exportIssue=physicalPaintExportIssue(result.filaments);
          const blob=exportIssue?null:exportPhysicalVolumeThreeMf(result,title);
          self.postMessage({result:{...result,partitionAudit:audit},blob,exportIssue});return;
        }catch(error){
          // Large/curved models can exceed the CSG volume budget. Rings paint
          // the original mesh; Lines fall through to the established 3D route.
          if(!(error instanceof Error)||!/geometry budget/i.test(error.message))throw error;
          if(options.pattern==='rings'&&options.fadeSettings){
            const result=assignHierarchicalRings3d(native,{...options,fadeSettings:undefined},0.05);
            result.warnings.unshift('Fade is disabled for this large General 3D Rings fallback; plain progressive Rings are painted on the original mesh. Verify toolpaths in your slicer.');
            const exportIssue=physicalPaintExportIssue(result.filaments);
            const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds,facePaintCodes:result.facePaintCodes});
            self.postMessage({result,blob,exportIssue});return;
          }
          if(options.pattern!=='lines')throw error;
        }
      }
    }
    const mesh=await physicalSourceMesh(source,event.data.physicalStl);
    if(event.data.physicalStl!==undefined)assertEmbeddedParts(mesh);
    if(options.preciseRings!==undefined&&typeof options.preciseRings!=='boolean')throw Error('Invalid Rings precision option.');
    if(event.data.perPart&&(options.preciseRings||options.ringSpacing!==undefined||options.ringRange!==undefined||options.fadeSettings!==undefined||Object.values(event.data.perPart.assignments).some(o=>o.preciseRings||o.ringSpacing!==undefined||o.ringRange!==undefined||o.fadeSettings!==undefined)))throw Error('High precision Rings is available for whole model only.');
    if(options.fadeSettings!==undefined&&(!validFadeSettings(options.fadeSettings)||options.mode!=='smooth'||!(options.pattern==='lines'&&options.kind==='linear'&&!options.preciseRings&&options.ringSpacing===undefined||options.pattern==='rings'&&options.kind==='radial'&&options.preciseRings===true&&options.ringSpacing==='progressive')))throw Error('Fade requires whole-model Smooth Rings or Lines.');
    if((options.ringSpacing!==undefined||options.ringRange!==undefined)&&!options.preciseRings&&!(options.pattern==='lines'&&options.fadeSettings&&options.ringSpacing===undefined))throw Error('Progressive Rings requires high precision Rings.');
    if(options.fadeSettings!==undefined){
      try{
        const result=await buildFadeVolumeAssignment(planFadeVolumes(mesh,options),renderFadeVolume);
        const exportIssue=physicalPaintExportIssue(result.filaments);
        const blob=exportIssue?null:exportPhysicalVolumeThreeMf(result,title);
        self.postMessage({result,blob,exportIssue});return;
      }catch(error){
        // Fade needs a flat XY extrusion; a closed multi-part surface keeps
        // plain Lines below and reports that no fade was applied.
        if(!(error instanceof Error)||options.pattern!=='lines'||!/flat XY extrusion|unavailable: mesh must have flat|100,000 triangles/.test(error.message))throw error;
      }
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
    // Lines accept any closed surface: the flat XY extrusion keeps its accepted
    // path, everything else uses whole-surface area quantiles along the axis.
    const lines=()=>{try{return assignPhysicalLines(mesh,options);}catch(error){
      if(error instanceof Error&&/flat XY extrusion|unavailable: mesh must have flat|100,000 triangles/.test(error.message))return assignPhysicalLines3d(mesh,options);
      throw error;
    }};
    const result=options.pattern==='dither'?assignPhysicalDither(mesh,options):options.pattern==='lines'?lines():assignPhysicalRings(mesh,options);
    if(ditherFallbackWarning)result.warnings.unshift(ditherFallbackWarning);
    const exportIssue=physicalPaintExportIssue(result.filaments);
    const blob=exportIssue?null:exportPhysicalMeshAsOrcaThreeMf(result.mesh,title,{filaments:result.filaments,faceFilamentIds:result.faceFilamentIds});
    self.postMessage({result,blob,exportIssue});
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
