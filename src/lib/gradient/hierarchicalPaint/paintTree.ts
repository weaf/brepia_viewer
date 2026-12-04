/** Independent implementation of the Orca facet-paint wire format.
 * Read right-to-left: split count in low bits, special vertex in high bits;
 * child order on the wire is reversed. State zero inherits the object tool.
 * This is paint metadata, not an alteration to the underlying mesh. */
export type PaintTree = {state:number} | {side:number; children:PaintTree[]};
export type Vec = readonly [number,number,number];
export type Tri = readonly [Vec,Vec,Vec];
const MAX_STATE=16, MAX_DEPTH=24, MAX_CODE=2_000_000;
const hex=(n:number)=>n.toString(16).toUpperCase();
function fail():never {throw new Error('Invalid or over-budget Orca paint tree');}
function validSplit(n:number,side:number):boolean {
 return Number.isInteger(n)&&n>=1&&n<=3&&Number.isInteger(side)&&side>=0&&side<3&&(n!==3||side===0);
}
export function decodePaint(code:string):PaintTree {
 if(!code.length||code.length>MAX_CODE||!/^[0-9A-F]+$/.test(code))fail();
 let cursor=code.length-1;
 const read=()=>{if(cursor<0)fail();return parseInt(code[cursor--],16);};
 function node(depth:number):PaintTree {
  if(depth>MAX_DEPTH)fail();
  const tag=read(), n=tag&3, side=tag>>2;
  if(n){if(!validSplit(n,side))fail();const children=new Array<PaintTree>(n+1);for(let i=n;i>=0;i--)children[i]=node(depth+1);return {side,children};}
  let state=side;
  if(state===3){let ext=read();while(ext===15){state+=15;if(state>MAX_STATE)fail();ext=read();}state+=ext;}
  if(state>MAX_STATE)fail();return {state};
 }
 const tree=node(0);if(cursor!==-1)fail();return tree;
}
export function encodePaint(tree:PaintTree):string {
 const stream:string[]=[];
 const push=(v:number)=>{if(stream.length>=MAX_CODE)fail();stream.push(hex(v));};
 function node(t:PaintTree,depth:number):void {
  if(depth>MAX_DEPTH)fail();
  if('state' in t){const s=t.state;if(!Number.isInteger(s)||s<0||s>MAX_STATE)fail();if(s<3){push(s<<2);return;}push(12);let k=s-3;while(k>=15){push(15);k-=15;}push(k);return;}
  const n=t.children.length-1;if(!validSplit(n,t.side))fail();push((t.side<<2)|n);for(let i=n;i>=0;i--)node(t.children[i],depth+1);
 }
 node(tree,0);return stream.reverse().join('');
}
function mid(a:Vec,b:Vec):Vec{return [(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];}
/** Child geometry in decoded index order, matching the wire-format special vertex. */
export function splitPaintTriangle(t:Tri,n:number,side:number):Tri[]{
 if(!validSplit(n,side))fail();const a=t[side],b=t[(side+1)%3],c=t[(side+2)%3];
 const ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);
 if(n===1)return [[a,b,bc],[bc,c,a]];
 if(n===2)return [[a,ab,ca],[ab,b,ca],[b,c,ca]];
 return [[a,ab,ca],[ab,b,bc],[bc,c,ca],[ab,bc,ca]];
}
export function visitPaint(tree:PaintTree,tri:Tri,leaf:(state:number,t:Tri,depth:number)=>void,depth=0):void{
 if(depth>MAX_DEPTH)fail();if('state' in tree){leaf(tree.state,tri,depth);return;}
 const ts=splitPaintTriangle(tri,tree.children.length-1,tree.side);for(let i=0;i<ts.length;i++)visitPaint(tree.children[i],ts[i],leaf,depth+1);
}
