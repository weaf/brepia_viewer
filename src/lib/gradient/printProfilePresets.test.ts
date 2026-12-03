import {expect,it} from 'vitest';
import {matchingNozzlePreset,nozzlePresets,withNozzlePreset} from './printProfilePresets';
import {assessPrintResolution} from './printResolution';
import {smoothField} from './smoothField';
import {validateGradientSettings,initialConfig,defaultFilaments} from './gradientConfig';
for(const p of nozzlePresets)it(`calculation preset ${p.nozzle} preserves height and accepts editable saved widths`,()=>{
 const old={nozzle:.35,lineWidth:.38,layerHeight:.12},next=withNozzlePreset(old,p.nozzle.toFixed(2));expect(next).toEqual({...p,layerHeight:.12});expect(old).toEqual({nozzle:.35,lineWidth:.38,layerHeight:.12});expect(matchingNozzlePreset(next)).toBe(p.nozzle.toFixed(2));
 const custom={...next,lineWidth:p.lineWidth+.03};expect(matchingNozzlePreset(custom)).toBe('custom');expect(withNozzlePreset(custom,'custom')).toBe(custom);
 const saved=validateGradientSettings({version:1,modelId:'a',sourceKey:'a'.repeat(64),configs:{whole:{...initialConfig,count:12,ditherPitch:1.68}},filaments:defaultFilaments,assigned:[],unassigned:{},scope:'whole',selectedPart:'',previewMode:'physical',enabled:true,profile:custom},'a');expect(saved?.profile).toEqual(custom);expect(saved?.configs.whole).toEqual({...initialConfig,count:12,ditherPitch:1.68});
});
it('recognizes default and preserves old nonpreset saved values without migration',()=>{
 expect(matchingNozzlePreset({nozzle:.4,lineWidth:.42,layerHeight:3})).toBe('0.40');expect(matchingNozzlePreset({nozzle:.4,lineWidth:.44,layerHeight:.17})).toBe('custom');expect(matchingNozzlePreset({nozzle:.35,lineWidth:.38,layerHeight:.17})).toBe('custom');
});
it('retains actual Z-dependent assessment and XY width-only reference',()=>{
 const mesh={vertices:[[0,0,0],[10,10,10]] as [number,number,number][],faces:[]};const xy=smoothField(mesh,'linear',[1,0,0],[0,0,0],0,[{position:0,color:[1,1,1,1]},{position:1,color:[0,0,1,1]}],false),z=smoothField(mesh,'linear',[0,0,1],[0,0,0],0,[{position:0,color:[1,1,1,1]},{position:1,color:[0,0,1,1]}],false);const a={nozzle:.4,lineWidth:.42,layerHeight:.1},b={...a,layerHeight:.8};
 expect(assessPrintResolution(xy,8,'step',a)).toEqual(assessPrintResolution(xy,8,'step',b));expect(assessPrintResolution(z,8,'step',a)).toMatchObject({reference:.1});expect(assessPrintResolution(z,8,'step',b)).toMatchObject({reference:.8});
});
