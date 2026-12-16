import type { MealLogResponse, TargetsResponse } from "../api/client";

const nutrients = [
  ["kcal", "Calories", "kcal"], ["protein_g", "Protein", "g"],
  ["carbs_g", "Carbs", "g"], ["fat_g", "Fat", "g"],
] as const;

export function Nutrition({ meals, targets }: {meals: MealLogResponse[]; targets: TargetsResponse}) {
  return <div className="nutrients">{nutrients.map(([key, label, unit]) => {
    const eaten = Math.round(meals.reduce((sum, meal) => sum + meal[key], 0));
    const target = Math.round(targets[key]);
    return <div key={key} data-nutrient={key}>
      <div className="flex flex-wrap justify-between text-sm font-bold">
        <span>{label}</span><span>{eaten} / {target} {unit}</span>
      </div>
      {target > 0 && <progress aria-label={label} className="block mt-1 h-2 w-full accent-violet" value={eaten} max={target}/>}
      {eaten > target && <p className="text-sm">{eaten - target} {unit} above target</p>}
    </div>;
  })}</div>;
}
