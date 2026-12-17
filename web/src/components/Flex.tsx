import {useState} from "react";
import {Link} from "react-router-dom";
import {useMutation,useQueryClient} from "@tanstack/react-query";
import type {Adjustment,PlanDayResponse} from "../api/client";
import {useAuth} from "../lib/authContext";
import {useDevice} from "../hooks/useDevice";
import {todayIso} from "../lib/calendar";

export type Template={name:string;ids:string[];mode:string};
const options = {short:"20 minutes", home:"At home · bodyweight", occupied:"Equipment occupied",move:"Exchange with tomorrow",recover:"Recovery day",template:"Use template"};
const questions=["Sleep quality","Energy","Soreness","Stress","Motivation"];
export function Flex({day}:{day:PlanDayResponse}){
  const {api,user}=useAuth();
  const cache=useQueryClient();
  const [choices,setChoices]=useDevice<number[]>("check:"+todayIso(),[]);
  const [templates]=useDevice<Template[]>("templates",[]);
  const [,setMode]=useDevice("mode:"+day.id,"Straight sets");
  const [action,setAction]=useState<Adjustment["action"]>("short");
  const [outbox]=useDevice<unknown[]>("outbox",[]);
  const [index,setIndex]=useState(0);
  const [equipment,setGear]=useState(day.exercises[0]?.equipment ?? "");
  const change=useMutation({mutationFn:({apply,choice}:{apply:boolean;choice:Adjustment["action"]})=>api.flex({day_id:day.id,action:choice,equipment,apply,template:templates[index]?.ids}),
    onSuccess:data=>{
      if(data.plan){
        setMode(action==="template"? templates[index]?.mode ?? "Straight sets":"Straight sets");
        cache.setQueryData(["plan",user?.id],data.plan);
        void cache.invalidateQueries({queryKey:["progress",user?.id]});
      }
    }});
  const low=questions.filter((_,i)=>choices[i] && ([2,3].includes(i)?choices[i]!>=4:choices[i]!<=2)).length;
  return <section className="kit">
    <Link to="/exercises">Browse exercise library ↗</Link>
    <details><summary>Daily check-in · optional</summary>
      <p>1 is low, 5 is high. Saved on this device for today.</p>
      {questions.map((q,i)=><label key={q}>{q}<select value={choices[i]??0} onChange={e=>{
        const next=choices.slice();next[i]=Number(e.target.value);setChoices(next);
      }}><option value={0}>Skip</option>{[1,2,3,4,5].map(x=><option key={x}>{x}</option>)}</select></label>)}
      <p>Two low ratings for sleep, energy or motivation, or high ratings for soreness or stress, suggest a lighter session. This is a planning aid.</p>
      {day.exercises.length>0 && low>=2 && <button onClick={()=>{setAction("short");change.mutate({apply:false,choice:"short"});}}>Preview a shorter workout</button>}
    </details>
    {day.exercises.length>0 && <details open={!!change.data || change.isError || undefined}><summary>Lifted Flex · Adjust workout</summary>
      <select disabled={change.isPending} aria-label="Adjustment" value={action} onChange={e=>{setAction(e.target.value as Adjustment["action"]);change.reset();}}>
        {Object.entries(options).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      {action==="occupied" && <select disabled={change.isPending} aria-label="Occupied equipment" value={equipment} onChange={e=>{setGear(e.target.value);change.reset();}}>
        {[...new Set(day.exercises.map(x=>x.equipment))].map(x=><option key={x}>{x}</option>)}</select>}
      {action==="template" && (templates.length?<select disabled={change.isPending} aria-label="Template" value={index} onChange={e=>{setIndex(Number(e.target.value));change.reset();}}>
        {templates.map((t,i)=><option key={i} value={i}>{t.name}</option>)}</select>:<Link to="/exercises">Build a template</Link>)}
      {change.data?.plan?<p role="status">Workout updated.</p>:<>
        <p>Review the full replacement. Moves without a suitable substitute may be omitted. Started workouts are locked.</p>
        {change.data?.moves.map((x,i)=><p key={i}>{x}</p>)}
        {change.isError && <p role="alert">{change.error.message}</p>}
        {!!outbox.length && <p>Sync saved sets before changing this workout.</p>}
        <button disabled={!!outbox.length || change.isPending || (action==="template" && !templates.length)} onClick={()=>change.mutate({apply:!!change.data,choice:action})}>{change.data?"Apply changes":"Preview adjustment"}</button>
      </>}
    </details>}
  </section>;
}
