import type {MixRecipe} from './filamentRecipes';

export type OccupiedVolumeCell={id:string;zone:number;volume:number};
/** Assign already measured, disjoint occupied cells to real spools.
 * No geometry is inferred here: callers must prove cell partition independently. */
export function assignVolumeCells(cells:readonly OccupiedVolumeCell[],recipes:readonly MixRecipe[]){
 if(!cells.length||cells.length>30000||!recipes.length)throw Error('Invalid occupied cell budget');
 const seen=new Set<string>();
 const zones=recipes.map(r=>{
  const entries=Object.entries(r.weights).filter(([,w])=>w!==0).sort(([a],[b])=>a<b?-1:a>b?1:0);
  if(!entries.length||entries.some(([id,w])=>!id||!Number.isFinite(w)||w<=0)||Math.abs(entries.reduce((s,[,w])=>s+w,0)-1)>1e-12)throw Error('Invalid volume recipe');
  return {entries,debt:new Map(entries.map(([id])=>[id,0])),assigned:new Map(entries.map(([id])=>[id,0])),volume:0,maxCell:0};
 });
 const result=cells.map(c=>{
  if(!c.id||seen.has(c.id)||!Number.isInteger(c.zone)||!zones[c.zone]||!Number.isFinite(c.volume)||c.volume<=0)throw Error('Invalid occupied volume cell');
  seen.add(c.id);
  const z=zones[c.zone];
  z.volume+=c.volume;z.maxCell=Math.max(z.maxCell,c.volume);
  if(!Number.isFinite(z.volume))throw Error('Occupied volume overflow');
  let chosen=z.entries[0][0],best=-Infinity;
  for(const [id,w] of z.entries){
   const next=z.debt.get(id)!+w*c.volume;z.debt.set(id,next);
   if(next>best){best=next;chosen=id;}
  }
  z.debt.set(chosen,z.debt.get(chosen)!-c.volume);
  z.assigned.set(chosen,z.assigned.get(chosen)!+c.volume);
  return {...c,filamentId:chosen};
 });
 return {cells:result,zones:zones.map(z=>({volume:z.volume,maxCell:z.maxCell,shares:Object.fromEntries(z.entries.map(([id])=>[id,z.volume?z.assigned.get(id)!/z.volume:0])),residualMm3:Object.fromEntries(z.debt)}))};
}
