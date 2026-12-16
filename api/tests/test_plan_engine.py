"""Tests for the deterministic weekly plan generator and exercise swapper."""

from collections import defaultdict

import pytest

from app.engine.plan import (
    ExerciseRecord,
    PlanExercise,
    ProfileInput,
    generate_weekly_plan,
    swap_exercise,
)


def _sample_exercises() -> list[ExerciseRecord]:
    """Rich deterministic exercise fixture covering all splits, equipment, and injury tags."""
    return [
        # Chest
        ExerciseRecord("ch-1", "Barbell Bench Press", "chest", "barbell", "compound", injury_tags=("shoulder",)),
        ExerciseRecord("ch-2", "Dumbbell Bench Press", "chest", "dumbbell", "compound"),
        ExerciseRecord("ch-3", "Push-Up", "chest", "bodyweight", "compound"),
        ExerciseRecord("ch-4", "Cable Chest Fly", "chest", "cable", "isolation"),
        ExerciseRecord("ch-5", "Dumbbell Fly", "chest", "dumbbell", "isolation"),
        # Back / Lats / Middle Back
        ExerciseRecord("la-1", "Pull-Up", "lats", "bodyweight", "compound"),
        ExerciseRecord("la-2", "Lat Pulldown", "lats", "cable", "compound"),
        ExerciseRecord("la-3", "Single-Arm Dumbbell Row", "lats", "dumbbell", "compound"),
        ExerciseRecord("mb-1", "Barbell Bent-Over Row", "middle_back", "barbell", "compound", injury_tags=("lower back",)),
        ExerciseRecord("mb-2", "Chest-Supported Dumbbell Row", "middle_back", "dumbbell", "compound"),
        ExerciseRecord("mb-3", "Band Pull Apart", "middle_back", "band", "isolation"),
        ExerciseRecord("mb-4", "Face Pull", "middle_back", "cable", "isolation"),
        # Shoulders
        ExerciseRecord("sh-1", "Overhead Barbell Press", "shoulders", "barbell", "compound", injury_tags=("shoulder",)),
        ExerciseRecord("sh-2", "Dumbbell Shoulder Press", "shoulders", "dumbbell", "compound"),
        ExerciseRecord("sh-3", "Dumbbell Lateral Raise", "shoulders", "dumbbell", "isolation"),
        ExerciseRecord("sh-4", "Band Lateral Raise", "shoulders", "band", "isolation"),
        # Arms
        ExerciseRecord("bi-1", "Barbell Curl", "biceps", "barbell", "isolation"),
        ExerciseRecord("bi-2", "Dumbbell Curl", "biceps", "dumbbell", "isolation"),
        ExerciseRecord("tr-1", "Cable Triceps Pushdown", "triceps", "cable", "isolation"),
        ExerciseRecord("tr-2", "Dumbbell Overhead Extension", "triceps", "dumbbell", "isolation"),
        # Legs / Quads / Hamstrings / Glutes / Calves / Core
        ExerciseRecord("qu-1", "Barbell Back Squat", "quadriceps", "barbell", "compound", injury_tags=("knee", "lower back")),
        ExerciseRecord("qu-2", "Goblet Squat", "quadriceps", "dumbbell", "compound"),
        ExerciseRecord("qu-3", "Leg Press", "quadriceps", "machine", "compound"),
        ExerciseRecord("qu-4", "Leg Extension", "quadriceps", "machine", "isolation", injury_tags=("knee",)),
        ExerciseRecord("hm-1", "Romanian Deadlift", "hamstrings", "barbell", "compound", injury_tags=("lower back",)),
        ExerciseRecord("hm-2", "Dumbbell Romanian Deadlift", "hamstrings", "dumbbell", "compound"),
        ExerciseRecord("hm-3", "Seated Leg Curl", "hamstrings", "machine", "isolation"),
        ExerciseRecord("gl-1", "Dumbbell Hip Thrust", "glutes", "dumbbell", "compound"),
        ExerciseRecord("gl-2", "Glute Bridge", "glutes", "bodyweight", "compound"),
        ExerciseRecord("ca-1", "Standing Calf Raise", "calves", "bodyweight", "isolation"),
        ExerciseRecord("ab-1", "Plank", "abdominals", "bodyweight", "isolation"),
    ]


ALL_EQUIPMENT = ("bodyweight", "dumbbell", "barbell", "machine", "cable", "band")


