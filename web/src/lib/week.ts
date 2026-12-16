import type { PlanResponse, WorkoutLogResponse } from "../api/client";
import { addDaysIso, todayIso, DAY_TITLES } from "./calendar";

export function weekSummary(plan:PlanResponse, logs: WorkoutLogResponse[]) {
  return plan.days.map(day => {
    const date = addDaysIso(plan.week_start,day.weekday);
    const records = logs.filter(row => row.date === date && day.exercises.some(ex => ex.id === row.plan_exercise_id));
    const complete = day.exercises.length > 0 && day.exercises.every(ex =>
      records.some(row => row.plan_exercise_id === ex.id && row.set_no === ex.sets));
    const state = day.kind === "rest" ? "Rest" : complete ? "Completed" : records.length ?
      "Partial" : date < todayIso() ? "Missed" : "Scheduled";
    const volume = records.reduce((total,row) => total + row.weight_kg * row.reps,0);
    return { date, title:DAY_TITLES[day.kind] ?? "Workout", state, volume };
  });
}
