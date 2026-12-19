import {expect,it} from 'vitest';
import {bandWidthFactors,steppedBandSettings} from './bandWidthFactor';
import {initialConfig,defaultFilaments,validateGradientSettings} from './gradientConfig';
import {assignPhysicalLines} from './physicalLines';
import {assignPhysicalDither} from './physicalDither';
import {gradientPartCatalog,assignPhysicalParts} from './perPart';
import {ExtrudeGeometry,Shape} from 'three';
import type {ParsedOff} from '../../utils/offParser';
import type {PhysicalRingsOptions} from './physicalRings';
const options:PhysicalRingsOptions={kind:'linear',pattern:'lines',mode:'step',axis:[1,0,0],filaments:defaultFilaments,stops:initialConfig.anchors,steps:12,centerOffset:[0,0,0],reverse:false,profile:{nozzle:.4,lineWidth:.39,layerHeight:.2}};
function fixture():ParsedOff{
 const s=new Shape();s.moveTo(0,0);s.lineTo(30,0);s.lineTo(30,20);s.lineTo(0,20);s.closePath();
 const g=new ExtrudeGeometry(s,{depth:2,bevelEnabled:false}),p=g.getAttribute('position'),m:ParsedOff={vertices:[],faces:[]};
 for(let i=0;i<p.count;i++)m.vertices.push([p.getX(i),p.getY(i),p.getZ(i)]);
 for(let i=0;i<p.count;i+=3)m.faces.push({vertices:[i,i+1,i+2],color:null});g.dispose();return m;
}
it('round trips optional whole/part factors without adding unrelated fields to current settings or profiles',()=>{
 const key='a'.repeat(64),part=key+':0',raw={version:2,modelId:'a',sourceKey:key,configs:{whole:initialConfig,[part]:{...initialConfig,minimumBandWidthFactor:1.5}},filaments:defaultFilaments,assigned:[part],unassigned:{},scope:'part',selectedPart:part,previewMode:'physical',enabled:false,profile:options.profile};
 expect(validateGradientSettings(raw,'a')).toEqual(raw);
 expect(validateGradientSettings({...raw,version:1},'a')).toBeNull();
 for(const f of bandWidthFactors)expect(validateGradientSettings({...raw,configs:{...raw.configs,whole:{...initialConfig,minimumBandWidthFactor:f}}},'a')?.configs.whole.minimumBandWidthFactor).toBe(f);
 for(const f of [null,0,-1,.5,1.1,'1',NaN,Infinity])expect(validateGradientSettings({...raw,configs:{...raw.configs,whole:{...initialConfig,minimumBandWidthFactor:f}}},'a')).toBeNull();
 expect(steppedBandSettings({...initialConfig,pattern:'lines',mode:'step'})).toEqual({minimumBandWidthFactor:1});
 for(const pattern of ['lines','dither','rings'])for(const mode of ['smooth','step'])if(pattern!=='lines'||mode!=='step')expect(steppedBandSettings({...initialConfig,pattern,mode,minimumBandWidthFactor:.75})).toEqual({});
});
it('uses factor times actual positive finite width, independent of nozzle and height; other paths ignore factor',()=>{
 const m=fixture();
 for(const factor of bandWidthFactors){
  const o={...options,minimumBandWidthFactor:factor},r=assignPhysicalLines(m,o);expect(r.minimumNominalWidth).toBe(factor*.39);
  expect(assignPhysicalLines(m,{...o,profile:{...o.profile,nozzle:.8,layerHeight:.9}})).toEqual(r);
  expect(r.recipes).toHaveLength(12);expect(r.bands.every(b=>b.hi-b.lo>=factor*.39-1e-12)).toBe(true);
 }
 expect(assignPhysicalLines(m,options)).toEqual(assignPhysicalLines(m,{...options,minimumBandWidthFactor:1}));
 for(const width of [0,-1,NaN,Infinity])expect(()=>assignPhysicalLines(m,{...options,profile:{...options.profile,lineWidth:width}})).toThrow();
 for(const factor of [null,0,.5,1.1,NaN,Infinity,'1'])expect(()=>assignPhysicalLines(m,{...options,minimumBandWidthFactor:factor} as PhysicalRingsOptions)).toThrow(/factor/);
 const smooth={...options,mode:'smooth' as const};expect(assignPhysicalLines(m,{...smooth,minimumBandWidthFactor:.75})).toEqual(assignPhysicalLines(m,smooth));
 const dither={...options,steps:4,pattern:'dither' as const,ditherPitch:3.36};expect(assignPhysicalDither(m,{...dither,minimumBandWidthFactor:.75})).toEqual(assignPhysicalDither(m,dither));
 expect(()=>assignPhysicalLines(m,{...options,profile:{...options.profile,lineWidth:10},minimumBandWidthFactor:2})).toThrow(/nominal space/);
});
it('routes per-part Stepped factor through the existing assignment with exact IDs',async()=>{
 const m=fixture(),off='OFF\n'+m.vertices.length+' '+m.faces.length+' 0\n'+m.vertices.map(v=>v.join(' ')).join('\n')+'\n'+m.faces.map(f=>'3 '+f.vertices.join(' ')).join('\n');
 const c=await gradientPartCatalog(off),id=c.parts[0].id;
 for(const factor of bandWidthFactors){const o={...options,minimumBandWidthFactor:factor},r=assignPhysicalParts(c,{sourceKey:c.sourceKey,assignments:{[id]:o},unassigned:{}},defaultFilaments),direct=assignPhysicalLines(c.parts[0].mesh,o);expect(r.mesh).toEqual(direct.mesh);expect(r.faceFilamentIds).toEqual(direct.faceFilamentIds);expect(r.minimumNominalWidth).toBe(factor*.39);}
});