@pytest.mark.parametrize(
    ("days_per_week", "expected_split", "expected_kinds"),
    [
        (2, "full_body", ("full", "rest", "rest", "full", "rest", "rest", "rest")),
        (3, "full_body", ("full", "rest", "full", "rest", "full", "rest", "rest")),
        (4, "upper_lower", ("upper", "lower", "rest", "upper", "lower", "rest", "rest")),
        (5, "push_pull_legs", ("push", "pull", "legs", "rest", "push", "pull", "rest")),
        (6, "push_pull_legs", ("push", "pull", "legs", "push", "pull", "legs", "rest")),
    ],
)
def test_splits_and_day_kinds(
    days_per_week: int,
    expected_split: str,
    expected_kinds: tuple[str, ...],
) -> None:
    """Split selection and 7-day layout match days_per_week rules."""
    profile = ProfileInput(
        goal="ripped",
        days_per_week=days_per_week,
        equipment=ALL_EQUIPMENT,
        experience="intermediate",
    )
    plan = generate_weekly_plan(profile, _sample_exercises())

    assert plan.split == expected_split
    assert len(plan.days) == 7
    assert tuple(day.kind for day in plan.days) == expected_kinds


@pytest.mark.parametrize("days_per_week", [2, 3, 4, 5, 6])
def test_no_same_muscle_trained_on_consecutive_days(days_per_week: int) -> None:
    """No muscle group appears on back-to-back days (including Sun->Mon wrap)."""
    profile = ProfileInput(
        goal="ripped",
        days_per_week=days_per_week,
        equipment=ALL_EQUIPMENT,
        experience="intermediate",
    )
    plan = generate_weekly_plan(profile, _sample_exercises())

    day_muscles = [
        {ex.exercise.muscle_group for ex in day.exercises}
        for day in plan.days
    ]
    for idx in range(7):
        next_idx = (idx + 1) % 7
        overlap = day_muscles[idx] & day_muscles[next_idx]
        assert overlap == set(), f"Consecutive muscle overlap on days {idx}->{next_idx}: {overlap}"


def test_compounds_precede_isolations_and_exercise_count_bounds() -> None:
    """Training days place compounds first, then isolations, with 4-6 exercises."""
    for experience in ("beginner", "intermediate", "advanced"):
        profile = ProfileInput(
            goal="strength",
            days_per_week=4,
            equipment=ALL_EQUIPMENT,
            experience=experience,
        )
        plan = generate_weekly_plan(profile, _sample_exercises())
        for day in plan.days:
            if day.kind == "rest":
                assert day.exercises == ()
                continue
            assert 4 <= len(day.exercises) <= 6
            seen_isolation = False
            for item in day.exercises:
                is_compound = item.exercise.movement_type == "compound"
                if not is_compound:
                    seen_isolation = True
                elif seen_isolation:
                    pytest.fail("Compound exercise appeared after an isolation exercise")


def test_equipment_filter_excludes_unavailable_gear() -> None:
    """Generated plan only includes exercises matching user's equipment."""
    profile = ProfileInput(
        goal="fit",
        days_per_week=3,
        equipment=("bodyweight", "dumbbells"),
        experience="beginner",
    )
    plan = generate_weekly_plan(profile, _sample_exercises())

    for day in plan.days:
        for item in day.exercises:
            assert item.exercise.equipment in {"bodyweight", "dumbbell"}


def test_injury_filter_excludes_tagged_exercises() -> None:
    """Exercises tagged with user injuries are excluded."""
    profile = ProfileInput(
        goal="ripped",
        days_per_week=4,
        equipment=ALL_EQUIPMENT,
        injuries=("shoulder", "knee", "lower back"),
        experience="intermediate",
    )
    plan = generate_weekly_plan(profile, _sample_exercises())

    selected_names = {
        item.exercise.name
        for day in plan.days
        for item in day.exercises
    }
    assert "Barbell Bench Press" not in selected_names
    assert "Overhead Barbell Press" not in selected_names
    assert "Barbell Back Squat" not in selected_names
    assert "Leg Extension" not in selected_names
    assert "Romanian Deadlift" not in selected_names
    assert "Barbell Bent-Over Row" not in selected_names


