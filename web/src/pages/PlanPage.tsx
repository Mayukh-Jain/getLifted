import { Flex } from "../components/Flex";
import {useDevice} from "../hooks/useDevice";
import { useSwipe } from "../hooks/useSwipe";
import { SessionClock, SessionMove } from "../components/Session";
import { SportArt } from "../components/SportArt";
import { DAY_TITLES, todayWeekdayIndex, addDaysIso, todayIso } from "../lib/calendar";
import { SetLog } from "../components/SetLog";
import { useRestClock } from "../hooks/useRestClock";
import { useAuth } from "../lib/authContext";
import { useMemo, useState } from "react";
import { useProfile } from "../hooks/useProfile";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ExerciseCard } from "../components/ExerciseCard";
import { FlameIcon } from "../components/FlameIcon";
import { RestTimerBar } from "../components/RestTimerBar";
import {
  useLogWorkout,
  useUndoSet,
  usePlan,
  useProgress,
  useRegeneratePlan,
  useSwapExercise,
  useWorkoutLogs,
} from "../hooks/usePlan";
import { Button, Card, ProgressRing, Toast, triggerConfetti } from "../ui";

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const CELEBRATED_STORAGE_KEY = "getlifted.celebratedDays";

function hasCelebratedDay(dayKey: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(CELEBRATED_STORAGE_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw) as string[];
    return Array.isArray(list) && list.includes(dayKey);
  } catch {
    return false;
  }
}

