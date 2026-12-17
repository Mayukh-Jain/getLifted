import { useState } from "react";
import { todayIso,addDaysIso } from "../lib/calendar";
import { useWorkoutLogs } from "../hooks/usePlan";
import { SportArt } from "./SportArt";

export function Activity({trained,planned,streak}:{trained:number;planned:number;streak:number}) {
  const [offset,setOffset] = useState(0);
  const [selected,select] = useState<string>();
  const [notice,setNotice] = useState("");
  const today = todayIso();
  const start = addDaysIso(today,-27-offset);
  const end = addDaysIso(today,-offset);
  const logs = useWorkoutLogs(start,end);
  const dates = Array.from({length:28},(_,i) => addDaysIso(start,i));
  const byDate = dates.map(date => logs.data?.filter(row=>row.date===date) ?? []);
  const active = byDate.filter(rows=>rows.length).length;
  const previous = byDate.slice(0,14).flat().length;
  const recent = byDate.slice(14).flat().length;
  const status = trained && trained >= planned ? "Week complete" : streak >= 3 ? "Three in a row" : trained ? "First session this week" : "First session awaits";
  return <section className="activity">
    <div className="activity-title"><h2>Training log</h2>
      <button aria-label="Previous four weeks" onClick={() => {setOffset(offset+28);select(undefined);}}>‹</button>
      <button aria-label="Next four weeks" disabled={!offset} onClick={() => {setOffset(offset-28);select(undefined);}}>›</button>
    </div>
    <p>{start} – {end}</p>
    {logs.isError ? <button onClick={() => void logs.refetch()}>Retry activity</button> : logs.isPending ?
      <p role="status">Loading activity…</p> : <>
      <div className="heat-grid">{dates.map((date,i) => {
        const count = byDate[i]?.length ?? 0;
        return <button key={date} aria-label={`${date.slice(-2)}, ${date}, ${count} entries`} aria-pressed={selected===date}
          data-level={count>8 ? 3 : count>3 ? 2 : count>0 ? 1 : 0} onClick={() => select(date)}>{date.slice(-2)}</button>;
      })}</div>
      <p aria-live="polite">{selected ? `${selected} · ${byDate[dates.indexOf(selected)]?.length ?? 0} entries` : `${active} active days · ${recent+previous} recorded entries`}</p>
      <p>Last 14 days of this period · {recent} entries vs {previous} before</p>
    </>}
    <div className="award">
      <SportArt kind={trained ? "won" : "rest"}/>
      <strong>{status}</strong>
      <button onClick={async () => {
        const text = `getLifted · ${trained} of ${planned} sessions this week · ${streak} day streak`;
        try {
          if (navigator.share) await navigator.share({text});
          else {await navigator.clipboard.writeText(text);setNotice("Summary copied.");}
        } catch (error) {
          if (!(error instanceof Error && error.name === "AbortError")) setNotice(text);
        }
      }}>Share week</button>
    </div>
    {notice && <p role="status">{notice}</p>}
  </section>;
}
