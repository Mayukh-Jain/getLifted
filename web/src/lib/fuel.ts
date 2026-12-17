import type {FoodAlternativeResponse as Food,MealLogResponse,TargetsResponse} from "../api/client";
import verified from "./fdc.json";

export type Filters={exclude:string;pantry:string;budget:boolean};
export type Portion={food_id:string;servings:number};
const macros=["kcal","protein_g","carbs_g","fat_g"] as const;
const source:Record<string,number[]>=verified;
export const tokens=(text:string)=>text.toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
export function matchesFood(f:Food,diet:string,filters:Filters){
  const name=f.name.toLowerCase().split(" (fdc")[0]!;
  const aliases=[
    name,
    /peanut/.test(name)?"peanuts nut nuts groundnut groundnuts":"",
    /egg/.test(name)?"eggs":"",
    /soy/.test(name)?"soyabean soybeans soybean soya":"",
    /yogurt/.test(name)?"dairy curd lactose dahi yoghurt":"",
    /lentils|gram|peas|beans|peanut/.test(name)?"legumes pulses dal dhal":"",
  ].join(" ");
  const pantry=tokens(filters.pantry);
  return f.serving==="100 g" && macros.every((k,i)=>source[f.name]?.[i]===f[k]) &&
    (diet==="any"||f.diet_tags.includes("veg")||diet==="egg" && f.diet_tags.includes("egg")) &&
    !tokens(filters.exclude).some(s=>aliases.includes(s)) && (!pantry.length||pantry.some(s=>aliases.includes(s))) &&
    (!filters.budget||/rice|lentils|mung|peas|millet|kidney|egg/.test(name));
}
export function rankFuel(foods:Food[],meals:MealLogResponse[],targets:TargetsResponse){
  const left=macros.map(k=>Math.max(0,targets[k]-meals.reduce((a,m)=>a+m[k],0)));
  const eaten=new Set(meals.flatMap(m=>m.items.map(x=>x.food_id)));
  const options:{portions:Portion[];score:number}[]=[];
  for(const [i,a] of foods.entries())for(const b of [null,...foods.slice(i+1)]){
    for(const n of [.5,1,1.5,2]){
      const kcal=n*a.kcal+(b?.kcal??0);
      if(kcal>left[0]!)continue;
      const score=macros.reduce((sum,k,j)=>sum+Math.abs((a[k]*n+(b?.[k]??0))-left[j]!)/Math.max(1,targets[k]),0)
        + (eaten.has(a.food_id)||b&&eaten.has(b.food_id)?0.3:0);
      options.push({score,portions:[{food_id:a.food_id,servings:n},...(b?[{food_id:b.food_id,servings:1}]:[])]});
    }
  }
  const unique=new Map<string,Portion[]>();
  for(const row of options.sort((a,b)=>a.score-b.score)){
    const key=row.portions.map(x=>x.food_id).join();
    if(!unique.has(key))unique.set(key,row.portions);
  }
  return [...unique.values()];
}
