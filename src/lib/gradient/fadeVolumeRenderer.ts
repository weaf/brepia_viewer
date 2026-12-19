import type {ParsedOff} from '../../utils/offParser';
/** Raised for large faded volumes such as multi-body boxes; both limits stay
 * finite so a single generated STL cannot exhaust browser memory. */
export const GENERATED_STL_SIZE_BUDGET=128*1024*1024;
export const GENERATED_FACE_BUDGET=1_000_000;
/** Parse the generated high-precision ASCII STL only. Do not repair, skip or
 * tolerance-weld faces. The assignment validator checks the complete solid. */
export function parseFadeStl(text:string):ParsedOff{
 if(text.length>GENERATED_STL_SIZE_BUDGET)throw Error('Fade volume: generated STL exceeds size budget.');
 const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),count=(lines.length-2)/7;
 if(!Number.isInteger(count)||count<1||count>GENERATED_FACE_BUDGET||!/^solid(?:\s|$)/.test(lines[0])||!/^endsolid(?:\s|$)/.test(lines.at(-1)!))throw Error('Fade volume: invalid generated ASCII STL.');
 const vertices:ParsedOff['vertices']=[],faces:ParsedOff['faces']=[],ids=new Map<string,number>();
 const number=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
 for(let f=0;f<count;f++){
  const k=1+f*7;if(!lines[k].startsWith('facet normal ')||lines[k+1]!=='outer loop'||lines[k+5]!=='endloop'||lines[k+6]!=='endfacet')throw Error('Fade volume: malformed generated facet.');
  const vs=[2,3,4].map(j=>{
   const line=lines[k+j],tokens=line.split(/\s+/);
   if(tokens.length!==4||tokens[0]!=='vertex'||tokens.slice(1).some(x=>!number.test(x)||!Number.isFinite(Number(x))))throw Error('Fade volume: malformed generated vertex.');
   const v=tokens.slice(1).map(Number) as [number,number,number],key=v.join(',');let id=ids.get(key);
   if(id===undefined){id=vertices.length;vertices.push(v);ids.set(key,id);}return id;
  }) as [number,number,number];
  faces.push({vertices:vs,color:null});
 }
 return {vertices,faces};
}
export async function renderFadeVolumeWithBackend(script:string,backend:string):Promise<ParsedOff>{
 const {default:runtime}=await import('../../vendor/openscad-wasm/runtime');
 const errors:string[]=[];
 const instance=await runtime({noInitialRun:true,print:()=>{},printErr:s=>{if(errors.length<80)errors.push(s.slice(0,400));}});
 instance.FS.writeFile('/fade.scad',script);
 const rc=instance.callMain(['/fade.scad','-o','/fade.stl','--backend='+backend]);
 if(rc!==0||errors.some(s=>/^ERROR:/i.test(s)))throw Error('Fade volume geometry failed: '+errors.filter(s=>/error/i.test(s)).slice(0,3).join(' '));
 return parseFadeStl(instance.FS.readFile('/fade.stl',{encoding:'utf8'}));
}

export async function renderFadeVolume(script:string):Promise<ParsedOff>{return renderFadeVolumeWithBackend(script,'manifold');}
