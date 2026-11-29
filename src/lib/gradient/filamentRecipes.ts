export type PhysicalFilament={id:string;color:string};
export type FilamentStop={position:number;filamentId:string};
export type MixRecipe={position:number;weights:Record<string,number>;estimatedRgb:[number,number,number]};
const validColor=(c:string)=>/^#[0-9a-f]{6}$/i.test(c);
const rgb=(c:string)=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)) as [number,number,number];
/** Virtual steps express proportions of actual spools, not additional physical filament slots.
 * RGB estimate is illustrative, not a measured optical/TD prediction. */
export function filamentRecipes(filaments:PhysicalFilament[],stops:FilamentStop[],steps:number):MixRecipe[]{
 if(filaments.length<2||filaments.length>30||filaments.some(f=>!f.id||!validColor(f.color))||new Set(filaments.map(f=>f.id)).size!==filaments.length)throw Error("Invalid physical filaments");
 const colors=new Map(filaments.map(f=>[f.id,rgb(f.color)]));
 if(stops.length<2||stops.length>30||stops.some((s,i)=>!colors.has(s.filamentId)||!Number.isFinite(s.position)||s.position<0||s.position>1||(i>0&&s.position<=stops[i-1].position)))throw Error("Invalid filament stops");
 if(!Number.isInteger(steps)||steps<stops.length||steps>30)throw Error("Invalid gradient step count");
 const positions=stops.map(s=>s.position);
 while(positions.length<steps){
  let k=0;for(let i=1;i<positions.length-1;i++)if(positions[i+1]-positions[i]>positions[k+1]-positions[k])k=i;
  const p=(positions[k]+positions[k+1])/2;
  if(!(p>positions[k]&&p<positions[k+1]))throw Error("Stops too close");
  positions.splice(k+1,0,p);
 }
 return positions.map(position=>{
  const exact=stops.find(s=>s.position===position);
  let weights:Record<string,number>;
  if(exact)weights={[exact.filamentId]:1};
  else{
   const hi=stops.findIndex(s=>s.position>position),a=stops[hi-1],b=stops[hi],t=(position-a.position)/(b.position-a.position);
   weights=a.filamentId===b.filamentId?{[a.filamentId]:1}:{[a.filamentId]:1-t,[b.filamentId]:t};
  }
  const estimatedRgb=[0,0,0] as [number,number,number];
  for(const [id,w] of Object.entries(weights)){const c=colors.get(id)!;for(let k=0;k<3;k++)estimatedRgb[k]+=c[k]*w;}
  return {position,weights,estimatedRgb};
 });
}
