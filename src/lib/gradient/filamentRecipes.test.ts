import {describe,it,expect} from "vitest";
import {filamentRecipes} from "./filamentRecipes";
const f=[{id:"red",color:"#ff0000"},{id:"blue",color:"#0000ff"}];
const s=[{position:0,filamentId:"red"},{position:1,filamentId:"blue"}];
describe("physical filament and virtual gradient steps",()=>{
 it("creates 30 virtual recipes from only two physical filaments",()=>{
  const r=filamentRecipes(f,s,30);
  expect(r).toHaveLength(30);expect(r[0].weights).toEqual({red:1});expect(r.at(-1)?.weights).toEqual({blue:1});
  for(const x of r){expect(Object.keys(x.weights).every(k=>["red","blue"].includes(k))).toBe(true);expect(Object.values(x.weights).reduce((a,b)=>a+b,0)).toBeCloseTo(1);}
  expect(r.find(x=>x.position===0.5)?.weights).toEqual({red:0.5,blue:0.5});
 });
 it("allows same 2 spools with 2, 8, 16 or 30 steps",()=>{for(const n of [2,8,16,30])expect(filamentRecipes(f,s,n)).toHaveLength(n);});
 it("supports 30 physical spools and preserves each explicit anchor",()=>{
  const ff=Array.from({length:30},(_,i)=>({id:"f"+i,color:"#"+i.toString(16).padStart(6,"0")}));
  const ss=ff.map((x,i)=>({position:i/29,filamentId:x.id}));
  expect(filamentRecipes(ff,ss,30).map(x=>x.weights)).toEqual(ff.map(x=>({[x.id]:1})));
 });
 it("keeps unselected physical spools independent from step count",()=>{
  const ff=[...f,...Array.from({length:28},(_,i)=>({id:"extra"+i,color:"#ffffff"}))];
  expect(filamentRecipes(ff,s,2)).toHaveLength(2);
 });
 it("preserves a third explicit filament anchor and local mixtures",()=>{
  const ff=[...f,{id:"green",color:"#00ff00"}];const ss=[s[0],{position:0.3,filamentId:"green"},s[1]];
  const r=filamentRecipes(ff,ss,12);expect(r.find(x=>x.position===0.3)?.weights).toEqual({green:1});
  for(const x of r)expect(Object.keys(x.weights).length).toBeLessThanOrEqual(2);
 });
 it("rejects missing spool, duplicate ids, too many spools and insufficient steps",()=>{
  expect(()=>filamentRecipes(f,[s[0],{position:1,filamentId:"missing"}],8)).toThrow();
  expect(()=>filamentRecipes([f[0],f[0]],s,8)).toThrow();
  expect(()=>filamentRecipes(Array.from({length:31},(_,i)=>({id:"f"+i,color:"#ffffff"})),s,8)).toThrow();
  expect(()=>filamentRecipes(f,s,1)).toThrow();
 });
});
