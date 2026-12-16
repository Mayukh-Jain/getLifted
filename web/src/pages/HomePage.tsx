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
  const start = plan.data?.week_start;
  const logs = useWorkoutLogs(start, start && addDaysIso(start, 6));
  const date = start ? addDaysIso(start,selected) : today;
  const day = start && addDaysIso(start, 6) < today ? undefined : plan.data?.days.find(d => d.weekday === selected);
  const sets = day?.exercises.reduce((total, ex) => total + ex.sets, 0) ?? 0;
  const done = day?.exercises.filter(ex => logs.data?.some(log =>
    log.plan_exercise_id === ex.id && log.date === date && log.set_no === ex.sets)).length ?? 0;
  const started = day?.exercises.some(ex => logs.data?.some(row => row.date === date && row.plan_exercise_id === ex.id));
  const name = user?.user_metadata?.full_name;
  const failed = [plan,progress,targets,meals,logs].filter(q => q.isError);
  const workoutLink = day && day.kind !== "rest" && done < day.exercises.length ? "/plan?active=1" : "/plan";
  const destination = day ? workoutLink + (workoutLink.includes("?") ? "&" : "?") + "day=" + selected : "/plan";
  return <div className="dashboard">
    <div className="day-title">
      <h1>Today{typeof name === "string" && name && `, ${name.split(" ")[0]}`}</h1>
      <time dateTime={today}>{new Date().toLocaleDateString(undefined,{month:"long",day:"numeric"})}</time>
    </div>
    {day && <nav aria-label="Preview your week" className="day-picker">
      {plan.data?.days.map(entry => {
        const iso = addDaysIso(plan.data!.week_start, entry.weekday);
        const complete = entry.exercises.length > 0 && entry.exercises.every(ex =>
          logs.data?.some(row => row.plan_exercise_id === ex.id && row.date === iso && row.set_no === ex.sets));
        return <button key={entry.id} aria-pressed={selected === entry.weekday}
          aria-current={today === iso ? "date" : undefined} onClick={() => setPreview(entry.weekday)}>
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
    <section className="poster" data-rest={day?.kind === "rest"}>
      <div className="poster-copy" key={date} aria-live="polite">
        <p className="eyebrow">{day && date !== today ? new Date(date+"T12:00:00").toLocaleDateString(undefined,{weekday:"long"}) : "Today"} / {day?.kind === "rest" ? "Recovery" : "Training"}</p>
        <h2>{day ? DAY_TITLES[day.kind] ?? "Workout" : plan.isPending ? "Loading…" : "Weekly plan"}</h2>
        {day && day.kind !== "rest" ? <p>{day.exercises.length} exercises · {sets} sets</p> : day && <p>Time to recharge.</p>}
      </div>
      <img key={day?.kind} className="iron" src={day?.kind === "rest" ? "/whistle.svg" : "/iron.svg"} alt=""/>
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
      {progress.data && <p>{progress.data.weekly_days_trained} of {progress.data.weekly_days_planned} workouts · {progress.data.streak_days} day streak</p>}
    </Card>
  </div>;
}
