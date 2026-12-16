"""Property-style exhaustive tests and branch coverage for /api/app/engine/plan.py."""

from itertools import combinations

import pytest

from app.engine.plan import (
    ALLOWED_GOALS,
    ExerciseRecord,
    ProfileInput,
    _normalize_muscle,
    generate_weekly_plan,
)

ALL_EQUIPMENT = ("bodyweight", "dumbbell", "barbell", "machine", "cable", "band")
ALL_GOALS = tuple(sorted(ALLOWED_GOALS))


def _full_equipment_property_catalog() -> list[ExerciseRecord]:
    """Build a balanced exercise pool covering every equipment tag for push, pull, and legs."""
    records: list[ExerciseRecord] = []
    specs = [
        # Push muscles: chest, shoulders, triceps
        ("chest", "compound", "Push Press"),
        ("shoulders", "compound", "Shoulder Press"),
        ("triceps", "isolation", "Triceps Extension"),
        # Pull muscles: lats, middle_back, biceps
        ("lats", "compound", "Lat Pull"),
        ("middle_back", "compound", "Row"),
        ("biceps", "isolation", "Curl"),
        # Legs muscles: quadriceps, hamstrings, glutes, calves
        ("quadriceps", "compound", "Squat"),
        ("hamstrings", "compound", "Hinge"),
        ("glutes", "isolation", "Glute Bridge"),
        ("calves", "isolation", "Calf Raise"),
    ]
    for eq in ALL_EQUIPMENT:
        for muscle, move_type, label in specs:
            for variant in (1, 2):
                records.append(
                    ExerciseRecord(
                        id=f"{eq}-{muscle}-{variant}",
                        name=f"{eq.title()} {label} {variant}",
                        muscle_group=muscle,
                        equipment=eq,
                        movement_type=move_type,
                    )
                )
    return records


_EQUIPMENT_SUBSETS = [
    subset
    for r in range(1, len(ALL_EQUIPMENT) + 1)
    for subset in combinations(ALL_EQUIPMENT, r)
]


@pytest.mark.parametrize("goal", ALL_GOALS)
@pytest.mark.parametrize("days_per_week", [2, 3, 4, 5, 6])
def test_plan_invariants_hold_for_every_goal_days_and_equipment_combination(
    goal: str,
    days_per_week: int,
) -> None:
    """Property check: all 63 non-empty equipment subsets yield valid plans."""
    catalog = _full_equipment_property_catalog()

    for equip_subset in _EQUIPMENT_SUBSETS:
        allowed = set(equip_subset)
        profile = ProfileInput(
            goal=goal,
            days_per_week=days_per_week,
            equipment=equip_subset,
            experience="intermediate",
        )
        plan = generate_weekly_plan(profile, catalog)

        assert len(plan.days) == 7
        training_days = [d for d in plan.days if d.kind != "rest"]
        rest_days = [d for d in plan.days if d.kind == "rest"]
        assert len(training_days) == days_per_week
        assert all(len(d.exercises) == 0 for d in rest_days)

        # Invariant 1: No empty training day; bounded 4-6 when pool permits
        for day in training_days:
            assert 4 <= len(day.exercises) <= 6

            # Invariant 2: Only allowed equipment
            for prescribed in day.exercises:
                assert prescribed.exercise.equipment in allowed
                assert prescribed.sets >= 1
                assert prescribed.rep_min <= prescribed.rep_max
                assert prescribed.rest_s > 0

            # Invariant 3: Compounds strictly precede isolations
            seen_isolation = False
            for prescribed in day.exercises:
                if prescribed.exercise.movement_type != "compound":
                    seen_isolation = True
                else:
                    assert not seen_isolation

        # Invariant 4: No consecutive days train the same normalized muscle group
        day_muscles = [
            {_normalize_muscle(item.exercise.muscle_group) for item in day.exercises}
            for day in plan.days
        ]
        for idx in range(7):
            next_idx = (idx + 1) % 7
            overlap = day_muscles[idx] & day_muscles[next_idx]
            assert overlap == set(), (
                f"Overlap for goal={goal} days={days_per_week} eq={equip_subset}: {overlap}"
            )


def test_plan_edge_branches_sparse_empty_secondary_and_compound_fallback() -> None:
    """Cover empty day pool, bucket exhaustion, secondary muscles, and compound fallback."""
    # 1) Empty matching day pool returns empty day exercises gracefully (line 264)
    profile = ProfileInput(goal="fit", days_per_week=2, equipment=("band",), experience="beginner")
    unmatched_plan = generate_weekly_plan(profile, [])
    assert all(len(d.exercises) == 0 for d in unmatched_plan.days)

    # 2) Sparse compound-only pool with secondary muscles (forearms/calves/abdominals) and no isolations:
    # triggers secondary all_day_muscles compounds + fallback step 3 + bucket exhaustion without crashing.
    sparse_catalog = [
        ExerciseRecord("c1", "Push-Up", "chest", "bodyweight", "compound"),
        ExerciseRecord("c2", "Goblet Squat", "quadriceps", "bodyweight", "compound"),
        ExerciseRecord("s1", "Farmer Carry", "forearms", "bodyweight", "compound"),
        ExerciseRecord("s2", "Trap Bar Walk", "traps", "bodyweight", "compound"),
        ExerciseRecord("i1", "Wrist Curl", "forearms", "bodyweight", "isolation"),
        ExerciseRecord("i2", "Leg Raise", "abdominals", "bodyweight", "isolation"),
        ExerciseRecord("i3", "Calf Raise", "calves", "bodyweight", "isolation"),
    ]
    sparse_plan = generate_weekly_plan(
        ProfileInput(
            goal="strength",
            days_per_week=5,
            equipment=("bodyweight",),
            experience="advanced",
        ),
        sparse_catalog,
    )
    assert len(sparse_plan.days) == 7
    push_day = sparse_plan.days[0]
    pull_day = sparse_plan.days[1]
    assert len(push_day.exercises) == 1  # only 1 chest bodyweight move exists
    assert len(pull_day.exercises) == 3  # forearms compound + traps compound + wrist isolation

    # 3) Compound fallback loop fills up to target_per_day when no isolations exist at all
    compound_only_catalog = [
        ExerciseRecord("p1", "Push-Up 1", "chest", "bodyweight", "compound"),
        ExerciseRecord("p2", "Push-Up 2", "chest", "bodyweight", "compound"),
        ExerciseRecord("p3", "Push-Up 3", "chest", "bodyweight", "compound"),
        ExerciseRecord("p4", "Shoulder Press 1", "shoulders", "bodyweight", "compound"),
        ExerciseRecord("p5", "Shoulder Press 2", "shoulders", "bodyweight", "compound"),
        ExerciseRecord("p6", "Triceps Dip", "triceps", "bodyweight", "compound"),
    ]
    fallback_plan = generate_weekly_plan(
        ProfileInput(
            goal="ripped",
            days_per_week=5,
            equipment=("bodyweight",),
            experience="advanced",
        ),
        compound_only_catalog,
    )
    assert len(fallback_plan.days[0].exercises) == 6
