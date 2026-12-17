import { AnimatePresence, motion } from "framer-motion";
import type { RecommendedMealSlotResponse } from "../api/client";
import { Button, Card } from "../ui";

import { SportArt } from "./SportArt";
import { useAuth } from "../lib/authContext";
import { useState } from "react";

export interface MealCardProps {
  meal: RecommendedMealSlotResponse;
  eaten: boolean;
  swapping: boolean;
  logging: boolean;
  onToggleLog: () => void;
  onSwap: () => void;
}

const SLOT_LABELS: Record<RecommendedMealSlotResponse["slot"], string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  snack: "Snack",
  dinner: "Dinner",
};

export function MealCard({
  meal,
  eaten,
  swapping,
  logging,
  onToggleLog,
  onSwap,
}: MealCardProps) {
  const {user} = useAuth();
  const storageKey = `lifted.favourites.${user?.id}.${meal.slot}`;
  const [saved,setSaved] = useState<string[]>(() => {
    try {
      const list:unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(list) ? list.filter((value): value is string => typeof value === "string") : [];
    } catch { return []; }
  });
  const favorite = saved.includes(meal.meal_name);
  return (
    <Card variant={eaten ? "lime" : "white"} className="p-4">
      <div className="dish-header">
        <SportArt kind="meal"/>
        <button type="button" aria-pressed={favorite} aria-label={favorite ? "Remove favourite" : "Save favourite on this device"}
          onClick={() => {
            const next = favorite ? saved.filter(value => value !== meal.meal_name) : [...saved,meal.meal_name];
            setSaved(next);
            localStorage.setItem(storageKey, JSON.stringify(next));
          }}><span aria-hidden="true">{favorite ? "♥" : "♡"}</span></button>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${meal.slot}:${meal.meal_name}`}
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          transition={{ duration: 0.2 }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="inline-flex rounded-full bg-coral px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-ink">
                {SLOT_LABELS[meal.slot]}
              </span>
              <h2 className="mt-1.5 font-display text-lg font-extrabold leading-snug text-ink">
                {meal.meal_name}
              </h2>
              <p className="mt-1 text-sm font-bold text-ink/85">
                {meal.kcal} kcal · {meal.protein_g} g protein
              </p>
              {meal.items.length > 0 ? (
                <p className="mt-1 text-xs font-semibold text-ink/75">
                  {meal.items
                    .map((item) => `${item.name} × ${item.servings}`)
                    .join(" · ")}
                </p>
              ) : null}
            </div>

            <Button
              variant="ghost"
              aria-label={`Swap ${SLOT_LABELS[meal.slot]}`}
              loading={swapping}
              disabled={eaten || logging}
              onClick={onSwap}
              className="shrink-0 px-3.5 text-xs"
            >
              Swap
            </Button>
          </div>

          <div className="mt-4">
            <Button
              variant={eaten ? "primary" : "accent"}
              fullWidth
              aria-pressed={eaten}
              disabled={logging}
              onClick={onToggleLog}
            >
              {eaten ? "Eaten" : "Log it"}
            </Button>
          </div>
        </motion.div>
      </AnimatePresence>
    </Card>
  );
}