@pytest.mark.parametrize(
    ("goal", "rep_min", "rep_max", "rest_min", "rest_max", "sets_min", "sets_max"),
    [
        ("strength", 3, 6, 120, 300, 8, 12),
        ("ripped", 6, 12, 60, 120, 10, 20),
        ("fit", 8, 15, 45, 90, 6, 10),
        ("stay_fit", 8, 15, 45, 90, 6, 10),
    ],
)
def test_prescriptions_by_goal(
    goal: str,
    rep_min: int,
    rep_max: int,
    rest_min: int,
    rest_max: int,
    sets_min: int,
    sets_max: int,
) -> None:
    """Rep ranges, rest times, and weekly sets per muscle adhere to goal rules."""
    profile = ProfileInput(
        goal=goal,
        days_per_week=4,
        equipment=ALL_EQUIPMENT,
        experience="intermediate",
    )
    plan = generate_weekly_plan(profile, _sample_exercises())

    weekly_sets: dict[str, int] = defaultdict(int)
    for day in plan.days:
        for item in day.exercises:
            assert item.rep_min == rep_min
            assert item.rep_max == rep_max
            assert rest_min <= item.rest_s <= rest_max
            weekly_sets[item.exercise.muscle_group] += item.sets

    assert weekly_sets
    for muscle, total_sets in weekly_sets.items():
        assert sets_min <= total_sets <= sets_max, (
            f"{goal} weekly sets for {muscle} was {total_sets}, expected [{sets_min}, {sets_max}]"
        )


def test_determinism_across_repeated_calls_and_shuffled_inputs() -> None:
    """Identical profile returns the exact same plan regardless of input ordering."""
    exercises = _sample_exercises()
    reversed_exercises = list(reversed(exercises))
    profile = ProfileInput(
        goal="strength",
        days_per_week=5,
        equipment=ALL_EQUIPMENT,
        injuries=("knee",),
        experience="advanced",
    )

    plan_a = generate_weekly_plan(profile, exercises)
    plan_b = generate_weekly_plan(profile, reversed_exercises)
    assert plan_a == plan_b


def test_swap_exercise_returns_different_valid_exercise() -> None:
    """swap_exercise picks a different exercise for the same muscle and compatible gear."""
    exercises = _sample_exercises()
    profile = ProfileInput(
        goal="ripped",
        days_per_week=4,
        equipment=("dumbbell", "bodyweight", "cable"),
        injuries=("shoulder",),
    )
    current = PlanExercise(
        exercise=ExerciseRecord("ch-2", "Dumbbell Bench Press", "chest", "dumbbell", "compound"),
        sets=4,
        rep_min=6,
        rep_max=12,
        rest_s=90,
    )

    swapped = swap_exercise(current, profile, exercises)
    assert swapped.id != current.exercise.id
    assert swapped.name != current.exercise.name
    assert swapped.muscle_group == "chest"
    assert swapped.equipment in {"dumbbell", "bodyweight", "cable"}


def test_swap_exercise_raises_when_no_alternative_exists() -> None:
    """swap_exercise raises ValueError if no compatible alternative exists."""
    only_one = [
        ExerciseRecord("ab-1", "Plank", "abdominals", "bodyweight", "isolation"),
    ]
    profile = ProfileInput(goal="fit", days_per_week=2, equipment=("bodyweight",))
    current = PlanExercise(only_one[0], sets=3, rep_min=8, rep_max=15, rest_s=45)

    with pytest.raises(ValueError, match="No alternative exercise"):
        swap_exercise(current, profile, only_one)


def test_validation_errors_and_aliases() -> None:
    """Invalid days_per_week, goal, or experience raise ValueError; muscle aliases work."""
    exercises = [
        ExerciseRecord("b-1", "Lat Row", "back", "cable", "compound"),
        ExerciseRecord("q-1", "Quad Squat", "quads", "bodyweight", "compound"),
        ExerciseRecord("a-1", "Ab Crunch", "abs", "bodyweight", "isolation"),
        ExerciseRecord("d-1", "Delt Raise", "delts", "dumbbell", "isolation"),
        ExerciseRecord("p-1", "Pec Push-Up", "pecs", "bodyweight", "compound"),
    ]
    with pytest.raises(ValueError, match="days_per_week"):
        generate_weekly_plan(
            ProfileInput(goal="fit", days_per_week=7, equipment=ALL_EQUIPMENT),
            exercises,
        )
    with pytest.raises(ValueError, match="Unsupported goal"):
        generate_weekly_plan(
            ProfileInput(goal="marathon", days_per_week=3, equipment=ALL_EQUIPMENT),
            exercises,
        )
    with pytest.raises(ValueError, match="Unsupported experience"):
        generate_weekly_plan(
            ProfileInput(
                goal="fit",
                days_per_week=3,
                equipment=ALL_EQUIPMENT,
                experience="olympian",
            ),
            exercises,
        )

    plan = generate_weekly_plan(
        ProfileInput(goal="fit", days_per_week=2, equipment=ALL_EQUIPMENT),
        exercises,
    )
    assert len(plan.days[0].exercises) == 5
