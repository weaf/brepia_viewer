import type {ParsedOff} from '../../utils/offParser';
import type {MixRecipe,PhysicalFilament} from './filamentRecipes';
import {buildGeneral3dPrototype} from './general3dVolumes';
import {closedSurface,recheckSurface,assertEmbeddedParts} from './physicalLinear3d';
import {pinchedEdges,splitTouchingSheets} from './manifoldSplit';
import {assertEmbeddedSurface} from './surfaceIntersections';
import {assignVolumeCells} from './general3dDitherDebt';
type V=[number,number,number];
type Cell={id:string;zone:number;lo:V;hi:V};
const fail=(s:string):never=>{throw Error('General 3D Dither: '+s);};
/** Bounded experimental X-oriented cell partition. Recipe boundaries are
 * exact grid planes, not centroid classification across a recipe boundary. */
export function planDitherCells(input:ParsedOff,recipes:readonly MixRecipe[],pitch:number){
 const checked=recheckSurface(input,250000);assertEmbeddedParts(checked.mesh);
 const source=pinchedEdges(checked.mesh)?closedSurface(splitTouchingSheets(checked.mesh).mesh,250000,false).mesh:checked.mesh;
 if(!Number.isFinite(pitch)||pitch<=0||recipes.length<2||recipes.length>30||recipes[0].position!==0||recipes.at(-1)!.position!==1||recipes.some((r,i)=>!Number.isFinite(r.position)||(i>0&&r.position<=recipes[i-1].position)))fail('invalid grid or recipes');
 const origin=checked.lo.map((x,k)=>x+(checked.hi[k]-x)/2) as V;
 const lo=checked.lo.map((x,k)=>x-origin[k]) as V,hi=checked.hi.map((x,k)=>x-origin[k]) as V;
 const span=Math.hypot(...hi.map((x,k)=>x-lo[k]));
 const grid=lo.map((x,k)=>{
  const n=Math.ceil((hi[k]-x)/pitch);
  if(!Number.isInteger(n)||n<1||n>64)fail('cell budget');
  return Array.from({length:n+1},(_,i)=>i===n?hi[k]:x+i*pitch);
 });
 const cuts=recipes.slice(1).map((r,i)=>lo[0]+(hi[0]-lo[0])*(r.position+recipes[i].position)/2);
 grid[0]=[...new Set([...grid[0],...cuts])].sort((a,b)=>a-b);
 const cellCount=grid.reduce((n,g)=>n*(g.length-1),1);
 if(cellCount>4096)fail('cell budget: grid has '+cellCount+' cells at pitch '+pitch+' mm; each occupied cell needs one CSG render, raise pitch or shrink model (max 4096)');
 const cells:Cell[]=[];
 for(let z=0;z<grid[2].length-1;z++)for(let y=0;y<grid[1].length-1;y++)for(let x=0;x<grid[0].length-1;x++){
  const a:V=[grid[0][x],grid[1][y],grid[2][z]],b:V=[grid[0][x+1],grid[1][y+1],grid[2][z+1]];
  const zone=cuts.filter(c=>c<=(a[0]+b[0])/2).length;
  cells.push({id:`${x},${y},${z}`,zone,lo:a,hi:b});
 }
 const script='module source(){polyhedron(points='+JSON.stringify(source.vertices.map(v=>v.map((q,k)=>q-origin[k])))+',faces='+JSON.stringify(source.faces.map(f=>f.vertices.slice().reverse()))+',convexity=10);}\n';
 return {source:script,sourceMesh:source,origin,sourceVolume:checked.volume,span,cells,recipes,tolerance:Math.min(.0003,Math.max(1e-6,span*2e-6))};
}
/** Render source intersection per cell, including empty cells via a distant
 * sentinel. Retain the actual occupied geometry; no approximation by area. */
