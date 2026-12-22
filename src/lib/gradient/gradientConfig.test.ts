import {describe,it,expect} from 'vitest';
import {initialConfig,defaultFilaments,validateGradientSettings,matchingGradientParts,nextFilamentColor,anchorsWithFilamentStop,anchorsWithoutFilament,filamentsInGradientOrder,type GradientSettings} from './gradientConfig';
import type {PartCatalog} from './perPart';
const key='a'.repeat(64),id=key+':0';
const settings=():GradientSettings=>({version:2,modelId:'model-a',sourceKey:key,configs:{whole:structuredClone(initialConfig),[id]:{...structuredClone(initialConfig),count:12}},filaments:structuredClone(defaultFilaments),assigned:[id],unassigned:{[id+'/uncolored']:'f2'},scope:'part',selectedPart:id,previewMode:'ideal',enabled:false,profile:{nozzle:.4,lineWidth:.42,layerHeight:.2}});
describe('versioned model gradient settings',()=>{
 it('rejects finite components whose direction norm overflows',()=>{const v=settings();v.configs.whole.axis=[Number.MAX_VALUE,Number.MAX_VALUE,Number.MAX_VALUE];expect(validateGradientSettings(v,'model-a')).toBeNull();});
 it('round-trips independent whole/part settings and Restore state without storing source or runtime outputs',()=>{
  const raw={...settings(),privateSource:'never copy',blob:'never copy'};
  const saved=validateGradientSettings(raw,'model-a')!;expect(saved).toEqual(settings());expect(saved.configs.whole.count).toBe(8);expect(saved.configs[id].count).toBe(12);expect(saved.enabled).toBe(false);
  raw.configs.whole.count=4;expect(saved.configs.whole.count).toBe(8);
 });
 it.each([null,{},'broken', {...settings(),version:1},{...settings(),modelId:'other'},{...settings(),sourceKey:'bad'}, {...settings(),filaments:[defaultFilaments[0],defaultFilaments[0]]}, {...settings(),filaments:[{id:'f1',color:'red'},defaultFilaments[1]]},{...settings(),configs:{whole:{...initialConfig,axis:[0,0,0]}}},{...settings(),configs:{whole:{...initialConfig,count:Infinity}}},{...settings(),configs:{whole:{...initialConfig,anchors:[{position:0,filamentId:'missing'},{position:1,filamentId:'f2'}]}}},{...settings(),assigned:['stale:0']},{...settings(),unassigned:{[id+'/uncolored']:'missing'}},{...settings(),profile:{nozzle:0,lineWidth:.42,layerHeight:.2}}])('rejects corrupt/unsupported record %#',raw=>expect(validateGradientSettings(raw,'model-a')).toBeNull());
 it('persists the optional whole-model high precision choice without migrating legacy configs',()=>{
  const old=settings();expect(validateGradientSettings(old,'model-a')).toEqual(old);
  const v=settings();v.configs.whole.preciseRings=true;expect(validateGradientSettings(v,'model-a')).toEqual(v);
  v.configs[id].preciseRings=true;expect(validateGradientSettings(v,'model-a')).toBeNull();
  delete v.configs[id].preciseRings;expect(validateGradientSettings({...v,configs:{...v.configs,whole:{...v.configs.whole,preciseRings:'true'}}},'model-a')).toBeNull();
 });
 it('round-trips optional progressive range and copies only recognized range fields',()=>{
  const v=settings();
  v.configs.whole={...v.configs.whole,kind:'radial',pattern:'rings',preciseRings:true,ringSpacing:'progressive',ringRange:{start:.12,end:.88}};
  const raw={...v,configs:{...v.configs,whole:{...v.configs.whole,ringRange:{start:.12,end:.88,ignored:'private'}}}};
  const saved=validateGradientSettings(raw,'model-a')!;
  expect(saved).toEqual(v);expect(saved.configs.whole.ringRange).not.toBe(raw.configs.whole.ringRange);
  expect(validateGradientSettings({...v,configs:{...v.configs,whole:{...v.configs.whole,ringRange:{start:.8,end:.2}}}},'model-a')).toBeNull();
  expect(validateGradientSettings({...v,configs:{...v.configs,whole:{...v.configs.whole,preciseRings:undefined}}},'model-a')).toBeNull();
  expect(validateGradientSettings({...v,configs:{...v.configs,whole:{...v.configs.whole,ringSpacing:undefined}}},'model-a')).toBeNull();
  expect(validateGradientSettings({...v,configs:{...v.configs,[id]:v.configs.whole}},'model-a')).toBeNull();
 });
 it('round-trips V2 Fade settings, rejects version 1 and invalid or per-part Fade',()=>{
  const v=settings();v.configs.whole={...v.configs.whole,kind:'linear',pattern:'lines',ringRange:{start:.1,end:.9},fadeSettings:{thickness:2,fade:500}};
  expect(validateGradientSettings(v,'model-a')).toEqual(v);
  expect(validateGradientSettings({...v,version:1},'model-a')).toBeNull();
  expect(validateGradientSettings({...v,configs:{...v.configs,whole:{...v.configs.whole,fadeSettings:{thickness:.5,fade:500}}}},'model-a')).toBeNull();
  expect(validateGradientSettings({...v,configs:{...v.configs,[id]:v.configs.whole}},'model-a')).toBeNull();
 });
 it('restores only catalog-owned parts and original colors; changed geometry keeps only whole config',()=>{
  const saved=settings();const catalog={sourceKey:key,parts:[{id,originalColors:['uncolored']}]} as PartCatalog;
  expect(matchingGradientParts(saved,catalog)).toMatchObject({assigned:[id],scope:'part',selectedPart:id,unassigned:{[id+'/uncolored']:'f2'}});
  expect(matchingGradientParts(saved,{sourceKey:'b'.repeat(64),parts:[{id:'b'.repeat(64)+':0',originalColors:['uncolored']}]} as PartCatalog)).toEqual({configs:{whole:saved.configs.whole},assigned:[],unassigned:{},selectedPart:'b'.repeat(64)+':0',scope:'whole'});
  expect(matchingGradientParts(saved,{...catalog,parts:[]})).toMatchObject({assigned:[],unassigned:{},selectedPart:'',scope:'whole',configs:{whole:saved.configs.whole}});
 });
});

