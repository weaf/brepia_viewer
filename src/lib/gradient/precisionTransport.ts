import {parsePhysicalOff} from './physicalOff';
import {parseColoredOff,type ParsedOff} from './offParser';
import {provePolygonRegions,polygonProofContext} from './polygonRegionProof';
import {exactPredicateContext} from './exactPredicates';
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
  if(off.length>24*1024*1024||stl.length>24*1024*1024)throw failure();
  const lines=off.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  let cursor=1;
  const head=lines[0]==='OFF'?lines[cursor++]:lines[0]?.replace(/^OFF\s+/, '');
  if(!/^OFF(?:\s|$)/.test(lines[0]??'')||!/^\d+\s+\d+\s+\d+$/.test(head??''))throw failure();
  const headerCounts=head.split(/\s+/).map(Number);
  if(headerCounts.some(x=>!Number.isSafeInteger(x)||x<0))throw failure();
  const [nv,nf]=headerCounts;
  if(nv<1||nv>300000||nf<1||nf>100000||lines.length!==cursor+nv+nf)throw failure();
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
    if(total>100000||ringWork>8000000)throw failure();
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
  const keys=new Map<string,number>();
  mesh.vertices.forEach((v,i)=>{
    if(v.some(x=>sixDigitCoordinate(x)!==x))throw failure();
    const key=v.join(',');if(keys.has(key))throw failure();keys.set(key,i);
  });
  const counts=new Map<string,number>();
  for(const f of mesh.faces){const k=cyclic(f.vertices);counts.set(k,(counts.get(k)??0)+1);}
  const vertices:ParsedOff['vertices']=new Array(nv);
  const preciseKeys=new Map<string,number>();
  const sl=stl.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const nt=(sl.length-2)/7;
  if(!Number.isInteger(nt)||nt<1||nt>100000||(!polygons&&nt!==nf)||sl[0]!=='solid OpenSCAD_Model'||sl.at(-1)!=='endsolid OpenSCAD_Model'||sl.some(s=>s.length>512))throw failure();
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
    const ids=pts.map(p=>{
      const id=keys.get(p.map(sixDigitCoordinate).join(','));
      if(id===undefined)throw failure();
      const previous=vertices[id];
      if(previous&&p.some((x,k)=>x!==previous[k]))throw failure();
      const key=p.join(','),other=preciseKeys.get(key);
      if(other!==undefined&&other!==id)throw failure();
      preciseKeys.set(key,id);vertices[id]=p;return id;
    });
    if(polygons)witness.push(ids as [number,number,number]);
    else{const key=cyclic(ids),n=counts.get(key)??0;
    if(n===0)throw failure();counts.set(key,n-1);}
  }
  if(vertices.filter(Boolean).length!==nv||!polygons&&[...counts.values()].some(n=>n!==0))throw failure();
  const result={vertices,faces:mesh.faces};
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
  if(source.size>24*1024*1024)throw failure();
  const off=await source.text();
  if(physicalStl===undefined)return parsePhysicalOff(off); // Explicit standalone OFF contract.
  if(!physicalStl||physicalStl.size>24*1024*1024)throw failure();
  return correspondingPhysicalOff(off,await physicalStl.text());
}