export async function measureDitherCells(p:ReturnType<typeof planDitherCells>,render:(s:string,id:string)=>Promise<ParsedOff>,deadlineMs=120_000){
 const started=Date.now();
 const sentinel=p.span*4+10;
 const occupied:Array<{id:string;zone:number;volume:number;mesh:ParsedOff}>=[];
 let total=0,faces=0;
 // Exact empty-cell prefilter. A cell whose AABB no source triangle AABB
 // intersects contains no surface, but it may still be solid interior, so
 // AABB overlap alone cannot skip it. Such cells form face-connected
 // regions with no surface inside; a region reaching the grid boundary is
 // outside the model and empty, while an enclosed region is interior and
 // must render. (Surface through a shared cell edge marks both cells,
 // because closed AABBs intersect at that point, so the flood cannot leak.)
 // Triangle boxes are in source coordinates while cells are centered on
 // p.origin, so shift the triangle boxes into the cell frame first.
 const axes=[0,1,2].map(k=>{
  const coords=[...new Set(p.cells.flatMap(c=>[c.lo[k],c.hi[k]]))].sort((a,b)=>a-b);
  return coords;
 });
 const dims=axes.map(a=>a.length-1);
 const indexOf=(c:Cell)=>c.id.split(',').map(Number);
 const surface=new Set<string>();
 if(p.cells.length===dims[0]*dims[1]*dims[2]){
  const range=(k:number,lo:number,hi:number)=>{
   const coords=axes[k];let first=0,last=dims[k]-1;
   while(first<dims[k]&&coords[first+1]<lo)first++;
   while(last>=0&&coords[last]>hi)last--;
   return [first,last] as const;
  };
  for(const f of p.sourceMesh.faces){
   const ranges=[0,1,2].map(k=>range(k,
    Math.min(...f.vertices.map(i=>p.sourceMesh.vertices[i][k]))-p.origin[k],
    Math.max(...f.vertices.map(i=>p.sourceMesh.vertices[i][k]))-p.origin[k]));
   for(let z=ranges[2][0];z<=ranges[2][1];z++)
    for(let y=ranges[1][0];y<=ranges[1][1];y++)
     for(let x=ranges[0][0];x<=ranges[0][1];x++)surface.add(x+','+y+','+z);
  }
 }
 const outside=new Set<string>();
 if(surface.size){
  const queue:string[]=[];
  for(const c of p.cells){
   const [x,y,z]=indexOf(c);
   if((x===0||y===0||z===0||x===dims[0]-1||y===dims[1]-1||z===dims[2]-1)&&!surface.has(c.id)){outside.add(c.id);queue.push(c.id);}
  }
  while(queue.length){
   const [x,y,z]=queue.pop()!.split(',').map(Number);
   for(const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]){
    const id=(x+dx)+','+(y+dy)+','+(z+dz);
    if(x+dx<0||y+dy<0||z+dz<0||x+dx>=dims[0]||y+dy>=dims[1]||z+dz>=dims[2])continue;
    if(surface.has(id)||outside.has(id))continue;
    outside.add(id);queue.push(id);
   }
  }
 }
 let skippedEmpty=0;
 for(const c of p.cells){
  if(outside.has(c.id)){skippedEmpty++;continue;}
  // Each occupied cell costs one CSG render in a fresh WASM instance, so a
  // large grid can outrun the preview/export timeout. Bail out as a cell
  // budget error while there is still time for the planar fallback route.
  if(Date.now()-started>deadlineMs)fail('cell budget: measurement deadline exceeded after '+Math.round(deadlineMs/1000)+' s; the model is too large for 3D Dither cells at this pitch');
  const size=c.hi.map((x,k)=>x-c.lo[k]);
  const raw=await render(p.source+'union(){translate('+JSON.stringify([sentinel,sentinel,sentinel])+') cube(1);intersection(){source();translate('+JSON.stringify(c.lo)+') cube('+JSON.stringify(size)+');}}',c.id);
  const parts:ParsedOff[]=[{vertices:[],faces:[]},{vertices:[],faces:[]}],maps=[new Map<number,number>(),new Map<number,number>()];
  for(const f of raw.faces){
   const flags=f.vertices.map(i=>raw.vertices[i].every(x=>x>=sentinel-p.tolerance));
   if(flags.some(Boolean)&&!flags.every(Boolean))fail('sentinel mixed with cell');
   const k=flags[0]?1:0,part=parts[k],map=maps[k];
   const vs=f.vertices.map(i=>{if(!map.has(i)){map.set(i,part.vertices.length);part.vertices.push(raw.vertices[i]);}return map.get(i)!;}) as V;
   part.faces.push({...f,vertices:vs});
  }
  const guard=closedSurface(parts[1]);
  if(Math.abs(guard.volume-1)>1e-6||guard.mesh.vertices.some(v=>v.some(x=>x<sentinel-p.tolerance||x>sentinel+1+p.tolerance)))fail('invalid sentinel');
  if(!parts[0].faces.length)continue;
  const cell=closedSurface(parts[0]);assertEmbeddedSurface(cell.mesh,true);
  if(cell.mesh.vertices.some(v=>v.some((x,k)=>x<c.lo[k]-p.tolerance||x>c.hi[k]+p.tolerance)))fail('escaped cell');
  if(cell.volume>size.reduce((a,b)=>a*b,1)*(1+2e-5))fail('cell volume exceeds box');
  total+=cell.volume;faces+=cell.mesh.faces.length;
  if(faces>250000)fail('triangle budget');
  occupied.push({id:c.id,zone:c.zone,volume:cell.volume,mesh:cell.mesh});
 }
 if(Math.abs(total-p.sourceVolume)/p.sourceVolume>2e-5)fail('volume conservation');
 return {...assignVolumeCells(occupied,p.recipes),totalVolume:total,sourceVolume:p.sourceVolume,emptyCells:p.cells.length-occupied.length,skippedEmptyCells:skippedEmpty};
}

