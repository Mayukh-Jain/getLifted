import { useSwipe } from "../hooks/useSwipe";
import { motion } from "framer-motion";
import { SportArt } from "../components/SportArt";
import { useState } from "react";
import { Link } from "react-router-dom";
import { usePlan, useProgress, useWorkoutLogs } from "../hooks/usePlan";
import { useTargets } from "../hooks/useTargets";
import { useMeals } from "../hooks/useMeals";
import { useAuth } from "../lib/authContext";
import { Card } from "../ui";
import { Nutrition } from "../components/Nutrition";
import { todayIso, todayWeekdayIndex, DAY_TITLES, addDaysIso } from "../lib/calendar";

export function HomePage() {
  const {user} = useAuth();
  const today = todayIso();
  const plan = usePlan();
  const progress = useProgress();
  const targets = useTargets();
  const meals = useMeals(today);
  const [preview, setPreview] = useState<number>();
  const selected = preview ?? todayWeekdayIndex();
  const swipe = useSwipe(delta => {if (plan.data) setPreview((selected+delta+7)%7);});
  const start = plan.data?.week_start;
  const logs = useWorkoutLogs(start, start && addDaysIso(start, 6));
  const date = start ? addDaysIso(start,selected) : today;
  const day = start && addDaysIso(start, 6) < today ? undefined : plan.data?.days.find(d => d.weekday === selected);
  const sets = day?.exercises.reduce((total, ex) => total + ex.sets, 0) ?? 0;
  const done = day?.exercises.filter(ex => logs.data?.some(log =>
    log.plan_exercise_id === ex.id && log.date === date && log.set_no === ex.sets)).length ?? 0;
  const started = day?.exercises.some(ex => logs.data?.some(row => row.date === date && row.plan_exercise_id === ex.id));
  const name = user?.user_metadata?.full_name ?? user?.user_metadata?.name;
  const week = progress.data;
  const left = week ? week.weekly_days_planned - week.weekly_days_trained : 0;
  const failed = [plan,progress,targets,meals,logs].filter(q => q.isError);
  const workoutLink = date === today && day && day.kind !== "rest" && done < day.exercises.length ? "/plan?active=1" : "/plan";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const finished = !!day && done > 0 && done === day.exercises.length;
  const art = finished ? "won" : day?.kind ?? "full";
  const minutes = Math.round((day?.exercises.reduce((sum,ex) =>
    sum + ex.sets * 45 + Math.max(0,ex.sets - 1)*ex.rest_s + 60,0) ?? 0)/60);
  const destination = day ? workoutLink + (workoutLink.includes("?") ? "&" : "?") + "day=" + selected : "/plan";
  return <div className="dashboard">
    <div className="day-title">
      <h1>{greeting}{typeof name === "string" && name.trim() && <>,<br/>{name.trim().split(/\s+/)[0]}.</>}</h1>
      <div className="month-nav">
        <time dateTime={date}>{new Date(date+"T12:00:00").toLocaleDateString(undefined,{month:"long",year:"numeric"})}</time>
        {day && <>
          <button aria-label="Previous training day" disabled={!selected} onClick={()=>setPreview(selected-1)}>‹</button>
          <button aria-label="Next training day" disabled={selected===6} onClick={()=>setPreview(selected+1)}>›</button>
        </>}
      </div>
    </div>
    {day && <nav aria-label="Preview your week" className="day-picker">
      {plan.data?.days.map(entry => {
        const iso = addDaysIso(plan.data!.week_start, entry.weekday);
        const complete = entry.exercises.length > 0 && entry.exercises.every(ex =>
          logs.data?.some(row => row.plan_exercise_id === ex.id && row.date === iso && row.set_no === ex.sets));
        return <button key={entry.id} aria-pressed={selected === entry.weekday}
          aria-current={today === iso ? "date" : undefined} onClick={() => setPreview(entry.weekday)}>
          {selected === entry.weekday && <motion.i className="day-highlight" layoutId="preview-day" transition={{type:"spring",stiffness:440,damping:36}}/>}
          <span>{["M","T","W","T","F","S","S"][entry.weekday]}</span>
          <b>{Number(iso.slice(-2))}</b>
          <span className="sr-only">
            {new Date(iso+"T12:00:00").toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"})}
            {" · "}{DAY_TITLES[entry.kind] ?? "Workout"}{complete ? " completed" : ""}
          </span>
          <i data-state={complete ? "done" : entry.kind}/>
        </button>;
      })}
    </nav>}
    {failed.length > 0 && <div role="alert" className="rounded-xl bg-coral p-3 md:col-span-2">Some details couldn’t load.
      <button className="p-3 font-bold underline" onClick={() => failed.forEach(q => void q.refetch())}>Retry</button></div>}
    <section {...swipe} data-finished={finished} className="poster"
      onPointerMove={event => {
        if (event.pointerType !== "mouse") return;
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty("--drift", ((event.clientX-rect.left)/rect.width-.5)*16+"px");
      }}
      onPointerLeave={event => event.currentTarget.style.removeProperty("--drift")} data-rest={day?.kind === "rest"}>
      <div className="poster-copy" key={date} aria-live="polite">
        <p className="eyebrow">{day && date !== today ? new Date(date+"T12:00:00").toLocaleDateString(undefined,{weekday:"long"}) : "Today"} / {day?.kind === "rest" ? "Recovery" : "Training"}</p>
        <h2>{day ? DAY_TITLES[day.kind] ?? "Workout" : plan.isPending ? "Loading…" : "Weekly plan"}</h2>
        {day && day.kind !== "rest" ? <p>{day.exercises.length} exercises · {sets} sets<br/>About {minutes} min</p> : day && <p>Time to recharge.</p>}
      </div>
      <SportArt key={date + art} className="iron" kind={art}/>
      <Link className="start-link" to={destination}>{!day || day.kind === "rest" ? "View weekly plan" :
        done === day.exercises.length ? "View completed workout" : started ? "Resume workout" : date === today ? "Start workout" : "View workout"}<span aria-hidden="true">↗</span></Link>
    </section>
    <Card variant="white" className="fuel">
      <div className="section-heading"><h2>Daily nutrition</h2><Link to="/eat">Meals ↗</Link></div>
      {targets.data && meals.data ? <Nutrition meals={meals.data} targets={targets.data}/> :
        <p role="status">{targets.isPending || meals.isPending ? "Loading nutrition…" : "Nutrition unavailable"}</p>}
      <Link to="/log" className="log-link">+ Log a meal</Link>
    </Card>
    <Card variant="sky" className="week-note">
      <div className="section-heading"><h2>This week</h2><Link to="/progress">Progress ↗</Link></div>
      {week && <>
        <progress aria-label="Workouts this week" max={Math.max(1,week.weekly_days_planned)} value={week.weekly_days_trained}/>
        <p><strong>{progress.data.weekly_days_trained}/{progress.data.weekly_days_planned}</strong> workouts <strong>{progress.data.streak_days}</strong> day streak</p>
        <small>{!week.weekly_days_planned ? "Set up your week to get started." :
          left <= 0 ? "Weekly goal reached. Enjoy your recovery." :
          left === 1 ? "One more workout to reach your goal." :
          week.weekly_days_trained ? left+" workouts left this week." : "Finish a session to start your week."}</small>
      </>}
    </Card>
  </div>;
}
