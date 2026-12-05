import {describe,it,expect} from 'vitest';
import {initialConfig,defaultFilaments,validateGradientSettings,matchingGradientParts,type GradientSettings} from './gradientConfig';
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
