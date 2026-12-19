import {flatMesh} from './physicalRings';
import type {ParsedOff} from '../../utils/offParser';
import {smoothField,type SmoothField} from './smoothField';
import {validRingRange,type RingRange} from './progressiveRingBands';

type Vec=[number,number,number];
export function progressiveLinearIdealField(input:ParsedOff,axis:Vec,stops:SmoothField['stops'],reverse:boolean,range:RingRange){
 if(!validRingRange(range)||axis.length!==3||axis.some(x=>!Number.isFinite(x))||axis[2]!==0)throw Error('Invalid Fade Lines reference range or direction.');
 const {mesh}=flatMesh(input),base=smoothField(mesh,'linear',axis,[0,0,0],0,stops,reverse);
 const field:SmoothField={...base,lo:base.lo+base.span*range.start,span:base.span*(range.end-range.start)};
 if(!(field.span>0)||!Number.isFinite(field.lo)||!Number.isFinite(field.span))throw Error('Invalid Fade Lines reference extent.');
 return {mesh,field};
}
/** Match the physical High Rings XY extent, including face-interior minima.
 * The ideal shader clamps the adjusted interval before reversing colors.
 * This is a continuous reference, not a second physical paint algorithm. */
export function progressiveRingIdealField(input:ParsedOff,offset:Vec,stops:SmoothField['stops'],reverse:boolean,range:RingRange){
 if(!validRingRange(range)||offset.some(x=>!Number.isFinite(x))||offset.length!==3||offset[2]!==0)throw Error('Invalid progressive Rings reference range or center.');
 const {mesh,lo,hi}=flatMesh(input);
 const center:Vec=[(lo[0]+hi[0])/2+offset[0],(lo[1]+hi[1])/2+offset[1],0];
 const projected={vertices:mesh.vertices.map(v=>[v[0],v[1],0] as Vec),faces:mesh.faces.filter(f=>f.vertices.every(i=>mesh.vertices[i][2]===hi[2]))};
 const base=smoothField(projected,'radial',[0,0,1],center,0,stops,reverse);
 const field:SmoothField={...base,axis:[0,0,1],radialMetric:'cylindrical',lo:base.lo+base.span*range.start,span:base.span*(range.end-range.start)};
 if(!(field.span>0)||!Number.isFinite(field.lo)||!Number.isFinite(field.span))throw Error('Invalid progressive Rings reference extent.');
 return {mesh,field};
}
