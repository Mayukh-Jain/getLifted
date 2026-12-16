"""Tests for deterministic nutrition targets, meal recommendations, and demo CLI."""

import pytest

from app.engine.demo import main as demo_main
from app.engine.nutrition import (
    FoodRecord,
    MEAL_SLOTS,
    NutritionProfile,
    Targets,
    alternatives,
    compute_targets,
    load_seed_foods,
    recommend_meals,
)


def test_compute_targets_matches_known_profiles_within_one_percent() -> None:
    """Known male/female/activity/goal profiles produce targets within 1% of formula."""
    male_strength = compute_targets(
        NutritionProfile(
            weight_kg=75.0,
            height_cm=178.0,
            age=28,
            sex="male",
            days_per_week=4,
            goal="strength",
        )
    )
    expected_male_kcal = (10 * 75 + 6.25 * 178 - 5 * 28 + 5) * 1.55 * 1.05
    assert abs(male_strength.kcal - expected_male_kcal) / expected_male_kcal <= 0.01
    assert abs(male_strength.protein_g - 135.0) / 135.0 <= 0.01
    expected_male_fat = (male_strength.kcal * 0.25) / 9.0
    assert abs(male_strength.fat_g - expected_male_fat) / expected_male_fat <= 0.01

    female_ripped = compute_targets(
        NutritionProfile(
            weight_kg=60.0,
            height_cm=165.0,
            age=25,
            sex="female",
            days_per_week=3,
            goal="ripped",
        )
    )
    expected_female_kcal = (10 * 60 + 6.25 * 165 - 5 * 25 - 161) * 1.375 * 0.85
    assert abs(female_ripped.kcal - expected_female_kcal) / expected_female_kcal <= 0.01
    assert abs(female_ripped.protein_g - 120.0) / 120.0 <= 0.01

    male_fit = compute_targets(
        NutritionProfile(
            weight_kg=80.0,
            height_cm=180.0,
            age=30,
            sex="male",
            days_per_week=5,
            goal="stay_fit",
        )
    )
    expected_fit_kcal = (10 * 80 + 6.25 * 180 - 5 * 30 + 5) * 1.725
    assert abs(male_fit.kcal - expected_fit_kcal) / expected_fit_kcal <= 0.01
    assert abs(male_fit.protein_g - 144.0) / 144.0 <= 0.01


def test_calorie_floor_holds_for_men_and_women() -> None:
    """Calorie targets never drop below 1500 kcal (men) or 1200 kcal (women)."""
    small_man = compute_targets(
        NutritionProfile(
            weight_kg=45.0,
            height_cm=155.0,
            age=45,
            sex="male",
            days_per_week=2,
            goal="ripped",
        )
    )
    assert small_man.kcal == 1500

    small_woman = compute_targets(
        NutritionProfile(
            weight_kg=40.0,
            height_cm=148.0,
            age=45,
            sex="female",
            days_per_week=2,
            goal="ripped",
        )
    )
    assert small_woman.kcal == 1200


def test_under_18_never_gets_calorie_deficit() -> None:
    """Users under 18 with goal='ripped' receive no calorie deficit."""
    teen_ripped = compute_targets(
        NutritionProfile(
            weight_kg=62.0,
            height_cm=172.0,
            age=16,
            sex="male",
            days_per_week=4,
            goal="ripped",
        )
    )
    teen_fit = compute_targets(
        NutritionProfile(
            weight_kg=62.0,
            height_cm=172.0,
            age=16,
            sex="male",
            days_per_week=4,
            goal="fit",
        )
    )
    assert teen_ripped.kcal == teen_fit.kcal


@pytest.mark.parametrize("diet", ["veg", "egg", "any"])
def test_recommend_meals_respects_diet_and_lands_within_ten_percent(diet: str) -> None:
    """Recommended 4-meal plan respects diet tags and lands within 10% of targets."""
    foods = load_seed_foods()
    targets = compute_targets(
        NutritionProfile(
            weight_kg=72.0,
            height_cm=175.0,
            age=27,
            sex="male",
            days_per_week=4,
            goal="ripped",
        )
    )
    plan = recommend_meals(targets, None, diet, foods)

    assert tuple(meal.slot for meal in plan.meals) == MEAL_SLOTS
    assert abs(plan.total_kcal - targets.kcal) / targets.kcal <= 0.10
    assert abs(plan.total_protein_g - targets.protein_g) / targets.protein_g <= 0.10

    for meal in plan.meals:
        assert len(meal.items) >= 1
        item_names = [item.food.name for item in meal.items]
        assert len(item_names) == len(set(item_names))
        for item in meal.items:
            tags = set(item.food.diet_tags)
            if diet == "veg":
                assert "veg" in tags
                assert "egg" not in tags
            elif diet == "egg":
                assert bool(tags & {"veg", "egg"})


