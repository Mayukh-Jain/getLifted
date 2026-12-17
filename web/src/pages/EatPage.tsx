import {Fuel} from "../components/Fuel";
import {useDevice} from "../hooks/useDevice";
import { Nutrition } from "../components/Nutrition";
import { MealHistory } from "../components/MealHistory";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type {
  DietType,
  MealLogResponse,
  MealSlot,
  RecommendedMealSlotResponse,
} from "../api/client";
import { MealCard } from "../components/MealCard";
import {
  useCreateMeal,
  useDeleteMeal,
  useMealAlternatives,
  useMeals,
  useProfile,
  useRecommendations,
  useTargets,
} from "../hooks";
import { useAuth } from "../lib/authContext";
import { Button, Card, Chip, Toast, triggerConfetti } from "../ui";

const DIET_CHIPS: ReadonlyArray<{ value: DietType; label: string }> = [
  { value: "veg", label: "Veg" },
  { value: "egg", label: "Egg" },
  { value: "any", label: "Any" },
];

import { todayIso } from "../lib/calendar";

function roundHalfServing(raw: number): number {
  const clamped = Math.max(0.5, Math.min(4.0, raw));
  return Math.round(clamped * 2) / 2;
}

export function EatPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const today = todayIso();
  const [filters,update]=useDevice("fuel",{pantry:"",exclude:"",budget:false});

  const profileQuery = useProfile();
  const targetsQuery = useTargets();
  const mealsQuery = useMeals(today);
  const createMeal = useCreateMeal(today);
  const deleteMeal = useDeleteMeal(today);
  const fetchAlternatives = useMealAlternatives();

  const profileDiet = profileQuery.data?.profile.diet;
  const [selectedDiet, setSelectedDiet] = useState<DietType | undefined>(profileDiet);

  useEffect(() => {
    if (profileDiet && selectedDiet === undefined) {
      setSelectedDiet(profileDiet);
    }
  }, [profileDiet, selectedDiet]);

  const activeDiet: DietType = selectedDiet ?? profileDiet ?? "any";
  const recsQuery = useRecommendations(activeDiet);

  const [swappingSlot, setSwappingSlot] = useState<MealSlot | null>(null);
  const [swappedHistory, setSwappedHistory] = useState<Record<string, string[]>>({});
  const [toastInfo, setToastInfo] = useState<{
    tone: "success" | "warning" | "info";
    title: string;
    description: string;
  } | null>(null);

  const loggedMealsBySlot = useMemo(() => {
    const map = new Map<MealSlot, MealLogResponse>();
    for (const meal of mealsQuery.data ?? []) {
      if(recsQuery.data?.some(r=>r.slot===meal.slot && r.meal_name===meal.description))map.set(meal.slot, meal);
    }
    return map;
  }, [mealsQuery.data,recsQuery.data]);

  const eatenKcal = useMemo(
    () => (mealsQuery.data ?? []).reduce((sum, m) => sum + m.kcal, 0),
    [mealsQuery.data]
  );
  const eatenProtein = useMemo(
    () =>
      Math.round(
        (mealsQuery.data ?? []).reduce((sum, m) => sum + m.protein_g, 0) * 10
      ) / 10,
    [mealsQuery.data]
  );

  if (targetsQuery.isPending || recsQuery.isPending) {
    return (
      <Card variant="white">
        <p className="text-sm font-bold text-ink" role="status">
          Loading your meal plan…
        </p>
      </Card>
    );
  }

  if (targetsQuery.isError || recsQuery.isError) {
    const errorMsg =
      targetsQuery.error?.message ?? recsQuery.error?.message ?? "Could not load meals.";
    return (
      <>
      <Card variant="coral">
        <h1 className="text-xl font-extrabold text-ink">Could not load meals</h1>
        <p className="mt-2 text-sm font-semibold text-ink">{errorMsg}</p>
        <div className="mt-4">
          <Button
            variant="primary"
            onClick={() => {
              void targetsQuery.refetch();
              void recsQuery.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      </Card>
      <MealHistory targets={targetsQuery.data}/>
      </>
    );
  }

  const targets = targetsQuery.data;
  const recommendations = recsQuery.data ?? [];

  if (!targets || recommendations.length === 0) {
    return (
      <>
      <Card variant="white">
        <span className="inline-flex rounded-full bg-coral px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Eat
        </span>
        <h1 className="mt-3 text-2xl font-extrabold text-ink">No meal ideas yet</h1>
        <p className="mt-2 text-sm font-semibold text-ink/80">
          Make sure your profile targets and food catalog are loaded, then refresh.
        </p>
        <div className="mt-4">
          <Button
            variant="accent"
            fullWidth
            onClick={() => {
              void targetsQuery.refetch();
              void recsQuery.refetch();
            }}
          >
            Refresh meals
          </Button>
        </div>
      </Card>
      <MealHistory targets={targetsQuery.data}/>
      </>
    );
  }

  const kcalLeft = Math.round(targets.kcal) - Math.round(eatenKcal);
  const proteinLeft = Math.max(
    0,
    Math.round((targets.protein_g - eatenProtein) * 10) / 10
  );

  const handleToggleMeal = async (meal: RecommendedMealSlotResponse) => {
    setToastInfo(null);
    const existing = loggedMealsBySlot.get(meal.slot);
    if (existing) {
      try {
        await deleteMeal.mutateAsync(existing.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not undo meal.";
        setToastInfo({ tone: "warning", title: "Undo failed", description: msg });
      }
      return;
    }

    if (meal.items.length === 0) return;

    try {
      await createMeal.mutateAsync({
        payload: {
          date: today,
          slot: meal.slot,
          items: meal.items.map((item) => ({
            food_id: item.food_id,
            servings: item.servings,
          })),
          description: meal.meal_name,
          confirmed: true,
        },
        optimisticTotals: {
          kcal: meal.kcal,
          protein_g: meal.protein_g,
          carbs_g: meal.carbs_g,
          fat_g: meal.fat_g,
          items: meal.items.map((item) => ({
            food_id: item.food_id,
            name: item.name,
            serving: item.serving,
            servings: item.servings,
            kcal: item.kcal,
            protein_g: item.protein_g,
            carbs_g: item.carbs_g,
            fat_g: item.fat_g,
          })),
        },
      });
      triggerConfetti("meal_saved");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save meal.";
      setToastInfo({ tone: "warning", title: "Save failed", description: msg });
    }
  };

  const handleSwapSlot = async (meal: RecommendedMealSlotResponse) => {
    setSwappingSlot(meal.slot);
    setToastInfo(null);
    const currentNames = meal.items.map((item) => item.name);
    const prevExcluded = swappedHistory[meal.slot] ?? [];
    const excludeNames = Array.from(new Set([...prevExcluded, ...currentNames]));

    try {
      let options = await fetchAlternatives.mutateAsync({
        slot: meal.slot,
        diet: activeDiet,
        excludeNames,
      });
      if (options.length === 0) {
        options = await fetchAlternatives.mutateAsync({
          slot: meal.slot,
          diet: activeDiet,
          excludeNames: currentNames,
        });
      }
      const pick = options[0];
      if (!pick) {
        setToastInfo({
          tone: "info",
          title: "No other options",
          description: "No more swap alternatives match this diet right now.",
        });
        return;
      }

      const servings = roundHalfServing(meal.kcal / Math.max(pick.kcal, 1));
      const nextKcal = Math.round(pick.kcal * servings);
      const nextProtein = Math.round(pick.protein_g * servings * 10) / 10;
      const nextCarbs = Math.round(pick.carbs_g * servings * 10) / 10;
      const nextFat = Math.round(pick.fat_g * servings * 10) / 10;

      const updatedSlot: RecommendedMealSlotResponse = {
        slot: meal.slot,
        meal_name: pick.name,
        kcal: nextKcal,
        protein_g: nextProtein,
        carbs_g: nextCarbs,
        fat_g: nextFat,
        items: [
          {
            food_id: pick.food_id,
            name: pick.name,
            serving: pick.serving,
            servings,
            kcal: nextKcal,
            protein_g: nextProtein,
            carbs_g: nextCarbs,
            fat_g: nextFat,
          },
        ],
      };

      queryClient.setQueryData<RecommendedMealSlotResponse[]>(
        ["recommendations", user?.id, activeDiet],
        (prev) =>
          (prev ?? []).map((entry) =>
            entry.slot === meal.slot ? updatedSlot : entry
          )
      );
      setSwappedHistory((prev) => ({
        ...prev,
        [meal.slot]: [...excludeNames, pick.name],
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not swap meal.";
      setToastInfo({ tone: "warning", title: "Swap failed", description: msg });
    } finally {
      setSwappingSlot(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card variant="white" className="p-5 daily-fuel">
        {mealsQuery.isPending ? <p role="status">Loading daily nutrition…</p> :
          mealsQuery.isError ? <p role="alert">Today’s totals are unavailable. <button className="min-h-11 underline" onClick={()=>void mealsQuery.refetch()}>Retry</button></p> : <>
        <h1 className="sr-only">{Math.abs(kcalLeft)} kcal {kcalLeft < 0 ? "over" : "left"}</h1>
        <h2>Daily nutrition</h2>
        <Nutrition expanded meals={mealsQuery.data ?? []} targets={targets}/>
        <p className="text-sm font-bold">{proteinLeft} g protein left today</p>
        </>}
      </Card>

      {mealsQuery.data && <Fuel diet={activeDiet} meals={mealsQuery.data} targets={targets} filters={filters} update={update}/>}
      <MealHistory targets={targets} todayShown/>
      <div role="group" aria-label="Diet filter" className="flex flex-wrap gap-2">
        {DIET_CHIPS.map((chip) => (
          <Chip
            key={chip.value}
            selected={activeDiet === chip.value}
            onToggle={() => setSelectedDiet(chip.value)}
          >
            {chip.label}
          </Chip>
        ))}
      </div>

      {toastInfo ? (
        <Toast
          open
          tone={toastInfo.tone}
          title={toastInfo.title}
          description={toastInfo.description}
          onClose={() => setToastInfo(null)}
        />
      ) : null}

      <div className="flex flex-col gap-3">
        {!filters.exclude.trim() && recommendations.map((meal) => (
          <MealCard
            key={meal.slot}
            meal={meal}
            eaten={loggedMealsBySlot.has(meal.slot)}
            swapping={swappingSlot === meal.slot}
            logging={createMeal.isPending || deleteMeal.isPending}
            onToggleLog={() => void handleToggleMeal(meal)}
            onSwap={() => void handleSwapSlot(meal)}
          />
        ))}
      </div>

      <p className="rounded-2xl bg-white/80 px-4 py-3 text-center text-xs font-bold text-ink/80">
        Meal targets and nutrition figures are estimates, not medical advice.
      </p>
    </div>
  );
}