/** Material union from the same exact cell boxes. Check the actual returned
 * closed solids against the previously measured cell volumes. No export. */
export async function buildDitherMaterialProbe(input:ParsedOff,p:ReturnType<typeof planDitherCells>,measured:Awaited<ReturnType<typeof measureDitherCells>>,filaments:PhysicalFilament[],render:(s:string,id:string)=>Promise<ParsedOff>){
 const checked=closedSurface(input);
 const byId=new Map(p.cells.map(c=>[c.id,c]));
 const regions=filaments.flatMap(f=>{
  const boxes=measured.cells.filter(c=>c.filamentId===f.id).map(c=>{
   const box=byId.get(c.id)!;
   return 'translate('+JSON.stringify(box.lo)+') cube('+JSON.stringify(box.hi.map((v,k)=>v-box.lo[k]))+');';
  });
  return boxes.length?[{filamentId:f.id,boxes}]:[];
 });
 const scripts=regions.map(r=>({filamentId:r.filamentId,script:p.source+'intersection(){source();union(){'+r.boxes.join('')+'}}'}));
 const masksByFilament=regions.map(r=>({filamentId:r.filamentId,mask:'union(){'+r.boxes.join('')+'}'}));
 const result=await buildGeneral3dPrototype({origin:p.origin,sourceVolume:p.sourceVolume,lo:checked.lo,hi:checked.hi,span:p.span,filaments,recipes:[...p.recipes],bands:[],warnings:['Experimental coarse Dither material probe'],minimumNominalWidth:0,fadeLineCount:0,scripts,masksByFilament,radialChordError:0,boundaryTolerance:p.tolerance},render);
 const diagnostics=result.materialVolumes.map(r=>{
  const part:ParsedOff={vertices:result.mesh.vertices.slice(r.firstVertex,r.firstVertex+r.vertexCount),faces:result.mesh.faces.slice(r.firstFace,r.firstFace+r.faceCount).map(f=>({...f,vertices:f.vertices.map(i=>i-r.firstVertex) as V}))};
  const actual=closedSurface(part).volume,expected=measured.cells.filter(c=>c.filamentId===r.filamentId).reduce((a,c)=>a+c.volume,0);
  if(Math.abs(actual-expected)>Math.max(1e-8,expected*2e-5))fail('material union volume mismatch');
  return {filamentId:r.filamentId,actual,expected};
 });
 return {result,diagnostics};
}
