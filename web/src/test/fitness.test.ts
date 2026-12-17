import {expect,it} from "vitest";
import {matchesFood,rankFuel} from "../lib/fuel";
import {summarize} from "../lib/records";

const yogurt={food_id:"1",name:"Dahi · plain whole milk yogurt (FDC 171284)",kcal:61,
  protein_g:3.47,carbs_g:4.66,fat_g:3.25,serving:"100 g",diet_tags:["veg","any"]};
const filters={exclude:"",pantry:"",budget:false};
it("checks source values and exclusions before selecting food",()=>{
  expect(matchesFood(yogurt,"veg",filters)).toBe(true);
  expect(matchesFood({...yogurt,kcal:62},"veg",filters)).toBe(false);
  expect(matchesFood(yogurt,"veg",{...filters,exclude:"soy,dairy"})).toBe(false);
  expect(matchesFood(yogurt,"veg",{...filters,pantry:"rice"})).toBe(false);
  expect(matchesFood(yogurt,"any",{...filters,budget:true})).toBe(false);
  expect(rankFuel([yogurt],[],{...yogurt,user_id:"u",kcal:25,updated_at:"2026-12-17"})).toHaveLength(0);
});
it("counts full days, daily records and volume without counting incomplete sessions",()=>{
  const stats=summarize({plans:[{id:"p",week_start:"2026-12-14",status:"active"}],
    plan_days:[{id:"d",plan_id:"p",weekday:0,kind:"upper"},{id:"next",plan_id:"p",weekday:1,kind:"upper"}],
    plan_exercises:[{id:"x",exercise_id:"e",plan_day_id:"d",sets:2},{id:"y",exercise_id:"e",plan_day_id:"next",sets:2}],
    workout_logs:[{date:"2026-12-14",plan_exercise_id:"x",weight_kg:50,reps:8,set_no:2},
      {date:"2026-12-15",plan_exercise_id:"y",weight_kg:55,reps:6,set_no:1}],
    targets:[{protein_g:120}],meal_logs:[{date:"2026-12-14",protein_g:100}],
    weekly_reports:[{week_start:"2026-12-14",protein_goal:100}]}, "2026-12-17");
  expect(stats.week("2026-12-14")).toMatchObject({trained:1,planned:2,volume:730,hit:100,logged:1});
  expect(stats.records[0]?.gain).toBe(5);
  expect(stats.longest).toBe(1);
});
