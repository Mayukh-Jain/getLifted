"""CLI demo printing daily nutrition targets and meal plans for sample profiles.

Usage (from /api):
    python -m app.engine.demo
"""

from __future__ import annotations

from dataclasses import dataclass

from app.engine.nutrition import (
    NutritionProfile,
    compute_targets,
    load_seed_foods,
    recommend_meals,
)


@dataclass(frozen=True)
class SampleCase:
    """Sample profile and dietary preference for CLI demonstration."""

    label: str
    profile: NutritionProfile
    diet: str


SAMPLE_CASES: tuple[SampleCase, ...] = (
    SampleCase(
        label="Profile 1: Adult Male — Strength (Any Diet)",
        profile=NutritionProfile(
            weight_kg=78.0,
            height_cm=178.0,
            age=26,
            sex="male",
            days_per_week=5,
            goal="strength",
        ),
        diet="any",
    ),
    SampleCase(
        label="Profile 2: Adult Female — Ripped (Vegetarian)",
        profile=NutritionProfile(
            weight_kg=62.0,
            height_cm=164.0,
            age=29,
            sex="female",
            days_per_week=4,
            goal="ripped",
        ),
        diet="veg",
    ),
    SampleCase(
        label="Profile 3: Under-18 Teen — Fit (Eggetarian, No Deficit)",
        profile=NutritionProfile(
            weight_kg=58.0,
            height_cm=170.0,
            age=16,
            sex="male",
            days_per_week=3,
            goal="ripped",
        ),
        diet="egg",
    ),
)


def main() -> int:
    """Print computed targets and a full day of recommended meals for 3 profiles."""
    foods = load_seed_foods()

    for case in SAMPLE_CASES:
        targets = compute_targets(case.profile)
        day_plan = recommend_meals(targets, None, case.diet, foods)

        print("=" * 68)
        print(case.label)
        print(
            f"Targets: {targets.kcal} kcal | "
            f"P {targets.protein_g} g | C {targets.carbs_g} g | F {targets.fat_g} g"
        )
        print("-" * 68)
        for meal in day_plan.meals:
            print(
                f"  {meal.slot.upper():9s} ({meal.kcal} kcal, P {meal.protein_g} g)"
            )
            for item in meal.items:
                print(
                    f"    - {item.food.name} x {item.servings:g} ({item.food.serving}) "
                    f"[{round(item.kcal)} kcal, P {round(item.protein_g, 1)} g]"
                )
        print(
            f"Daily Total: {day_plan.total_kcal} kcal | "
            f"P {day_plan.total_protein_g} g | C {day_plan.total_carbs_g} g | F {day_plan.total_fat_g} g"
        )
        print()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
