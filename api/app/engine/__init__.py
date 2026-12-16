"""Deterministic rule-based workout and nutrition planning engine."""

from app.engine.nutrition import (
    DailyMealPlan,
    FoodRecord,
    MealItem,
    MealRecommendation,
    NutritionProfile,
    Targets,
    alternatives,
    compute_targets,
    load_seed_foods,
    recommend_meals,
)
from app.engine.plan import (
    ExerciseRecord,
    PlanDay,
    PlanExercise,
    ProfileInput,
    WeeklyPlan,
    generate_weekly_plan,
    swap_exercise,
)

__all__ = [
    "DailyMealPlan",
    "ExerciseRecord",
    "FoodRecord",
    "MealItem",
    "MealRecommendation",
    "NutritionProfile",
    "PlanDay",
    "PlanExercise",
    "ProfileInput",
    "Targets",
    "WeeklyPlan",
    "alternatives",
    "compute_targets",
    "generate_weekly_plan",
    "load_seed_foods",
    "recommend_meals",
    "swap_exercise",
]
