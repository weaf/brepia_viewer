import type {PhysicalRingsOptions} from './physicalRings';
import {validFadeSettings} from './fadeBandPlan';
import {validRingRange} from './progressiveRingBands';

/** Configuration-only preflight. Geometry, widths and budgets stay with the worker. */
export function physicalPatternIssue(options:PhysicalRingsOptions):string|null {
 const {kind,pattern,mode,radialMetric,axis,centerOffset,filaments}=options;
 if(options.fadeSettings!==undefined&&(!validFadeSettings(options.fadeSettings)||!validRingRange(options.ringRange)||mode!=='smooth'||pattern==='dither'))return 'Fade requires a valid range and Smooth Rings or Lines.';
 if(pattern==='dither')return null;
 if(pattern==='rings'){
  if(kind!=='radial')return 'Rings requires Radial type. Choose Radial or Spatial Dither.';
  if(radialMetric)return 'Rings requires Legacy distance. Keep this distance with Spatial Dither, or select Legacy default.';
  if(mode!=='smooth')return 'Rings requires Smooth transition. Choose Smooth or Spatial Dither.';
 }else{
  if(kind!=='linear')return 'Lines requires Linear type. Choose a compatible pattern below.';
  if(mode==='step'&&(filaments.length!==2||!axis||!Number.isFinite(axis[0])||axis[0]===0||axis[1]!==0||axis[2]!==0))return 'Stepped Bands requires X and two filaments. Choose Smooth or Spatial Dither.';
  if(!axis||axis.some(v=>!Number.isFinite(v))||axis[2]!==0||!(Math.hypot(axis[0],axis[1])>0))return 'Lines requires a nonzero XY direction. Choose X, Y or Spatial Dither.';
 }
 if(centerOffset.some(v=>!Number.isFinite(v))||centerOffset[2]!==0)return 'This pattern requires a zero Z center offset. Set Z to 0 or choose Spatial Dither.';
 return null;
}
