import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { MealLogResponse, TargetsResponse } from "../api/client";
import { Metric } from "../ui/Metric";

const nutrients = [
  ["protein_g","Protein"], ["carbs_g","Carbs"], ["fat_g","Fat"],
] as const;

export function Nutrition({ meals, targets, expanded=false }: {expanded?:boolean; meals: MealLogResponse[]; targets: TargetsResponse}) {
  const reduced = useReducedMotion();
  const [consumed, setConsumed] = useState(false);
  const [active, setActive] = useState<typeof nutrients[number]>();
  const total = (key:typeof nutrients[number][0] | "kcal") =>
    Math.round(meals.reduce((sum,meal) => sum+meal[key],0));
  const eaten = total("kcal");
  const balance = Math.round(targets.kcal) - eaten;
  return <div className="nutrition-dial" data-expanded={expanded}>
    <button type="button" className="calorie-switch" onClick={() => setConsumed(v => !v)}
      aria-pressed={consumed} title="Switch between calories eaten and remaining">
      <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" strokeWidth="9">
        <circle cx="60" cy="60" r="54" stroke="#9278ff30"/>
        <motion.circle cx="60" cy="60" r="54" strokeLinecap={eaten ? "round" : "butt"} stroke={balance < 0 ? "#d95d39":"#7352ff"}
          initial={{pathLength:0}} animate={{pathLength:Math.min(1,eaten/Math.max(1,targets.kcal))}} transition={{duration:reduced ? 0 : .5}}/>
      </svg>
      <Metric value={consumed ? eaten : Math.abs(balance)}/>
      <span>kcal {consumed ? "eaten" : balance < 0 ? "over" : "left"}</span>
      <span className="sr-only"> Switch calorie view</span>
    </button>
    <div className="nutrients">{nutrients.map(pair => {
      const [key,label] = pair;
      const value = total(key);
      const target = Math.round(targets[key]);
      return <button type="button" key={key} data-nutrient={key} aria-expanded={active?.[0]===key}
        onClick={() => setActive(active?.[0]===key ? undefined : pair)}>
        {expanded ? <>
          <b>{label}</b>
          <strong>{value}<small>g</small></strong>
          <em>{target ? Math.round(100*value/target)+"%" : "—"}</em>
          <span className="sr-only">of {target} g</span>
        </> : <><span className="macro-line"><b>{label}</b><span>{value} / {target} g</span></span>
        <span className="macro-track"><motion.i initial={{scaleX:0}} animate={{scaleX:Math.min(1,value/Math.max(1,target))}} transition={{duration:reduced ? 0 : .45}}/></span></>}
      </button>;
    })}</div>
    <p className="dial-summary">{eaten} of {Math.round(targets.kcal)} kcal eaten</p>
    {active && <div className="macro-detail" role="region" aria-label={active[1]+" by meal"}>
      <h3>{active[1]} by meal · {total(active[0])} / {Math.round(targets[active[0]])} g</h3>
      {!meals.length && <p>No meals recorded.</p>}
      {meals.map(meal => <p key={meal.id}><span>{meal.slot} · {meal.description}</span><strong>{meal[active[0]]} g</strong></p>)}
    </div>}
  </div>;
}
