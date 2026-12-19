import {parsePhysicalOff} from './physicalOff';
import {parseColoredOff,type ParsedOff} from '../../utils/offParser';
import {provePolygonRegions,polygonProofContext} from './polygonRegionProof';
import {exactPredicateContext} from './exactPredicates';
/** One OFF text plus its companion STL text for a single physical render.
 * Size must stay below the worker heap: 48 MiB covers a ~105k triangle model
 * (about 27 MB of STL text) with headroom. */
export const SOURCE_TEXT_BUDGET = 48 * 1024 * 1024;
export const sourceBudgetLabel = `${SOURCE_TEXT_BUDGET / 1024 / 1024} MiB`;
const failure = () => Error('Physical source precision correspondence is unavailable or ambiguous; recompile with colored preview. No export generated.');
const numberToken = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const finiteToken=(s:string)=>numberToken.test(s)&&Number.isFinite(Number(s))&&(Number(s)!==0||!/[1-9]/.test(s.split(/[eE]/)[0]));
const bits=new DataView(new ArrayBuffer(8));
/** C++ defaultfloat precision(6), round-to-nearest/ties-to-even, as a numeric
 * key. JS toPrecision rounds exact ties differently. Exponent spelling and
 * negative zero are immaterial to identity; colliding OFF keys are rejected.
 * Integer rounding operates on the binary64 value, not its shortest decimal. */
export function sixDigitCoordinate(x:number):number {
  if(!Number.isFinite(x))throw failure();
  if(x===0)return 0;
  const positive=Math.abs(x);
  bits.setFloat64(0,positive);
  const hi=bits.getUint32(0),lo=bits.getUint32(4),exp=(hi>>>20)&2047;
  const mantissa=(BigInt(hi&0xfffff)<<32n)|BigInt(lo)|(exp?1n<<52n:0n);
  const exponent=exp?exp-1075:-1074;
  let n=mantissa,d=1n;
  if(exponent>=0)n<<=BigInt(exponent);else d<<=BigInt(-exponent);
  let e=Math.floor(Math.log10(positive));
  const comparePower=(k:number)=>k>=0?n-d*10n**BigInt(k):n*10n**BigInt(-k)-d;
  while(comparePower(e)<0)e--;
  while(comparePower(e+1)>=0)e++;
  const shift=5-e;
  if(shift>=0)n*=10n**BigInt(shift);else d*=10n**BigInt(-shift);
  let q=n/d;const twice=2n*(n%d);
  if(twice>d||twice===d&&q%2n!==0n)q++;
  const result=Number(`${x<0?'-':''}${q}e${e-5}`);
  if(!Number.isFinite(result))throw failure();
  return result;
}
const cyclic=(ids:number[])=>{const k=ids.indexOf(Math.min(...ids));return [ids[k],ids[(k+1)%3],ids[(k+2)%3]].join(',');};

/** Only for same-render paired SCAD outputs. No nearest neighbour lookup,
 * tolerance welding, reindexing, face sorting or color changes. Legacy
 * standalone OFF consumers keep their existing contract. */
