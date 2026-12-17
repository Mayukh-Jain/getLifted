import {useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {useAuth} from "../lib/authContext";
import {useDevice} from "../hooks/useDevice";
import {importPreview} from "../lib/importRecords";

function ImportRecords(){
  const {api}=useAuth();
  const cache=useQueryClient();
  const [batch,preview]=useState<ReturnType<typeof importPreview>>();
  const [msg,set]=useState("");
  const [busy,lock]=useState(false);
  return <details><summary>Import account records</summary>
    <p>Restore missing weights, confirmed meals and sets for existing plans from getLifted JSON. Duplicates and unknown exercise IDs are skipped. Nutrition is recalculated. Photos, profiles and plans are excluded.</p>
    <input disabled={busy} type="file" aria-label="Account export" accept="application/json" onChange={async e=>{
      const file=e.target.files?.[0];if(!file)return;
      e.target.value="";preview(undefined);set("");lock(true);
      try{
        if(file.size>10000000)throw Error("Choose a file under 10 MB.");
        const parsed:unknown=JSON.parse(await file.text());
        preview(importPreview(parsed,await api.exportRecords(),api));
      }catch(error){set(error instanceof Error?error.message:"Couldn’t read records.");}
      finally{lock(false);}
    }}/>
    {batch && <><p>{batch.tasks.length} to add · {batch.skipped} skipped</p>
      <button disabled={busy||!batch.tasks.length} onClick={async()=>{
        lock(true);let count=0;
        try{for(const task of batch.tasks){await task();count++;}set("Imported "+count+" records.");}
        catch{set("Stopped after "+count+" records. Check your connection and food catalog, then preview again.");}
        finally{lock(false);preview(undefined);void cache.invalidateQueries();}
      }}>Confirm import</button></>}
    <p role="status">{msg}</p>
  </details>;
}
export function Preferences(){
  const {api}=useAuth();
  const [prefs,save]=useDevice("schedule",{time:"18:00",days:[0,2,4]});
  const [status,report]=useState("");
  const [busy,lock]=useState(false);
  const key=import.meta.env.VITE_VAPID_PUBLIC_KEY as string|undefined;
  const available=key && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  async function update(enable:boolean){
    lock(true);
    try{
      if(!enable){await api.reminder(null);report("Reminders off.");return;}
      if(!key||await Notification.requestPermission()!=="granted")throw Error("Allow notifications first.");
      const sw=await navigator.serviceWorker.getRegistration();
      if(!sw)throw Error("Install the production build first.");
      const sub=await sw.pushManager.getSubscription()??await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await api.reminder({endpoint:sub.endpoint,minute:Number(prefs.time.slice(0,2))*60+Number(prefs.time.slice(3)),
        weekdays:prefs.days,zone:Intl.DateTimeFormat().resolvedOptions().timeZone});
      report("Reminders scheduled for this browser.");
    }catch(e){report(e instanceof Error?e.message:"Couldn’t schedule reminders.");}
    finally{lock(false);}
  }
  return <section className="kit">
    <details><summary>Workout reminders</summary>
      <p>Choose your local time. Saving replaces the reminder on any previous device.</p>
      <label>Time<input type="time" value={prefs.time} onChange={e=>save({...prefs,time:e.target.value})}/></label>
      {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d,i)=><button key={d} aria-pressed={prefs.days.includes(i)}
        onClick={()=>save({...prefs,days:prefs.days.includes(i)?prefs.days.filter(n=>n!==i):[...prefs.days,i]})}>{d}</button>)}
      {!available && <p>Web Push requires a supported browser and a configured server.</p>}
      <button disabled={!available||busy||!prefs.days.length||!prefs.time} onClick={()=>void update(true)}>Schedule reminders</button>
      <button disabled={busy} onClick={()=>void update(false)}>Turn off</button>
      <p role="status">{status}</p>
    </details>
    <ImportRecords/>
  </section>;
}
