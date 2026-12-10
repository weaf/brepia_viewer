import type {MixRecipe} from './filamentRecipes';
import type {OccupiedVolumeCell} from './general3dDitherDebt';
type Assigned=OccupiedVolumeCell & {filamentId:string};
/** Count alternating colors around a shared grid edge. This is a conservative
 * grid diagnostic, not a proof of manifold geometry after source clipping. */
export function alternatingEdges(cells:readonly Assigned[]){
 const map=new Map(cells.map(c=>[c.id,c.filamentId]));
 let count=0;
 for(const c of cells){
  const origin=c.id.split(',').map(Number);
  for(const [a,b] of [[0,1],[0,2],[1,2]]){
   const u=origin.slice(),v=origin.slice(),w=origin.slice();
   u[a]++;v[b]++;w[a]++;w[b]++;
   const A=c.filamentId,B=map.get(u.join(',')),C=map.get(v.join(',')),D=map.get(w.join(','));
   if(B!==undefined&&C!==undefined&&D!==undefined&&A===D&&B===C&&A!==B)count++;
  }
 }
 return count;
}
/** Alternating 2x2 grid quads as cell indices into `cells`. */
function alternatingQuads(cells:readonly Assigned[]){
 const index=new Map(cells.map((c,i)=>[c.id,i]));
 const quads:number[][]=[];
 cells.forEach((c,i)=>{
  const origin=c.id.split(',').map(Number);
  for(const [a,b] of [[0,1],[0,2],[1,2]]){
   const u=origin.slice(),v=origin.slice(),w=origin.slice();
   u[a]++;v[b]++;w[a]++;w[b]++;
   const j=index.get(u.join(',')),k=index.get(v.join(',')),l=index.get(w.join(','));
   if(j===undefined||k===undefined||l===undefined)continue;
   const A=c.filamentId,B=cells[j].filamentId,C=cells[k].filamentId,D=cells[l].filamentId;
   if(A===D&&B===C&&A!==B)quads.push([i,j,k,l]);
  }
 });
 return quads;
}
function zoneScore(cells:readonly Assigned[],recipes:readonly MixRecipe[]){
 const totals=recipes.map(()=>0),assigned=recipes.map(()=>new Map<string,number>());
 cells.forEach(c=>{totals[c.zone]+=c.volume;assigned[c.zone].set(c.filamentId,(assigned[c.zone].get(c.filamentId)??0)+c.volume);});
 let score=0;
 recipes.forEach((r,z)=>{if(!totals[z])return;Object.entries(r.weights).forEach(([id,w])=>{const share=(assigned[z].get(id)??0)/totals[z];score+=(share-w)**2;});});
 return score;
}
/** Scalable topology-aware repair (replaces the bounded exhaustive search).
 * Works for any spool count: a cell may only take spools its zone recipe
 * actually weights (>0), so pure anchor zones never change. Each step picks
 * the flip on an alternating quad that most reduces alternating edges, then
 * zone volume error, then changed-cell count — deterministic, no threshold
 * relaxation. Fails closed if the bounded repair cannot reach zero. */
export function topologyVolumeAssignment<T extends Assigned>(cells:readonly T[],recipes:readonly MixRecipe[]){
 const before=alternatingEdges(cells);
 if(!before)return {cells:cells.map(c=>({...c})),before,after:0,changed:0};
 const candidate=cells.map(c=>({...c}));
 const allowed=cells.map(c=>Object.entries(recipes[c.zone].weights).filter(([,w])=>w>0).map(([id])=>id));
 const maxSteps=Math.max(64,cells.length*4);
 let changed=0;
 for(let step=0;step<maxSteps;step++){
  const quads=alternatingQuads(candidate);
  if(!quads.length)break;
  const baseScore=zoneScore(candidate,recipes);
  let best:{index:number;id:string;edges:number;score:number}|undefined;
  for(const quad of quads){
   for(const index of quad){
    for(const id of allowed[index]){
     if(id===candidate[index].filamentId)continue;
     const prev=candidate[index].filamentId;
     candidate[index].filamentId=id;
     const edges=alternatingEdges(candidate),score=zoneScore(candidate,recipes);
     candidate[index].filamentId=prev;
     if(!best||edges<best.edges||(edges===best.edges&&(score<best.score-1e-14||(Math.abs(score-best.score)<=1e-14&&index<best.index))))best={index,id,edges,score};
    }
   }
  }
  if(!best)throw Error('Topology repair: alternating cells have no alternative spool allowed by their recipes');
  if(best.score>baseScore+1e-9&&best.edges>=quads.length)throw Error('Topology repair: no flip reduces alternating edges without increasing zone error');
  candidate[best.index].filamentId=best.id;changed++;
 }
 const after=alternatingEdges(candidate);
 if(after)throw Error('Topology repair did not converge within budget ('+after+' alternating edges remain)');
 return {cells:candidate,before,after,changed};
}
