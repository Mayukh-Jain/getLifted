import type {LiftedApiClient,MealSlot} from "../api/client";

type Row=Record<string,unknown>;
type FileData=Record<string,Row[]>;
const validDate=(x:unknown)=>typeof x==="string" && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().startsWith(x);
const count=(x:unknown)=>Number.isInteger(x)&&Number(x)>0;
function items(value:unknown){
  const raw:unknown=typeof value==="string"?JSON.parse(value):value;
  if(!Array.isArray(raw)||!raw.length||raw.length>100)throw Error("Invalid meal items.");
  return raw.map((x:unknown)=>{
    if (!x || typeof x !== "object" || !("servings" in x) || !Number.isFinite(x.servings)
        || Number(x.servings) <= 0 || Number(x.servings) > 20) throw Error("Invalid serving.");
    const servings = Number(x.servings);
    if ("food_id" in x && typeof x.food_id === "string") return {food_id: x.food_id, servings};
    const e = "estimate" in x ? x.estimate : null;
    if (!e || typeof e !== "object" || !("name" in e) || typeof e.name !== "string"
        || !("serving" in e) || typeof e.serving !== "string"
        || !("kcal" in e) || typeof e.kcal !== "number"
        || !("protein_g" in e) || typeof e.protein_g !== "number"
        || !("carbs_g" in e) || typeof e.carbs_g !== "number"
        || !("fat_g" in e) || typeof e.fat_g !== "number") throw Error("Invalid food estimate.");
    return {estimate: {name:e.name, serving:e.serving, kcal:e.kcal, protein_g:e.protein_g,
      carbs_g:e.carbs_g, fat_g:e.fat_g}, servings};
  });
}
const mealKey=(x:Row)=>JSON.stringify([x.date,x.slot,x.description,items(x.items)]);
const setKey=(x:Row)=>[x.date,x.plan_exercise_id,x.set_no].join(":");
export function importPreview(input:unknown,existing:FileData,api:LiftedApiClient){
  if(!input||typeof input!=="object")throw Error("Choose a getLifted export.");
  const file=input as FileData;
  const tasks:Array<()=>Promise<unknown>>=[];
  let skipped=0;
  const dates=new Set(existing.weights?.map(x=>x.date));
  const sets=new Set(existing.workout_logs?.map(setKey));
  const meals=new Set(existing.meal_logs?.map(mealKey));
  const allowed=new Set(existing.plan_exercises?.map(x=>x.id));
  for(const key of ["weights","workout_logs","meal_logs"]){
    const rows=file[key];
    if(!Array.isArray(rows))throw Error("Expected a getLifted export.");
    for(const x of rows){
      if(!validDate(x.date))throw Error("Invalid record date.");
      const date=String(x.date);
      if(key==="weights"){
        if(dates.has(date)){skipped++;continue;}
        const weight_kg=Number(x.weight_kg);
        if(!Number.isFinite(weight_kg)||weight_kg<=0)throw Error("Invalid weight.");
        dates.add(date);
        tasks.push(()=>api.addWeight({date,weight_kg}));
      }else if(key==="workout_logs"){
        if(!allowed.has(x.plan_exercise_id)||sets.has(setKey(x))){skipped++;continue;}
        if(!count(x.set_no)||!count(x.reps)||!Number.isFinite(Number(x.weight_kg)))throw Error("Invalid set.");
        sets.add(setKey(x));
        tasks.push(()=>api.logWorkout({date,set_no:Number(x.set_no),weight_kg:Number(x.weight_kg),
          reps:Number(x.reps),plan_exercise_id:String(x.plan_exercise_id)}));
      }else{
        if(meals.has(mealKey(x))){skipped++;continue;}
        if(!["breakfast","lunch","dinner","snack"].includes(String(x.slot)))throw Error("Invalid meal slot.");
        meals.add(mealKey(x));
        tasks.push(()=>api.createMeal({date,slot:x.slot as MealSlot,items:items(x.items),description:String(x.description??""),confirmed:true}));
      }
    }
  }
  return {tasks,skipped};
}
