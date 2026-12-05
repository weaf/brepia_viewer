import type {FilamentStop, MixRecipe} from './filamentRecipes';
import type {PhysicalBand} from './physicalRings';

export type RingRange = Readonly<{start:number;end:number}>;
export type ProgressiveCycle = {
  transition:number; index:number; start:number; split:number; end:number;
  firstWidth:number; gapWidth:number; pitch:number;
};
export type ProgressiveRingsPlan = {bands:PhysicalBand[];cycles:ProgressiveCycle[];warnings:string[];range:RingRange};

export function validRingRange(value:unknown):value is RingRange {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const {start,end}=value as Partial<RingRange>;
  return typeof start==='number'&&typeof end==='number'&&Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end<=1&&start<end;
}

/**
 * Geometry-only ring plan. Each adjacent stop pair owns a radial interval.
 * A decreasing first-color duty width and a faster increasing second-color
 * gap make the start-to-start pitch increase. The sum is normalized to the
 * requested extent after reserving the nominal minimum for every band.
 * Recipes remain target stops/density, not measured optical or volume ratios.
 */
export function progressiveRingBands(
  lo:number,hi:number,stops:readonly FilamentStop[],recipes:readonly Pick<MixRecipe,'position'>[],
  minimum:number,range:RingRange={start:0,end:1},
):ProgressiveRingsPlan {
  const span=hi-lo;
  const eps=Math.max(1e-10,64*Number.EPSILON*Math.max(1,Math.abs(lo),Math.abs(hi)));
  if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo<0||!Number.isFinite(span)||span<=eps||
     !Number.isFinite(minimum)||minimum<=eps||!Number.isFinite(2*minimum)||!validRingRange(range))
    throw Error('Rings: invalid radial extent, range or nominal band width.');
  if(stops.length<2||stops.length>30||stops[0].position!==0||stops.at(-1)!.position!==1||
     stops.some((s,i)=>typeof s.filamentId!=='string'||!s.filamentId||!Number.isFinite(s.position)||(i>0&&s.position<=stops[i-1].position)))
    throw Error('Rings: invalid color stops.');
  if(recipes.length<stops.length||recipes.length>30||recipes[0].position!==0||recipes.at(-1)!.position!==1||
     recipes.some((r,i)=>!Number.isFinite(r.position)||(i>0&&r.position<=recipes[i-1].position))||
     stops.some(s=>!recipes.some(r=>r.position===s.position)))
    throw Error('Rings: invalid density recipe positions.');
  const start=lo+span*range.start,end=range.end===1?hi:lo+span*range.end;
  const bands:PhysicalBand[]=[],cycles:ProgressiveCycle[]=[],warnings:string[]=[];
  let cursor=lo,zone=0;
  const emit=(to:number,id:string)=>{
    if(!Number.isFinite(to)||to<cursor||to>hi)throw Error('Rings: non-representable radial boundary.');
    if(to===cursor)return;
    const prev=bands.at(-1);
    if(prev?.filamentId===id)prev.hi=to;
    else bands.push({lo:cursor,hi:to,filamentId:id,zone:zone++});
    cursor=to;
  };
  emit(start,stops[0].filamentId);
  for(let i=0;i<stops.length-1;i++){
    const a=stops[i],b=stops[i+1],boundary=i===stops.length-2?end:start+(end-start)*b.position;
    if(a.filamentId===b.filamentId){emit(boundary,a.filamentId);continue;}
    const length=boundary-cursor;
    const requested=recipes.filter(r=>r.position>a.position&&r.position<=b.position).length;
    if(!(length>=2*minimum-eps)||requested<1)
      throw Error('Rings: color transition '+(i+1)+' is too short for two nominal bands. Widen the gradient range or choose a smaller print width.');
    let n=Math.min(requested,Math.floor((length+eps)/(2*minimum)));
    if(n<1)throw Error('Rings: no feasible color transition.');
    // Preserve enough free width to produce a visible progressive sequence
    // instead of filling the extent with equal minimum-width stripes.
    while(n>1&&length-2*minimum*n<minimum)n--;
    if(n<requested)warnings.push('Transition '+(i+1)+': '+n+' of '+requested+' requested ring cycles fit the nominal print width.');
    if(n===1)warnings.push('Transition '+(i+1)+': only one ring cycle; widen the gradient range for a progressive pattern.');
    const free=Math.max(0,length-2*minimum*n);
    const weights=Array.from({length:n},(_,j)=>{
      const t=n===1?0.5:j/(n-1);
      return {first:3-2*t,gap:1+5*t};
    });
    const sum=weights.reduce((s,w)=>s+w.first+w.gap,0);
    for(let j=0;j<n;j++){
      const from=cursor,w=weights[j];
      const split=from+minimum+free*w.first/sum;
      const to=j===n-1?boundary:split+minimum+free*w.gap/sum;
      if(split<=from||to<=split||split>=boundary||to>boundary||
         split-from<minimum-eps||to-split<minimum-eps)
        throw Error('Rings: nominal band boundaries cannot be represented safely.');
      emit(split,a.filamentId);emit(to,b.filamentId);
      cycles.push({transition:i,index:j,start:from,split,end:to,firstWidth:split-from,gapWidth:to-split,pitch:to-from});
    }
  }
  emit(hi,stops.at(-1)!.filamentId);
  if(!bands.length||bands[0].lo!==lo||bands.at(-1)!.hi!==hi||
    bands.some((b,i)=>b.hi-b.lo<minimum-eps||(i>0&&b.lo!==bands[i-1].hi)))
    throw Error('Rings: progressive plan is not a continuous nominal-width partition.');
  return {bands,cycles,warnings,range:{start:range.start,end:range.end}};
}
