import {addDaysIso} from "./calendar";
type Records = Record<string,Record<string,unknown>[]>;
export function summarize(data:Records,today:string) {
  const lifts = new Map((data.plan_exercises??[]).map(x=>[x.id,x]));
  const days = data.plan_days??[];
  const completed=new Set<string>(), planned=new Set<string>();
  const rows=(data.workout_logs??[]).map(row=>({
    day:String(row.date),kg:Number(row.weight_kg),reps:Number(row.reps),
    set:Number(row.set_no),id:row.plan_exercise_id,
    exercise:String(lifts.get(row.plan_exercise_id)?.exercise_id)
  })).filter(r=>r.day<=today).sort((a,b)=>a.day.localeCompare(b.day));
  const finished=new Set(rows.filter(r=>r.set===lifts.get(r.id)?.sets).map(r=>r.day+String(r.id)));
  const weeks=new Set<unknown>();
  const plans=[...(data.plans??[])].sort((a,b)=>Number(b.status==="active")-Number(a.status==="active")||
    String(b.created_at).localeCompare(String(a.created_at)));
  for(const plan of plans){
    for(const d of days.filter(d=>d.plan_id===plan.id && d.kind!=="rest")){
      const date=addDaysIso(String(plan.week_start),Number(d.weekday));
      const moves=[...lifts.values()].filter(x=>x.plan_day_id===d.id);
      if(!weeks.has(plan.week_start))planned.add(date);
      if(moves.length && moves.every(x=>finished.has(date+String(x.id)))){completed.add(date);planned.add(date);}
    }
    weeks.add(plan.week_start);
  }
  const months=new Map<string,number>();
  let run=0,longest=0;
  for(const date of [...planned].sort()){
    if(!completed.has(date)){run=0;continue;}
    longest=Math.max(longest,++run);
    const month=date.slice(0,7);
    months.set(month,(months.get(month)??0)+1);
  }
  const bestMonth=[...months].sort((a,b)=>b[1]-a[1])[0];
  const volumes=new Map<string,number>();
  const highs=new Map<string,number>();
  const records: {date:string;lift:string;kg:number;gain:number}[]=[];
  for(const day of [...new Set(rows.map(r=>r.day))]){
    const best=new Map<string,number>();
    for(const r of rows.filter(r=>r.day===day)){
      volumes.set(day,(volumes.get(day)??0)+r.kg*r.reps);
      best.set(r.exercise,Math.max(best.get(r.exercise)??0,r.kg));
    }
    for(const [lift,kg] of best){
      const prev=highs.get(lift);
      if(prev!==undefined && kg>prev)records.push({date:day,lift,kg,gain:kg-prev});
      highs.set(lift,Math.max(prev??0,kg));
    }
  }
  function week(start:string){
    const dates=Array.from({length:7},(_,i)=>addDaysIso(start,i));
    const snapshot=data.weekly_reports?.find(r=>r.week_start===start);
    const goal=Number(snapshot?.protein_goal??data.targets?.[0]?.protein_g);
    const protein=dates.map(date=>(data.meal_logs??[]).filter(x=>x.date===date && date<=today));
    const logged=protein.filter(m=>m.length);
    const wins=records.filter(r=>dates.includes(r.date));
    return {dates,snapshot,goal,trained:dates.filter(d=>completed.has(d)).length,planned:dates.filter(d=>planned.has(d)).length,
      volume:Math.round(dates.reduce((s,d)=>s+(volumes.get(d)??0),0)),wins,
      logged:logged.length,hit:goal && logged.length?Math.round(100*logged.filter(m=>m.reduce((s,x)=>s+Number(x.protein_g),0)>=goal).length/logged.length):null};
  }
  return {rows,longest,bestMonth,records,volumes,week,completed,planned};
}
