import { useSwipe } from "../hooks/useSwipe";
import { useEffect, useRef, useState } from "react";
import type { PlanExerciseResponse } from "../api/client";
import { ExerciseDemo } from "./ExerciseDemo";

export function SessionClock({sessionId,complete}:{sessionId:string;complete:boolean}) {
  const key = "lifted.session."+sessionId;
  const [start] = useState(() => Number(sessionStorage.getItem(key)) || Date.now());
  const [now,setNow] = useState(() => Number(sessionStorage.getItem(key+".end")) || Date.now());
  useEffect(() => {
    sessionStorage.setItem(key,String(start));
    if (complete) {
      if (!sessionStorage.getItem(key+".end")) sessionStorage.setItem(key+".end",String(Date.now()));
      return;
    }
    sessionStorage.removeItem(key+".end");
    const id = window.setInterval(() => setNow(Date.now()),1000);
    return () => clearInterval(id);
  },[start,key,complete]);
  const elapsed = Math.max(0,Math.floor((now-start)/1000));
  return <time className="elapsed" aria-label="Session elapsed time">{Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,"0")}</time>;
}

export function SessionMove({exercise,kind,swap,locked,move}:{
  exercise:PlanExerciseResponse;kind:string;swap:()=>void;locked:boolean;move:(delta:1|-1)=>void;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const swipe = useSwipe(move);
  return <div {...swipe} className="move">
    <div><p className="eyebrow">{exercise.muscle_group.replace(/_/g," ")} · {exercise.equipment}</p>
      <h2>{exercise.name}</h2>
      <p>{exercise.sets} sets · {exercise.rep_min}–{exercise.rep_max} reps · {exercise.rest_s}s rest</p>
      <button onClick={() => sheet.current?.showModal()}>Instructions ↗</button>
      {!locked && <button onClick={swap}>Swap</button>}
    </div>
    <ExerciseDemo instructions={exercise.instructions} name={exercise.name} kind={exercise.equipment === "dumbbell" ? "push" : exercise.equipment === "barbell" ? "upper" : kind}/>
    <dialog aria-label={exercise.name+" instructions"} ref={sheet} className="guide-sheet">
      <h2>{exercise.name}</h2><p>{exercise.instructions || "No instructions available for this movement."}</p>
      <button onClick={() => sheet.current?.close()}>Close</button>
    </dialog>
  </div>;
}
