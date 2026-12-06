import type {FilamentStop} from './filamentRecipes';
import type {PhysicalBand} from './physicalRings';
import {validRingRange,type RingRange} from './progressiveRingBands';

export type FadeSettings=Readonly<{thickness:number;fade:number}>;
export const defaultFadeSettings:FadeSettings={thickness:1,fade:100};
export const maxFadeCycles=1024;
export function validFadeSettings(v:unknown):v is FadeSettings {
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 const {thickness,fade}=v as Partial<FadeSettings>;
 return typeof thickness==='number'&&Number.isFinite(thickness)&&thickness>=1&&thickness<=5&&
  typeof fade==='number'&&Number.isInteger(fade)&&fade>=0&&fade<=500;
}
export type FadeCycle={transition:number;side:'start'|'end';index:number;start:number;end:number;gap:number};
export type FadePlan={bands:PhysicalBand[];cycles:FadeCycle[];lineThickness:number;warnings:string[]};

/** Shared physical-mm plan. For each adjacent stop pair, work outwards
 * from the transition midpoint in both directions. The minority filament
 * has width b; the majority filament has width b*(1+i*fade/500).
 * On the start half these are respectively the second and first filament;
 * on the end half they are the first and second. Reserve the complete
 * nominal gap before adding a stripe, and absorb the residual at the ends
 * into the locally dominant filament. Fade=0 gives equal-width stripes
 * except the terminal residual. Surface paint is not optical calibration. */
export function fadeBandPlan(lo:number,hi:number,stops:readonly FilamentStop[],lineWidth:number,
 settings:FadeSettings,range:RingRange={start:0,end:1}):FadePlan {
 const span=hi-lo,b=lineWidth*settings?.thickness;
 const eps=Math.max(1e-10,64*Number.EPSILON*Math.max(1,Math.abs(lo),Math.abs(hi)));
 if(!Number.isFinite(lo)||!Number.isFinite(hi)||!Number.isFinite(span)||span<=eps||
    !validFadeSettings(settings)||!Number.isFinite(b)||b<=eps||!Number.isFinite(2*b)||!validRingRange(range))
  throw Error('Fade: invalid extent, line width, thickness, fade or range.');
 if(stops.length<2||stops.length>30||stops[0].position!==0||stops.at(-1)!.position!==1||
    stops.some((s,i)=>!s.filamentId||!Number.isFinite(s.position)||(i>0&&s.position<=stops[i-1].position)))
  throw Error('Fade: invalid color stops.');
 const start=lo+span*range.start,end=range.end===1?hi:lo+span*range.end;
 const bands:PhysicalBand[]=[],cycles:FadeCycle[]=[],warnings:string[]=[];
 let cursor=lo;
 const emit=(to:number,id:string,zone:number)=>{
  if(!Number.isFinite(to)||to<cursor||to>hi)throw Error('Fade: non-representable boundary.');
  if(to===cursor)return;
  const last=bands.at(-1);
  if(last?.filamentId===id)last.hi=to;
  else bands.push({lo:cursor,hi:to,filamentId:id,zone});
  cursor=to;
 };
 emit(start,stops[0].filamentId,0);
 for(let k=0;k<stops.length-1;k++){
  const a=stops[k],next=stops[k+1],boundary=k===stops.length-2?end:start+(end-start)*next.position;
  if(a.filamentId===next.filamentId){emit(boundary,a.filamentId,k);continue;}
  if(boundary-cursor<2*b-eps)throw Error('Fade: transition '+(k+1)+' is too short for the selected line thickness. Widen the range or reduce thickness.');
  const from=cursor,half=(boundary-from)/2,mid=from+half;
  if(half<2*b-eps){
   // A narrow range may still contain two full-width solid bands.
   emit(mid,a.filamentId,k);emit(boundary,next.filamentId,k);
   warnings.push('Fade: transition '+(k+1)+' is too short for alternating bands; two solid colors are used.');
   continue;
  }
  const pairs:{index:number;start:number;end:number}[]=[];
  let p=0;
  for(let i=0;;i++){
   const split=p+b,nominalGap=b*(1+i*settings.fade/500),following=split+nominalGap;
   if(!Number.isFinite(following)||following>half+eps)break;
   if(cycles.length+2*(pairs.length+1)>maxFadeCycles)throw Error('Fade: pattern exceeds 1024 lines. Increase thickness or Fade.');
   if(!(split>p&&following>split))throw Error('Fade: cannot represent a full-width band.');
   pairs.push({index:i,start:p,end:split});
   p=following;
  }
  if(!pairs.length)throw Error('Fade: cannot construct alternating full-width bands.');
  // Mirror the same sequence, but exchange the filament identities.
  for(let i=pairs.length-1;i>=0;i--){
   const pair=pairs[i],minorLo=mid-pair.end,minorHi=mid-pair.start,gap=minorLo-cursor;
   emit(minorLo,a.filamentId,k);emit(minorHi,next.filamentId,k);
   cycles.push({transition:k,side:'start',index:i,start:minorLo,end:minorHi,gap});
  }
  for(const [i,pair] of pairs.entries()){
   const minorLo=cursor,minorHi=mid+pair.end;
   const to=i+1<pairs.length?mid+pairs[i+1].start:boundary;
   emit(minorHi,a.filamentId,k);emit(to,next.filamentId,k);
   cycles.push({transition:k,side:'end',index:i,start:minorLo,end:minorHi,gap:to-minorHi});
  }
 }
 emit(hi,stops.at(-1)!.filamentId,stops.length-2);
 if(!bands.length||bands[0].lo!==lo||bands.at(-1)!.hi!==hi||
    bands.some((v,i)=>v.hi-v.lo<b-eps||(i>0&&v.lo!==bands[i-1].hi)))
  throw Error('Fade: cannot construct a continuous nominal-width partition.');
 return {bands,cycles,lineThickness:b,warnings};
}