describe('filament color stops',()=>{
 it('adding a filament creates a visible middle stop',()=>{
  const inserted=anchorsWithFilamentStop(initialConfig.anchors,'f3')!;
  expect(inserted.index).toBe(1);
  expect(inserted.anchors).toEqual([
   {position:0,filamentId:'f1'},
   {position:.5,filamentId:'f3'},
   {position:1,filamentId:'f2'},
  ]);
 });
 it('inserts into the largest gap and keeps positions strictly increasing',()=>{
  const anchors=[{position:0,filamentId:'f1'},{position:.25,filamentId:'f3'},{position:1,filamentId:'f2'}];
  const inserted=anchorsWithFilamentStop(anchors,'f4')!;
  expect(inserted.anchors[inserted.index]).toEqual({position:.625,filamentId:'f4'});
  const positions=inserted.anchors.map(a=>a.position);
  expect(positions).toEqual([...positions].sort((a,b)=>a-b));
  expect(new Set(positions).size).toBe(positions.length);
 });
 it('does not duplicate a stop or exceed the stop limit',()=>{
  expect(anchorsWithFilamentStop(initialConfig.anchors,'f1')).toBeNull();
  const full=Array.from({length:30},(_,i)=>({position:i/29,filamentId:'f'+(i+1)}));
  expect(anchorsWithFilamentStop(full,'f31')).toBeNull();
 });
 it('removing a filament removes its interior stops only',()=>{
  const anchors=[{position:0,filamentId:'f1'},{position:.5,filamentId:'f3'},{position:1,filamentId:'f2'}];
  expect(anchorsWithoutFilament(anchors,'f3')).toEqual(initialConfig.anchors);
  expect(anchorsWithoutFilament(anchors,'f1')).toBeNull();
  expect(anchorsWithoutFilament(anchors,'f2')).toBeNull();
  expect(anchorsWithoutFilament(initialConfig.anchors,'f9')).toEqual(initialConfig.anchors);
 });
 it('new filaments get a distinct starter color',()=>{
  const color=nextFilamentColor(defaultFilaments.map(f=>f.color));
  expect(defaultFilaments.map(f=>f.color)).not.toContain(color);
  expect(nextFilamentColor([color])).not.toBe(color);
  expect(nextFilamentColor([color.toUpperCase()])).not.toBe(color);
 });
 it('settings with an auto-created stop still validate for persistence',()=>{
  const v=settings();
  v.filaments=[...defaultFilaments,{id:'f3',color:nextFilamentColor(defaultFilaments.map(f=>f.color))}];
  v.configs.whole={...v.configs.whole,anchors:anchorsWithFilamentStop(v.configs.whole.anchors,'f3')!.anchors};
  expect(validateGradientSettings(v,'model-a')).toEqual(v);
 });
});

describe("filamentsInGradientOrder", () => {
  it("labels read in gradient order after a mid-gradient insert", () => {
    const anchors = anchorsWithFilamentStop(initialConfig.anchors, "f3")!.anchors;
    const ordered = filamentsInGradientOrder(
      [...defaultFilaments, { id: "f3", color: "#00c853" }],
      anchors,
    );
    expect(ordered.map((f) => f.id)).toEqual(["f1", "f3", "f2"]);
    // Labels are list positions, so the bar now reads F1, F2, F3.
    expect(anchors.map((a) => ordered.findIndex((f) => f.id === a.filamentId) + 1))
      .toEqual([1, 2, 3]);
  });
  it("keeps unstopped filaments last in their relative order", () => {
    const ordered = filamentsInGradientOrder(
      [{ id: "f9", color: "#000000" }, ...defaultFilaments, { id: "f8", color: "#111111" }],
      initialConfig.anchors,
    );
    expect(ordered.map((f) => f.id)).toEqual(["f1", "f2", "f9", "f8"]);
  });
});
