export const bandWidthFactors=[0.75,1,1.5,2] as const;
export type BandWidthFactor=typeof bandWidthFactors[number];
export const isBandWidthFactor=(value:unknown):value is BandWidthFactor=>bandWidthFactors.some(f=>f===value);
/** Only the opt-in Stepped Lines request receives this field. Profile dimensions
 * and established Smooth/Dither/Rings request shapes remain unchanged. */
export function steppedBandSettings(config:{kind:string;pattern:string;mode:string;minimumBandWidthFactor?:BandWidthFactor}){
 return config.kind==='linear'&&config.pattern==='lines'&&config.mode==='step'?{minimumBandWidthFactor:config.minimumBandWidthFactor??1}:{};
}
