import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {summarize} from "../lib/records";
import {useAuth} from "../lib/authContext";
import {todayIso,todayWeekdayIndex,addDaysIso} from "../lib/calendar";
import {SportArt} from "./SportArt";

function Share({text}:{text:string}){
  const [msg,set]=useState("");
  return <><button onClick={async()=>{
    try{if(navigator.share)await navigator.share({text});else {await navigator.clipboard.writeText(text);set("Copied");}}
    catch{set("Sharing cancelled or unavailable.");}
  }}>Share</button><span role="status">{msg}</span></>;
}
export function Weekly(){
  const {api,user}=useAuth();
  const [offset,set]=useState(0);
  const [selected,select]=useState("");
  const [month,change]=useState(todayIso().slice(0,7));
  const source=useQuery({queryKey:["weekly",user?.id,todayIso()],queryFn:api.exportRecords,retry:false});
  const catalog=useQuery({queryKey:["library",user?.id],queryFn:api.exercises,retry:false});
  const name=(id:string)=>catalog.data?.find(x=>x.id===id)?.name??"Previous exercise";
  if(source.isPending)return <p>Building your report…</p>;
  if(source.isError)return <button onClick={()=>void source.refetch()}>Retry weekly report</button>;
  const stats=summarize(source.data,todayIso());
  const start=addDaysIso(todayIso(),offset*7-todayWeekdayIndex());
  const current=stats.week(start),prev=stats.week(addDaysIso(start,-7));
  const trend=[-3,-2,-1,0].map(i=>stats.week(addDaysIso(start,i*7)).trained);
  const gain=[...current.wins].sort((a,b)=>b.gain-a.gain)[0];
  const goal=!current.planned?"Schedule your first training day.":current.trained<current.planned?"Complete one more planned workout.":"Match this week’s consistency.";
  const summary=current.trained+" of "+current.planned+" workouts · "+current.volume+" kg lifted · "+current.wins.length+" weight records";
  const ids=[...new Set(stats.rows.map(r=>r.exercise))];
  const rows=stats.rows.filter(r=>r.exercise===(selected||ids[0]));
  const top=Math.max(0,...rows.map(r=>r.kg));
  const maxes=[...new Set(rows.map(r=>r.kg))].sort((a,b)=>b-a);
  const pr=stats.records[stats.records.length-1];
  const daysInMonth=new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();
  const frequency=new Map<string,Set<string>>();
  for(const row of stats.rows.filter(r=>r.day.startsWith(month))){
    const muscle=catalog.data?.find(x=>x.id===row.exercise)?.muscle_group??"Unclassified";
    if(!frequency.has(muscle))frequency.set(muscle,new Set());
    frequency.get(muscle)?.add(row.day);
  }
  return <section className="kit weekly">
    <SportArt kind="won" className="float-right"/>
    <h2>Lifted Weekly</h2>
    <p>{start} – {current.dates[6]}{offset===0 && todayWeekdayIndex()!==6?" · In progress":""}</p>
    <strong className="big-number">{current.trained} / {current.planned}</strong> workouts
    <p>{current.volume.toLocaleString()} kg lifted · {current.wins.length} new weight records</p>
    <div className="week-strip">{current.dates.map((date,i)=><span key={date} title={date}>{"MTWTFSS"[i]}<br/>{stats.completed.has(date)?"●":stats.planned.has(date)?"○":"–"}</span>)}</div>
    <p>{current.hit===null?"No protein comparison":current.hit+"% reached "+current.goal+" g protein"} · {current.logged} days logged</p>
    <button aria-label="Previous report" onClick={()=>set(offset-1)}>‹</button>
    <button aria-label="Next report" disabled={!offset} onClick={()=>set(offset+1)}>›</button>
    <Share text={"getLifted · "+start+" · "+summary+(current.hit===null?"":" · "+current.hit+"% protein adherence on logged days")+" · "+goal}/>
    <details><summary>Full report</summary>
      {current.snapshot && <p>Sunday snapshot · {String(current.snapshot.sessions)} / {String(current.snapshot.planned)} workouts · {String(current.snapshot.volume)} kg · protein goal met on {String(current.snapshot.days_hit)} days</p>}
      <p>Prior week · {prev.trained} workouts · {prev.volume} kg</p>
      <p>Completed over four weeks · {trend.join(" → ")}</p>
      {gain && <p>Largest gain · {name(gain.lift)} +{gain.gain} kg</p>}
      <p>Next week · {goal}</p>
    </details>
    <details><summary>Personal records & strength</summary>
      {pr && <div className="record"><SportArt kind="won"/><h3>{name(pr.lift)} · {pr.kg} kg</h3>
        <p>+{pr.gain} kg · {pr.date}</p><Share text={"getLifted · "+name(pr.lift)+" · "+pr.kg+" kg (+"+pr.gain+" kg)"}/></div>}
      <p>Longest streak · {stats.longest} planned days</p>
      <p>Most completed days · {stats.bestMonth?.join(" · ")??"No completed workouts"}</p>
      <p>Highest daily volume · {Math.round(Math.max(0,...stats.volumes.values()))} kg</p>
      {ids.length>0 && <>
        <select aria-label="Strength history" value={selected||ids[0]} onChange={e=>select(e.target.value)}>{ids.map(id=><option key={id} value={id}>{name(id)}</option>)}</select>
        <p>Heaviest · {top} kg · Estimated 1RM {Math.round(Math.max(0,...rows.filter(r=>r.reps<=10).map(r=>r.kg*(r.reps===1?1:1+r.reps/30))))||"—"} kg</p>
        <p>Best reps by weight</p>{maxes.map(w=><span key={w}>{w} kg × {Math.max(...rows.filter(r=>r.kg===w).map(r=>r.reps))} · </span>)}
        <h3>Peak load by session</h3>
        {[...new Set(rows.map(r=>r.day))].slice(-10).map(day=>{
          const kg=Math.max(...rows.filter(r=>r.day===day).map(r=>r.kg));
          return <p key={day}>{day} <meter min={0} max={top||1} value={kg}/> {kg} kg</p>;
        })}
      </>}
    </details>
    <details><summary>Monthly calendar & muscle frequency</summary>
      <input aria-label="Training month" type="month" value={month} onChange={e=>{if(e.target.value)change(e.target.value);}}/>
      <div className="week-strip">{Array.from("MTWTFSS",(s,i)=><b key={i}>{s}</b>)}
        {Array.from({length:daysInMonth},(_,i)=>{
          const date=month+"-"+String(i+1).padStart(2,"0");
          return <span key={date} style={{gridColumn:i?undefined:((new Date(date+"T12:00").getDay()+6)%7)+1}}>{i+1}{stats.completed.has(date)?"✓":stats.volumes.has(date)?"·":""}</span>;
        })}</div>
      {[...frequency].map(([muscle,days])=><p key={muscle}>{muscle} · {days.size} days</p>)}
    </details>
  </section>;
}
