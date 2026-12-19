import type {OffFace} from '../../utils/offParser';
type Color=NonNullable<OffFace['color']>;
type Stop={position:number;color:Color};
export function printPalette(stops:Stop[],steps:number,mode:'smooth'|'step'):Stop[]{
 if(stops.length<2||stops.length>30||!Number.isInteger(steps)||steps<2||steps>30||stops.some((s,i)=>!Number.isFinite(s.position)||s.position<0||s.position>1||(i>0&&s.position<=stops[i-1].position)||s.color.length!==4||s.color.some(x=>!Number.isFinite(x)||x<0||x>1)))throw Error('Invalid gradient palette');
 if(mode==='step')return stops.map(s=>({position:s.position,color:[...s.color]}));
 if(steps<stops.length)throw Error('Print color count cannot be below stop count');
 // Retain every explicit stop, then bisect the largest gap deterministically.
 const result=stops.map(s=>({position:s.position,color:[...s.color] as Color}));
 while(result.length<steps){
  let k=0;for(let i=1;i<result.length-1;i++)if(result[i+1].position-result[i].position>result[k+1].position-result[k].position)k=i;
  const a=result[k],b=result[k+1],p=(a.position+b.position)/2;
  if(!(p>a.position&&p<b.position))throw Error('Stops too close to interpolate');
  const c=a.color.map((x,i)=>(x+b.color[i])/2) as Color;
  result.splice(k+1,0,{position:p,color:c});
 }
 return result;
}
