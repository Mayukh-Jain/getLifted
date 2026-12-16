"""Deterministic nutrition target calculator and meal recommender (no LLM calls)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
import csv
import io

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_FOODS_CSV = REPO_ROOT / "db" / "seed" / "foods.csv"

MEAL_SLOTS: tuple[str, ...] = ("breakfast", "lunch", "snack", "dinner")

_SLOT_CALORIE_SHARES: dict[str, float] = {
    "breakfast": 0.25,
    "lunch": 0.35,
    "snack": 0.15,
    "dinner": 0.25,
}

_GOAL_ALIASES: dict[str, str] = {
    "strength": "strength",
    "ripped": "ripped",
    "fit": "fit",
    "stay_fit": "fit",
    "stay fit": "fit",
}

_GOAL_ADJUSTMENTS: dict[str, float] = {
    "strength": 0.05,
    "ripped": -0.15,
    "fit": 0.0,
}

_SEX_OFFSETS: dict[str, int] = {
    "male": 5,
    "man": 5,
    "men": 5,
    "m": 5,
    "female": -161,
    "woman": -161,
    "women": -161,
    "f": -161,
    "other": -78,
}

_SEX_CALORIE_FLOORS: dict[str, int] = {
    "male": 1500,
    "man": 1500,
    "men": 1500,
    "m": 1500,
    "female": 1200,
    "woman": 1200,
    "women": 1200,
    "f": 1200,
    "other": 1350,
}

_DIET_ALIASES: dict[str, str] = {
    "veg": "veg",
    "vegetarian": "veg",
    "egg": "egg",
    "eggetarian": "egg",
    "any": "any",
    "none": "any",
    "omnivore": "any",
}

_SLOT_KEYWORDS: dict[str, tuple[str, ...]] = {
    "breakfast": (
        "oats",
        "poha",
        "idli",
        "dosa",
        "chilla",
        "upma",
        "paratha",
        "egg",
        "omelette",
        "bhurji",
        "milk",
        "banana",
        "bread",
        "paneer",
        "curd",
    ),
    "lunch": (
        "dal",
        "rajma",
        "chole",
        "roti",
        "rice",
        "khichdi",
        "pulao",
        "paneer",
        "chicken",
        "fish",
        "curd",
        "sambar",
        "soya",
        "tofu",
        "egg curry",
    ),
    "snack": (
        "curd",
        "yogurt",
        "buttermilk",
        "chaas",
        "lassi",
        "chana",
        "makhana",
        "sprout",
        "peanut",
        "almond",
        "whey",
        "banana",
        "apple",
        "guava",
        "papaya",
        "boiled whole eggs",
        "egg whites",
    ),
    "dinner": (
        "roti",
        "rice",
        "quinoa",
        "dal",
        "paneer",
        "palak",
        "chicken",
        "fish",
        "salmon",
        "tuna",
        "prawns",
        "tofu",
        "soya",
        "egg",
        "mixed vegetables",
        "broccoli",
        "sambar",
    ),
}

_SERVING_MULTIPLIERS: tuple[float, ...] = (0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0)


@dataclass(frozen=True)
class NutritionProfile:
    """User body metrics and goal parameters used for nutrition targets."""

    weight_kg: float
    height_cm: float
    age: int
    sex: str
    days_per_week: int
    goal: str


@dataclass(frozen=True)
class Targets:
    """Daily calorie and macronutrient targets."""

    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float


@dataclass(frozen=True)
class FoodRecord:
    """Food entry sourced from the foods table or seed CSV."""

    name: str
    serving: str
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float
    diet_tags: tuple[str, ...]


@dataclass(frozen=True)
class MealItem:
    """Recommended food with serving multiplier inside a meal."""

    food: FoodRecord
    servings: float

    @property
    def kcal(self) -> float:
        return self.food.kcal * self.servings

    @property
    def protein_g(self) -> float:
        return self.food.protein_g * self.servings

    @property
    def carbs_g(self) -> float:
        return self.food.carbs_g * self.servings

    @property
    def fat_g(self) -> float:
        return self.food.fat_g * self.servings


@dataclass(frozen=True)
class MealRecommendation:
    """Single recommended meal slot with items and macro totals."""

    slot: str
    items: tuple[MealItem, ...]
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float


@dataclass(frozen=True)
class DailyMealPlan:
    """Four-meal daily recommendation with overall totals."""

    meals: tuple[MealRecommendation, ...]
    total_kcal: int
    total_protein_g: float
    total_carbs_g: float
    total_fat_g: float


def _activity_factor(days_per_week: int) -> float:
    if days_per_week < 2 or days_per_week > 6:
        raise ValueError("days_per_week must be between 2 and 6.")
    if days_per_week <= 3:
        return 1.375
    if days_per_week == 4:
        return 1.55
    return 1.725


def _normalize_goal(raw_goal: str) -> str:
    cleaned = raw_goal.strip().lower()
    if cleaned in _GOAL_ALIASES:
        return _GOAL_ALIASES[cleaned]
    raise ValueError(f"Unsupported goal '{raw_goal}'.")


def _normalize_sex(raw_sex: str) -> str:
    cleaned = raw_sex.strip().lower()
    if cleaned in _SEX_OFFSETS:
        return cleaned
    raise ValueError(f"Unsupported sex '{raw_sex}'.")


def _normalize_diet(raw_diet: str) -> str:
    cleaned = raw_diet.strip().lower()
    if cleaned in _DIET_ALIASES:
        return _DIET_ALIASES[cleaned]
    raise ValueError(f"Unsupported diet '{raw_diet}'. Expected veg, egg, or any.")


def compute_targets(profile: NutritionProfile) -> Targets:
    """Compute daily calorie and macro targets using Mifflin-St Jeor."""
    if profile.weight_kg <= 0 or profile.height_cm <= 0 or profile.age <= 0:
        raise ValueError("weight_kg, height_cm, and age must be positive.")

    sex = _normalize_sex(profile.sex)
    goal = _normalize_goal(profile.goal)
    activity = _activity_factor(profile.days_per_week)

    bmr = (
        10.0 * profile.weight_kg
        + 6.25 * profile.height_cm
        - 5.0 * profile.age
        + _SEX_OFFSETS[sex]
    )
    tdee = bmr * activity

    adjustment = _GOAL_ADJUSTMENTS[goal]
    if profile.age < 18 and adjustment < 0:
        adjustment = 0.0

    adjusted_kcal = tdee * (1.0 + adjustment)
    floor_kcal = _SEX_CALORIE_FLOORS[sex]
    target_kcal = round(max(adjusted_kcal, float(floor_kcal)))

    protein_per_kg = 2.0 if goal == "ripped" else 1.8
    protein_g = round(profile.weight_kg * protein_per_kg, 1)
    fat_g = round((target_kcal * 0.25) / 9.0, 1)

    remaining_kcal = max(0.0, target_kcal - (protein_g * 4.0) - (fat_g * 9.0))
    carbs_g = round(remaining_kcal / 4.0, 1)

    return Targets(
        kcal=target_kcal,
        protein_g=protein_g,
        carbs_g=carbs_g,
        fat_g=fat_g,
    )


def _is_food_allowed_for_diet(food: FoodRecord, diet: str) -> bool:
    tags = {tag.strip().lower() for tag in food.diet_tags}
    if diet == "veg":
        return "veg" in tags
    if diet == "egg":
        return bool(tags & {"veg", "egg"})
    return True


def _slot_affinity_score(food: FoodRecord, slot: str) -> int:
    name_lower = food.name.lower()
    return 1 if any(kw in name_lower for kw in _SLOT_KEYWORDS[slot]) else 0


def _protein_density(food: FoodRecord) -> float:
    return food.protein_g / max(float(food.kcal), 1.0)


def _food_sort_key(food: FoodRecord, slot: str) -> tuple[int, float, str]:
    return (-_slot_affinity_score(food, slot), -_protein_density(food), food.name.casefold())


def _is_protein_source(food: FoodRecord) -> bool:
    return food.protein_g >= 8.0 or _protein_density(food) >= 0.06


def _is_carb_source(food: FoodRecord) -> bool:
    return food.carbs_g >= 14.0 and food.kcal > 0 and _protein_density(food) < 0.08


def _combo_loss(
    items: Sequence[MealItem],
    target_kcal: float,
    target_protein_g: float,
) -> float:
    actual_kcal = sum(item.kcal for item in items)
    actual_protein = sum(item.protein_g for item in items)
    kcal_err = abs(actual_kcal - target_kcal) / max(target_kcal, 1.0)
    protein_err = abs(actual_protein - target_protein_g) / max(target_protein_g, 1.0)
    return kcal_err + protein_err


def _pick_slot_items(
    slot: str,
    slot_kcal: float,
    slot_protein_g: float,
    allowed_foods: Sequence[FoodRecord],
    recently_used: set[str],
) -> list[MealItem]:
    if slot_kcal <= 0 or not allowed_foods:
        return []

    ranked_proteins = sorted(
        (f for f in allowed_foods if f.kcal > 0),
        key=lambda f: (
            1 if f.name.casefold() in recently_used else 0,
            *_food_sort_key(f, slot),
        ),
    )
    ranked_carbs = sorted(
        (f for f in allowed_foods if f.kcal > 0),
        key=lambda f: (
            1 if f.name.casefold() in recently_used else 0,
            -_slot_affinity_score(f, slot),
            0 if _is_carb_source(f) else 1,
            -f.carbs_g,
            f.name.casefold(),
        ),
    )

    protein_candidates = [f for f in ranked_proteins if _is_protein_source(f)][:4] or ranked_proteins[:4]
    carb_candidates = [f for f in ranked_carbs if _is_carb_source(f)][:4] or ranked_carbs[:4]

    best_items: list[MealItem] = [MealItem(protein_candidates[0], 1.0)]
    best_loss = _combo_loss(best_items, slot_kcal, slot_protein_g)

    for p_food in protein_candidates:
        for p_mult in _SERVING_MULTIPLIERS:
            single = [MealItem(p_food, p_mult)]
            single_loss = _combo_loss(single, slot_kcal, slot_protein_g)
            if single_loss < best_loss:
                best_loss = single_loss
                best_items = single

            for c_food in carb_candidates:
                if c_food.name.casefold() == p_food.name.casefold():
                    continue
                for c_mult in _SERVING_MULTIPLIERS:
                    candidate = [MealItem(p_food, p_mult), MealItem(c_food, c_mult)]
                    loss = _combo_loss(candidate, slot_kcal, slot_protein_g)
                    if loss < best_loss:
                        best_loss = loss
                        best_items = candidate

    # If still > 8% off kcal or protein, consider adding a 3rd complementary food.
    if best_loss > 0.16:
        base_items = list(best_items)
        used_names = {item.food.name.casefold() for item in base_items}
        third_candidates = [
            f for f in ranked_carbs if f.name.casefold() not in used_names
        ][:6]
        for third in third_candidates:
            for t_mult in (0.5, 1.0, 1.5, 2.0):
                candidate = [*base_items, MealItem(third, t_mult)]
                loss = _combo_loss(candidate, slot_kcal, slot_protein_g)
                if loss < best_loss:
                    best_loss = loss
                    best_items = candidate

    return best_items


def _refine_daily_totals(
    slot_items: list[list[MealItem]],
    remaining_kcal: float,
    remaining_protein: float,
) -> None:
    """Deterministically tune serving multipliers so daily totals land close to targets."""
    if remaining_kcal <= 0:
        return

    def _current_loss() -> float:
        all_items = [item for meal in slot_items for item in meal]
        return _combo_loss(all_items, remaining_kcal, remaining_protein)

    for _ in range(16):
        best_loss = _current_loss()
        best_move: tuple[int, int, float] | None = None

        for m_idx, meal in enumerate(slot_items):
            for i_idx, item in enumerate(meal):
                for delta in (-0.5, 0.5):
                    new_servings = round(item.servings + delta, 2)
                    if new_servings < 0.5 or new_servings > 4.0:
                        continue
                    original = meal[i_idx]
                    meal[i_idx] = MealItem(item.food, new_servings)
                    trial_loss = _current_loss()
                    meal[i_idx] = original
                    if trial_loss + 1e-9 < best_loss:
                        best_loss = trial_loss
                        best_move = (m_idx, i_idx, new_servings)

        if best_move is None:
            break
        m_idx, i_idx, new_servings = best_move
        target_item = slot_items[m_idx][i_idx]
        slot_items[m_idx][i_idx] = MealItem(target_item.food, new_servings)


def _summarize_meal(slot: str, items: Sequence[MealItem]) -> MealRecommendation:
    return MealRecommendation(
        slot=slot,
        items=tuple(items),
        kcal=round(sum(item.kcal for item in items)),
        protein_g=round(sum(item.protein_g for item in items), 1),
        carbs_g=round(sum(item.carbs_g for item in items), 1),
        fat_g=round(sum(item.fat_g for item in items), 1),
    )


def recommend_meals(
    targets: Targets,
    eaten_so_far: Targets | None,
    diet: str,
    foods: Sequence[FoodRecord],
) -> DailyMealPlan:
    """Recommend 4 meals (breakfast, lunch, snack, dinner) matching diet and remaining targets."""
    norm_diet = _normalize_diet(diet)
    allowed_foods = sorted(
        (food for food in foods if _is_food_allowed_for_diet(food, norm_diet)),
        key=lambda f: f.name.casefold(),
    )
    if not allowed_foods:
        raise ValueError(f"No foods available for diet '{diet}'.")

    eaten_kcal = eaten_so_far.kcal if eaten_so_far is not None else 0
    eaten_protein = eaten_so_far.protein_g if eaten_so_far is not None else 0.0

    remaining_kcal = max(0.0, float(targets.kcal - eaten_kcal))
    remaining_protein = max(0.0, targets.protein_g - eaten_protein)

    recently_used: set[str] = set()
    slot_items: list[list[MealItem]] = []

    for slot in MEAL_SLOTS:
        share = _SLOT_CALORIE_SHARES[slot]
        picked = _pick_slot_items(
            slot=slot,
            slot_kcal=remaining_kcal * share,
            slot_protein_g=remaining_protein * share,
            allowed_foods=allowed_foods,
            recently_used=recently_used,
        )
        for item in picked:
            recently_used.add(item.food.name.casefold())
        slot_items.append(picked)

    _refine_daily_totals(slot_items, remaining_kcal, remaining_protein)

    meals = tuple(
        _summarize_meal(slot, items)
        for slot, items in zip(MEAL_SLOTS, slot_items, strict=True)
    )
    return DailyMealPlan(
        meals=meals,
        total_kcal=sum(meal.kcal for meal in meals),
        total_protein_g=round(sum(meal.protein_g for meal in meals), 1),
        total_carbs_g=round(sum(meal.carbs_g for meal in meals), 1),
        total_fat_g=round(sum(meal.fat_g for meal in meals), 1),
    )


def load_seed_foods(csv_path: Path = DEFAULT_FOODS_CSV) -> list[FoodRecord]:
    """Load FoodRecord entries from foods.csv (skipping # comment lines)."""
    raw_lines = csv_path.read_text(encoding="utf-8").splitlines()
    data_lines = [
        line for line in raw_lines if line.strip() and not line.lstrip().startswith("#")
    ]
    reader = csv.DictReader(io.StringIO("\n".join(data_lines)))
    records: list[FoodRecord] = []
    for row in reader:
        raw_tags = row.get("diet_tags") or ""
        sep = "|" if "|" in raw_tags else ","
        tags = tuple(part.strip().lower() for part in raw_tags.split(sep) if part.strip())
        records.append(
            FoodRecord(
                name=(row.get("name") or "").strip(),
                serving=(row.get("serving") or "").strip(),
                kcal=int((row.get("kcal") or "0").strip()),
                protein_g=float(Decimal((row.get("protein_g") or "0").strip())),
                carbs_g=float(Decimal((row.get("carbs_g") or "0").strip())),
                fat_g=float(Decimal((row.get("fat_g") or "0").strip())),
                diet_tags=tags,
            )
        )
    return records


def alternatives(
    slot: str,
    diet: str,
    foods: Sequence[FoodRecord] | None = None,
    exclude_names: Sequence[str] = (),
    limit: int = 5,
) -> list[FoodRecord]:
    """Return deterministic swap candidates for a meal slot and diet."""
    norm_slot = slot.strip().lower()
    if norm_slot not in MEAL_SLOTS:
        raise ValueError(f"Unsupported meal slot '{slot}'. Expected one of {MEAL_SLOTS}.")
    norm_diet = _normalize_diet(diet)

    catalog = list(foods) if foods is not None else load_seed_foods()
    excluded = {name.strip().casefold() for name in exclude_names if name.strip()}

    candidates = [
        food
        for food in catalog
        if _is_food_allowed_for_diet(food, norm_diet)
        and food.name.casefold() not in excluded
    ]
    candidates.sort(key=lambda f: _food_sort_key(f, norm_slot))
    return candidates[:limit]
