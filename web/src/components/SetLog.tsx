import { useState } from "react";
import type { WorkoutLogResponse, PlanExerciseResponse } from "../api/client";

interface Props {
  open: boolean;
  exercise: PlanExerciseResponse;
  rows: WorkoutLogResponse[];
  previous?: {weight_kg:number; reps:number};
  save: (set:number, reps:number, weight:number) => void;
}

export function SetLog({exercise, rows, previous, save, open}: Props) {
  const [extra,setExtra] = useState(0);
  const count = Math.max(exercise.sets + extra, ...rows.map(row => row.set_no));
  const next = Array.from({length:count}, (_,idx) => idx+1).find(n => !rows.some(row => row.set_no === n));
  return <details open={open} className="mt-2 rounded-2xl bg-canvas px-3">
    <summary className="min-h-11 cursor-pointer py-3 font-bold">Track individual sets · {rows.length} saved</summary>
    {previous && <p className="pb-2 text-sm">Last logged {previous.weight_kg} kg × {previous.reps}</p>}
    {Array.from({length:count}, (_,idx) => {
      const n = idx + 1;
      const row = rows.find(r => r.set_no === n);
      return <form key={n} className="mb-3 grid grid-cols-[24px_1fr_1fr_auto] items-end gap-1"
        onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          save(n, Number(data.get("reps")), Number(data.get("kg")));
        }}>
        <span className="py-3 font-bold">{n}</span>
        <label className="text-xs font-bold">kg<span className="sr-only"> for {exercise.name} set {n}</span><input className="field min-w-0" name="kg" type="number" required step="0.01" min="0" max="1000" defaultValue={row?.weight_kg ?? previous?.weight_kg ?? 0}/></label>
        <label className="text-xs font-bold">Reps<span className="sr-only"> for {exercise.name} set {n}</span><input className="field min-w-0" name="reps" type="number" required min="1" max="200" defaultValue={row?.reps ?? previous?.reps ?? exercise.rep_min}/></label>
        <button disabled={!row && n !== next} className="min-h-12 rounded-xl bg-violet px-2 text-sm font-bold text-white disabled:bg-ink/60" aria-label={`${row ? "Update" : "Save"} set ${n} of ${exercise.name}`}>{row ? "Update" : "Save"}</button>
      </form>;
    })}
    {count < 20 && <button className="min-h-11 font-bold" onClick={() => setExtra(count - exercise.sets + 1)}>+ Add set</button>}
    {count > exercise.sets && !rows.some(row => row.set_no === count) && <button className="min-h-11 px-3" onClick={() => setExtra(count - exercise.sets - 1)}>Remove extra</button>}
  </details>;
}