def test_recommend_meals_accounts_for_eaten_so_far_and_is_deterministic() -> None:
    """Remaining calories/protein are targeted when eaten_so_far is provided, deterministically."""
    foods = load_seed_foods()
    targets = Targets(kcal=2400, protein_g=150.0, carbs_g=280.0, fat_g=67.0)
    eaten = Targets(kcal=600, protein_g=40.0, carbs_g=65.0, fat_g=18.0)

    plan_a = recommend_meals(targets, eaten, "veg", foods)
    plan_b = recommend_meals(targets, eaten, "veg", list(reversed(foods)))

    assert plan_a == plan_b
    remaining_kcal = targets.kcal - eaten.kcal
    remaining_protein = targets.protein_g - eaten.protein_g
    assert abs(plan_a.total_kcal - remaining_kcal) / remaining_kcal <= 0.10
    assert abs(plan_a.total_protein_g - remaining_protein) / remaining_protein <= 0.10


def test_alternatives_returns_slot_and_diet_compatible_swaps() -> None:
    """alternatives(slot, diet) works with default catalog and respects exclusions."""
    veg_options = alternatives("breakfast", "veg")
    assert len(veg_options) > 0
    for food in veg_options:
        assert "veg" in food.diet_tags

    first_name = veg_options[0].name
    swapped = alternatives("breakfast", "veg", exclude_names=[first_name])
    assert all(food.name != first_name for food in swapped)


def test_validation_errors_on_bad_inputs() -> None:
    """Invalid profile or diet/slot inputs raise ValueError."""
    with pytest.raises(ValueError, match="positive"):
        compute_targets(NutritionProfile(0, 170, 25, "male", 3, "fit"))
    with pytest.raises(ValueError, match="days_per_week"):
        compute_targets(NutritionProfile(70, 170, 25, "male", 7, "fit"))
    with pytest.raises(ValueError, match="Unsupported sex"):
        compute_targets(NutritionProfile(70, 170, 25, "unknown", 3, "fit"))
    with pytest.raises(ValueError, match="Unsupported goal"):
        compute_targets(NutritionProfile(70, 170, 25, "male", 3, "bulk"))
    with pytest.raises(ValueError, match="Unsupported diet"):
        recommend_meals(Targets(2000, 120, 200, 60), None, "paleo", load_seed_foods())
    with pytest.raises(ValueError, match="Unsupported meal slot"):
        alternatives("brunch", "veg")


def test_demo_cli_prints_three_profiles_and_meals(capsys: pytest.CaptureFixture[str]) -> None:
    """app.engine.demo prints targets and 4 meals for three sample profiles."""
    from app.engine.demo import SAMPLE_CASES

    foods = load_seed_foods()
    for case in SAMPLE_CASES:
        targets = compute_targets(case.profile)
        plan = recommend_meals(targets, None, case.diet, foods)
        assert abs(plan.total_kcal - targets.kcal) / targets.kcal <= 0.10
        assert abs(plan.total_protein_g - targets.protein_g) / targets.protein_g <= 0.10

    exit_code = demo_main()
    assert exit_code == 0
    output = capsys.readouterr().out
    assert "Profile 1:" in output
    assert "Profile 2:" in output
    assert "Profile 3:" in output
    assert "BREAKFAST" in output
    assert "DINNER" in output


def test_recommend_meals_zero_remaining_sparse_third_food_and_empty_diet_pool() -> None:
    """Cover zero remaining targets, 3rd complementary food branch, refinement loop, and ValueError."""
    # Zero remaining calories (already hit target) returns empty slot items cleanly
    targets = compute_targets(NutritionProfile(70, 175, 26, "male", 4, "fit"))
    all_foods = load_seed_foods()
    zero_left = recommend_meals(
        targets,
        Targets(kcal=targets.kcal + 100, protein_g=targets.protein_g + 10, carbs_g=200, fat_g=60),
        "any",
        all_foods,
    )
    assert zero_left.total_kcal == 0
    assert all(len(m.items) == 0 for m in zero_left.meals)

    # High target with small-kcal sparse foods triggers 3rd complementary item addition + refinement iterations
    sparse_small_foods = [
        FoodRecord("Tiny Protein", "10 g", 60, 12.0, 1.0, 0.5, ("veg", "any")),
        FoodRecord("Tiny Rice", "30 g", 80, 1.5, 17.0, 0.2, ("veg", "any")),
        FoodRecord("Tiny Dal", "30 g", 75, 4.0, 11.0, 0.5, ("veg", "any")),
        FoodRecord("Tiny Roti", "15 g", 55, 1.8, 10.5, 0.6, ("veg", "any")),
    ]
    dense_plan = recommend_meals(
        Targets(kcal=3200, protein_g=180.0, carbs_g=400.0, fat_g=90.0),
        None,
        "veg",
        sparse_small_foods,
    )
    assert any(len(m.items) >= 3 for m in dense_plan.meals)

    # No foods compatible with diet raises ValueError
    meat_only = [FoodRecord("Steak", "150 g", 300, 35.0, 0.0, 16.0, ("any",))]
    with pytest.raises(ValueError, match="No foods available"):
        recommend_meals(targets, None, "veg", meat_only)
