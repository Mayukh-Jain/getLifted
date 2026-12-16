import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExerciseCard } from "../components/ExerciseCard";
import { FlameIcon } from "../components/FlameIcon";
import { RestTimerBar } from "../components/RestTimerBar";
import {
  useLogWorkout,
  usePlan,
  useProgress,
  useRegeneratePlan,
  useSwapExercise,
  useWorkoutLogs,
} from "../hooks/usePlan";
import { Button, Card, ProgressRing, Toast, triggerConfetti } from "../ui";

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const CELEBRATED_STORAGE_KEY = "getlifted.celebratedDays";

const DAY_TITLES: Record<string, string> = {
  full: "Full Body",
  upper: "Upper Body",
  lower: "Lower Body",
  push: "Push Day",
  pull: "Pull Day",
  legs: "Leg Day",
  rest: "Rest Day",
};

function todayWeekdayIndex(): number {
  return (new Date().getDay() + 6) % 7;
}

function addDaysIso(isoDate: string, offsetDays: number): string {
  const parts = isoDate.split("-").map(Number);
  const year = parts[0] ?? 2026;
  const month = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  const d = new Date(Date.UTC(year, month, day + offsetDays));
  return d.toISOString().slice(0, 10);
}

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
  const planQuery = usePlan();
  const plan = planQuery.data ?? null;

  const weekStart = plan?.week_start;
  const weekEnd = weekStart ? addDaysIso(weekStart, 6) : undefined;

  const logsQuery = useWorkoutLogs(weekStart, weekEnd);
  const progressQuery = useProgress();
  const logWorkout = useLogWorkout();
  const swapExercise = useSwapExercise();
  const regeneratePlan = useRegeneratePlan();

  const [selectedWeekday, setSelectedWeekday] = useState<number>(() => todayWeekdayIndex());
  const [restSeconds, setRestSeconds] = useState<number | null>(null);
  const [swappingId, setSwappingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning";
    title: string;
    description: string;
  } | null>(null);

  useEffect(() => {
    if (restSeconds === null || restSeconds <= 0) {
      return undefined;
    }
    const timerId = window.setInterval(() => {
      setRestSeconds((prev) => {
        if (prev === null || prev <= 1) {
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [restSeconds]);

  const logsByExerciseAndDate = useMemo(() => {
    const map = new Map<string, { reps: number; weight_kg: number }>();
    for (const log of logsQuery.data ?? []) {
      map.set(`${log.plan_exercise_id}:${log.date}`, {
        reps: log.reps,
        weight_kg: log.weight_kg,
      });
    }
    return map;
  }, [logsQuery.data]);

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
            onClick={() => void regeneratePlan.mutateAsync()}
          >
            Generate my plan
          </Button>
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
  const isToday = activeDay.weekday === todayWeekdayIndex();
  const workoutTitle = DAY_TITLES[activeDay.kind] ?? "Workout";

  const dayExercises = activeDay.exercises;
  const completedIds = new Set(
    dayExercises
      .filter((ex) => logsByExerciseAndDate.has(`${ex.id}:${selectedDate}`))
      .map((ex) => ex.id)
  );
  const doneCount = completedIds.size;
  const totalCount = dayExercises.length;

  const handleCompleteExercise = async (
    planExerciseId: string,
    sets: number,
    reps: number,
    weightKg: number,
    startRestTimer: boolean
  ) => {
    const wasAlreadyDone = completedIds.has(planExerciseId);
    const willCompleteDay =
      !wasAlreadyDone && totalCount > 0 && doneCount + 1 >= totalCount;
    const celebrationKey = `${plan.id}:${selectedDate}`;

    if (willCompleteDay && !hasCelebratedDay(celebrationKey)) {
      markCelebratedDay(celebrationKey);
      triggerConfetti("workout_completed");
      setFeedback({
        tone: "success",
        title: "Workout complete!",
        description: "Every move is done for today. Great work!",
      });
      setRestSeconds(null);
    } else if (startRestTimer) {
      setRestSeconds(90);
    }

    try {
      await logWorkout.mutateAsync({
        plan_exercise_id: planExerciseId,
        date: selectedDate,
        set_no: sets,
        reps,
        weight_kg: weightKg,
      });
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
    <div className="flex flex-col gap-4">
      <Card variant="white" className="p-5">
        <div className="flex items-center justify-between gap-4">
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
      </Card>

      <nav aria-label="Week days" className="grid grid-cols-7 gap-1.5">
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
              onClick={() => setSelectedWeekday(day.weekday)}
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
      </nav>

      <RestTimerBar
        remainingSeconds={restSeconds}
        onSkip={() => setRestSeconds(null)}
      />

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
          {dayExercises.map((ex) => {
            const existingLog = logsByExerciseAndDate.get(`${ex.id}:${selectedDate}`);
            const prevWeight = lastWeightByExerciseId.get(ex.exercise_id);
            const initReps = existingLog?.reps ?? prevWeight?.reps ?? ex.rep_min;
            const initWeight = existingLog?.weight_kg ?? prevWeight?.weight_kg ?? 0;

            return (
              <ExerciseCard
                key={ex.id}
                exercise={ex}
                completed={completedIds.has(ex.id)}
                initialReps={initReps}
                initialWeightKg={initWeight}
                swapping={swappingId === ex.id}
                onTick={(r, w) => void handleCompleteExercise(ex.id, ex.sets, r, w, true)}
                onSaveDetails={(r, w) => void handleCompleteExercise(ex.id, ex.sets, r, w, false)}
                onSwap={() => void handleSwap(ex.id)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
