import {useState} from "react";
import {useDevice} from "../hooks/useDevice";
import {seal,unlock} from "../lib/vault";
import {todayIso} from "../lib/calendar";

export function Measurements(){
  const [entries,save]=useDevice<Record<string,string>>("measurements",{});
  const [photos,store]=useDevice<Record<string,string>>("photos",{});
  const [date,day]=useState(todayIso());
  const [secret,password]=useState("");
  const [images,show]=useState<string[]>([]);
  const [msg,set]=useState("");
  const [position,slide]=useState(50);
  return <section className="kit">
    <details><summary>Measurements & private photos</summary>
      <p>Device only. Measurements are stored in this browser. Photos require your passphrase and cannot be recovered if you clear storage or forget it.</p>
      <label>Entry date<input type="date" value={date} max={todayIso()} onChange={e=>day(e.target.value)}/></label>
      <form key={date} onSubmit={e=>{
        e.preventDefault();
        const values=Array.from(new FormData(e.currentTarget)).filter(([,v])=>v).map(([k,v])=>k+" "+v+" cm");
        if(values.length)save({...entries,[date]:values.join(" · ")});
      }}>
        {["Waist","Chest","Hips","Arm"].map(k=><label key={k}>{k} cm<input name={k} type="number" min={1} max={500} step=".1"/></label>)}
        <button disabled={!date}>Save measurements</button>
      </form>
      {Object.keys(entries).sort().reverse().map(d=><p key={d}>{d} · {entries[d]} <button onClick={()=>{const next={...entries};delete next[d];save(next);}}>Delete</button></p>)}
      <label>Passphrase<input type="password" autoComplete="off" value={secret} onChange={e=>{password(e.target.value);show([]);}}/></label>
      <p>Use 12 or more characters. One photo per date.</p>
      <input type="file" aria-label="Private progress photo" accept="image/*" disabled={!date||!!photos[date]||secret.length<12} onChange={async e=>{
        const file=e.target.files?.[0];if(!file)return;
        e.target.value="";
        try{store({...photos,[date]:await seal(file,secret)});set("Photo saved.");}
        catch{set("Couldn’t save. Check file and device storage.");}
      }}/>
      {Object.keys(photos).sort().map(d=><div key={d}>
        <button onClick={async()=>{try{const url=await unlock(photos[d]!,secret);show(old=>[...old.slice(-1),url]);set("");}catch{set("Check the passphrase.");}}}>View {d}</button>
        <button onClick={()=>{if(window.confirm("Delete this local photo?")){const next={...photos};delete next[d];store(next);show([]);}}}>Delete</button>
      </div>)}
      <p role="status">{msg}</p>
      {!!images.length && <><div className="compare">{images.map((src,i)=><img key={i} src={src} alt={i?"After":"Before"} style={i?{clipPath:"inset(0 0 0 "+position+"%)"}:{}}/>)}</div>
        {images.length===2?<input aria-label="Before and after" type="range" value={position} onChange={e=>slide(Number(e.target.value))}/>:<p>Open a second date to compare.</p>}
        <button onClick={()=>{show([]);password("");}}>Lock photos</button></>}
    </details>
  </section>;
}
