import type {Config} from '@/lib/gradient/gradientConfig';
import {defaultFadeSettings} from '@/lib/gradient/fadeBandPlan';
import type {RingRange} from '@/lib/gradient/progressiveRingBands';

const patternNames={rings:'Rings',lines:'Lines',dither:'Dither'} as const;
// Editable starting points, not calibrated print profiles.
const fadePresets=[
 {id:'fine',label:'Fine',thickness:1,fade:100},
 {id:'balanced',label:'Balanced',thickness:1,fade:175},
 {id:'strong',label:'Strong',thickness:1,fade:350},
 {id:'robust',label:'Robust',thickness:1.2,fade:175},
] as const;

/** Pattern picker tiles. Extracted from GradientPanel; markup unchanged. */
export function GradientPatternTiles({pattern,scope,currentPartIndex,useProgressiveRings,usePreciseRings,hasFadeSettings,firstColor,lastColor,colorAt,onSelectPattern}:{
 pattern:Config['pattern'];scope:'whole'|'part';currentPartIndex:number;
 useProgressiveRings:boolean;usePreciseRings:boolean;hasFadeSettings:boolean;
 firstColor:string;lastColor:string;colorAt:(position:number)=>string;
 onSelectPattern:(next:Config['pattern'])=>void;
}){
 return <>
 <div data-testid="gradient-pattern-tiles" className="space-y-2">
 <div className="flex items-center justify-between gap-2"><span className="font-medium">Pattern</span>{scope==='part'&&<span className="text-adam-neutral-300">Part {currentPartIndex+1}</span>}</div>
 <div className="grid min-w-0 grid-cols-3 gap-2">
 {(['rings','lines','dither'] as const).map(next=><button type="button" key={next} aria-label={patternNames[next]+' pattern'} aria-pressed={pattern===next} onClick={()=>onSelectPattern(next)} className="flex min-w-0 flex-col items-center gap-1 px-1 py-2">
 <svg viewBox="0 0 96 48" aria-hidden="true" focusable="false" className="h-10 w-full overflow-hidden rounded-sm">
 <rect width="96" height="48" fill={lastColor}/>
 {next==='rings'?<>{[26,19,13,8,4].map((r,i)=><circle key={r} cx="48" cy="24" r={r} fill="none" stroke={colorAt(i/6)} strokeWidth={2+i*.9}/>)}<circle cx="48" cy="24" r="2" fill={firstColor}/></>:next==='lines'?<>{Array.from({length:9},(_,i)=><rect key={i} x={i*11} y="0" width={Math.max(1,9-i)} height="48" fill={colorAt(i/9)}/>)}</>:<>{Array.from({length:72},(_,i)=>{const x=i%12,y=Math.floor(i/12),density=1-x/11;return <rect key={i} x={x*8} y={y*8} width="8" height="8" fill={((x*7+y*13)%17)/17<density?colorAt(x/18):lastColor}/>;})}</>}
 </svg>
 <span className="max-w-full truncate">{patternNames[next]}</span>
 </button>)}
 </div>
 {pattern==='rings'&&<p className="text-adam-neutral-300">{useProgressiveRings?'Progressive · High precision':usePreciseRings?'High precision · Legacy':'Standard precision'}</p>}
 {(pattern==='rings'||hasFadeSettings)&&<p className="text-adam-neutral-300">Rings and Fade: flat XY models.</p>}
 </div>
 </>;
}

/** Gradient range and fade controls. Extracted from GradientPanel; markup unchanged. */
export function GradientRangeAndFadeControls({progressiveRange,range,fadeSettings,lineWidth,fadeLineCount,pattern,onUpdateRange,updateConfig}:{
 progressiveRange:RingRange|undefined;range:RingRange;
 fadeSettings:Config['fadeSettings'];lineWidth:number;
 fadeLineCount:number|undefined;pattern:Config['pattern'];
 onUpdateRange:(edge:keyof RingRange,value:string)=>void;
 updateConfig:(fn:(before:Config)=>Partial<Config>)=>void;
}){
 return <>
 {progressiveRange&&<div data-testid="gradient-ring-range" className="space-y-1">
 <div className="flex items-center justify-between gap-2"><span className="font-medium">Gradient range</span><span className="tabular-nums">{Number((range.start*100).toFixed(1))}% – {Number((range.end*100).toFixed(1))}%</span></div>
 {(['start','end'] as const).map(edge=><label key={edge} className="gradient-range-row"><span>{edge==='start'?'Start':'End'}</span><input aria-label={edge==='start'?'Gradient start':'Gradient end'} type="range" min="0" max="100" step="0.1" value={range[edge]*100} onChange={e=>onUpdateRange(edge,e.target.value)}/><output className="w-12 text-right tabular-nums">{Number((range[edge]*100).toFixed(1))}%</output></label>)}
 </div>}
 {fadeSettings&&<div data-testid="gradient-fade-controls" className="space-y-2">
 <label className="w-full"><span className="shrink-0">Fade preset</span><select aria-label="Fade preset" className="min-w-0 flex-1" value={fadePresets.find(p=>p.thickness===fadeSettings.thickness&&p.fade===fadeSettings.fade)?.id??'custom'} onChange={e=>{
  const preset=fadePresets.find(p=>p.id===e.target.value);
  if(preset)updateConfig(()=>({fadeSettings:{thickness:preset.thickness,fade:preset.fade}}));
 }}><option value="custom" disabled>Custom</option>{fadePresets.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
 <label className="gradient-range-row"><span>Line thickness</span><input aria-label="Line thickness" type="range" min="1" max="5" step="0.1" value={fadeSettings.thickness} onChange={e=>{const thickness=Number(e.target.value);updateConfig(before=>({fadeSettings:{...(before.fadeSettings??defaultFadeSettings),thickness}}));}}/><output className="w-12 text-right tabular-nums">{fadeSettings.thickness.toFixed(1)}×</output></label>
 <label className="gradient-range-row"><span>Fade</span><input aria-label="Fade" type="range" min="0" max="500" step="1" value={fadeSettings.fade} onChange={e=>{const fade=Number(e.target.value);updateConfig(before=>({fadeSettings:{...(before.fadeSettings??defaultFadeSettings),fade}}));}}/><output className="w-12 text-right tabular-nums">{fadeSettings.fade}</output></label>
 <p className="text-adam-neutral-300 tabular-nums" data-testid="gradient-fade-summary">{(lineWidth*fadeSettings.thickness).toFixed(2)} mm{fadeLineCount!==undefined?' · '+fadeLineCount+(pattern==='rings'?' rings':' lines'):''}</p>
 </div>}
 </>;
}
