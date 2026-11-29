import {printPalette} from "./gradientPalettePrototype";
import type {SmoothField} from "./smoothField";
export type PrintProfile={nozzle:number;lineWidth:number;layerHeight:number};
export function assessPrintResolution(field:SmoothField,count:number,mode:"smooth"|"step",profile:PrintProfile,positions:SmoothField["stops"]=field.stops){
 if(Object.values(profile).some(v=>!(v>0)||!Number.isFinite(v)))return {valid:false as const};
 const palette=printPalette(positions,count,mode);
 const boundaries=[0,...palette.slice(1).map((s,i)=>(s.position+palette[i].position)/2),1];
 const minFraction=Math.min(...boundaries.slice(1).map((b,i)=>b-boundaries[i]));
 const {axis,span,kind}=field;
 const width=Math.max(profile.nozzle,profile.lineWidth);
 const reference=kind==="linear"?Math.hypot(width*Math.hypot(axis[0],axis[1]),profile.layerHeight*Math.abs(axis[2])):Math.max(width,profile.layerHeight);
 const minBand=kind==="circular"?null:span*minFraction;
 return {valid:true as const,paletteCount:palette.length,minBand,reference,risk:minBand!==null&&minBand<reference,nonlinear:kind!=="linear",circular:kind==="circular"};
}
