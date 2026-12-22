import {getModelGradientSettings,saveModelGradientSettings} from '@/services/localModelLibrary';
import {initialConfig,defaultFilaments} from '@/lib/gradient/gradientConfig';
vi.mock('@/services/localModelLibrary',()=>({getModelGradientSettings:vi.fn(),saveModelGradientSettings:vi.fn(()=>Promise.resolve())}));
import {zipSync,strToU8} from 'fflate';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {ReactElement} from 'react';
// Render the real component with deterministic hooks. No WebGL, worker or DOM
// substitute is claimed as browser acceptance; these tests cover UI state routing.
const hooks=vi.hoisted(()=>({values:[] as unknown[],index:0,effects:[] as (()=>unknown)[],cleanups:[] as ((()=>void)|void)[],deps:[] as unknown[][]}));
vi.mock('react',()=>({
 useState:(initial:unknown)=>{const i=hooks.index++;if(!(i in hooks.values))hooks.values[i]=initial;return [hooks.values[i],(v:unknown)=>{hooks.values[i]=typeof v==='function'?v(hooks.values[i]):v;}];},
 useRef:(initial:unknown)=>{const i=hooks.index++;return hooks.values[i]??(hooks.values[i]={current:initial});},
 useCallback:(fn:unknown,deps:unknown[])=>{const i=hooks.index++;if(!hooks.deps[i]||deps.some((v,j)=>v!==hooks.deps[i][j])){hooks.deps[i]=deps;hooks.values[i]=fn;}return hooks.values[i];},
 useMemo:(fn:()=>unknown,deps:unknown[])=>{const i=hooks.index++;if(!hooks.deps[i]||deps.some((v,j)=>v!==hooks.deps[i][j])){hooks.deps[i]=deps;hooks.values[i]=fn();}return hooks.values[i];},
 useEffect:(fn:()=>unknown,deps:unknown[])=>{const i=hooks.index++;if(!hooks.deps[i]||deps.some((v,j)=>v!==hooks.deps[i][j])){hooks.deps[i]=deps;hooks.effects.push(()=>{hooks.cleanups[i]?.();hooks.cleanups[i]=fn() as (()=>void)|void;});}},
 useLayoutEffect:(fn:()=>unknown,deps:unknown[])=>{const i=hooks.index++;if(!hooks.deps[i]||deps.some((v,j)=>v!==hooks.deps[i][j])){hooks.deps[i]=deps;hooks.effects.push(()=>{hooks.cleanups[i]?.();hooks.cleanups[i]=fn() as (()=>void)|void;});}},
}));
import {GradientPanel} from './GradientPanel';
import {Group} from 'three';
import {buildSmoothPreview} from '@/lib/gradient/smoothPreview';
import {disposeColoredGroup} from '@/utils/coloredOffMesh';
vi.mock('@/lib/gradient/physicalPreview',()=>({buildPhysicalPreview:vi.fn(()=>{const g=new Group();g.add(new Group());return g;})}));
vi.mock('@/lib/gradient/smoothPreview',()=>({buildSmoothPreview:vi.fn(()=>{const g=new Group();g.add(new Group());return g;})}));
vi.mock('@/utils/coloredOffMesh',()=>({disposeColoredGroup:vi.fn(),buildColoredGroupFromOff:vi.fn()}));
type Node=ReactElement<{children?:unknown;onClick:()=>void;onBlur:()=>void;onChange:(e:{target:{value:string}})=>void;onToggle:(e:{currentTarget:{open:boolean}})=>void;[key:string]:unknown}>;
function nodes(value:unknown):Node[]{if(Array.isArray(value))return value.flatMap(nodes);if(!value||typeof value!=='object'||!('props' in value))return [];const n=value as Node;if(typeof n.type==='function')return nodes((n.type as (props:unknown)=>unknown)(n.props));return [n,...nodes(n.props.children)];}
describe('GradientPanel Radial recovery and picker ownership',()=>{
 let pickedPoints:[number,number,number][]|null=null;
 const preview=vi.fn();
 const cancel=vi.fn(()=>{pickedPoints=null;});const start=vi.fn(()=>{pickedPoints=[];});
 let physicalStl:Blob|null|undefined;
 let source=new Blob();
 let active=false;
 let modelId:string|undefined;
 let shared:ReturnType<typeof vi.fn<(state:import('@/lib/gradient/gradientDownload').GradientThreeMfExport|null)=>void>>;
 const workers:{onmessage:((e:{data:unknown})=>void)|null;messages:Record<string,unknown>[];terminate:()=>void}[]=[];
 let tree:Node[]=[];
 function render(){hooks.index=0;hooks.effects=[];tree=nodes(GradientPanel({modelId,active,source,physicalStl,title:'cube',onPreview:preview,onThreeMfExportChange:shared,pickedPoints,onStartPick:start,onCancelPick:cancel}));for(const effect of hooks.effects)effect();}
 const get=(label:string)=>{const n=tree.find(n=>n.props['aria-label']===label);expect(n,label).toBeDefined();return n!;};
 const change=(label:string,value:string)=>{get(label).props.onChange({target:{value}});render();};
 const button=(name:string)=>tree.find(n=>n.type==='button'&&n.props.children===name)!;
 const exportState=()=>shared.mock.calls.at(-1)?.[0];
 const exportReady=()=>exportState()?.available??false;
 // The export menu is the only 3MF route: tests trigger preparation through
 // the shared export state, exactly like the toolbar does.
 const prepareExport=()=>{void exportState()?.getArchive().catch(()=>{});render();};
 beforeEach(()=>{vi.useFakeTimers();workers.length=0;active=false;modelId=undefined;shared=vi.fn();physicalStl=undefined;source=new Blob();vi.stubGlobal('Worker',class {onmessage=null;onerror=null;messages:Record<string,unknown>[]=[];constructor(){workers.push(this);}postMessage(m:Record<string,unknown>){this.messages.push(m);}terminate=vi.fn();});hooks.values=[];hooks.deps=[];hooks.cleanups=[];pickedPoints=null;cancel.mockClear();start.mockClear();preview.mockClear();render();expect(get('Gradient preview').props.value).toBe('physical');change('Gradient preview','ideal');});
 afterEach(()=>{for(const clean of hooks.cleanups)clean?.();vi.clearAllTimers();vi.useRealTimers();vi.restoreAllMocks();});
 const mountModel=(id:string,visible:boolean)=>{for(const clean of hooks.cleanups)clean?.();hooks.values=[];hooks.deps=[];hooks.cleanups=[];workers.length=0;modelId=id;active=visible;render();};
 const savedRecord=()=>{const sourceKey='a'.repeat(64);return {version:2,modelId:'model-a',sourceKey,configs:{whole:{...initialConfig,pattern:'rings',count:13}},filaments:defaultFilaments,assigned:[],unassigned:{},scope:'whole',selectedPart:sourceKey+':0',previewMode:'ideal',enabled:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}};};
 it('routes factor only to Stepped Bands, retains it on presets/Restore and omits it from old requests',()=>{
  open();change('Gradient preview','physical');change('Physical pattern','lines');change('Gradient transition','step');
  expect(get('Minimum band factor').props.value).toBe(1);change('Minimum band factor','0.75');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{minimumBandWidthFactor:.75,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2},ditherPitch:1.68}});
  change('Nozzle preset','0.60');expect(get('Minimum band factor').props.value).toBe(.75);
  button('Restore original').props.onClick();render();expect(get('Minimum band factor').props.value).toBe(.75);expect(button('Download physical 3MF')).toBeUndefined();
  button('Apply gradient').props.onClick();render();change('Gradient transition','smooth');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('minimumBandWidthFactor');expect(tree.some(n=>n.props['aria-label']==='Minimum band factor')).toBe(false);
  change('Physical pattern','dither');change('Gradient transition','step');vi.advanceTimersByTime(125);expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('minimumBandWidthFactor');
 });
 it('opts into precise Rings only for whole-model Rings and retains the explicit choice',()=>{
  open();change('Gradient type','radial');change('Gradient preview','physical');change('Physical pattern','rings');vi.advanceTimersByTime(125);
  expect(get('Ring precision').props.value).toBe('standard');expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('preciseRings');
  change('Ring precision','high');vi.advanceTimersByTime(125);expect(latestExport().messages.at(-1)?.options).toMatchObject({preciseRings:true,pattern:'rings'});
  change('Physical pattern','dither');vi.advanceTimersByTime(125);expect(tree.some(n=>n.props['aria-label']==='Ring precision')).toBe(false);expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('preciseRings');
  change('Physical pattern','rings');vi.advanceTimersByTime(125);expect(get('Ring precision').props.value).toBe('high');expect(latestExport().messages.at(-1)?.options).toMatchObject({preciseRings:true});
  change('Gradient preview','ideal');prepareExport();expect(latestExport().messages.at(-1)?.options).toMatchObject({preciseRings:true});
  change('Ring precision','standard');change('Gradient preview','physical');vi.advanceTimersByTime(125);expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('preciseRings');
 });
 it('warns before standard/high Rings run on non-flat geometry and hides it otherwise',()=>{
  const boxMesh=(height:number)=>{
   const c:[number,number,number][]=[[-8,-8,0],[8,-8,0],[8,8,0],[-8,8,0],[-8,-8,height],[8,-8,height],[8,8,height],[-8,8,height]];
   const f=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[2,3,7],[2,7,6],[0,4,7],[0,7,3],[1,2,6],[1,6,5]];
   return {vertices:c,faces:f.map(t=>({vertices:t,color:null}))};
  };
  const loadMeshCatalog=(height:number)=>{
   const catalog={sourceKey:'source-mesh',parts:[{id:'source-mesh:0',index:0,lo:[-8,-8,0],hi:[8,8,height],closed:true,issue:null,originalColors:['uncolored'],mesh:boxMesh(height)}]};
   workers.filter(w=>w.messages.some(m=>m.catalogOnly)).at(-1)!.onmessage!({data:{catalog}});render();
  };
  const warning=()=>tree.some(n=>n.props['data-testid']==='rings-geometry-warning');
  loadMeshCatalog(30); // Tall box: not a flat XY extrusion.
  expect(warning()).toBe(false); // Dither default needs no warning.
  change('Gradient type','radial');change('Physical pattern','rings');
  expect(get('Ring precision').props.value).toBe('standard');
  expect(warning()).toBe(true);
  change('Ring precision','high');expect(warning()).toBe(true);
  button('Use Progressive Rings').props.onClick();render();
  expect(get('Ring precision').props.value).toBe('progressive');
  expect(warning()).toBe(false);
  change('Ring precision','standard');expect(warning()).toBe(true);
  change('Physical pattern','dither');expect(warning()).toBe(false);
  // A flat plate takes standard Rings without a warning.
  source=new Blob(['flat source']);render();render();
  loadMeshCatalog(2);
  change('Gradient type','radial');change('Physical pattern','rings');
  expect(get('Ring precision').props.value).toBe('standard');
  expect(warning()).toBe(false);
 });
 it('selects progressive Rings atomically, wires range, and keeps legacy routes available',()=>{
  open();change('Gradient type','circular');change('Center offset Z','2');
  const before=workers.flatMap(w=>w.messages).filter(m=>m.options).length;
  get('Rings pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(get('Rings pattern').props['aria-pressed']).toBe(true);
  expect(get('Ring precision').props.value).toBe('progressive');
  expect(workers.flatMap(w=>w.messages).filter(m=>m.options)).toHaveLength(before+1);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{kind:'radial',pattern:'rings',mode:'smooth',centerOffset:[0,0,0],preciseRings:true,ringSpacing:'progressive',ringRange:{start:0,end:1},filaments:defaultFilaments}});
  change('Gradient start','20');change('Gradient end','80');button('Reverse').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{reverse:true,ringRange:{start:.2,end:.8}}});
  change('Gradient start','100');expect(Number(get('Gradient start').props.value)).toBeLessThan(Number(get('Gradient end').props.value));
  change('Gradient start','20');change('Gradient preview','ideal');vi.advanceTimersByTime(125);
  expect(latestPreview().messages.at(-1)).toMatchObject({ringRange:{start:.2,end:.8},reverse:true,kind:'radial'});
  prepareExport();expect(latestExport().messages.at(-1)).toMatchObject({options:{ringRange:{start:.2,end:.8},ringSpacing:'progressive'}});
  change('Ring precision','standard');change('Gradient preview','physical');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('ringSpacing');expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('ringRange');expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('preciseRings');
  expect(tree.some(n=>n.props['aria-label']==='Gradient start')).toBe(false);
  get('Lines pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{kind:'linear',pattern:'lines',mode:'smooth',fadeSettings:{thickness:1,fade:100},ringRange:{start:0,end:1}}});expect(get('Lines pattern').props['aria-pressed']).toBe(true);
  get('Dither pattern').props.onClick();render();vi.advanceTimersByTime(125);expect(latestExport().messages.at(-1)).toMatchObject({options:{pattern:'dither',kind:'linear'}});
 });
 it('resets Rings to Linear Smooth when Dither is selected',()=>{
  open();get('Rings pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{pattern:'rings',kind:'radial',mode:'smooth'}});
  get('Dither pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{pattern:'dither',kind:'linear',mode:'smooth'}});
  expect(get('Gradient type').props.value).toBe('linear');
  expect(get('Gradient transition').props.value).toBe('smooth');
 });
 it('retains explicit progressive options through saved hydration and Restore, and blocks incompatible edits',async()=>{
  const saved=savedRecord();vi.mocked(getModelGradientSettings).mockResolvedValue({...saved,enabled:true,previewMode:'physical',configs:{whole:{...saved.configs.whole,kind:'radial',preciseRings:true,ringSpacing:'progressive',ringRange:{start:.15,end:.9}}}});
  mountModel('model-a',true);await Promise.resolve();render();render();
  const sourceKey='a'.repeat(64);workers.find(w=>w.messages.some(m=>m.catalogOnly))!.onmessage!({data:{catalog:{sourceKey,parts:[{id:sourceKey+':0',originalColors:['uncolored']}]}}});render();render();render();vi.advanceTimersByTime(125);
  expect(get('Gradient start').props.value).toBe(15);expect(get('Gradient end').props.value).toBe(90);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{ringSpacing:'progressive',ringRange:{start:.15,end:.9}}});
  button('Restore original').props.onClick();render();expect(saveModelGradientSettings).toHaveBeenLastCalledWith('model-a',expect.objectContaining({enabled:false,configs:expect.objectContaining({whole:expect.objectContaining({ringRange:{start:.15,end:.9}})})}));
  button('Apply gradient').props.onClick();render();change('Radial distance','spherical');vi.advanceTimersByTime(125);
  expect(tree.some(n=>n.props['data-testid']==='radial-pattern-recovery')).toBe(true);expect(exportReady()).toBe(false);
  get('Rings pattern').props.onClick();render();vi.advanceTimersByTime(125);expect(latestExport().messages.at(-1)).toMatchObject({options:{ringSpacing:'progressive',ringRange:{start:.15,end:.9},radialMetric:undefined}});
 });
 it('shares thickness and Fade between the main pattern tiles and disables manual steps',()=>{
  open();get('Rings pattern').props.onClick();render();change('Line thickness','2');change('Fade','500');change('Gradient start','10');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{fadeSettings:{thickness:2,fade:500},steps:2,ringRange:{start:.1,end:1},preciseRings:true}});
  expect(tree.some(n=>n.props['aria-label']==='Gradient steps')).toBe(false);
  get('Lines pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{pattern:'lines',fadeSettings:{thickness:2,fade:500},ringRange:{start:.1,end:1}}});
  expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('preciseRings');
  get('Dither pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)?.options).not.toHaveProperty('fadeSettings');expect(tree.some(n=>n.props['aria-label']==='Fade')).toBe(false);expect(get('Gradient steps')).toBeDefined();
 });
 it('applies Fade presets atomically without changing any other physical options',()=>{
  open();expect(tree.some(n=>n.props['aria-label']==='Fade preset')).toBe(false);
  get('Rings pattern').props.onClick();render();
  expect(get('Fade preset').props.value).toBe('fine');expect(get('Fade').props.value).toBe(100);
  change('Gradient start','20');change('Gradient end','80');button('Reverse').props.onClick();render();
  change('Nozzle preset','0.60');change('Filament 1 color','#123456');vi.advanceTimersByTime(125);
  change('Fade','101');vi.advanceTimersByTime(125);expect(get('Fade preset').props.value).toBe('custom');
  const original=latestExport().messages.at(-1)!.options as Record<string,unknown>;
  for(const [id,thickness,fade] of [['fine',1,100],['balanced',1,175],['strong',1,350],['robust',1.2,175]] as const){
   const count=workers.flatMap(w=>w.messages).filter(m=>m.options).length;
   change('Fade preset',id);
   expect(get('Fade preset').props.value).toBe(id);
   expect(get('Line thickness').props.value).toBe(thickness);expect(get('Fade').props.value).toBe(fade);
   vi.advanceTimersByTime(125);
   expect(workers.flatMap(w=>w.messages).filter(m=>m.options)).toHaveLength(count+1);
   expect(latestExport().messages.at(-1)!.options).toEqual({...original,fadeSettings:{thickness,fade}});
  }
  change('Fade','176');expect(get('Fade preset').props.value).toBe('custom');expect(get('Line thickness').props.value).toBe(1.2);
  change('Fade','175');expect(get('Fade preset').props.value).toBe('robust');
  get('Lines pattern').props.onClick();render();expect(get('Fade preset').props.value).toBe('robust');
  change('Fade preset','fine');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)!.options).toMatchObject({pattern:'lines',fadeSettings:{thickness:1,fade:100},ringRange:{start:.2,end:.8},reverse:true});
  get('Dither pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(tree.some(n=>n.props['aria-label']==='Fade preset')).toBe(false);
  expect(latestExport().messages.at(-1)!.options).not.toHaveProperty('fadeSettings');
 });
 it('derives the preset from saved V2 values and persists only numeric Fade settings',async()=>{
  const saved=savedRecord();vi.mocked(getModelGradientSettings).mockResolvedValue({...saved,enabled:true,previewMode:'physical',configs:{whole:{...saved.configs.whole,kind:'radial',preciseRings:true,ringSpacing:'progressive',ringRange:{start:.15,end:.9},fadeSettings:{thickness:1.2,fade:300}}}});
  mountModel('model-a',true);await Promise.resolve();render();render();
  const sourceKey='a'.repeat(64);workers.find(w=>w.messages.some(m=>m.catalogOnly))!.onmessage!({data:{catalog:{sourceKey,parts:[{id:sourceKey+':0',originalColors:['uncolored']}]}}});render();render();render();
  expect(get('Fade preset').props.value).toBe('custom');expect(get('Line thickness').props.value).toBe(1.2);expect(get('Fade').props.value).toBe(300);
  change('Fade preset','robust');expect(get('Fade').props.value).toBe(175);
  change('Fade preset','fine');change('Fade','101');expect(get('Fade preset').props.value).toBe('custom');
  expect(saveModelGradientSettings).toHaveBeenLastCalledWith('model-a',expect.objectContaining({version:2,configs:expect.objectContaining({whole:expect.objectContaining({fadeSettings:{thickness:1,fade:101},ringRange:{start:.15,end:.9}})})}));
  const persisted=vi.mocked(saveModelGradientSettings).mock.calls.at(-1)![1] as unknown as {configs:{whole:Record<string,unknown>}};
  expect(persisted.configs.whole).not.toHaveProperty('fadePreset');
 });
 it('keeps new progressive options out of per-part requests',()=>{
  loadCatalog();open();change('Gradient scope','part');get('Rings pattern').props.onClick();render();button('Assign selected gradient').props.onClick();render();vi.advanceTimersByTime(125);
  expect(tree.some(n=>n.props['aria-label']==='Gradient start')).toBe(false);
  const req=workers.flatMap(w=>w.messages).filter(m=>m.perPart).at(-1)!;
  const assignment=(req.perPart as {assignments:Record<string,Record<string,unknown>>}).assignments['source-one:0'];
  expect(assignment).toMatchObject({kind:'radial',pattern:'rings'});expect(assignment).not.toHaveProperty('preciseRings');expect(assignment).not.toHaveProperty('ringRange');
 });
 it('allows clearing and typing 15 without clamping intermediate text to 2',()=>{
   open();change('Gradient type','radial');change('Gradient preview','physical');change('Physical pattern','rings');vi.advanceTimersByTime(125);
   const requestCount=()=>workers.flatMap(w=>w.messages).filter(m=>m.options).length;
   const before=requestCount();
   change('Gradient steps','');expect(get('Gradient steps').props.value).toBe('');vi.advanceTimersByTime(150);expect(requestCount()).toBe(before);
   expect(exportReady()).toBe(false);expect(button('Export mix recipes JSON').props.disabled).toBe(true);
   change('Gradient steps','1');expect(get('Gradient steps').props.value).toBe('1');vi.advanceTimersByTime(150);expect(requestCount()).toBe(before);
   change('Gradient steps','15');expect(get('Gradient steps').props.value).toBe(15);vi.advanceTimersByTime(150);
   expect(latestExport().messages.at(-1)).toMatchObject({options:{steps:15,kind:'radial',pattern:'rings'}});
   change('Gradient steps','');get('Gradient steps').props.onBlur();render();expect(get('Gradient steps').props.value).toBe(15);
   change('Gradient steps','31');get('Gradient steps').props.onBlur();render();expect(get('Gradient steps').props.value).toBe(15);
  });
 it('changes only nozzle and width for presets, preserves custom values and explicit pitch',()=>{
  change('Gradient preview','physical');change('Layer height','0.13');change('Dither pitch','1.68');change('Gradient steps','12');change('Direction Y','2');
  for(const [preset,width] of [['0.20',.21],['0.40',.42],['0.60',.63],['0.80',.84]] as const){
   change('Nozzle preset',preset);expect(get('Nozzle preset').props.value).toBe(preset);expect(get('Line width').props.value).toBe(width);expect(get('Layer height').props.value).toBe(.13);expect(get('Gradient steps').props.value).toBe(12);expect(get('Direction Y').props.value).toBe(2);expect(get('Dither pitch').props.value).toBe(1.68);
  }
  change('Line width','0.91');expect(get('Nozzle preset').props.value).toBe('custom');change('Nozzle preset','custom');expect(get('Line width').props.value).toBe(.91);expect(get('Nozzle diameter').props.value).toBe(.8);
 });
 it('hydrates old custom profile and persists it through preset selection and restore',async()=>{
  vi.mocked(getModelGradientSettings).mockResolvedValue({...savedRecord(),profile:{nozzle:.35,lineWidth:.39,layerHeight:.13}});
  mountModel('model-a',true);await Promise.resolve();render();render();const sourceKey='a'.repeat(64);workers.find(w=>w.messages.some(m=>m.catalogOnly))!.onmessage!({data:{catalog:{sourceKey,parts:[{id:sourceKey+':0',originalColors:['uncolored']}]}}});render();render();render();
  expect(get('Nozzle preset').props.value).toBe('custom');expect(get('Line width').props.value).toBe(.39);
  change('Nozzle preset','0.60');change('Line width','0.68');button('Apply gradient').props.onClick();render();button('Restore original').props.onClick();render();
  expect(get('Line width').props.value).toBe(.68);expect(get('Layer height').props.value).toBe(.13);expect(saveModelGradientSettings).toHaveBeenLastCalledWith('model-a',expect.objectContaining({enabled:false,profile:{nozzle:.6,lineWidth:.68,layerHeight:.13}}));
 });
 it('defaults to physical only on explicit entry and never offers target-color export',()=>{
  mountModel('',false);render();expect(get('Gradient preview').props.value).toBe('physical');
  vi.advanceTimersByTime(150);expect(workers.flatMap(w=>w.messages).filter(m=>m.options)).toHaveLength(0);
  active=true;render();render();vi.advanceTimersByTime(150);
  expect(workers.flatMap(w=>w.messages).filter(m=>m.options)).toHaveLength(1);
  expect(workers.flatMap(w=>w.messages).some(m=>'exportFile' in m)).toBe(false);
  expect(button('Download target-color 3MF')).toBeUndefined();expect(exportReady()).toBe(false);
 });
 it('waits for versioned hydration, retains Restore and does not start an ideal worker on explicit re-entry',async()=>{
  let resolve!:(raw:unknown)=>void;vi.mocked(getModelGradientSettings).mockReturnValue(new Promise(r=>resolve=r));
  mountModel('model-a',true);render();vi.advanceTimersByTime(150);expect(workers.flatMap(w=>w.messages).filter(m=>m.kind!==undefined)).toHaveLength(0);
  resolve(savedRecord());await Promise.resolve();render();render();
  const sourceKey='a'.repeat(64);workers.find(w=>w.messages.some(m=>m.catalogOnly))!.onmessage!({data:{catalog:{sourceKey,parts:[{id:sourceKey+':0',originalColors:['uncolored']}]}}});render();render();render();
  expect(get('Gradient steps').props.value).toBe(13);expect(get('Physical pattern').props.value).toBe('rings');expect(get('Gradient preview').props.value).toBe('ideal');expect(button('Apply gradient')).toBeDefined();vi.advanceTimersByTime(150);expect(workers.flatMap(w=>w.messages).filter(m=>m.kind!==undefined)).toHaveLength(0);
  button('Apply gradient').props.onClick();render();vi.advanceTimersByTime(150);expect(workers.flatMap(w=>w.messages).filter(m=>m.kind!==undefined)).toHaveLength(1);
  expect(saveModelGradientSettings).toHaveBeenCalledWith('model-a',expect.objectContaining({enabled:true}));
  expect(exportReady()).toBe(false);const before=workers.length;
  prepareExport();expect(workers.length).toBe(before);
  expect(get('Gradient type').props.value).toBe('linear');expect(get('Physical pattern').props.value).toBe('rings');
  change('Gradient type','radial');expect(exportReady()).toBe(true);
  prepareExport();expect(workers.at(-1)!.messages.at(-1)).toEqual(expect.objectContaining({source,options:expect.objectContaining({steps:13,kind:'radial',pattern:'rings',filaments:defaultFilaments})}));expect(workers.flatMap(w=>w.messages).some(m=>'exportFile' in m)).toBe(false);
 });
 it('ignores a model storage read after unmount rather than attaching it to another model',async()=>{
  let resolve!:(raw:unknown)=>void;vi.mocked(getModelGradientSettings).mockReturnValue(new Promise(r=>resolve=r));mountModel('model-a',false);for(const clean of hooks.cleanups)clean?.();const before=JSON.stringify(hooks.values);resolve(savedRecord());await Promise.resolve();expect(JSON.stringify(hooks.values)).toBe(before);
 });
 it('does not apply saved active gradient until explicit tab entry, including catalog failure fallback',async()=>{
  vi.mocked(getModelGradientSettings).mockResolvedValue({...savedRecord(),enabled:true});
  mountModel('model-a',false);await Promise.resolve();render();render();
  workers.find(w=>w.messages.some(m=>m.catalogOnly))!.onmessage!({data:{error:'catalog unavailable'}});render();render();
  vi.advanceTimersByTime(150);expect(workers.flatMap(w=>w.messages).filter(m=>m.kind!==undefined)).toHaveLength(0);
  expect(tree.find(n=>n.type==='fieldset')?.props.disabled).toBe(false);expect(get('Gradient steps').props.value).toBe(13);
  active=true;render();render();vi.advanceTimersByTime(150);
  expect(workers.flatMap(w=>w.messages).filter(m=>m.kind!==undefined)).toHaveLength(1);
 });
 it.each(['spherical','cylindrical'])('retains %s and exposes recovery after selecting physical Rings',metric=>{
  change('Gradient type','radial');change('Radial distance',metric);change('Gradient preview','physical');change('Physical pattern','rings');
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
 it('discards an unfinished step edit on part, scope and source changes',()=>{
  loadCatalog();change('Gradient steps','15');change('Gradient steps','1');
  change('Gradient scope','part');render();expect(get('Gradient steps').props.value).toBe(8);
  change('Gradient steps','');change('Gradient part','source-one:1');render();expect(get('Gradient steps').props.value).toBe(8);
  change('Gradient part','source-one:0');expect(get('Gradient steps').props.value).toBe(8);
  change('Gradient scope','whole');expect(get('Gradient steps').props.value).toBe(15);
  change('Gradient steps','1');source=new Blob(['changed']);render();render();expect(get('Gradient steps').props.value).toBe(15);
 });
 it('retains Radial and the palette when Lines becomes incompatible and explicitly recovers to Rings',()=>{
  open();change('Gradient preview','physical');change('Physical pattern','lines');vi.advanceTimersByTime(125);
  const old=latestExport(),before=workers.length;
  change('Gradient type','radial');render();vi.advanceTimersByTime(150);
  expect(old.terminate).toHaveBeenCalled();expect(workers.length).toBe(before);expect(preview).toHaveBeenLastCalledWith(null);
  expect(get('Physical pattern').props.value).toBe('lines');expect(get('Gradient type').props.value).toBe('radial');
  expect(nodes(get('Physical pattern').props.children).find(n=>n.props.value==='lines')?.props.disabled).toBe(true);
  expect(exportReady()).toBe(false);
  expect(tree.some(n=>n.props.children==='Computing physical assignment…')).toBe(false);
  button('Use Rings').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({options:{kind:'radial',pattern:'rings',steps:8,filaments:defaultFilaments}});
 });
 it('blocks incompatible physical export in Ideal while retaining the reference preview',()=>{
  open();change('Gradient type','radial');change('Physical pattern','rings');change('Gradient transition','step');vi.advanceTimersByTime(125);
  expect(workers.flatMap(w=>w.messages).some(m=>m.kind!==undefined&&m.kind==='radial')).toBe(true);
  expect(exportReady()).toBe(false);
  button('Use Smooth').props.onClick();render();expect(exportReady()).toBe(true);
  change('Gradient type','circular');expect(exportReady()).toBe(false);
  expect(nodes(get('Physical pattern').props.children).filter(n=>n.type==='option'&&n.props.disabled).map(n=>n.props.value)).toEqual(['rings','lines']);
  button('Use Spatial Dither').props.onClick();render();expect(exportReady()).toBe(true);expect(get('Gradient type').props.value).toBe('circular');
 });
 it('preflights Stepped Bands direction and palette without changing either',()=>{
  open();change('Physical pattern','lines');change('Gradient transition','step');change('Direction Y','1');
  expect(exportReady()).toBe(false);expect(get('Direction Y').props.value).toBe(1);
  button('Use Smooth').props.onClick();render();expect(exportReady()).toBe(true);
  change('Direction Y','0');change('Gradient transition','step');button('+ Filament').props.onClick();render();
  expect(exportReady()).toBe(false);expect(get('Filament 3 color')).toBeDefined();
  button('Use Spatial Dither').props.onClick();render();expect(exportReady()).toBe(true);
 });
 it('checks assigned parts only and locates an incompatible assignment on another part',()=>{
  loadCatalog();open();change('Gradient scope','part');button('Assign selected gradient').props.onClick();render();
  change('Gradient part','source-one:1');change('Physical pattern','rings');
  expect(exportReady()).toBe(true);
  button('Assign selected gradient').props.onClick();render();change('Gradient part','source-one:0');
  expect(exportReady()).toBe(false);expect(tree.some(n=>String(n.props.children).startsWith('Part 2: Rings requires Radial'))).toBe(true);
  button('Select part with issue').props.onClick();render();expect(get('Gradient part').props.value).toBe('source-one:1');expect(get('Physical pattern').props.value).toBe('rings');
  button('Use Spatial Dither').props.onClick();render();expect(exportReady()).toBe(true);
 });
 it('keeps per-part factors independent and omits the field from a Smooth part request',()=>{
  loadCatalog();open();change('Gradient preview','physical');change('Gradient scope','part');change('Gradient part','source-one:0');change('Physical pattern','lines');change('Gradient transition','step');change('Minimum band factor','1.5');button('Assign selected gradient').props.onClick();render();
  change('Gradient part','source-one:1');change('Physical pattern','lines');change('Gradient transition','step');expect(get('Minimum band factor').props.value).toBe(1);change('Minimum band factor','0.75');change('Gradient transition','smooth');button('Assign selected gradient').props.onClick();render();vi.advanceTimersByTime(125);
  const payload=workers.flatMap(w=>w.messages).filter(m=>m.perPart).at(-1)!.perPart as {assignments:Record<string,Record<string,unknown>>};
  expect(payload.assignments['source-one:0']).toMatchObject({minimumBandWidthFactor:1.5,mode:'step',profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});expect(payload.assignments['source-one:1']).not.toHaveProperty('minimumBandWidthFactor');
  change('Gradient part','source-one:0');expect(get('Minimum band factor').props.value).toBe(1.5);
 });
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

 it('adding a filament creates its color stop, and removing it removes the stop',()=>{
  button('+ Filament').props.onClick();render();
  expect(get('Filament 3 color')).toBeDefined();
  expect(tree.some(n=>Array.isArray(n.props.children)&&n.props.children.join('')==='Color stops · 3')).toBe(true);
  expect(get('Stop filament').props.value).toBe('f3');
  expect(get('Stop position percent').props.value).toBe(50);
  const notice=tree.find(n=>n.props['data-testid']==='gradient-filament-notice');
  // Labels follow gradient order: the new mid-gradient filament is F2,
  // not F3 (the bar used to read F1, F3, F2).
  expect(String(notice?.props.children)).toContain('F2 added as a color stop at 50%');
  // End-stop filaments explain why they cannot be removed.
  expect(get('Remove filament 1').props.disabled).toBe(true);
  expect(String(get('Remove filament 1').props.title)).toContain('end color stop');
  expect(get('Remove filament 3').props.disabled).toBe(true);
  expect(get('Remove filament 2').props.disabled).toBe(false);
  get('Remove filament 2').props.onClick();render();
  expect(tree.some(n=>n.props['aria-label']==='Filament 3 color')).toBe(false);
  expect(tree.some(n=>Array.isArray(n.props.children)&&n.props.children.join('')==='Color stops · 2')).toBe(true);
 });
 it('new part defaults reference the current shared palette after old spool IDs are explicitly removed',()=>{
  loadCatalog();button('+ Filament').props.onClick();render();button('+ Filament').props.onClick();render();
  // Auto-created stops: f1@0, f4@25, f3@50, f2@100. Reassign the end
  // stops to the new filaments so the old ones can be removed.
  expect(tree.some(n=>Array.isArray(n.props.children)&&n.props.children.join('')==='Color stops · 4')).toBe(true);
  change('Selected gradient stop','0');change('Stop filament','f3');
  change('Selected gradient stop','3');change('Stop filament','f4');
  // Labels are gradient-ordered (f1, f4, f3, f2): after reassigning the
  // end stops, f1 is filament 1 and f2 is filament 4, then 3.
  expect(get('Remove filament 1').props.disabled).toBe(false);get('Remove filament 1').props.onClick();render();
  expect(get('Remove filament 3').props.disabled).toBe(false);get('Remove filament 3').props.onClick();render();
  change('Gradient scope','part');
  // Remaining palette is gradient-ordered [f4, f3], so new part defaults
  // reference f4 first, then f3 — the current shared palette either way.
  expect(get('Stop filament').props.value).toBe('f4');change('Selected gradient stop','1');expect(get('Stop filament').props.value).toBe('f3');
  button('Assign selected gradient').props.onClick();render();
 });

 it('Whole model keeps the exact accepted ideal and physical request payloads',()=>{
  button('Apply gradient').props.onClick();render();vi.advanceTimersByTime(125);
  const ideal=workers.flatMap(w=>w.messages).find(m=>m.kind!==undefined);
  expect(ideal).toEqual({source,radialMetric:undefined,axis:[1,0,0],kind:'linear',centerOffset:[0,0,0],rotation:0,reverse:false,stops:[{position:0,color:[1,48/255,80/255,1]},{position:1,color:[48/255,96/255,1,1]}],count:0,mode:'smooth'});
  change('Gradient preview','physical');vi.advanceTimersByTime(125);
  const physical=workers.flatMap(w=>w.messages).find(m=>m.options);
  expect(physical).toEqual({source,title:'cube',general3d:true,ditherCellProbe:true,ditherUnionProbe:true,ditherTopologyProbe:true,options:{filaments:[{id:'f1',color:'#ff3050'},{id:'f2',color:'#3060ff'}],stops:[{position:0,filamentId:'f1'},{position:1,filamentId:'f2'}],steps:8,kind:'linear',pattern:'dither',radialMetric:undefined,axis:[1,0,0],rotation:0,mode:'smooth',centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2},ditherPitch:1.68}});
 });

 it('uses standard General 3D for whole-model Dither, Lines and Rings without an experimental flag',()=>{
  open();change('Gradient preview','physical');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({general3d:true,ditherCellProbe:true,ditherUnionProbe:true,ditherTopologyProbe:true});
  get('Lines pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({general3d:true,options:{pattern:'lines',kind:'linear',mode:'smooth',fadeSettings:{thickness:1,fade:100}}});
  get('Rings pattern').props.onClick();render();vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).toMatchObject({general3d:true,options:{pattern:'rings',kind:'radial',mode:'smooth',preciseRings:true,ringSpacing:'progressive'}});
  get('Lines pattern').props.onClick();render();change('Gradient transition','step');vi.advanceTimersByTime(125);
  expect(latestExport().messages.at(-1)).not.toHaveProperty('general3d');
 });
 const open=()=>{active=true;render();render();};
 const latestPreview=()=>workers.filter(w=>w.messages.some(m=>m.kind!==undefined)).at(-1)!;
 const latestExport=()=>workers.filter(w=>w.messages.some(m=>m.options)).at(-1)!;
 const replyPreview=(w=latestPreview())=>{w.onmessage!({data:{mesh:{vertices:[],faces:[]},smooth:{kind:"linear",axis:[1,0,0],span:10,stops:[{position:0,color:[1,0,0,1]},{position:1,color:[0,1,0,1]}]}}});render();};
 const flush=async()=>{await vi.advanceTimersByTimeAsync(0);render();};
 const zipBlob=()=>new Blob([zipSync(Object.fromEntries(['[Content_Types].xml','_rels/.rels','3D/3dmodel.model','Metadata/project_settings.config'].map(k=>[k,strToU8('unit archive entry')])) ) as Uint8Array<ArrayBuffer>]);

 it('retains configuration and preview ownership across inactive tabs without new work',()=>{
  open();vi.advanceTimersByTime(125);replyPreview();change('Direction Y','2');vi.advanceTimersByTime(125);replyPreview();
  const before=workers.length, group=preview.mock.calls.at(-1)?.[0];
  active=false;render();render();expect(get('Direction Y').props.value).toBe(2);
  open();vi.advanceTimersByTime(125);expect(workers.length).toBe(before);expect(preview.mock.calls.at(-1)?.[0]).toBe(group);
 });
 it('shows active pressed state and cancels partial picks without changing direction',()=>{
  open();change('Direction Y','3');button('Pick direction').props.onClick();render();
  expect(button('Pick direction').props['aria-pressed']).toBe(true);expect(button('Pick direction').props.className).toContain('bg-adam-blue/20');
  pickedPoints=[[1,2,3]];render();button('Cancel').props.onClick();render();
  expect(button('Pick direction').props['aria-pressed']).toBe(false);expect(get('Direction Y').props.value).toBe(3);
  button('Pick direction').props.onClick();render();pickedPoints=[[1,2,3],[1,4,3]];render();render();
  expect(get('Direction Y').props.value).toBe(1);expect(button('Pick direction').props['aria-pressed']).toBe(false);
  button('Pick direction').props.onClick();render();active=false;render();render();expect(pickedPoints).toBeNull();
 });
 it('starts only after explicit editing intent; restore survives edits and reopen',()=>{
  vi.advanceTimersByTime(125);expect(workers.flatMap(w=>w.messages).some(m=>m.kind!==undefined)).toBe(false);
  open();vi.advanceTimersByTime(125);replyPreview();expect(preview.mock.calls.at(-1)?.[0]).toBeInstanceOf(Group);
  button('Restore original').props.onClick();render();const before=workers.length;
  change('Direction X','2');open();vi.advanceTimersByTime(125);
  expect(workers).toHaveLength(before);expect(preview.mock.calls.at(-1)?.[0]).toBeNull();
  button('Apply gradient').props.onClick();render();vi.advanceTimersByTime(125);expect(workers.length).toBeGreaterThan(before);
 });
 it('keeps and disposes last valid compatible preview, cancels stale work and clears on source change',()=>{
  open();vi.advanceTimersByTime(125);replyPreview();const first=preview.mock.calls.at(-1)![0];preview.mockClear();
  change('Direction X','2');const obsolete=workers.at(-1)!;vi.advanceTimersByTime(60);change('Direction X','3');vi.advanceTimersByTime(125);
  expect(preview).not.toHaveBeenCalled();expect(obsolete.terminate).toHaveBeenCalled();
  obsolete.onmessage!({data:{error:'stale'}});render();expect(tree.some(n=>n.props.children==='stale')).toBe(false);
  replyPreview();expect(disposeColoredGroup).toHaveBeenCalledWith(first);
  source=new Blob(['replacement']);render();expect(preview.mock.calls.at(-1)![0]).toBeNull();
 });
 it.each([{}, {error:'invalid direction'}])('shows invalid preview/error response and releases last scene: %j',data=>{
  open();vi.advanceTimersByTime(125);replyPreview();change('Direction X','2');vi.advanceTimersByTime(125);
  latestPreview().onmessage!({data});render();expect(preview.mock.calls.at(-1)![0]).toBeNull();expect(tree.some(n=>n.props.role==='alert')).toBe(true);
 });
 it('times out a missing preview response and ignores its late reply',()=>{
  open();vi.advanceTimersByTime(60125);render();expect(tree.some(n=>String(n.props.children).includes('exceeded 60 seconds'))).toBe(true);
  const before=vi.mocked(buildSmoothPreview).mock.calls.length;replyPreview();expect(vi.mocked(buildSmoothPreview).mock.calls).toHaveLength(before);
 });
 it('keeps large physical previews alive past 60 seconds until the 180 second limit',()=>{
  open();change('Gradient preview','physical');vi.advanceTimersByTime(125);vi.advanceTimersByTime(60125);render();
  expect(tree.some(n=>String(n.props.children).includes('Physical preview exceeded'))).toBe(false);
  vi.advanceTimersByTime(120000);render();
  expect(tree.some(n=>String(n.props.children).includes('Physical preview exceeded 180 seconds'))).toBe(true);
 });
 it('validates export for the export menu and invalidates the ready archive on edit',async()=>{
  open();prepareExport();expect(latestExport().messages.at(-1)).toEqual(expect.objectContaining({source,options:expect.objectContaining({filaments:defaultFilaments,steps:8})}));expect(workers.flatMap(w=>w.messages).some(m=>'exportFile' in m)).toBe(false);latestExport().onmessage!({data:{blob:zipBlob()}});await flush();
  expect(exportReady()).toBe(true);expect(button('Download physical 3MF')).toBeUndefined();change('Direction X','4');expect(button('Download physical 3MF')).toBeUndefined();
 });
 it.each([{}, {blob:new Blob()}, {blob:new Blob(['not a zip'])}, {error:'export rejected'}, {exportIssue:'Physical export supports at most 16 paint slots'}])('reports unusable export response %j',async data=>{
  open();prepareExport();latestExport().onmessage!({data});await flush();
  expect(button('Download physical 3MF')).toBeUndefined();expect(tree.some(n=>n.props.role==='alert')).toBe(true);
 });
 it('cancels stale export, ignores late replies, and handles timeout and worker errors',async()=>{
  open();prepareExport();const old=latestExport();change('Direction X','4');
  old.onmessage!({data:{blob:zipBlob()}});await flush();expect(button('Download physical 3MF')).toBeUndefined();expect(old.terminate).toHaveBeenCalled();
  prepareExport();vi.advanceTimersByTime(60125);render();expect(tree.some(n=>String(n.props.children).includes('export timed out'))).toBe(false);vi.advanceTimersByTime(120000);render();expect(tree.some(n=>String(n.props.children).includes('export timed out'))).toBe(true);
  prepareExport();(latestExport() as unknown as {onerror:()=>void}).onerror();render();expect(tree.some(n=>String(n.props.children).includes('export worker failed'))).toBe(true);
 });

 it('cancels an Ideal-reference physical export on Restore and never offers a direct download',async()=>{
  open();prepareExport();const old=latestExport();
  button('Restore original').props.onClick();render();expect(old.terminate).toHaveBeenCalled();
  old.onmessage!({data:{blob:zipBlob()}});await flush();expect(button('Download physical 3MF')).toBeUndefined();
  expect(workers.flatMap(w=>w.messages).some(m=>'exportFile' in m)).toBe(false);
 });
 it.each(['rings','lines','dither'])('recipe identities and ratios stay physical when viewing Ideal reference: %s',pattern=>{
  change('Physical pattern',pattern);change('Gradient transition',pattern==='dither'?'step':'smooth');button('Reverse').props.onClick();render();
  const recipes=()=>tree.filter(n=>n.type==='div'&&n.props.className==='flex gap-2 items-center').map(n=>JSON.stringify(n.props.children));
  const ideal=recipes();expect(ideal[0]).toContain('F2');change('Gradient preview','physical');expect(recipes()).toEqual(ideal);
 });
 it('binds physical STL to the request and ignores late replies after companion/source replacement',async()=>{
  physicalStl=new Blob(['same-render-stl']);open();change('Gradient preview','physical');vi.advanceTimersByTime(125);
  const old=latestExport();expect(old.messages.at(-1)).toEqual(expect.objectContaining({source,physicalStl}));
  physicalStl=new Blob(['new-render-stl']);source=new Blob(['new-off']);render();vi.advanceTimersByTime(125);
  old.onmessage!({data:{error:'STALE PRECISION'}});await flush();
  expect(old.terminate).toHaveBeenCalled();expect(tree.some(n=>n.props.children==='STALE PRECISION')).toBe(false);
  expect(latestExport().messages.at(-1)).toEqual(expect.objectContaining({source,physicalStl}));
  expect(preview.mock.calls.at(-1)![0]).toBeNull();
 });
 it('owns physical results, rejects invalid replies and cancels after restore',async()=>{
  open();change('Gradient preview','physical');vi.advanceTimersByTime(125);
  const job=workers.filter(w=>w.messages.some(m=>m.options)).at(-1)!;
  job.onmessage!({data:{result:{mesh:{faces:[]},recipes:[],warnings:[],minimumNominalWidth:.42,maxEdge:.1},blob:zipBlob(),exportIssue:null}});await flush();
  expect(preview.mock.calls.at(-1)![0]).toBeInstanceOf(Group);
  change('Gradient steps','7');vi.advanceTimersByTime(125);const invalid=workers.at(-1)!;invalid.onmessage!({data:{}});await flush();
  expect(tree.some(n=>n.props.children==='Physical preview returned no assignment.')).toBe(true);
  change('Gradient steps','6');vi.advanceTimersByTime(125);const old=workers.at(-1)!;button('Restore original').props.onClick();render();old.onmessage!({data:{error:'STALE PHYSICAL'}});await flush();
  expect(tree.some(n=>n.props.children==='STALE PHYSICAL')).toBe(false);expect(preview.mock.calls.at(-1)![0]).toBeNull();
 });
 it('releases the scene and workers on unmount, and ignores a late result',()=>{
  open();vi.advanceTimersByTime(125);replyPreview();const group=preview.mock.calls.at(-1)![0];change('Direction X','8');vi.advanceTimersByTime(125);const pending=latestPreview();
  for(const clean of hooks.cleanups)clean?.();expect(disposeColoredGroup).toHaveBeenCalledWith(group);expect(pending.terminate).toHaveBeenCalled();
  const calls=preview.mock.calls.length;pending.onmessage!({data:{error:'late'}});expect(preview.mock.calls).toHaveLength(calls);
 });
 it('reports worker startup and postMessage exceptions',()=>{
  open();vi.stubGlobal('Worker',class {constructor(){throw Error('blocked worker');}});change('Direction X','5');render();
  expect(tree.some(n=>n.props.children==='Gradient preview worker could not start.')).toBe(true);
  prepareExport();expect(tree.some(n=>n.props.children==='Gradient export worker could not start. Try again.')).toBe(true);
  vi.stubGlobal('Worker',class {postMessage(){throw Error('clone failure');}terminate=vi.fn();});prepareExport();expect(tree.some(n=>n.props.children==='Gradient export request failed. Try again.')).toBe(true);
 });

 it('routes a ready physical archive to the standard export and blocks stale settings',async()=>{
  shared=vi.fn();render();open();change('Gradient preview','physical');vi.advanceTimersByTime(125);
  const state=()=>shared.mock.calls.at(-1)?.[0];
  expect(state()?.available).toBe(false);expect(button('Prepare physical 3MF')).toBeUndefined();expect(button('Download physical 3MF')).toBeUndefined();expect(tree.some(n=>n.props['data-testid']==='gradient-shared-export')).toBe(true);
  const blob=zipBlob();
  latestExport().onmessage!({data:{result:{mesh:{faces:[]},recipes:[],warnings:[],minimumNominalWidth:.42,maxEdge:.1},blob,exportIssue:null}});await flush();
  expect(state()?.available).toBe(true);
  const accessor=state()!.getArchive;expect(await accessor()).toBe(blob);
  change('Direction X','3');expect(state()?.available).toBe(false);await expect(accessor()).rejects.toThrow(/not ready/);
  button('Restore original').props.onClick();render();expect(state()).toBeNull();await expect(accessor()).rejects.toThrow(/not ready/);
 });
 it('uses the same physical worker from Ideal and cancels an in-flight toolbar export',async()=>{
  shared=vi.fn();render();open();
  const state=()=>shared.mock.calls.at(-1)?.[0];
  const pending=state()!.getArchive();render();const job=latestExport();const blob=zipBlob();
  job.onmessage!({data:{blob}});await flush();expect(await pending).toBe(blob);
  change('Direction X','2');
  const stale=state()!.getArchive();const rejected=expect(stale).rejects.toThrow(/settings changed/i);render();const old=latestExport();
  change('Direction X','4');await rejected;expect(old.terminate).toHaveBeenCalled();
  old.onmessage!({data:{blob}});await flush();
 });

 it('shows labelled stop markers and a spaced filament count in the main view',()=>{
  const markers=tree.find(n=>n.props['data-testid']==='gradient-stop-markers');
  expect(markers).toBeDefined();
  expect(markers!.props['aria-label']).toBe('Gradient stops: F1 at 0%, F2 at 100%');
  const labels=tree.filter(n=>Array.isArray(n.props.children)&&(n.props.children as unknown[])[0]==='F').map(n=>(n.props.children as unknown[]).join(''));
  expect(labels).toContain('F1');expect(labels).toContain('F2');
  expect(tree.some(n=>n.props.children==='2 filaments')).toBe(true);
  expect(tree.some(n=>typeof n.props['aria-label']==='string'&&n.props['aria-label'].startsWith('Select gradient stop 1, filament F1'))).toBe(true);
  expect(get('Filament 1 color')).toBeDefined();
 });
 it('presents a simple mode first: intro, pattern, colors, with range/fade under Advanced',()=>{
  const ids=tree.map(n=>n.props['data-testid']).filter(Boolean);
  expect(ids.indexOf('gradient-simple-intro')).toBeGreaterThanOrEqual(0);
  expect(ids.indexOf('gradient-simple-intro')).toBeLessThan(ids.indexOf('gradient-pattern-tiles'));
  expect(ids.indexOf('gradient-pattern-tiles')).toBeLessThan(ids.indexOf('gradient-colors'));
  expect(ids.indexOf('gradient-advanced')).toBeLessThan(ids.indexOf('gradient-ring-range')===-1?Number.MAX_SAFE_INTEGER:ids.indexOf('gradient-ring-range'));
  expect(tree.some(n=>n.props['aria-label']==='Rings pattern')).toBe(true);
  expect(tree.some(n=>n.props['aria-label']==='Lines pattern')).toBe(true);
  expect(tree.some(n=>n.props['aria-label']==='Dither pattern')).toBe(true);
 });
});
