import type {PrintProfile} from './printResolution';
/** Viewer calculation defaults only; never printer or slicer profiles. */
export const nozzlePresets=[
 {nozzle:0.20,lineWidth:0.21},
 {nozzle:0.40,lineWidth:0.42},
 {nozzle:0.60,lineWidth:0.63},
 {nozzle:0.80,lineWidth:0.84},
] as const;
export function matchingNozzlePreset(profile:PrintProfile):string {
 return nozzlePresets.find(p=>p.nozzle===profile.nozzle&&p.lineWidth===profile.lineWidth)?.nozzle.toFixed(2)??'custom';
}
export function withNozzlePreset(profile:PrintProfile,value:string):PrintProfile {
 const preset=nozzlePresets.find(p=>p.nozzle.toFixed(2)===value);
 return preset?{...profile,...preset}:profile;
}
