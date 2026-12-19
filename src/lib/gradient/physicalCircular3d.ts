import type {ParsedOff} from '../../utils/offParser';
import type {PhysicalAssignment} from './physicalRings';
import type {DitherOptions,DitherCell} from './physicalDither';
import {closedSurface,clipXyzGrid,assertEmbeddedParts,type SurfaceZone,type SurfaceStratum} from './physicalLinear3d';
import {filamentRecipes} from './filamentRecipes';
import {angleFrame,circularGradient} from './gradientNonlinearPrototype';
type Vec=[number,number,number];
const normal=(a:Vec,b:Vec,c:Vec):Vec=>{const u=b.map((x,k)=>x-a[k]),v=c.map((x,k)=>x-a[k]);return [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];};
/** True angular surface paint. Planes, never interpolated atan2, partition the
 * surface into convex wedges before spatial cells. The +a seam belongs to t=0;
 * an axis point has no angle and is used only as a shared boundary vertex.
 * No nonzero-area triangle may receive an axis-derived angle. */
export function assignPhysicalCircular3d(input:ParsedOff,o:DitherOptions,budget=250000):PhysicalAssignment & {cells:DitherCell[];surfaceZones:SurfaceZone[];pitch:number;patchCount:number;surfaceStrata?:SurfaceStratum[];angularSurface:{center:Vec;axis:Vec;rotation:number;cuts:number[]}}{
 if(o.kind!=='circular'||o.pattern!=='dither'||!['smooth','step'].includes(o.mode))throw Error('Circular surface requires Spatial Dither / Smooth or Stepped.');
 if(!o.axis||o.axis.length!==3||o.axis.some(x=>!Number.isFinite(x))||!o.axis.some(x=>x!==0))throw Error('Circular requires a finite nonzero XYZ axis.');
 if(!Number.isFinite(o.rotation??0))throw Error('Invalid circular rotation.');
 if(o.centerOffset.length!==3||o.centerOffset.some(x=>!Number.isFinite(x)))throw Error('Circular requires a finite XYZ center offset.');
 if(!Number.isInteger(budget)||budget<1||budget>250000)throw Error('Circular exceeds 250000 triangle budget.');
 if(Object.values(o.profile).some(x=>!Number.isFinite(x)||x<=0))throw Error('Enter positive print profile dimensions.');
 if(!Number.isInteger(o.steps)||o.steps<2||o.steps>30)throw Error('Invalid gradient step count.');
 const ordered=o.reverse?o.stops.slice().reverse().map(s=>({...s,position:1-s.position})):o.stops;
 const recipes=filamentRecipes(o.filaments,ordered,o.steps);
 // Pure requested recipes need only the accepted midpoint splitter. Spatial
 // cells are needed for Smooth and for Stepped recipes mixing real spools.
 const spatial=o.mode==='smooth'||recipes.some(r=>Object.values(r.weights).filter(w=>w>0).length>1);
 if(ordered[0].position!==0||ordered.at(-1)!.position!==1)throw Error('Physical recipes require endpoint stops.');
 const base=closedSurface(input,budget),minimumNominalWidth=2*Math.max(o.profile.nozzle,o.profile.lineWidth,o.profile.layerHeight);
 let pitch=spatial?o.ditherPitch??minimumNominalWidth*2:minimumNominalWidth*2;
 if(!Number.isFinite(pitch)||pitch<minimumNominalWidth)throw Error(`Circular cell pitch must be at least ${minimumNominalWidth} mm (including layer height).`);
 assertEmbeddedParts(base.mesh);
 const axis=o.axis,center=base.lo.map((x,k)=>x+(base.hi[k]-x)/2+o.centerOffset[k]) as Vec;
 if(center.some(x=>!Number.isFinite(x)))throw Error('Circular center overflow; translate source nearer origin or reduce offset.');
 const {a,b}=angleFrame(axis,o.rotation??0),dot=(p:Vec,q:Vec)=>p.reduce((s,x,k)=>s+x*q[k],0);
 const scalar=(v:Vec)=>{const p=v.map((x,k)=>x-center[k]) as Vec,x=dot(p,a),y=dot(p,b);
  const tol=128*Number.EPSILON*Math.max(...base.hi.map((v,k)=>Math.abs(v-base.lo[k])),...p.map(Math.abs));
  if(Math.hypot(x,y)<=tol)throw Error('Circular triangle angle is unresolved on the axis; change axis/center or repair near-singular source triangles.');
  return ((Math.atan2(y,x)/(2*Math.PI))%1+1)%1;
 };
 const cuts=recipes.slice(1).map((r,i)=>(r.position+recipes[i].position)/2),blank:[number,number,number,number]=[0,0,0,1];
 // The ideal splitter merges near-coincident ray planes at 1e-12 turns. Reject
 // recipe boundaries it cannot resolve, instead of silently omitting a zone.
 const rays=[0,.25,...cuts].map(t=>t>=.5?t-.5:t).sort((x,y)=>x-y);
 if(.5-rays.at(-1)!+rays[0]<=1e-12)throw Error('Circular recipe ray is unresolved at the seam; separate stops or reduce recipe count.');
 for(let i=1;i<rays.length;i++)if(rays[i]!==rays[i-1]&&rays[i]-rays[i-1]<=1e-12)throw Error('Circular recipe ray planes are unresolved; separate stops or reduce recipe count.');
 let mesh=circularGradient(base.mesh,center,axis,o.rotation??0,recipes.map(r=>({position:r.position,color:blank})),budget);
 const zoneAt=(v:Vec)=>{const z=cuts.findIndex(c=>scalar(v)<=c);return z<0?recipes.length-1:z;};
 const warnings=['Circular uses the ideal angleFrame: t=wrap(atan2(dot(p-center,b),dot(p-center,a))/2π), +a seam t=0. Exact seam, orthogonal guard and midpoint ray planes precede all cell cuts. Axis points have no angle; incident wedges meet on shared zero-area boundaries. Exact midpoint ties belong to the preceding zone; the +a seam is t=0.',
  'Near-axis wedge widths approach zero. Clipped patches may be sub-pitch; no minimum printable angular width is claimed. Precision-unresolved triangles are rejected.',
  o.mode==='step'?(spatial?'Stepped uses requested spool-mix recipes at exact midpoint rays and deterministic whole occupied print-aware patches.':'Stepped uses requested pure recipes at exact midpoint rays; pitch does not change geometry or paint.'):'Smooth balances deterministic whole occupied patches by true 3D surface area within connected signed orientation strata in each angular zone.',
  'Surface paint does not establish internal volume fractions or print quality. Inspect actual native wall/infill propagation and layer quantization.'];
 let ns=base.hi.map((v,k)=>Math.max(1,Math.ceil((v-base.lo[k])/pitch)));
 if(spatial){
  const grid=clipXyzGrid(mesh,base.lo,base.hi,pitch,blank,budget,false,recipes.length);mesh=grid.mesh;ns=grid.ns;
  if(grid.clipped&&grid.pitch!==pitch)warnings.push(`Conforming cell cuts at ${pitch.toFixed(3)} mm exceed the ${budget.toLocaleString()} triangle budget; cells use ${grid.pitch.toFixed(3)} mm instead. Geometry and print settings are unchanged.`);
  if(!grid.clipped)warnings.push(`Cells at ${pitch.toFixed(3)} mm cannot be cut within the ${budget.toLocaleString()} triangle budget (${grid.reason.replace(/\.$/,'').toLowerCase()}). Each source triangle keeps the cell of its centroid, so painted blocks can be coarser than the nominal pitch; no geometry is simplified.`);
  pitch=grid.pitch;
 }
 const centerOfAxis=center;
 const boundaryNormals=[0,...cuts,1].map(t=>a.map((x,k)=>-x*Math.sin(2*Math.PI*t)+b[k]*Math.cos(2*Math.PI*t)) as Vec);
 const samples=mesh.faces.map(f=>{const vs=f.vertices.map(i=>mesh.vertices[i]),n=normal(...vs as [Vec,Vec,Vec]),area=Math.hypot(...n)/2,center=[0,1,2].map(k=>vs.reduce((s,v)=>s+v[k],0)/3) as Vec;
  const surface:SurfaceZone['surface']=n[2]/(2*area)>1-1e-10?'top':n[2]/(2*area)<-1+1e-10?'bottom':'side';
  const cell=center.map((v,k)=>Math.min(ns[k]-1,Math.max(0,Math.floor((v-base.lo[k])/pitch))));const magnitude=n.map(Math.abs),dominant=magnitude.findIndex(x=>x>=Math.max(...magnitude)-2*area*1e-8),orientation='XYZ'[dominant]+(n[dominant]<0?'-':'+');
  const zone=zoneAt(center);
  // Certificate for each convex wedge: all actual triangle vertices satisfy
  // its two ray half-planes. No centroid-only claim can hide a seam crossing.
  for(const v of vs){const p=v.map((x,k)=>x-centerOfAxis[k]) as Vec,tol=256*Number.EPSILON*Math.max(...p.map(Math.abs),...base.hi.map((x,k)=>Math.abs(x-base.lo[k])));
   if(dot(p,boundaryNormals[zone]) < -tol || dot(p,boundaryNormals[zone+1]) > tol)throw Error('Circular triangle crosses a true angular boundary or seam at this precision; change center/axis/rotation or repair source. No export generated.');
  }
  return {area,surface,orientation,zone,key:cell.join(','),n};});
 // Six signed dominant-normal strata follow print orientation on curved as
 // well as planar surfaces. Edge connectivity separates disconnected sheets;
 // neither triangle IDs nor cube-specific planes define allocation regions.
 // Keep each occupied cell/orientation patch whole. No precision-driven cuts,
 // smaller pitch, geometry edits or additional triangles are introduced.
 const parent=mesh.faces.map((_,i)=>i),strataParent=parent.slice();
 const find=(parents:number[],i:number):number=>{let root=i;while(parents[root]!==root)root=parents[root];while(parents[i]!==i){const next=parents[i];parents[i]=root;i=next;}return root;};
 const edgeOwner=new Map<string,number>();
 if(spatial)mesh.faces.forEach((f,i)=>{for(let k=0;k<3;k++){
  const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),j=edgeOwner.get(key);
  if(j!==undefined){const x=samples[i],y=samples[j];
   if(x.zone===y.zone&&x.surface===y.surface&&x.orientation===y.orientation){
    strataParent[find(strataParent,i)]=find(strataParent,j);
    if(x.key===y.key)parent[find(parent,i)]=find(parent,j);
   }
  }else edgeOwner.set(key,i);
 }});
 const patches=new Map<number,{id:string;area:number;zone:number;surface:SurfaceZone['surface'];stratum:number;orientation:string;faces:number[]}>();
 samples.forEach((s,i)=>{const key=spatial?find(parent,i):i,p=patches.get(key)??{id:'',area:0,zone:s.zone,surface:s.surface,stratum:find(strataParent,i),orientation:s.orientation,faces:[]};p.area+=s.area;p.faces.push(i);patches.set(key,p);});
 const faceFilamentIds:string[]=Array(mesh.faces.length),surfaceZones:SurfaceZone[]=[],surfaceStrata:SurfaceStratum[]=[];
 const hash=(i:number)=>{let h=Math.imul(i+1,73856093);h^=h>>>16;return h>>>0;};
 for(let zone=0;zone<recipes.length;zone++){
  const weights=Object.entries(recipes[zone].weights);let occupied=0;
  for(const surface of ['top','bottom','side'] as const){
   const group=[...patches.entries()].filter(([,p])=>p.zone===zone&&p.surface===surface).sort(([a],[b])=>hash(a)-hash(b)||a-b);
   const area=group.reduce((s,[,p])=>s+p.area,0);if(!area)continue;occupied+=area;
   // Preserve the accepted pure Stepped loop/order; mixes use whole patches.
   const strata=new Map<number,typeof group>();
   for(const entry of group){const key=spatial?entry[1].stratum:0,g=strata.get(key)??[];g.push(entry);strata.set(key,g);}
   const used=new Map<string,number>();
   for(const entries of strata.values()){
    const localArea=entries.reduce((s,[,p])=>s+p.area,0),localUsed=new Map<string,number>();let traversed=0;
    for(const [,p] of entries){traversed+=p.area;const id=weights.reduce((best,w)=>w[1]*traversed-(localUsed.get(w[0])??0)>best[1]*traversed-(localUsed.get(best[0])??0)?w:best)[0];p.id=id;localUsed.set(id,(localUsed.get(id)??0)+p.area);}
    if(weights.length===2){
     // Each interpolated recipe contains at most two real spools. Correct the
     // final area debt by moving only whole occupied patches, largest first.
     // Two bounded passes avoid an unbounded subset-sum search. Stable hashed
     // ties retain spatial dispersion; tiny triangles cannot be used as paint
     // currency independently of their connected cell patch.
     const [first,second]=weights.map(w=>w[0]),target=weights[0][1]*localArea;
     const largest=entries.slice().sort((a,b)=>b[1].area-a[1].area||hash(a[0])-hash(b[0])||a[0]-b[0]);
     for(let pass=0;pass<2;pass++)for(const [,p] of largest){
      const current=localUsed.get(first)??0,delta=p.id===first?-p.area:p.area;
      if(Math.abs(current+delta-target)<Math.abs(current-target)-localArea*1e-12){
       p.id=p.id===first?second:first;localUsed.set(first,current+delta);localUsed.set(second,localArea-current-delta);
      }
     }
     // A bounded nearest-area exchange can resolve debt that no single whole
     // patch can improve. Four O(n log n) rounds, independent of mesh budget;
     // no triangle-level subdivision or exponential partition search.
     for(let pass=0;pass<4;pass++){
      const error=(localUsed.get(first)??0)-target;
      const secondPatches=largest.filter(([,p])=>p.id===second).sort((a,b)=>a[1].area-b[1].area||hash(a[0])-hash(b[0])||a[0]-b[0]);
      let bestError=Math.abs(error),exchange:[typeof entries[number],typeof entries[number]]|undefined;
      for(const a of largest){if(a[1].id!==first)continue;
       const desired=a[1].area-error;let lo=0,hi=secondPatches.length;
       while(lo<hi){const mid=(lo+hi)>>>1;if(secondPatches[mid][1].area<desired)lo=mid+1;else hi=mid;}
       for(const i of [lo-1,lo]){const b=secondPatches[i];if(!b)continue;const next=Math.abs(error-a[1].area+b[1].area);
        if(next<bestError-localArea*1e-12){bestError=next;exchange=[a,b];}
       }
      }
      if(!exchange)break;
      const [a,b]=exchange; a[1].id=second;b[1].id=first;
      const current=(localUsed.get(first)??0)-a[1].area+b[1].area;
      localUsed.set(first,current);localUsed.set(second,localArea-current);
     }
    }
    for(const [,p] of entries){used.set(p.id,(used.get(p.id)??0)+p.area);for(const i of p.faces)faceFilamentIds[i]=p.id;}
    if(spatial){
     const shares=Object.fromEntries(o.filaments.map(f=>[f.id,(localUsed.get(f.id)??0)/localArea])),deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(recipes[zone].weights[f.id]??0))));
     const maxPatchArea=entries.reduce((a,[,p])=>Math.max(a,p.area),0),orientation=entries[0][1].orientation;
     surfaceStrata.push({zone,surface,orientation,area:localArea,shares,deviation,patches:entries.length,maxPatchArea});
     if(deviation>.03||weights.some(([id])=>!(localUsed.get(id)!>0)))warnings.push(`Zone ${zone+1} ${surface} ${orientation} connected stratum: undersampled recipe, deviation ${(100*deviation).toFixed(2)} percentage points over ${localArea.toFixed(3)} mm², ${entries.length} occupied patches (largest ${maxPatchArea.toFixed(3)} mm²). Whole patches are retained; inspect toolpaths or adjust pitch/explicit stops.`);
    }
   }
   const shares=Object.fromEntries(o.filaments.map(f=>[f.id,(used.get(f.id)??0)/area])),deviation=Math.max(...o.filaments.map(f=>Math.abs(shares[f.id]-(recipes[zone].weights[f.id]??0))));
   surfaceZones.push({zone,surface,area,shares,deviation,patches:group.length,maxPatchArea:Math.max(...group.map(([,p])=>p.area))});
   if(deviation>.03||weights.some(([id])=>!used.has(id)))warnings.push(`Zone ${zone+1} ${surface}: undersampled recipe, deviation ${(100*deviation).toFixed(2)} percentage points across ${group.length} occupied patches; inspect toolpaths or adjust pitch/explicit stops.`);
  }
  if(!(occupied>0))throw Error(`Circular zone ${zone+1} has no occupied surface; pure anchors/recipes unresolved.`);
  if(weights.length===1&&!faceFilamentIds.includes(weights[0][0]))throw Error(`Pure anchor ${weights[0][0]} is unresolved.`);

 }
 for(const stop of ordered)if(!faceFilamentIds.includes(stop.filamentId))throw Error(`Missing pure anchor spool ${stop.filamentId}; no export generated.`);
 if(spatial)warnings.push(`Nominal XYZ pitch ${pitch.toFixed(3)} mm ≥ ${minimumNominalWidth.toFixed(3)} mm print-aware minimum. Clipped cells and curved or disconnected surface patches can contain arbitrarily narrow fragments; none are removed. Nominal pitch does not prove printable features.`);
 const colors=new Map(o.filaments.map(f=>[f.id,[1,3,5].map(i=>parseInt(f.color.slice(i,i+2),16)/255).concat(1) as [number,number,number,number]]));
 mesh.faces=mesh.faces.map((f,i)=>({...f,color:colors.get(faceFilamentIds[i])!}));
 // Coordinate welding in the general validator must never conceal a seam
 // crack in the exported index topology.
 const incidence=new Map<string,{count:number;balance:number}>();
 for(const f of mesh.faces)for(let k=0;k<3;k++){
  const a=f.vertices[k],b=f.vertices[(k+1)%3],key=Math.min(a,b)+','+Math.max(a,b),e=incidence.get(key)??{count:0,balance:0};
  e.count++;e.balance+=a<b?1:-1;incidence.set(key,e);
 }
 if([...incidence.values()].some(e=>e.count!==2||e.balance!==0))throw Error('Circular cuts cannot resolve conforming shared boundaries at this precision; change axis/center/rotation or repair source. No export generated.');
 const check=closedSurface(mesh,budget);
 if(Math.abs(check.area-base.area)>base.area*1e-8||Math.abs(check.volume-base.volume)>base.volume*1e-8||check.lo.some((v,k)=>v!==base.lo[k])||check.hi.some((v,k)=>v!==base.hi[k]))throw Error('Circular clipping changed source bounds, surface area or volume; no export generated.');
 // Return original splitter indices; validation welding never renumbers export.
 return {cells:[],mesh,faceFilamentIds,filaments:o.filaments.map(f=>({...f})),recipes,bands:[],warnings,minimumNominalWidth,maxEdge:check.maxEdge,surfaceZones,pitch,patchCount:patches.size,...(spatial?{surfaceStrata}:{}),angularSurface:{center,axis,rotation:o.rotation??0,cuts}};
}
