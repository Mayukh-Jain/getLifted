import {useQueryClient} from "@tanstack/react-query";
import {useEffect,useState} from "react";
import type {WorkoutLogCreateRequest,WorkoutLogResponse} from "../api/client";
import {useAuth} from "../lib/authContext";
import {deviceKey,useDevice,writeDevice} from "./useDevice";
import {todayIso} from "../lib/calendar";

type Entry={id:string;body:WorkoutLogCreateRequest};
const read=(uid:string):Entry[]=>JSON.parse(localStorage.getItem(deviceKey(uid,"outbox"))??"[]") as Entry[];
export function discard(uid:string,id:string){
  writeDevice(deviceKey(uid,"outbox"),read(uid).filter(e=>e.id!==id));
}
export function enqueue(uid:string,body:WorkoutLogCreateRequest):WorkoutLogResponse{
  const date=body.date??todayIso();
  const id="pending-"+crypto.randomUUID();
  const queue=read(uid).filter(e=>e.body.date!==date||e.body.set_no!==body.set_no||e.body.plan_exercise_id!==body.plan_exercise_id);
  writeDevice(deviceKey(uid,"outbox"),[...queue,{id,body:{...body,date}}]);
  return {...body,date,id,user_id:uid,created_at:new Date().toISOString()};
}
export function useOutbox(online:boolean){
  const {user,api}=useAuth();
  const uid=user?.id;
  const [queue]=useDevice<Entry[]>("outbox",[]);
  const cache=useQueryClient();
  const [retry,setRetry]=useState(0);
  const [failed,fail]=useState(false);
  const first=queue[0]?.id;
  useEffect(()=>{
    if(!online||!uid||!first)return;
    const entry=read(uid).find(e=>e.id===first);
    if(!entry)return;
    let cancelled=false;
    const timer=setTimeout(()=>{
      void api.logWorkout(entry.body).then(()=>{
        if(cancelled)return;
        fail(false);
        discard(uid,first);
        if(!read(uid).length)for(const key of ["workout-logs","progress","weekly"])
          void cache.invalidateQueries({queryKey:[key,uid]});
      }).catch(()=>{if(!cancelled)fail(true);});
    },150);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[api,online,uid,first,retry,cache]);
  return {pending:queue.length,failed,retry:()=>setRetry(n=>n+1)};
}
