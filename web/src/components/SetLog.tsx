import {useDevice} from "../hooks/useDevice";
import {TrainingTools} from "./TrainingTools";
import { useEffect, useRef, useState } from "react";
import type { WorkoutLogResponse, PlanExerciseResponse } from "../api/client";

interface Props {
  date:string;
  open: boolean;
  exercise: PlanExerciseResponse;
  rows: WorkoutLogResponse[];
  history: WorkoutLogResponse[];
  busy: boolean;
  previous?: {weight_kg:number; reps:number};
  undo:(id:string)=>void;
  save: (set:number, reps:number, weight:number) => void;
}

export function SetLog({date,exercise, rows, previous, save, open, undo, history, busy}: Props) {
  const [pounds,setPounds]=useState(false);
  const [approved,approve]=useDevice<{weight_kg:number;reps:number}|null>("target:"+date+exercise.id+exercise.exercise_id,null);
  const factor=pounds?2.20462262:1;
  const best = history.reduce<WorkoutLogResponse | undefined>((peak,row) =>
    !peak || row.weight_kg > peak.weight_kg || (row.weight_kg === peak.weight_kg && row.reps > peak.reps) ? row : peak, undefined);
  const lastDate = history[history.length-1]?.date;
  const [extra,setExtra] = useState(0);
  const count = Math.max(exercise.sets + extra, ...rows.map(row => row.set_no));
  const next = Array.from({length:count}, (_,idx) => idx+1).find(n => !rows.some(row => row.set_no === n));
  const inputs = useRef<HTMLDetailsElement>(null);
  const submitted = useRef<number>();
  useEffect(() => {
    if (busy || !submitted.current || !rows.some(row => row.set_no === submitted.current)) return;
    submitted.current = undefined;
    if (next && open) {
      const field = inputs.current?.querySelector<HTMLInputElement>(`[data-set="${next}"] input`);
      field?.focus({preventScroll:true});
      field?.closest("form")?.scrollIntoView?.({block:"center"});
    }
  },[rows,next,open,busy]);
  return <details ref={inputs} open={open} className="mt-2 rounded-2xl bg-canvas px-3">
    <summary className="min-h-11 cursor-pointer py-3 font-bold">Track individual sets · {rows.length} saved</summary>
    {open && <>
      <TrainingTools date={date} exercise={exercise} history={history} done={rows.some(r=>r.set_no===exercise.sets)}
        pounds={pounds} toggle={()=>{
          inputs.current?.querySelectorAll<HTMLInputElement>('input[name="kg"]').forEach(el=>{
            el.value=String(Math.round(Number(el.value)*(pounds?1/2.20462262:2.20462262)*100)/100);
          });
          setPounds(!pounds);
        }} accept={(kg,reps)=>{
          approve({weight_kg:kg,reps});
          inputs.current?.querySelectorAll<HTMLFormElement>("form:not([data-state=saved])").forEach(form=>{
            form.querySelector<HTMLInputElement>('input[name="kg"]')!.value=String(Math.round(kg*factor*100)/100);
            form.querySelector<HTMLInputElement>('input[name="reps"]')!.value=String(reps);
          });
        }}/>
      {best && Math.max(...rows.map(r=>r.weight_kg))>best.weight_kg &&
        <p className="record" role="status">New 90-day best · {Math.max(...rows.map(r=>r.weight_kg))} kg</p>}
      <p className="personal-best">Best in prior 90 days <b>{best ? best.weight_kg+" kg × "+best.reps : "No history"}</b></p>
      <div className="set-head" aria-hidden="true"><span>Set</span><span>Prev</span><span>{pounds?"Lb":"Kg"}</span><span>Reps</span></div>
    </>}
    {!open && previous && <p className="pb-2 text-sm">Last logged {previous.weight_kg} kg × {previous.reps}</p>}
    {Array.from({length:count}, (_,idx) => {
      const n = idx + 1;
      const row = rows.find(r => r.set_no === n);
      const prior = history.find(r => r.date === lastDate && r.set_no === n);
      const baseline = approved ?? prior ?? (open ? history[history.length-1] : previous);
      return <form key={n} id={"set-"+exercise.id+"-"+n} data-set={n} data-state={row ? "saved" : next===n ? "active" : "waiting"} className="mb-3 grid grid-cols-[24px_1fr_1fr_auto] items-end gap-1"
        onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          submitted.current = n;
          save(n, Number(data.get("reps")), Math.round(Number(data.get("kg"))/factor*100)/100);
        }}>
        <span className="py-3 font-bold">{n}</span>
        {open && <span className="prior"><span className="sr-only">Previous set </span>{prior ? Math.round(prior.weight_kg*factor*10)/10+"×"+prior.reps : "—"}</span>}
        <label className="text-xs font-bold">{pounds?"lb":"kg"}<span className="sr-only"> for {exercise.name} set {n}</span><input className="field min-w-0" name="kg" type="number" required step="0.01" min="0" max={Math.floor(1000*factor)} defaultValue={Math.round((row?.weight_kg ?? baseline?.weight_kg ?? 0)*factor*100)/100}/></label>
        <label className="text-xs font-bold">Reps<span className="sr-only"> for {exercise.name} set {n}</span><input className="field min-w-0" name="reps" type="number" required min="1" max="200" defaultValue={row?.reps ?? baseline?.reps ?? exercise.rep_min}/></label>
        <button type="submit" disabled={!row && n !== next} className="min-h-12 rounded-xl bg-violet px-2 text-sm font-bold text-white disabled:bg-ink/60" aria-label={`${row ? "Update" : "Save"} set ${n} of ${exercise.name}`}>{open ? row ? "✓" : "○" : row ? "Update" : "Save"}</button>
        {n === next && <div className="set-taps">
          {[-2.5,2.5].map(increment => <button type="button" key={increment} onClick={event => {
            const field = event.currentTarget.form?.elements.namedItem("kg");
            if (field instanceof HTMLInputElement) {
              field.value = String(Math.min(Math.floor(1000*factor), Math.max(0, Math.round((Number(field.value)+increment*(pounds?2:1))*100)/100)));
              field.animate?.([{transform:"scale(.95)"},{transform:"scale(1)"}],{duration:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 140});
            }
          }}>{increment > 0 ? "+" : "−"}{pounds?"5 lb":"2.5 kg"}</button>)}
        </div>}
        {row && n===Math.max(...rows.map(r => r.set_no)) && <button className="undo-set" type="button" onClick={() => undo(row.id)}>Undo set {n}</button>}
      </form>;
    })}
    {count < 20 && <button className="min-h-11 font-bold" onClick={() => setExtra(count - exercise.sets + 1)}>+ Add set</button>}
    {count > exercise.sets && !rows.some(row => row.set_no === count) && <button className="min-h-11 px-3" onClick={() => setExtra(count - exercise.sets - 1)}>Remove extra</button>}
    {open && next === exercise.sets && <button type="submit" className="next-move" form={"set-"+exercise.id+"-"+next}>Complete exercise →</button>}
  </details>;
}
