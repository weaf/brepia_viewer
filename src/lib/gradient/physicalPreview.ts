import {Group} from 'three';
import {buildColoredGroupFromOff} from '../../utils/coloredOffMesh';
import type {PhysicalAssignment} from './physicalRings';
import {buildHierarchicalRingsPreview} from './hierarchicalPaint/preview';
import type {HierarchicalRingsAssignment} from './hierarchicalPaint/rings';
/** Same triangles and identities as export. No interpolated/estimated RGBs. */
export function buildPhysicalPreview(result: PhysicalAssignment|HierarchicalRingsAssignment): Group {
  if('facePaintCodes' in result)return buildHierarchicalRingsPreview(result);
  const group=new Group();
  for(const filament of result.filaments){
    const faces=result.mesh.faces.filter((_,i)=>result.faceFilamentIds[i]===filament.id&&!result.originalFaceMask?.[i]);
    if(!faces.length)continue;
    const spool=buildColoredGroupFromOff('',0xffffff,{vertices:result.mesh.vertices,faces},true)!;
    spool.userData.filamentId=filament.id;
    spool.name=filament.id;
    group.add(spool);
  }
  const unmapped=result.mesh.faces.filter((_,i)=>result.originalFaceMask?.[i]||!result.faceFilamentIds[i]).map(f=>({...f}));
  if(unmapped.length){const original=buildColoredGroupFromOff('',0x00a6ff,{vertices:result.mesh.vertices,faces:unmapped});if(original)group.add(original);}
  return group;
}
