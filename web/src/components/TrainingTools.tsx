import {useState,useEffect} from "react";
import {useQuery} from "@tanstack/react-query";
import {useAuth} from "../lib/authContext";
import {useDevice} from "../hooks/useDevice";
import type {PlanExerciseResponse,WorkoutLogResponse} from "../api/client";

function plates(load:number,bar:number){
  if(load<bar)return "Below bar weight";
  let rest=(load-bar)/2;
  const stack:string[]=[];
  for(const plate of [25,20,15,10,5,2.5,1.25]){
    const count=Math.floor(rest/plate);
    if(count) stack.push(count+" × "+plate);
    rest-=plate*count;
  }
  return (stack.join(" + ")||"Bare bar")+(rest?" · "+rest.toFixed(2)+" kg unmatched per side":"");
}
function Wake(){
  const [enabled,set]=useState(false);
  const [error,fail]=useState(false);
  useEffect(()=>{
    if(!enabled)return;
    let lock:WakeLockSentinel|undefined;
    let closed=false;
    const acquire=async()=>{
      if(document.hidden)return;
      try{
        const next=await navigator.wakeLock.request("screen");
        if(closed)void next.release();else lock=next;
      }catch{fail(true);set(false);}
    };
    void acquire();
    document.addEventListener("visibilitychange",acquire);
    return ()=>{closed=true;document.removeEventListener("visibilitychange",acquire);void lock?.release();};
  },[enabled]);
  return navigator.wakeLock?<button type="button" aria-pressed={enabled} onClick={()=>{fail(false);set(!enabled);}}>{error?"Wake lock unavailable":enabled?"Allow screen sleep":"Keep screen awake"}</button>:null;
}

type Props={exercise:PlanExerciseResponse;date:string;history:WorkoutLogResponse[];done:boolean;
  accept:(kg:number,reps:number)=>void; pounds:boolean;toggle:()=>void};
export function TrainingTools({exercise:x,date,history,done,accept,pounds,toggle}:Props){
  const {api,user}=useAuth();
  const last=history[history.length-1];
  const key="effort:"+x.exercise_id+":";
  const [prior]=useDevice(key+last?.date,"steady");
  const [feedback,setFeedback]=useDevice(key+date,"");
  const [notes,setNotes]=useDevice("notes:"+x.exercise_id,"");
  const [metrics,setMetrics]=useDevice("metrics:"+x.id+date,{rpe:"",rir:"",warm:[] as string[]});
  const [kg,setKg]=useState(20);
  const [bar,setBar]=useState(20);
  const [reps,setReps]=useState(5);
  const [choice,choose]=useState("");
  const target=useQuery({queryKey:["suggest",user?.id,x.id,date,prior],enabled:!!last && !done,
    queryFn:()=>api.suggest(x.id,date,prior),retry:false});
  return <div className="kit training-tools">
    {last && !done && <div>
      <p>Last session · {last.weight_kg} kg × {last.reps}</p>
      {target.isError?<button onClick={()=>void target.refetch()}>Retry suggestion</button>:target.data && <>
        <strong>Target · {target.data.kg} kg × {target.data.reps}</strong>
        <p>{target.data.reason}</p>
        <button type="button" onClick={()=>{accept(target.data!.kg,target.data!.reps);choose("Target applied");}}>Accept target</button>
        <button type="button" onClick={()=>{accept(last.weight_kg,last.reps);choose("Previous set applied");}}>Keep {last.weight_kg} kg</button>
        <p role="status">{choice}</p>
      </>}
    </div>}
    {done && <label>How did it feel?<select value={feedback} onChange={e=>setFeedback(e.target.value)}>
      <option value="">Skip</option><option value="easy">Easy</option><option value="steady">Steady</option><option value="hard">Hard</option>
    </select></label>}
    <details><summary>Tools · {pounds?"lb":"kg"} · notes & effort</summary>
      <p>Notes, warm-ups and effort stay on this device.</p>
      <button type="button" onClick={toggle}>Use {pounds?"kg":"lb"} for sets</button><Wake/>
      <label>Notes<input maxLength={600} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
      {(["rpe","rir"] as const).map(k=><label key={k}>{k==="rpe"?"Effort (RPE 1–10)":"Reps in reserve"}<select value={metrics[k]} onChange={e=>setMetrics({...metrics,[k]:e.target.value})}>
        <option value="">Skip</option>{Array.from({length:k==="rpe"?10:11},(_,i)=>i+(k==="rpe"?1:0)).map(n=><option key={n}>{n}</option>)}</select></label>)}
      <label>Total kg<input type="number" min="0" value={kg} onChange={e=>setKg(Number(e.target.value))}/></label>
      <label>Bar kg<input type="number" min="0" value={bar} onChange={e=>setBar(Number(e.target.value))}/></label>
      <p>Plates per side · {plates(kg,bar)}</p>
      <label>Warm-up reps<input type="number" min="1" value={reps} onChange={e=>setReps(Number(e.target.value))}/></label>
      <button type="button" disabled={kg<0 || reps<1 || !Number.isInteger(reps)} onClick={()=>setMetrics({...metrics,warm:[...metrics.warm,kg+" kg × "+reps]})}>Add warm-up</button>
      {metrics.warm.map((w,i)=><button type="button" key={i} onClick={()=>setMetrics({...metrics,warm:metrics.warm.filter((_,j)=>j!==i)})}>{w} · Remove</button>)}
    </details>
  </div>;
}
