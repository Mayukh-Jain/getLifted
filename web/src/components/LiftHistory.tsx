import { useState } from "react";
import { useWorkoutLogs } from "../hooks/usePlan";
import { addDaysIso, todayIso } from "../lib/calendar";
import { WeightLineChart } from "./WeightLineChart";

export function LiftHistory({id, name}: {id:string; name:string}) {
  const [range,setRange] = useState(90);
  const today = todayIso();
  const history = useWorkoutLogs(range ? addDaysIso(today,1-range) : undefined,today);
  const rows = history.data?.filter(row => row.exercise_id === id) ?? [];
  const best = new Map<string, number>();
  for (const row of rows) best.set(row.date, Math.max(best.get(row.date) ?? 0,row.weight_kg));
  const entries = Array.from(best, ([date,weight_kg]) => ({date,weight_kg}));
  return <div className="mt-2">
    <label className="font-bold">Training history
      <select className="field" value={range} onChange={e => setRange(Number(e.target.value))}>
        <option value="30">30 days</option><option value="90">90 days</option>
        <option value="180">180 days</option><option value="0">All time</option>
      </select>
    </label>
    {history.isPending ? <p role="status">Loading history…</p> : history.isError ?
      <button className="min-h-11" onClick={() => void history.refetch()}>Retry history</button> :
      !entries.length ? <p>No recorded sets in this period.</p> : <>
        <p className="my-3 font-bold">Best recorded weight · {Math.max(...best.values())} kg</p>
        <WeightLineChart label={name + " daily maximum"} entries={entries}/>
        <ul>{rows.slice().reverse().map(row => <li key={row.id} className="py-1 text-sm">{row.date} · Set {row.set_no} · {row.weight_kg} kg × {row.reps}</li>)}</ul>
      </>}
  </div>;
}
