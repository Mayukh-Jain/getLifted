import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import type { PlanExerciseResponse } from "../api/client";
import { Button, Card, MOTION } from "../ui";

export interface ExerciseCardProps {
  exercise: PlanExerciseResponse;
  completed: boolean;
  initialReps: number;
  initialWeightKg: number;
  locked?: boolean;
  swapping: boolean;
  onTick: (reps: number, weightKg: number) => void;
  onSwap: () => void;
  onSaveDetails: (reps: number, weightKg: number) => void;
}

function formatMuscle(raw: string): string {
  return raw.replace(/_/g, " ");
}

export function ExerciseCard({
  exercise,
  completed,
  initialReps,
  initialWeightKg,
  swapping,
  locked,
  onTick,
  onSwap,
  onSaveDetails,
}: ExerciseCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [reps, setReps] = useState<string>(String(initialReps));
  const [weightKg, setWeightKg] = useState<string>(String(initialWeightKg));

  useEffect(() => {
    setReps(String(initialReps));
  }, [initialReps, exercise.id]);

  useEffect(() => {
    setWeightKg(String(initialWeightKg));
  }, [initialWeightKg, exercise.id]);

  const parsedReps = Math.max(0, Math.round(Number(reps) || 0));
  const parsedWeight = Math.max(0, Number(weightKg) || 0);

  return (
    <Card variant={completed ? "lime" : "white"} className="p-4">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={exercise.exercise_id}
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          transition={{ duration: 0.2 }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <motion.button
                type="button"
                role="checkbox"
                aria-checked={completed}
                aria-label={`Mark ${exercise.name} complete`}
                onClick={() => onTick(parsedReps, parsedWeight)}
                whileTap={{ scale: MOTION.pressScale }}
                transition={{ duration: MOTION.pressDuration }}
                className={`mt-0.5 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  completed
                    ? "border-ink bg-ink text-lime"
                    : "border-ink/30 bg-canvas text-transparent hover:border-ink/60"
                }`}
              >
                {completed ? (
                  <motion.svg
                    key="done-tick"
                    initial={{ scale: 0.6 }}
                    animate={{ scale: [0.6, 1.18, 1] }}
                    transition={{ duration: MOTION.popDuration }}
                    viewBox="0 0 16 16"
                    className="h-5 w-5 fill-none stroke-current"
                    strokeWidth="2.5"
                    aria-hidden="true"
                  >
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </motion.svg>
                ) : (
                  <span aria-hidden="true" className="h-3 w-3 rounded-full" />
                )}
              </motion.button>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-sky px-2.5 py-0.5 text-[11px] font-extrabold capitalize text-ink">
                    {formatMuscle(exercise.muscle_group)}
                  </span>
                  <span className="text-xs font-bold capitalize text-ink/75">
                    {exercise.equipment}
                  </span>
                </div>

                <h2 className="mt-1 font-display text-lg font-extrabold leading-snug text-ink">
                  {exercise.name}
                </h2>

                <p className="mt-0.5 text-sm font-bold text-ink/85">
                  {exercise.sets} sets · {exercise.rep_min}–{exercise.rep_max} reps ·{" "}
                  {exercise.rest_s}s rest
                </p>
              </div>
            </div>

            <Button
              variant="ghost"
              aria-label={`Swap ${exercise.name}`}
              disabled={locked}
              loading={swapping}
              onClick={onSwap}
              className="shrink-0 px-3.5 text-xs"
            >
              Swap
            </Button>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-ink/10 pt-2">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-extrabold text-ink hover:bg-canvas/70 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              <span>{expanded ? "Hide instructions & log" : "Instructions & log set"}</span>
            </button>
            {completed ? (
              <span className="text-xs font-extrabold text-ink">
                {parsedWeight > 0 ? `${parsedWeight} kg × ${parsedReps}` : `${parsedReps} reps`}
              </span>
            ) : null}
          </div>

          {expanded ? (
            <div className="mt-3 flex flex-col gap-3 rounded-2xl bg-canvas p-3.5">
              <p className="text-sm font-semibold leading-relaxed text-ink">
                {exercise.instructions || "Control each rep through a full range of motion."}
              </p>

              <p className="text-sm">Quick completion records one entry for the final set. Use Track individual sets to record each set instead.</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`weight-${exercise.id}`}
                    className="block text-xs font-bold text-ink"
                  >
                    Weight (kg)
                  </label>
                  <input
                    id={`weight-${exercise.id}`}
                    type="number"
                    min={0}
                    max={1000}
                    step="0.5"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-ink/20 bg-white px-3 py-1.5 text-sm font-bold text-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`reps-${exercise.id}`}
                    className="block text-xs font-bold text-ink"
                  >
                    Reps
                  </label>
                  <input
                    id={`reps-${exercise.id}`}
                    type="number"
                    min={0}
                    max={200}
                    value={reps}
                    onChange={(e) => setReps(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-ink/20 bg-white px-3 py-1.5 text-sm font-bold text-ink"
                  />
                </div>
              </div>

              <Button
                variant="primary"
                fullWidth
                onClick={() => onSaveDetails(parsedReps, parsedWeight)}
              >
                Save set
              </Button>
            </div>
          ) : null}
        </motion.div>
      </AnimatePresence>
    </Card>
  );
}
