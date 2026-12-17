import metadata from "../lib/secondary.json";
import {useQuery} from "@tanstack/react-query";
import {useState} from "react";
import {Link} from "react-router-dom";
import {useDevice} from "../hooks/useDevice";
import {useWorkoutLogs} from "../hooks/usePlan";
import {useAuth} from "../lib/authContext";
import type {Template} from "../components/Flex";
import {ExerciseDemo} from "../components/ExerciseDemo";

const secondary:Record<string,string[]>=metadata;
const groups:Record<string,[string,number,number]>={
  abductors:["Glutes",38,94],adductors:["Glutes",55,99],neck:["Traps",60,26],
  middle_back:["Biceps, forearms",60,47],lower_back:["Glutes",60,71],traps:["Shoulders",52,31],
  forearms:["Biceps",31,71],chest:["Shoulders, triceps",60,40],back:["Biceps, forearms",61,48],lats:["Biceps",75,54],
  shoulders:["Triceps",38,35],biceps:["Forearms",31,55],triceps:["Shoulders",87,55],
  quadriceps:["Glutes, calves",45,109],hamstrings:["Glutes",77,109],glutes:["Hamstrings",72,87],
  calves:["Ankles",41,144],abdominals:["Obliques",60,70],core:["Obliques",60,70],
};
export function LibraryPage(){
  const {api,user}=useAuth();
  const catalog=useQuery({queryKey:["library",user?.id],queryFn:api.exercises});
  const logs=useWorkoutLogs();
  const [term,search]=useState("");
  const [id,pick]=useState("");
  const [selected,setSelected]=useState<string[]>([]);
  const [templates,save]=useDevice<Template[]>("templates",[]);
  const [name,title]=useState("");
  const [mode,change]=useState("Straight sets");
  const [show,toggle]=useState(false);
  const all=catalog.data??[];
  const matches=all.filter(x=>[x.name,x.equipment,x.muscle_group].join(" ").toLowerCase().includes(term.toLowerCase()));
  const x=matches.find(row=>row.id===id)??matches[0];
  const group=x && groups[x.muscle_group.toLowerCase()];
  const support=x && secondary[x.name];
  const history=logs.data?.filter(r=>r.exercise_id===x?.id).reverse()??[];
  return <div className="kit library">
    <Link to="/plan">← Workout</Link><h1>Exercise library</h1>
    <p>Filtered for your equipment and injury settings.</p>
    <input type="search" aria-label="Search exercises" placeholder="Search movement, muscle or gear" value={term} onChange={e=>search(e.target.value)}/>
    {catalog.isPending?<p>Loading exercises…</p>:catalog.isError?<button onClick={()=>void catalog.refetch()}>Retry library</button>:!x?<p>No matching exercises.</p>:<>
      <select aria-label="Exercise" value={x.id} onChange={e=>pick(e.target.value)}>
        {matches.map(m=><option value={m.id} key={m.id}>{m.name}</option>)}</select>
      <h2>{x.name}</h2><p>{x.equipment} · {x.movement_type}</p>
      <ExerciseDemo instructions={x.instructions} key={x.id} name={x.name} kind={x.equipment==="barbell"?"upper":"full"}/>
      <button className="anatomy" aria-expanded={show} onClick={()=>toggle(!show)}>
        <svg viewBox="0 0 120 170" width="90" aria-hidden="true">
          <circle cx="60" cy="14" r="12" fill="#685e80"/>
          <path d="M40 29H80L97 85H84L73 56L81 162H65L60 102L55 162H39L47 56L35 85H22Z" fill="#685e80"/>
          {show && support?.map(m=>{
            const point=groups[m.replace(/ /g,"_")];
            return point && <circle key={m} cx={point[1]} cy={point[2]} r="7" fill="#a8e4ff"/>;
          })}
          {group && <circle cx={group[1]} cy={group[2]} r="10" fill="#d6f74a"/>}
        </svg>
        <span>Primary · {x.muscle_group}<br/>{show?"Typical supporting muscles · "+(support?.join(", ") || (support?"None listed":group?.[0]) || "Not catalogued"):"Show supporting muscles"}</span>
      </button>
      <h3>Steps</h3>{x.instructions?x.instructions.split(/\.\s+|\n/).filter(Boolean).map((s,i)=><p key={i}>{i+1}. {s}</p>):<p>No instructions available.</p>}
      <h3>Common mistakes</h3><p>{/squat/i.test(x.name)?"Heels lifting or knees collapsing inward.":/bench press/i.test(x.name)?"Bouncing the weight or losing contact with the bench.":"Rushing the return or using momentum to finish a rep."}</p>
      <h3>Alternatives</h3>{all.filter(m=>m.id!==x.id && m.muscle_group===x.muscle_group).slice(0,5).map(m=><button key={m.id} onClick={()=>{search("");pick(m.id);}}>{m.name}</button>)}
      {!all.some(m=>m.id!==x.id && m.muscle_group===x.muscle_group) && <p>No compatible alternative.</p>}
      <details><summary>My sets · {history.length}</summary>
        {logs.isError?<button onClick={()=>void logs.refetch()}>Retry history</button>:history.map(row=><p key={row.id}>{row.date} · {row.weight_kg} kg × {row.reps}</p>)}
      </details>
      <button disabled={selected.includes(x.id)||selected.length>=12} onClick={()=>setSelected([...selected,x.id])}>+ Add to template</button>
    </>}
    <h2>Workout templates</h2><p>Use these on a training day in Lifted Flex. Sets and reps follow your current plan.</p>
    {selected.map(key=><button key={key} onClick={()=>setSelected(selected.filter(k=>k!==key))}>{all.find(m=>m.id===key)?.name} ×</button>)}
    <input aria-label="Template name" placeholder="Template name" value={name} onChange={e=>title(e.target.value)}/>
    <select aria-label="Training format" value={mode} onChange={e=>change(e.target.value)}>{["Straight sets","Superset","Circuit"].map(m=><option key={m}>{m}</option>)}</select>
    <button disabled={!name.trim()||!selected.length||(mode==="Superset" && selected.length%2!==0)} onClick={()=>{save([...templates,{name,mode,ids:selected}]);setSelected([]);title("");}}>Save template on device</button>
    {templates.map((t,i)=><p key={i}>{t.name} · {t.mode} <button onClick={()=>save(templates.filter((_,j)=>j!==i))}>Remove</button></p>)}
  </div>;
}
