import {Measurements} from "../components/Measurements";
import {Weekly} from "../components/Weekly";
import { todayIso as todayLocalIso, addDaysIso } from "../lib/calendar";
import { Activity } from "../components/Activity";
import { LiftHistory } from "../components/LiftHistory";
import { weekSummary } from "../lib/week";
import { motion } from "framer-motion";
import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { FlameIcon } from "../components/FlameIcon";
import { WeightLineChart } from "../components/WeightLineChart";
import { useAddWeight, usePlan, useProgress, useWorkoutLogs } from "../hooks/usePlan";
import { Button, Card, MOTION, Toast } from "../ui";

function formatWeight(weightKg: number): string {
  return Number.isInteger(weightKg) ? String(weightKg) : weightKg.toFixed(1);
}

export function ProgressPage() {
  const progressQuery = useProgress();
  const planQuery = usePlan();
  const plan = planQuery.data ?? null;

  const weekStart = plan?.week_start;
  const weekEnd = weekStart ? addDaysIso(weekStart, 6) : undefined;
  const logsQuery = useWorkoutLogs(weekStart, weekEnd);
  const addWeight = useAddWeight();

  const [period,setPeriod] = useState(0);
  const [historyId,setHistoryId] = useState<string>();
  const [addingWeight, setAddingWeight] = useState(() => new URLSearchParams(window.location.search).has("weight"));
  const [weightInput, setWeightInput] = useState<string>("");
  const [dateInput, setDateInput] = useState<string>(() => todayLocalIso());
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    tone: "success" | "warning";
    title: string;
    description: string;
  } | null>(null);

  const fallbackWeekly = useMemo(() => {
    if (!plan) {
      return { trained: 0, planned: 0 };
    }
    const plannedDays = plan.days.filter((day) => day.kind !== "rest");
    const trained = weekSummary(plan, logsQuery.data ?? []).filter(day => day.state === "Completed").length;
    return { trained, planned: plannedDays.length };
  }, [plan, logsQuery.data]);

  const progress = progressQuery.data;

  const handleOpenAddWeight = () => {
    const latest = progress?.weights[progress.weights.length - 1];
    setWeightInput(latest ? String(latest.weight_kg) : "");
    setDateInput(todayLocalIso());
    setFormError(null);
    setAddingWeight(true);
  };

  const handleSubmitWeight = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const parsedWeight = Number(weightInput);
    if (!Number.isFinite(parsedWeight) || parsedWeight < 30 || parsedWeight > 300) {
      setFormError("Enter a bodyweight between 30 and 300 kg.");
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      setFormError("Pick a valid date.");
      return;
    }

    try {
      const saved = await addWeight.mutateAsync({
        date: dateInput,
        weight_kg: Number(parsedWeight.toFixed(1)),
      });
      setAddingWeight(false);
      setToast({
        tone: "success",
        title: "Weight saved",
        description: `Logged ${saved.weight_kg.toFixed(1)} kg for ${saved.date}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save weight entry.";
      setFormError(msg);
    }
  };

  if (progressQuery.isPending) {
    return (
      <Card variant="white">
        <p className="text-sm font-bold text-ink" role="status">
          Loading your progress…
        </p>
      </Card>
    );
  }

  if (progressQuery.isError) {
    return (
      <Card variant="coral">
        <h1 className="text-xl font-extrabold text-ink">Could not load your progress</h1>
        <p className="mt-2 text-sm font-semibold text-ink">{progressQuery.error.message}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void progressQuery.refetch()}>
            Try again
          </Button>
          <Link
            to="/plan"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border-2 border-ink/20 bg-white px-5 text-sm font-extrabold text-ink hover:bg-canvas focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            Back to plan
          </Link>
        </div>
      </Card>
    );
  }

  if (!progress) {
    return null;
  }

  const weights = progress.weights.filter(entry => !period || entry.date >= addDaysIso(todayLocalIso(),1-period));
  const streakDays = progress.streak_days;
  const daysPlanned =
    progress.weekly_days_planned > 0 ? progress.weekly_days_planned : fallbackWeekly.planned;
  const daysTrained =
    progress.weekly_days_planned > 0 ? progress.weekly_days_trained : fallbackWeekly.trained;
  const completionPct =
    daysPlanned > 0 ? Math.min(100, Math.round((daysTrained / daysPlanned) * 100)) : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/plan"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border-2 border-ink/15 bg-white px-4 text-sm font-extrabold text-ink transition-colors hover:bg-sky/40 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-4 w-4 fill-none stroke-current"
            strokeWidth="2.4"
            aria-hidden="true"
          >
            <path d="M10 3.5L5.5 8L10 12.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>Back to plan</span>
        </Link>
        <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Progress
        </span>
      </div>

      {toast ? (
        <Toast
          open
          tone={toast.tone}
          title={toast.title}
          description={toast.description}
          onClose={() => setToast(null)}
        />
      ) : null}

      <Card variant="white" className="p-5 scoreboard streak-board">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">
              Your streak
            </h1>
            <p className="mt-1 text-sm font-semibold text-ink/80">
              {streakDays > 0
                ? "Consecutive planned training days completed."
                : "Finish your first workout to start a streak."}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 rounded-3xl bg-coral/40 px-4 py-3">
            <FlameIcon className="h-8 w-8 shrink-0 text-ink" />
            <div className="text-right">
              <p className="font-display text-2xl font-extrabold leading-none text-ink">
                {streakDays}
              </p>
              <p className="mt-0.5 text-xs font-extrabold uppercase tracking-wide text-ink/80">
                {streakDays === 1 ? "day" : "days"}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 border-t border-ink/10 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-ink">Weekly completion</h2>
            <span className="text-sm font-extrabold text-violet">
              {daysPlanned > 0
                ? `${daysTrained} of ${daysPlanned} days trained`
                : "No plan yet"}
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Weekly completion"
            aria-valuemin={0}
            aria-valuemax={Math.max(daysPlanned, 1)}
            aria-valuenow={daysTrained}
            className="mt-2.5 h-4 w-full overflow-hidden rounded-full bg-canvas"
          >
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${completionPct}%` }}
              transition={{ duration: MOTION.ringDuration, ease: "easeOut" }}
              className="h-full rounded-full bg-violet"
            />
          </div>

          <p className="mt-2 text-xs font-semibold text-ink/75">
            {daysPlanned === 0
              ? "Generate your weekly plan to track weekly workouts."
              : daysTrained === 0
                ? "Each completed workout fills this bar."
                : `${completionPct}% of this week's planned training days done.`}
          </p>
        </div>
      </Card>

      <Weekly/>
      <Measurements/>
      <Activity trained={daysTrained} planned={daysPlanned} streak={streakDays}/>
      {plan && <Card variant="white" className="p-5">
        <h2 className="text-xl font-bold">Training calendar</h2>
        {logsQuery.isPending ? <p role="status">Loading sets…</p> : logsQuery.isError ?
          <button className="min-h-11" onClick={() => void logsQuery.refetch()}>Retry calendar</button> :
          weekSummary(plan, logsQuery.data).map((day,index) =>
            <Link key={day.date} className="calendar-row" to={`/plan?day=${plan.days[index]?.weekday ?? index}`}>
              <time dateTime={day.date}>
                {new Date(day.date + "T12:00:00").toLocaleDateString(undefined,{weekday:"short"})}
                <b>{Number(day.date.slice(-2))}</b>
              </time>
              <div><strong>{day.title}</strong>
                <p data-status={day.state}>{day.state}{day.volume > 0 && ` · ${day.volume.toLocaleString()} kg logged`}</p>
              </div>
              <span aria-hidden="true">↗</span>
            </Link>)}
        <p className="mt-3 text-xs">Volume counts recorded weight × reps only. Quick completion counts one entry.</p>
      </Card>}
      <Card variant="white" className="p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-ink">Bodyweight</h2>
            <p className="text-xs font-semibold text-ink/75">
              Track trend over time
            </p>
          </div>

          <Button
            variant="accent"
            onClick={handleOpenAddWeight}
            aria-expanded={addingWeight}
          >
            Add weight
          </Button>
        </div>

        {addingWeight ? (
          <form
            onSubmit={(e) => void handleSubmitWeight(e)}
            noValidate
            className="mt-4 flex flex-col gap-3 rounded-2xl bg-canvas p-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="weight-kg-input"
                  className="block text-xs font-extrabold uppercase tracking-wide text-ink/75"
                >
                  Weight (kg)
                </label>
                <input
                  id="weight-kg-input"
                  type="number"
                  step="0.1"
                  min={30}
                  max={300}
                  inputMode="decimal"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  placeholder="74.5"
                  className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-ink/20 bg-white px-3 text-sm font-bold text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
                />
              </div>

              <div>
                <label
                  htmlFor="weight-date-input"
                  className="block text-xs font-extrabold uppercase tracking-wide text-ink/75"
                >
                  Date
                </label>
                <input
                  id="weight-date-input"
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-ink/20 bg-white px-3 text-sm font-bold text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
                />
              </div>
            </div>

            {formError ? (
              <p role="alert" className="text-xs font-extrabold text-ink">
                {formError}
              </p>
            ) : null}

            <div className="flex gap-2">
              <Button type="submit" variant="primary" loading={addWeight.isPending}>
                Save weight
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setAddingWeight(false);
                  setFormError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}

        <div className="mt-4">
          <div className="periods">{[30,90,365,0].map((n,i) => <button key={n} aria-pressed={period===n} onClick={() => setPeriod(n)}>{["30D","90D","1Y","All"][i]}</button>)}</div>
          {weights.length === 0 ? (
            <div className="rounded-2xl bg-canvas p-4">
              <p className="text-sm font-bold text-ink">No bodyweight entries yet</p>
              <p className="mt-1 text-xs font-semibold text-ink/80">
                Tap Add weight above to log today&apos;s weight and start your chart.
              </p>
            </div>
          ) : (
            <WeightLineChart key={period} entries={weights} />
          )}
        </div>
      </Card>

      <Card variant="white" className="p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-ink">
              Exercise weights
            </h2>
            <p className="text-xs font-semibold text-ink/75">
              Last logged weight and next progression target
            </p>
          </div>
        </div>

        {progress.last_logged_weights.length === 0 ? (
          <div className="mt-4 rounded-2xl bg-canvas p-4">
            <p className="text-sm font-bold text-ink">No lifts logged yet</p>
            <p className="mt-1 text-xs font-semibold text-ink/80">
              Complete an exercise in Workout with your weight and reps to track
              progression here.
            </p>
          </div>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {progress.last_logged_weights.map((item) => {
              const equipment = plan?.days.flatMap(day => day.exercises)
                .find(ex => ex.exercise_id === item.exercise_id)?.equipment;
              const nextWeight = Number((item.weight_kg + 2.5).toFixed(1));
              return (
                <li
                  key={item.exercise_id}
                  className="rounded-2xl border-2 border-ink/10 bg-canvas p-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex rounded-full bg-sky px-2.5 py-0.5 text-[11px] font-extrabold capitalize text-ink">
                        {item.muscle_group.replace(/_/g, " ")}
                      </span>
                      <h3 className="mt-1 font-display text-base font-extrabold text-ink">
                        {item.exercise_name}
                      </h3>
                      <p className="mt-0.5 text-xs font-semibold text-ink/75">
                        Last logged {item.date}
                        {item.rep_min && item.rep_max
                          ? ` · Target ${item.rep_min}–${item.rep_max} reps`
                          : ""}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="font-display text-lg font-extrabold text-ink">
                        {item.weight_kg > 0
                          ? `${formatWeight(item.weight_kg)} kg`
                          : "Bodyweight"}
                      </p>
                      <p className="text-xs font-bold text-ink/80">{item.reps} reps</p>
                    </div>
                  </div>

                  <button className="block min-h-11 font-bold underline" aria-expanded={historyId === item.exercise_id} onClick={() => setHistoryId(historyId === item.exercise_id ? undefined : item.exercise_id)}>
                    {historyId === item.exercise_id ? "Hide history" : "View lift history"}
                  </button>
                  {historyId === item.exercise_id && <LiftHistory id={item.exercise_id} name={item.exercise_name}/>}
                  {item.hit_top_rep_range && item.weight_kg > 0 ? (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-ink">
                      <svg
                        viewBox="0 0 16 16"
                        className="h-3.5 w-3.5 fill-none stroke-current"
                        strokeWidth="2.4"
                        aria-hidden="true"
                      >
                        <path
                          d="M8 12.5V3.5M8 3.5L4.5 7M8 3.5L11.5 7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>
                        {equipment === "barbell"
                          ? `Suggested: +2.5 kg (${formatWeight(nextWeight)} kg next time)`
                          : "You reached your rep target. Consider the smallest available increase."}
                      </span>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