function pairedPhysicalOff(off:string,stl:string,nativeWitness:boolean):ParsedOff {
  if(off.length>SOURCE_TEXT_BUDGET||stl.length>SOURCE_TEXT_BUDGET)throw failure();
  const lines=off.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  let cursor=1;
  const head=lines[0]==='OFF'?lines[cursor++]:lines[0]?.replace(/^OFF\s+/, '');
  if(!/^OFF(?:\s|$)/.test(lines[0]??'')||!/^\d+\s+\d+\s+\d+$/.test(head??''))throw failure();
  const headerCounts=head.split(/\s+/).map(Number);
  if(headerCounts.some(x=>!Number.isSafeInteger(x)||x<0))throw failure();
  const [nv,nf]=headerCounts;
  if(nv<1||nv>300000||nf<1||nf>250000||lines.length!==cursor+nv+nf)throw failure();
  if(lines.slice(0,cursor+nv).some(s=>s.length>512))throw failure();
  for(const s of lines.slice(cursor,cursor+nv))if(s.split(/\s+/).length!==3||s.split(/\s+/).some(x=>!finiteToken(x)))throw failure();
  const rings:number[][]=[];let total=0,ringWork=0;
  for(const s of lines.slice(cursor+nv)){
    const ts=s.split(/\s+/);
    const n=Number(ts[0]),ids=ts.slice(1,n+1).map(Number),color=ts.slice(n+1);
    // Bound a record by its arity before doing geometry. IDs themselves also
    // have bounded spelling, so long rings do not inherit a triangle line cap.
    if(!/^\d{1,4}$/.test(ts[0])||n<3||n>4096||s.length>512+8*n||![n+1,n+4,n+5].includes(ts.length)||ts.slice(1,n+1).some(x=>!/^\d{1,6}$/.test(x))||ids.some(i=>i<0||i>=nv)||new Set(ids).size!==n||color.some(x=>!finiteToken(x)||Number(x)<0||Number(x)>255))throw failure();
    total+=n-2;ringWork+=n>3?n*n:0;
    if(total>250000||ringWork>8000000)throw failure();
    rings.push(ids);
  }
  const polygons=rings.some(r=>r.length>3);
  let mesh:ParsedOff;
  if(nativeWitness&&polygons)mesh={vertices:lines.slice(cursor,cursor+nv).map(s=>s.split(/\s+/).map(Number) as [number,number,number]),faces:[]};
  else if(!polygons)mesh=parsePhysicalOff(off);
  else {
    // Reuse the established deterministic OFF proposal wherever available.
    // Rounded planarity cannot certify or veto the lifted geometry: if that
    // proposal is unavailable, the original parser's ordered fan is merely
    // another proposal, accepted ONLY by the exact proof below.
    try{mesh=parsePhysicalOff(off);}catch{mesh=parseColoredOff(off);}
  }
  let sl=stl.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const raw=(sl.length-2)/7;
  if(!Number.isInteger(raw)||raw<1||raw>250000||sl[0]!=='solid OpenSCAD_Model'||sl.at(-1)!=='endsolid OpenSCAD_Model'||sl.some(s=>s.length>512))throw failure();
  // OpenSCAD writes exact zero-area facets to the STL but leaves them out of the
  // OFF. They carry no geometry, so drop exactly those facets and keep the rest
  // in render order; only then must the counts agree.
  if(!polygons&&raw!==nf){
   const exact=exactPredicateContext(),kept=[sl[0]];
   for(let f=0;f<raw;f++){
    const k=1+f*7,pts=[0,1,2].map(j=>{
     const line=sl[k+2+j];
     if(!line.startsWith('vertex '))throw failure();
     const ts=line.slice(7).split(/\s+/);
     if(ts.length!==3||ts.some(x=>!finiteToken(x)))throw failure();
     return ts.map(Number);
    });
    const collinear=![0,1,2].some(drop=>exact.orient2(...pts.map(v=>v.filter((_,i)=>i!==drop)) as [number[],number[],number[]])!==0);
    if(!collinear)kept.push(...sl.slice(k,k+7));
   }
   kept.push(sl.at(-1)!);
   if((kept.length-2)/7===nf)sl=kept;
  }
  const nt=(sl.length-2)/7;
  // A different face count is a stale pair, not ambiguous precision: say so and
  // name both counts instead of the generic recompile hint.
  if(!polygons&&nt!==nf)throw Error(`Physical OFF has ${nf.toLocaleString()} triangles but the companion STL has ${nt.toLocaleString()}; both files must come from the same render. Recompile the model and try again.`);
  // OFF keeps six significant digits, so vertices that round to the same text
  // share one group. The STL decides how many distinct points such a position
  // really holds: equal counts stay separate with their exact binary64
  // coordinates, fewer STL points than OFF entries fold the extra entries onto
  // the first one, and more STL points than OFF entries cannot be resolved.
  const stlPoints=new Map<string,Set<string>>();
  for(let f=0;f<nt;f++){
    const k=1+f*7;
    for(let j=0;j<3;j++){
      const line=sl[k+2+j];
      if(!line.startsWith('vertex '))throw failure();
      const ts=line.slice(7).split(/\s+/);
      if(ts.length!==3||ts.some(x=>!finiteToken(x)))throw failure();
      const rounded=ts.map(x=>String(sixDigitCoordinate(Number(x)))).join(','),precise=ts.join(',');
      const known=stlPoints.get(rounded);
      if(known)known.add(precise);else stlPoints.set(rounded,new Set([precise]));
    }
  }
  const groups=new Map<string,number[]>();
  mesh.vertices.forEach((v,i)=>{
    if(v.some(x=>sixDigitCoordinate(x)!==x))throw failure();
    const key=v.join(','),group=groups.get(key);
    if(group)group.push(i);else groups.set(key,[i]);
  });
  const merge=new Map<number,number>();
  const active=new Map<string,number[]>();
  for(const [key,group] of groups){
    const points=stlPoints.get(key)?.size??0;
    if(points>group.length)throw failure();
    if(points<group.length)for(const id of group.slice(1))merge.set(id,group[0]);
    active.set(key,group.filter(id=>!merge.has(id)));
  }
  const canonical=(ids:number[])=>ids.map(id=>merge.get(id)??id);
  for(const f of mesh.faces)f.vertices=canonical(f.vertices) as ParsedOff['faces'][number]['vertices'];
  rings.forEach((ids,i)=>{rings[i]=canonical(ids);});
  const counts=new Map<string,number>();
  for(const f of mesh.faces){const k=cyclic(f.vertices);counts.set(k,(counts.get(k)??0)+1);}
  const vertices:ParsedOff['vertices']=new Array(nv);
  const preciseKeys=new Map<string,number>();
  const boundTo=new Map<number,string>();
  const nextSlot=new Map<string,number>();
  const keyOf=(id:number)=>mesh.vertices[id].join(',');
  const parse=(line:string,prefix:string):[number,number,number]=>{
    if(!line.startsWith(prefix))throw failure();
    const ts=line.slice(prefix.length).split(/\s+/);
    if(ts.length!==3||ts.some(x=>!finiteToken(x)))throw failure();
    return ts.map(Number) as [number,number,number];
  };
  const proof=polygons?polygonProofContext():undefined;
  const exact=proof?.exact??exactPredicateContext();
  const witness:[number,number,number][]=[];
  for(let f=0;f<nt;f++){
    const k=1+f*7;
    parse(sl[k],'facet normal ');
    if(sl[k+1]!=='outer loop'||sl[k+5]!=='endloop'||sl[k+6]!=='endfacet')throw failure();
    const pts=[0,1,2].map(j=>parse(sl[k+2+j],'vertex '));
    if(![0,1,2].some(drop=>exact.orient2(...pts.map(v=>v.filter((_,i)=>i!==drop)) as [number[],number[],number[]])!==0))throw failure();
    // Same-render outputs keep face order, so a duplicated rounded position is
    // resolved by the OFF vertex the matching face names. This keeps distinct
    // binary64 points on their own source vertices instead of merging them.
    const face=polygons?undefined:mesh.faces[f];
    const ids=pts.map(p=>{
      const rounded=p.map(sixDigitCoordinate).join(','),slots=active.get(rounded);
      if(!slots)throw failure();
      const precise=p.join(','),known=preciseKeys.get(precise);
      if(known!==undefined)return known;
      let id:number|undefined;
      if(face&&slots.length>1)for(const candidate of face.vertices){
        if(!boundTo.has(candidate)&&keyOf(candidate)===rounded){id=candidate;break;}
      }
      if(id===undefined){
        let slot=nextSlot.get(rounded)??0;
        while(slot<slots.length&&boundTo.has(slots[slot]))slot++;
        id=slots[Math.min(slot,slots.length-1)];nextSlot.set(rounded,slot+1);
      }
      preciseKeys.set(precise,id);boundTo.set(id,precise);
      if(!vertices[id])vertices[id]=p;
      return id;
    });
    if(polygons)witness.push(ids as [number,number,number]);
    else{const key=cyclic(ids),n=counts.get(key)??0;
    if(n===0)throw failure();counts.set(key,n-1);}
  }
  for(const [id,rep] of merge){const v=vertices[rep];if(v)vertices[id]=v;}
  if(vertices.filter(Boolean).length!==nv||!polygons&&[...counts.values()].some(n=>n!==0))throw failure();
  // A triangle folded onto repeating vertices encloses nothing; omit it.
  const result={vertices,faces:polygons?mesh.faces:mesh.faces.filter(f=>new Set(f.vertices).size===3)};
  if(polygons){const native=provePolygonRegions(result,rings,witness,proof,nativeWitness);if(nativeWitness){if(!native)throw failure();return native;}}
  return result;
}

/** Existing production contract remains strict and retains the OFF triangulation. */
export function correspondingPhysicalOff(off:string,stl:string):ParsedOff {
 return pairedPhysicalOff(off,stl,false);
}
/** Experimental whole-model source: native STL triangles, with bijective
 * precision keys, OFF region ownership and exact projected coverage proved.
 * The actual closed embedded surface is validated by the caller before CSG. */
export function correspondingGeneral3dOff(off:string,stl:string):ParsedOff {
 return pairedPhysicalOff(off,stl,true);
}
export async function physicalSourceMesh(source:Blob,physicalStl:Blob|null|undefined) {
  if(source.size>SOURCE_TEXT_BUDGET)throw failure();
  const off=await source.text();
  if(physicalStl===undefined)return parsePhysicalOff(off); // Explicit standalone OFF contract.
  if(!physicalStl||physicalStl.size>SOURCE_TEXT_BUDGET)throw failure();
  return correspondingPhysicalOff(off,await physicalStl.text());
}
