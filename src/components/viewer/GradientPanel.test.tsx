import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {ReactElement} from 'react';
// Render the real component with deterministic hooks. No WebGL, worker or DOM
// substitute is claimed as browser acceptance; these tests cover UI state routing.
const hooks=vi.hoisted(()=>({values:[] as unknown[],index:0,effects:[] as (()=>unknown)[],cleanups:[] as ((()=>void)|void)[],deps:[] as unknown[][]}));
vi.mock('react',async importOriginal=>({...(await importOriginal<typeof import('react')>()),
 useState:(initial:unknown)=>{const i=hooks.index++;if(!(i in hooks.values))hooks.values[i]=initial;return [hooks.values[i],(v:unknown)=>{hooks.values[i]=typeof v==='function'?v(hooks.values[i]):v;}];},
 useRef:(initial:unknown)=>{const i=hooks.index++;return hooks.values[i]??(hooks.values[i]={current:initial});},
 useMemo:(fn:()=>unknown)=>fn(),
 useEffect:(fn:()=>unknown,deps:unknown[])=>{const i=hooks.index++;if(!hooks.deps[i]||deps.some((v,j)=>v!==hooks.deps[i][j])){hooks.deps[i]=deps;hooks.effects.push(()=>{hooks.cleanups[i]?.();hooks.cleanups[i]=fn() as (()=>void)|void;});}},
}));
import {GradientPanel} from './GradientPanel';
type Node=ReactElement<{children?:unknown;onClick:()=>void;onChange:(e:{target:{value:string}})=>void;[key:string]:unknown}>;
function nodes(value:unknown):Node[]{if(Array.isArray(value))return value.flatMap(nodes);if(!value||typeof value!=='object'||!('props' in value))return [];const n=value as Node;return [n,...nodes(n.props.children)];}
describe('GradientPanel Radial recovery and picker ownership',()=>{
 let pickedPoints:[number,number,number][]|null=null;
 const cancel=vi.fn(()=>{pickedPoints=null;});const start=vi.fn(()=>{pickedPoints=[];});
 let source=new Blob();
 const workers:{onmessage:((e:{data:unknown})=>void)|null;messages:Record<string,unknown>[];terminate:()=>void}[]=[];
 let tree:Node[]=[];
 function render(){hooks.index=0;hooks.effects=[];tree=nodes(GradientPanel({source,title:'cube',onPreview:()=>{},pickedPoints,onStartPick:start,onCancelPick:cancel}));for(const effect of hooks.effects)effect();}
 const get=(label:string)=>{const n=tree.find(n=>n.props['aria-label']===label);expect(n,label).toBeDefined();return n!;};
 const change=(label:string,value:string)=>{get(label).props.onChange({target:{value}});render();};
 const button=(name:string)=>tree.find(n=>n.type==='button'&&n.props.children===name)!;
 beforeEach(()=>{vi.useFakeTimers();workers.length=0;source=new Blob();vi.stubGlobal('Worker',class {onmessage=null;onerror=null;messages:Record<string,unknown>[]=[];constructor(){workers.push(this);}postMessage(m:Record<string,unknown>){this.messages.push(m);}terminate=vi.fn();});hooks.values=[];hooks.deps=[];hooks.cleanups=[];pickedPoints=null;cancel.mockClear();start.mockClear();render();});
 afterEach(()=>{for(const clean of hooks.cleanups)clean?.();vi.clearAllTimers();vi.useRealTimers();vi.restoreAllMocks();});
 it.each(['spherical','cylindrical'])('retains %s and exposes recovery after selecting physical Rings',metric=>{
  change('Gradient type','radial');change('Radial distance',metric);change('Gradient preview','physical');
  expect(get('Physical pattern').props.value).toBe('rings');expect(get('Radial distance').props.value).toBe(metric);
  expect(tree.some(n=>n.props['data-testid']==='radial-pattern-recovery')).toBe(true);
  change('Physical pattern','dither');expect(get('Radial distance').props.value).toBe(metric);
  expect(tree.some(n=>n.props['data-testid']==='radial-pattern-recovery')).toBe(false);
  change('Physical pattern','rings');change('Radial distance','legacy');
  expect(get('Radial distance').props.value).toBe('legacy');expect(tree.some(n=>n.props['data-testid']==='radial-pattern-recovery')).toBe(false);
 });
 it('routes an arbitrary two-point XYZ direction to cylindrical axis and preserves linear direction',()=>{
  change('Gradient type','radial');change('Radial distance','cylindrical');button('Pick direction').props.onClick();render();
  pickedPoints=[[2,3,4],[3,5,7]];render();render();
  for(const [i,label] of ['X','Y','Z'].entries())expect(get('Radial axis '+label).props.value).toBeCloseTo((i+1)/Math.sqrt(14));
  change('Gradient type','linear');expect(get('Direction X').props.value).toBe(1);expect(get('Direction Y').props.value).toBe(0);
 });
 it('Circular owns its XYZ pick, isolates the radial axis and cancels late results on type changes',()=>{
  change('Gradient type','circular');button('Pick direction').props.onClick();render();
  pickedPoints=[[2,3,4],[3,5,7]];render();render();
  for(const [i,label] of ['X','Y','Z'].entries())expect(get('Direction '+label).props.value).toBeCloseTo((i+1)/Math.sqrt(14));
  change('Gradient type','radial');change('Radial distance','cylindrical');expect(get('Radial axis Z').props.value).toBe(1);expect(get('Radial axis X').props.value).toBe(0);
  change('Gradient type','circular');button('Pick direction').props.onClick();render();change('Gradient type','radial');
  pickedPoints=[[0,0,0],[0,1,0]];render();expect(get('Radial axis Y').props.value).toBe(0);
  change('Gradient type','circular');expect(get('Direction X').props.value).toBeCloseTo(1/Math.sqrt(14));
 });
 it('cancels partial picks and ignores late results after metric changes or manual axis edits',()=>{
  change('Gradient type','radial');change('Radial distance','cylindrical');button('Pick direction').props.onClick();render();
  pickedPoints=[[0,0,0]];render();expect(button('Cancel')).toBeDefined();button('Cancel').props.onClick();render();
  pickedPoints=[[0,0,0],[1,2,3]];render();expect(get('Radial axis Z').props.value).toBe(1);
  button('Pick direction').props.onClick();render();change('Radial axis X','-2');pickedPoints=[[0,0,0],[1,2,3]];render();expect(get('Radial axis X').props.value).toBe(-2);
  change('Radial distance','spherical');expect(button('Pick direction')).toBeUndefined();expect(tree.some(n=>n.props['aria-label']==='Radial axis X')).toBe(false);
  expect(cancel).toHaveBeenCalled();
 });
 const loadCatalog=()=>{
  const catalog={sourceKey:'source-one',parts:[0,1].map(i=>({id:'source-one:'+i,index:i,lo:[i*40,0,0],hi:[i*40+20,20,18],issue:null,originalColors:['uncolored']}))};
  workers.find(w=>w.messages.some(m=>m.catalogOnly))!.onmessage!({data:{catalog}});render();
  return catalog;
 };
 it('retains independent configs, whole settings, shared identities and resets only selected',()=>{
  loadCatalog();change('Direction X','7');change('Gradient scope','part');change('Gradient part','source-one:0');change('Direction Y','2');button('Assign selected gradient').props.onClick();render();
  change('Gradient part','source-one:1');expect(get('Direction Y').props.value).toBe(0);change('Gradient type','circular');change('Gradient rotation','37');change('Gradient preview','physical');change('Physical pattern','dither');
  button('Assign selected gradient').props.onClick();render();change('Gradient part','source-one:0');expect(get('Direction Y').props.value).toBe(2);expect(get('Gradient type').props.value).toBe('linear');
  change('Gradient scope','whole');expect(get('Direction X').props.value).toBe(7);change('Gradient scope','part');change('Gradient part','source-one:1');expect(get('Gradient rotation').props.value).toBe(37);
  button('Reset selected gradient').props.onClick();render();expect(get('Gradient type').props.value).toBe('linear');change('Gradient part','source-one:0');expect(get('Direction Y').props.value).toBe(2);
  vi.advanceTimersByTime(125);const payload=workers.flatMap(w=>w.messages).filter(m=>m.perPart).at(-1)!;expect(Object.keys((payload.perPart as {assignments:unknown}).assignments!)).toEqual(['source-one:0']);
 });
 it('rejects stale async replies and clears source-relative assignments/mappings on source replacement',()=>{
  loadCatalog();change('Gradient scope','part');button('+ Stop').props.onClick();render();change('Selected gradient stop','2');button('Assign selected gradient').props.onClick();render();vi.advanceTimersByTime(125);
  const old=workers.find(w=>w.messages.some(m=>m.perPart))!;expect(old).toBeDefined();
  source=new Blob(['new source']);render();render();expect(get('Gradient part').props.disabled).toBe(true);expect(get('Selected gradient stop').props.value).toBe(0);expect(button('Assign selected gradient').props.disabled).toBe(true);expect(old.terminate).toHaveBeenCalled();
  old.onmessage!({data:{error:'STALE ASYNC MUST NOT APPEAR'}});render();expect(tree.some(n=>n.props.children==='STALE ASYNC MUST NOT APPEAR')).toBe(false);
  expect(tree.some(n=>typeof n.props.children==='string'&&n.props.children.includes('per-part assignments and original-color mappings were reset'))).toBe(true);
 });
 it('owns picks by selected bounds and cancels a partial pick on part switching',()=>{
  loadCatalog();change('Gradient scope','part');button('Pick direction').props.onClick();render();expect(start).toHaveBeenLastCalledWith({lo:[0,0,0],hi:[20,20,18]});
  pickedPoints=[[1,1,1]];render();change('Gradient part','source-one:1');pickedPoints=[[1,1,1],[10,12,14]];render();expect(get('Direction X').props.value).toBe(1);expect(get('Direction Y').props.value).toBe(0);
  button('Pick direction').props.onClick();render();pickedPoints=[[41,1,1],[42,3,4]];render();render();expect(get('Direction Y').props.value).toBeCloseTo(2/Math.sqrt(14));
 });

 it('new part defaults reference the current shared palette after old spool IDs are explicitly removed',()=>{
  loadCatalog();button('+ Filament').props.onClick();render();button('+ Filament').props.onClick();render();
  change('Stop filament','f3');change('Selected gradient stop','1');change('Stop filament','f4');
  expect(get('Remove filament 1').props.disabled).toBe(false);get('Remove filament 1').props.onClick();render();
  expect(get('Remove filament 1').props.disabled).toBe(false);get('Remove filament 1').props.onClick();render();
  change('Gradient scope','part');expect(get('Stop filament').props.value).toBe('f3');change('Selected gradient stop','1');expect(get('Stop filament').props.value).toBe('f4');
  button('Assign selected gradient').props.onClick();render();
 });

 it('Whole model keeps the exact accepted ideal and physical request payloads',()=>{
  button('Apply gradient').props.onClick();render();vi.advanceTimersByTime(125);
  const ideal=workers.flatMap(w=>w.messages).find(m=>m.exportFile===false);
  expect(ideal).toEqual({source,radialMetric:undefined,axis:[1,0,0],kind:'linear',centerOffset:[0,0,0],rotation:0,reverse:false,stops:[{position:0,color:[1,48/255,80/255,1]},{position:1,color:[48/255,96/255,1,1]}],count:0,mode:'smooth',title:'cube',exportFile:false});
  change('Gradient preview','physical');vi.advanceTimersByTime(125);
  const physical=workers.flatMap(w=>w.messages).find(m=>m.options);
  expect(physical).toEqual({source,title:'cube',options:{filaments:[{id:'f1',color:'#ff3050'},{id:'f2',color:'#3060ff'}],stops:[{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}],steps:8,kind:'linear',pattern:'rings',radialMetric:undefined,axis:[1,0,0],rotation:0,mode:'smooth',centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2},ditherPitch:1.68}});
 });

});
