import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { FoodAlternativeResponse, MealSlot } from "../api/client";
import { useAnalyzeMeal, useCreateMeal, useFoodSearch } from "../hooks";
import { compressImageUnderLimit } from "../lib/imageCompression";
import { Button, Card, Chip, Stepper, Toast, triggerConfetti } from "../ui";

interface DraftMealItem {
  localId: string;
  matched: boolean;
  foodId: string | null;
  name: string;
  serving: string | null;
  servings: number;
  baseKcal: number;
  baseProteinG: number;
  baseCarbsG: number;
  baseFatG: number;
}

const SLOT_OPTIONS: ReadonlyArray<{ value: MealSlot; label: string }> = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "snack", label: "Snack" },
  { value: "dinner", label: "Dinner" },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function roundOne(val: number): number {
  return Math.round(val * 10) / 10;
}

export function LogPage() {
  const navigate = useNavigate();
  const today = todayIso();

  const analyzeMeal = useAnalyzeMeal();
  const createMeal = useCreateMeal(today);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [slot, setSlot] = useState<MealSlot>("lunch");
  const [items, setItems] = useState<DraftMealItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [replacingLocalId, setReplacingLocalId] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [errorToast, setErrorToast] = useState<{ title: string; description: string } | null>(
    null
  );

  const foodSearchQuery = useFoodSearch(searchQuery, true);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setErrorToast(null);
    setPhotoPath(null);
    setSelectedFile(file);
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    setErrorToast(null);
    setCompressing(true);

    let uploadFile: File;
    try {
      uploadFile = await compressImageUnderLimit(selectedFile);
    } catch (err) {
      setCompressing(false);
      const msg = err instanceof Error ? err.message : "Could not process photo.";
      setErrorToast({
        title: "Could not prepare photo",
        description: `${msg} You can still search and add foods manually below.`,
      });
      return;
    }
    setCompressing(false);

    try {
      const result = await analyzeMeal.mutateAsync({
        image: uploadFile,
        description: description.trim(),
      });
      setPhotoPath(result.photo_path);
      const mapped: DraftMealItem[] = result.items.map((item, idx) => {
        const s = item.servings > 0 ? item.servings : 1;
        return {
          localId: `analyzed-${Date.now()}-${idx}`,
          matched: item.matched,
          foodId: item.food_id ?? null,
          name: item.matched_food_name ?? item.dish_name,
          serving: item.serving ?? null,
          servings: s,
          baseKcal: item.kcal !== null && item.kcal !== undefined ? item.kcal / s : 0,
          baseProteinG:
            item.protein_g !== null && item.protein_g !== undefined ? item.protein_g / s : 0,
          baseCarbsG:
            item.carbs_g !== null && item.carbs_g !== undefined ? item.carbs_g / s : 0,
          baseFatG: item.fat_g !== null && item.fat_g !== undefined ? item.fat_g / s : 0,
        };
      });
      setItems(mapped);
    } catch {
      setErrorToast({
        title: "Could not read your photo",
        description: "No worries — search and add foods below to log your meal manually.",
      });
    }
  };

  const handleAddOrReplaceFood = (food: FoodAlternativeResponse) => {
    const newItem: DraftMealItem = {
      localId: `food-${food.food_id}-${Date.now()}`,
      matched: true,
      foodId: food.food_id,
      name: food.name,
      serving: food.serving,
      servings: 1,
      baseKcal: food.kcal,
      baseProteinG: food.protein_g,
      baseCarbsG: food.carbs_g,
      baseFatG: food.fat_g,
    };

    if (replacingLocalId) {
      setItems((prev) =>
        prev.map((item) => (item.localId === replacingLocalId ? newItem : item))
      );
      setReplacingLocalId(null);
      setSearchQuery("");
      return;
    }

    setItems((prev) => [...prev, newItem]);
  };

  const handleUpdateServings = (localId: string, nextServings: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, servings: nextServings } : item
      )
    );
  };

  const handleRemoveItem = (localId: string) => {
    setItems((prev) => prev.filter((item) => item.localId !== localId));
    if (replacingLocalId === localId) {
      setReplacingLocalId(null);
    }
  };

  const matchedItems = useMemo(
    () => items.filter((item) => item.matched && item.foodId !== null),
    [items]
  );

  const totals = useMemo(() => {
    let kcal = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;
    for (const item of matchedItems) {
      kcal += Math.round(item.baseKcal * item.servings);
      protein += item.baseProteinG * item.servings;
      carbs += item.baseCarbsG * item.servings;
      fat += item.baseFatG * item.servings;
    }
    return {
      kcal,
      protein_g: roundOne(protein),
      carbs_g: roundOne(carbs),
      fat_g: roundOne(fat),
    };
  }, [matchedItems]);

  const handleSaveMeal = async () => {
    if (matchedItems.length === 0) return;
    setErrorToast(null);

    try {
      await createMeal.mutateAsync({
        payload: {
          date: today,
          slot,
          items: matchedItems.map((item) => ({
            food_id: item.foodId as string,
            servings: item.servings,
          })),
          description:
            description.trim() || matchedItems.map((item) => item.name).join(" + "),
          photo_path: photoPath,
          confirmed: true,
        },
        optimisticTotals: {
          kcal: totals.kcal,
          protein_g: totals.protein_g,
          carbs_g: totals.carbs_g,
          fat_g: totals.fat_g,
          items: matchedItems.map((item) => ({
            food_id: item.foodId as string,
            name: item.name,
            serving: item.serving ?? "1 serving",
            servings: item.servings,
            kcal: Math.round(item.baseKcal * item.servings),
            protein_g: roundOne(item.baseProteinG * item.servings),
            carbs_g: roundOne(item.baseCarbsG * item.servings),
            fat_g: roundOne(item.baseFatG * item.servings),
          })),
        },
      });
      triggerConfetti("meal_saved");
      navigate("/eat");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save meal.";
      setErrorToast({ title: "Save failed", description: msg });
    }
  };

  const isAnalyzing = compressing || analyzeMeal.isPending;

  return (
    <div className="flex flex-col gap-4">
      <Card variant="white" className="p-5">
        <span className="inline-flex rounded-full bg-sky px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink">
          Photo + Note
        </span>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink">
          Log a meal
        </h1>
        <p className="mt-1 text-sm font-semibold text-ink/80">
          Snap a photo or search foods below. Nothing is saved until you press Save meal.
        </p>

        <div className="mt-4 flex flex-col gap-3">
          <div>
            <label htmlFor="meal-photo-input" className="block text-sm font-bold text-ink">
              Meal photo
            </label>
            <input
              id="meal-photo-input"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="mt-1 block min-h-[44px] w-full rounded-2xl border-2 border-dashed border-ink/25 bg-canvas px-3 py-2.5 text-sm font-bold text-ink file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-4 file:py-1.5 file:text-xs file:font-bold file:text-white"
            />
          </div>

          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Selected meal preview"
              className="h-44 w-full rounded-2xl object-cover"
            />
          ) : null}

          <div>
            <label htmlFor="meal-description" className="block text-sm font-bold text-ink">
              Short description
            </label>
            <input
              id="meal-description"
              type="text"
              maxLength={300}
              placeholder="e.g. 2 rotis, dal, and cucumber"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-sm font-semibold text-ink"
            />
          </div>

          <Button
            variant="primary"
            fullWidth
            disabled={!selectedFile || isAnalyzing}
            loading={isAnalyzing}
            onClick={() => void handleAnalyze()}
          >
            {isAnalyzing ? "Looking at your meal…" : "Analyze meal"}
          </Button>
        </div>
      </Card>

      {isAnalyzing ? (
        <Card variant="sky" className="p-4">
          <p className="text-sm font-extrabold text-ink" role="status">
            Looking at your meal…
          </p>
        </Card>
      ) : null}

      {errorToast ? (
        <Toast
          open
          tone="warning"
          title={errorToast.title}
          description={errorToast.description}
          onClose={() => setErrorToast(null)}
        />
      ) : null}

      {items.length > 0 ? (
        <Card variant="white" className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-extrabold text-ink">Meal items</h2>
            <span className="rounded-full bg-lime px-2.5 py-0.5 text-xs font-extrabold text-ink">
              Estimate
            </span>
          </div>

          <div className="mt-3 flex flex-col gap-3">
            {items.map((item) => (
              <div
                key={item.localId}
                className="flex flex-col gap-2 rounded-2xl border-2 border-ink/10 bg-canvas p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="font-display text-base font-extrabold text-ink">
                        {item.name}
                      </h3>
                      {!item.matched ? (
                        <span className="rounded-full bg-coral px-2 py-0.5 text-[11px] font-extrabold text-ink">
                          Unmatched
                        </span>
                      ) : null}
                    </div>
                    {item.matched ? (
                      <p className="mt-0.5 text-xs font-bold text-ink/80">
                        {item.serving} · {Math.round(item.baseKcal * item.servings)} kcal ·{" "}
                        {roundOne(item.baseProteinG * item.servings)} g P
                      </p>
                    ) : (
                      <p className="mt-0.5 text-xs font-semibold text-ink/80">
                        Not in our food list yet — pick a match or remove it.
                      </p>
                    )}
                  </div>

                  <Button
                    variant="ghost"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => handleRemoveItem(item.localId)}
                    className="px-3 text-xs"
                  >
                    Remove
                  </Button>
                </div>

                {item.matched ? (
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink">Servings</span>
                    <Stepper
                      label={`Servings for ${item.name}`}
                      value={item.servings}
                      min={0.5}
                      max={10}
                      step={0.5}
                      onChange={(next) => handleUpdateServings(item.localId, next)}
                    />
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setReplacingLocalId(item.localId);
                      setSearchQuery(item.name);
                    }}
                  >
                    Pick food match
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card variant="white" className="p-5">
        <h2 className="font-display text-xl font-extrabold text-ink">
          {replacingLocalId ? "Pick replacement food" : "Add food"}
        </h2>
        <div className="mt-2">
          <label htmlFor="log-food-search" className="block text-xs font-bold text-ink">
            Search foods
          </label>
          <input
            id="log-food-search"
            type="search"
            placeholder="Search roti, dal, paneer, eggs…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-2xl border-2 border-ink/20 bg-canvas px-4 py-2 text-sm font-semibold text-ink"
          />
        </div>

        <div className="mt-3 flex flex-col gap-2">
          {foodSearchQuery.isPending ? (
            <p className="text-xs font-bold text-ink/80" role="status">
              Searching foods…
            </p>
          ) : foodSearchQuery.isError ? (
            <p className="text-xs font-bold text-ink" role="alert">
              {foodSearchQuery.error.message}
            </p>
          ) : (foodSearchQuery.data ?? []).length === 0 ? (
            <p className="text-xs font-semibold text-ink/80">
              No matching foods found. Try another word.
            </p>
          ) : (
            (foodSearchQuery.data ?? []).slice(0, 6).map((food) => (
              <div
                key={food.food_id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-ink/15 bg-canvas px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-ink">{food.name}</p>
                  <p className="text-xs font-semibold text-ink/80">
                    {food.serving} · {food.kcal} kcal · {food.protein_g} g P
                  </p>
                </div>
                <Button
                  variant="ghost"
                  aria-label={`Add ${food.name}`}
                  onClick={() => handleAddOrReplaceFood(food)}
                  className="shrink-0 px-3 text-xs"
                >
                  {replacingLocalId ? "Use" : "Add"}
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card variant="canvas" className="p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-ink">
            Estimated total
          </h2>
          <span className="rounded-full bg-sky px-2.5 py-0.5 text-xs font-extrabold text-ink">
            Estimate
          </span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2 text-center">
          <div className="rounded-2xl bg-white p-2">
            <p className="font-display text-base font-extrabold text-ink">{totals.kcal}</p>
            <p className="text-[11px] font-bold text-ink/75">kcal</p>
          </div>
          <div className="rounded-2xl bg-white p-2">
            <p className="font-display text-base font-extrabold text-ink">
              {totals.protein_g}g
            </p>
            <p className="text-[11px] font-bold text-ink/75">Protein</p>
          </div>
          <div className="rounded-2xl bg-white p-2">
            <p className="font-display text-base font-extrabold text-ink">
              {totals.carbs_g}g
            </p>
            <p className="text-[11px] font-bold text-ink/75">Carbs</p>
          </div>
          <div className="rounded-2xl bg-white p-2">
            <p className="font-display text-base font-extrabold text-ink">{totals.fat_g}g</p>
            <p className="text-[11px] font-bold text-ink/75">Fat</p>
          </div>
        </div>

        <div className="mt-4">
          <p className="text-xs font-bold text-ink">Meal slot</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {SLOT_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                selected={slot === opt.value}
                onToggle={() => setSlot(opt.value)}
              >
                {opt.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <Button
            variant="accent"
            size="lg"
            fullWidth
            disabled={matchedItems.length === 0 || createMeal.isPending}
            loading={createMeal.isPending}
            onClick={() => void handleSaveMeal()}
          >
            Save meal
          </Button>
        </div>
      </Card>

      <p className="rounded-2xl bg-white/80 px-4 py-3 text-center text-xs font-bold text-ink/80">
        Photo food detection and nutrition figures are estimates, not medical advice.
      </p>
    </div>
  );
}