function markCelebratedDay(dayKey: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(CELEBRATED_STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    const next = Array.isArray(list) ? Array.from(new Set([...list, dayKey])) : [dayKey];
    window.localStorage.setItem(CELEBRATED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function PlanPage() {
  const [params, setParams] = useSearchParams();
  const [focusId, setFocusId] = useState<string>();
  const welcome = (useLocation().state as {welcome?: string} | null)?.welcome;
  const bundle = useProfile().data;
  const [dismissed,setDismissed] = useState(false);
  const planQuery = usePlan();
  const plan = planQuery.data ?? null;

  const weekStart = plan?.week_start;
  const weekEnd = weekStart ? addDaysIso(weekStart, 6) : undefined;

  const logsQuery = useWorkoutLogs(weekStart && addDaysIso(weekStart,-90), weekEnd);
  const progressQuery = useProgress();
  const logWorkout = useLogWorkout();
  const undoSet = useUndoSet();
  const swapExercise = useSwapExercise();
  const regeneratePlan = useRegeneratePlan();

  const [selectedWeekday, setSelectedWeekday] = useState<number>(() => {
    const requested = params.get("day");
    return requested && /^[0-6]$/.test(requested) ? Number(requested) : todayWeekdayIndex();
  });
  const [mode]=useDevice("mode:"+plan?.days.find(d=>d.weekday===selectedWeekday)?.id,"Straight sets");
  const changeDay = (weekday:number) => {
    setSelectedWeekday(weekday);
    setParams({day:String(weekday)}, {replace:true});
  };
  const swipe = useSwipe(delta => changeDay((selectedWeekday+delta+7)%7));
  const {user} = useAuth();
  const clock = useRestClock("lifted.rest." + user?.id);
  const [swappingId, setSwappingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning";
    title: string;
    description: string;
  } | null>(null);

  const logsByExerciseAndDate = useMemo(() => {
    const map = new Map<string, { reps: number; weight_kg: number }>();
    const required = new Map(plan?.days.flatMap(day => day.exercises.map(ex => [ex.id, ex.sets] as const)));
    for (const log of logsQuery.data ?? []) {
      if (required.get(log.plan_exercise_id) !== log.set_no) continue;
      map.set(`${log.plan_exercise_id}:${log.date}`, {
        reps: log.reps,
        weight_kg: log.weight_kg,
      });
    }
    return map;
  }, [logsQuery.data, plan]);

  const lastWeightByExerciseId = useMemo(() => {
    const map = new Map<string, { reps: number; weight_kg: number }>();
    for (const item of progressQuery.data?.last_logged_weights ?? []) {
      map.set(item.exercise_id, { reps: item.reps, weight_kg: item.weight_kg });
    }
    return map;
  }, [progressQuery.data]);

  if (planQuery.isPending) {
    return (
      <Card variant="white">
        <p className="text-sm font-bold text-ink" role="status">
          Loading your weekly plan…
        </p>
      </Card>
    );
  }

  if (planQuery.isError) {
    return (
      <Card variant="coral">
        <h1 className="text-xl font-extrabold text-ink">Could not load your plan</h1>
        <p className="mt-2 text-sm font-semibold text-ink">{planQuery.error.message}</p>
        <div className="mt-4">
          <Button variant="primary" onClick={() => void planQuery.refetch()}>
            Try again
          </Button>
        </div>
      </Card>
    );
  }

  if (!plan || plan.days.length === 0) {
    return (
      <Card variant="white">
        <span className="inline-flex rounded-full bg-sky px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          This week
        </span>
        <h1 className="mt-3 text-2xl font-extrabold text-ink">No plan ready yet</h1>
        <p className="mt-2 text-sm font-semibold text-ink/80">
          Generate a fresh weekly gym plan tailored to your profile.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="accent"
            fullWidth
            loading={regeneratePlan.isPending}
            onClick={() => regeneratePlan.mutate()}
          >
            Generate my plan
          </Button>
          {regeneratePlan.error && <p role="alert">{regeneratePlan.error.message}</p>}
          <Link
            to="/progress"
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full border-2 border-ink/20 bg-white px-5 text-sm font-extrabold text-ink transition-colors hover:bg-sky/40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            View progress
          </Link>
        </div>
      </Card>
    );
  }

  const activeDay =
    plan.days.find((d) => d.weekday === selectedWeekday) ?? plan.days[0];
  if (!activeDay) {
    return null;
  }

  const selectedDate = addDaysIso(plan.week_start, activeDay.weekday);
  const isToday = selectedDate === todayIso();
  const workoutTitle = DAY_TITLES[activeDay.kind] ?? "Workout";

  const dayExercises = activeDay.exercises;
  const completedIds = new Set(
    dayExercises
      .filter((ex) => logsByExerciseAndDate.has(`${ex.id}:${selectedDate}`))
      .map((ex) => ex.id)
  );
  const doneCount = completedIds.size;
  const totalCount = dayExercises.length;

  const focused = params.has("active") && totalCount > 0;
  const focus = dayExercises.find(ex => ex.id === focusId) ??
    dayExercises.find(ex => !completedIds.has(ex.id)) ?? dayExercises[0];
  const displayed = focused && focus ? [focus] : dayExercises;
  const handleCompleteExercise = async (
    planExerciseId: string,
    sets: number,
    reps: number,
    weightKg: number,
    startRestTimer: boolean
  ) => {
    const exercise = dayExercises.find(ex => ex.id === planExerciseId);
    if (!exercise || logWorkout.isPending) return;
    const wasAlreadyDone = completedIds.has(planExerciseId);
    const willCompleteDay =
      sets === exercise.sets && !wasAlreadyDone && totalCount > 0 && doneCount + 1 >= totalCount;
    const celebrationKey = `${plan.id}:${selectedDate}`;

    try {
      await logWorkout.mutateAsync({
        plan_exercise_id: planExerciseId,
        date: selectedDate,
        set_no: sets,
        reps,
        weight_kg: weightKg,
      });
      if (focused && mode!=="Straight sets" && !wasAlreadyDone) {
        const i=dayExercises.indexOf(exercise);
        const group=mode==="Superset"?dayExercises.slice(i-i%2,i-i%2+2):dayExercises;
        const j=group.indexOf(exercise);
        const next=[...group.slice(j+1),...group.slice(0,j)].find(x=>!completedIds.has(x.id));
        setFocusId(next?.id ?? exercise.id);
      } else if (sets === exercise.sets && focused) {
        setFocusId(exercise.id);
      }
      if (willCompleteDay && !hasCelebratedDay(celebrationKey)) {
        markCelebratedDay(celebrationKey);
        triggerConfetti("workout_completed");
        setFeedback({
          tone: "success",
          title: "Workout complete!",
          description: "Every move is done for today. Great work!",
        });
        clock.start(null);
      } else if (startRestTimer) {
        clock.start(exercise.rest_s);
      }

    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save workout log.";
      setFeedback({ tone: "warning", title: "Log failed", description: msg });
    }
  };

  const handleSwap = async (planExerciseId: string) => {
    setSwappingId(planExerciseId);
    setFeedback(null);
    try {
      await swapExercise.mutateAsync(planExerciseId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No swap available for this move.";
      setFeedback({ tone: "warning", title: "Could not swap", description: msg });
    } finally {
      setSwappingId(null);
    }
  };

  return (
    <div className={`flex flex-col gap-4 ${focused ? "in-session" : "week-view"}`}>
      {welcome === plan.id && bundle && !dismissed && !focused && <aside className="welcome-plan">
        <h2>Your week is ready</h2>
        <p>{plan.days.filter(day => day.kind !== "rest").length} training days · {bundle.profile.equipment.join(", ")}</p>
        <p>Daily targets · {bundle.targets.kcal} kcal · {bundle.targets.protein_g} g protein</p>
        <button onClick={() => setDismissed(true)}>Got it</button>
      </aside>}
      {focused && focus ? <div className="session-heading">
        <div><h1>{workoutTitle}</h1><SessionClock key={activeDay.id} sessionId={activeDay.id} complete={doneCount === totalCount}/></div>
        <progress aria-label="Session progress" max={totalCount} value={doneCount}/>
        <div><span>Exercise {dayExercises.indexOf(focus)+1} of {totalCount}</span>
          <button onClick={() => setParams({day:String(selectedWeekday)})}>Exit focus</button></div>
      </div> : <Card variant="white" className="p-5 scoreboard workout-board">
        <div {...swipe} className="flex items-center justify-between gap-4" key={activeDay.id}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
                {isToday ? "Today" : WEEKDAY_SHORT[activeDay.weekday]}
              </span>
              <span className="text-xs font-bold capitalize text-ink/75">
                {plan.split.replace(/_/g, " ")}
              </span>
            </div>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink">
              {workoutTitle}
            </h1>
            <p className="mt-1 text-sm font-semibold text-ink/80">
              {activeDay.kind === "rest"
                ? "Recovery day"
                : `${doneCount} of ${totalCount} exercises done`}
            </p>
          </div>

          <ProgressRing
            value={activeDay.kind === "rest" ? 1 : doneCount}
            max={activeDay.kind === "rest" ? 1 : Math.max(totalCount, 1)}
            label={activeDay.kind === "rest" ? "Rest" : "Done"}
            sublabel={activeDay.kind === "rest" ? "Relax" : `${doneCount}/${totalCount}`}
            tone="violet"
            size={92}
            strokeWidth={9}
          />
        </div>

        <div className="mt-4 border-t border-ink/10 pt-3">
          <Link
            to="/progress"
            className="inline-flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl bg-canvas px-4 py-2 text-sm font-extrabold text-ink transition-colors hover:bg-sky/50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <span className="inline-flex items-center gap-2">
              <FlameIcon className="h-5 w-5 shrink-0" />
              <span>Progress</span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-violet">
              <span>
                {progressQuery.data
                  ? `${progressQuery.data.streak_days}d streak`
                  : "View stats"}
              </span>
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4 fill-none stroke-current"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <path d="M6 3.5L10.5 8L6 12.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </Link>
        </div>
      </Card>}

      {weekEnd && weekEnd < todayIso() && <Card variant="sky">
        <h2 className="text-xl font-bold">This plan is from a previous week</h2>
        <p>Start a fresh week and keep the records from this one.</p>
        <Button loading={regeneratePlan.isPending} onClick={() => regeneratePlan.mutate()}>Build this week</Button>
        {regeneratePlan.error && <p role="alert">{regeneratePlan.error.message}</p>}
      </Card>}
      {!focused && <nav aria-label="Week days" className="grid grid-cols-[repeat(7,minmax(44px,1fr))] gap-1 overflow-x-auto">
        {plan.days.map((day) => {
          const isSelected = day.weekday === activeDay.weekday;
          const dayIso = addDaysIso(plan.week_start, day.weekday);
          const dayNum = dayIso.slice(8, 10);
          const dayDone =
            day.exercises.length > 0 &&
            day.exercises.every((ex) => logsByExerciseAndDate.has(`${ex.id}:${dayIso}`));

          return (
            <button
              key={day.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => changeDay(day.weekday)}
              className={`flex min-h-[52px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 px-1 py-1.5 text-xs font-extrabold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                isSelected
                  ? "border-violet bg-violet text-white"
                  : day.kind === "rest"
                    ? "border-ink/10 bg-canvas text-ink/80 hover:border-ink/30"
                    : "border-ink/15 bg-white text-ink hover:border-ink/35"
              }`}
            >
              <span>{WEEKDAY_SHORT[day.weekday]}</span>
              <span className="mt-0.5 text-[11px]">{Number(dayNum)}</span>
              {dayDone ? (
                <span
                  aria-label="Completed"
                  className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                    isSelected ? "bg-lime" : "bg-violet"
                  }`}
                />
              ) : null}
            </button>
          );
        })}
      </nav>}
      {focused && focus ? <nav className="move-picker" aria-label="Exercises">
        {dayExercises.map((ex,i) => <button key={ex.id} aria-pressed={focus.id===ex.id}
          onClick={() => setFocusId(ex.id)} aria-label={`Exercise ${i+1}, ${ex.name}${completedIds.has(ex.id) ? ", complete" : ""}`}>
          {i+1}{completedIds.has(ex.id) ? " ✓" : ""}
        </button>)}
      </nav> : totalCount > 0 && doneCount < totalCount &&
        <Button onClick={() => {setFocusId(undefined);setParams({active:"1",day:String(selectedWeekday)});}}>Start session</Button>}


      {!focused && <Flex key={activeDay.id} day={activeDay}/>}
      {focused && mode!=="Straight sets" && <p>{mode} · Rotate after each working set.</p>}
      {logsQuery.isError && <p role="alert">Couldn’t load saved sets. <button className="min-h-11 underline" onClick={() => void logsQuery.refetch()}>Retry</button></p>}
      {doneCount === totalCount && totalCount > 0 && <Card variant="lime" className="p-4">
        <SportArt className="trophy" kind="won"/>
        <h2 className="text-xl font-bold">Workout summary</h2>
        <p>{doneCount} exercises completed · {logsQuery.data?.filter(row => row.date === selectedDate && completedIds.has(row.plan_exercise_id)).length} logged entries</p>
      </Card>}
      <RestTimerBar
        remainingSeconds={clock.remaining}
        clock={clock}
        onSkip={() => clock.start(null)}
      />

      {undoSet.isError && <p role="alert">Couldn’t undo this set. Please retry.</p>}
      {feedback ? (
        <Toast
          open
          tone={feedback.tone}
          title={feedback.title}
          description={feedback.description}
          onClose={() => setFeedback(null)}
        />
      ) : null}

      {activeDay.kind === "rest" ? (
        <Card variant="sky">
          <h2 className="font-display text-2xl font-extrabold text-ink">
            Rest and recover
          </h2>
          <p className="mt-2 text-sm font-semibold leading-relaxed text-ink">
            Muscles grow while you recover. Take an easy walk, hydrate well, and hit your
            protein target today.
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {displayed.map((ex) => {
            const existingLog = logsByExerciseAndDate.get(`${ex.id}:${selectedDate}`);
            const prevWeight = lastWeightByExerciseId.get(ex.exercise_id);
            const initReps = existingLog?.reps ?? prevWeight?.reps ?? ex.rep_min;
            const initWeight = existingLog?.weight_kg ?? prevWeight?.weight_kg ?? 0;

            return (
              <fieldset className="min-w-0" key={ex.id} disabled={undoSet.isPending || logWorkout.isPending || swapExercise.isPending || logsQuery.isPending || logsQuery.isError}>
              {focused ? <SessionMove exercise={ex} kind={activeDay.kind}
                move={delta => setFocusId(dayExercises[(dayExercises.indexOf(ex)+delta+totalCount)%totalCount]?.id)}
                locked={!!logsQuery.data?.some(row => row.plan_exercise_id === ex.id)}
                swap={() => void handleSwap(ex.id)}/> : <ExerciseCard
                exercise={ex}
                completed={completedIds.has(ex.id)}
                initialReps={initReps}
                initialWeightKg={initWeight}
                swapping={swappingId === ex.id}
                onTick={(r, w) => void handleCompleteExercise(ex.id, ex.sets, r, w, true)}
                onSaveDetails={(r, w) => void handleCompleteExercise(ex.id, ex.sets, r, w, false)}
                onSwap={() => void handleSwap(ex.id)}
                locked={logsQuery.data?.some(row => row.plan_exercise_id === ex.id)}
              />}
              <SetLog key={ex.exercise_id + String(focused)} date={selectedDate} open={focused} exercise={ex} previous={prevWeight}
                busy={logWorkout.isPending}
                history={(logsQuery.data ?? []).filter(row => row.exercise_id === ex.exercise_id && row.date < selectedDate && row.date >= addDaysIso(selectedDate,-90))}
                rows={(logsQuery.data ?? []).filter(row => row.plan_exercise_id === ex.id && row.date === selectedDate)}
                undo={id => undoSet.mutate(id,{onSuccess: () => {clock.start(null); setFeedback(null);}})}
                save={(n,r,w) => void handleCompleteExercise(ex.id,n,r,w,true)}/>
              {focused && existingLog && <button className="next-move" onClick={() => {
                const next = dayExercises.find(item => !completedIds.has(item.id));
                if (next) setFocusId(next.id);
                else setParams({day:String(selectedWeekday)});
                window.scrollTo(0,0);
              }}>{doneCount === totalCount ? "View workout summary" : "Next exercise"} →</button>}
              </fieldset>
            );
          })}
        </div>
      )}
    </div>
  );
}
