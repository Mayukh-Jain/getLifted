"""Deterministic rule-based weekly workout plan generator (no LLM calls)."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, replace

ALLOWED_GOALS: frozenset[str] = frozenset({"strength", "ripped", "fit"})
ALLOWED_EXPERIENCES: frozenset[str] = frozenset({"beginner", "intermediate", "advanced"})

_GOAL_ALIASES: dict[str, str] = {
    "strength": "strength",
    "ripped": "ripped",
    "fit": "fit",
    "stay_fit": "fit",
    "stay fit": "fit",
}

_EQUIPMENT_ALIASES: dict[str, str] = {
    "bodyweight": "bodyweight",
    "body only": "bodyweight",
    "none": "bodyweight",
    "dumbbell": "dumbbell",
    "dumbbells": "dumbbell",
    "kettlebell": "dumbbell",
    "kettlebells": "dumbbell",
    "barbell": "barbell",
    "e-z curl bar": "barbell",
    "machine": "machine",
    "cable": "cable",
    "cables": "cable",
    "band": "band",
    "bands": "band",
    "resistance band": "band",
}

_MUSCLE_ALIASES: dict[str, str] = {
    "back": "lats",
    "quads": "quadriceps",
    "abs": "abdominals",
    "core": "abdominals",
    "delts": "shoulders",
    "pecs": "chest",
}

_DAY_MUSCLES: dict[str, tuple[str, ...]] = {
    "full": (
        "chest",
        "lats",
        "quadriceps",
        "shoulders",
        "hamstrings",
        "glutes",
        "middle_back",
        "biceps",
        "triceps",
        "abdominals",
        "calves",
    ),
    "upper": (
        "chest",
        "lats",
        "shoulders",
        "middle_back",
        "traps",
        "biceps",
        "triceps",
        "forearms",
    ),
    "lower": (
        "quadriceps",
        "hamstrings",
        "glutes",
        "calves",
        "abdominals",
        "lower_back",
        "adductors",
        "abductors",
    ),
    "push": ("chest", "shoulders", "triceps"),
    "pull": ("lats", "middle_back", "traps", "biceps", "forearms", "lower_back"),
    "legs": (
        "quadriceps",
        "hamstrings",
        "glutes",
        "calves",
        "abdominals",
        "adductors",
        "abductors",
    ),
    "rest": (),
}

_MAJOR_MUSCLES: dict[str, tuple[str, ...]] = {
    "full": ("chest", "lats", "quadriceps", "shoulders", "hamstrings"),
    "upper": ("chest", "lats", "shoulders", "middle_back"),
    "lower": ("quadriceps", "hamstrings", "glutes"),
    "push": ("chest", "shoulders"),
    "pull": ("lats", "middle_back"),
    "legs": ("quadriceps", "hamstrings", "glutes"),
}

_SCHEDULES: dict[int, tuple[str, tuple[str, ...]]] = {
    2: ("full_body", ("full", "rest", "rest", "full", "rest", "rest", "rest")),
    3: ("full_body", ("full", "rest", "full", "rest", "full", "rest", "rest")),
    4: ("upper_lower", ("upper", "lower", "rest", "upper", "lower", "rest", "rest")),
    5: ("push_pull_legs", ("push", "pull", "legs", "rest", "push", "pull", "rest")),
    6: ("push_pull_legs", ("push", "pull", "legs", "push", "pull", "legs", "rest")),
}


@dataclass(frozen=True)
class _GoalPrescription:
    rep_min: int
    rep_max: int
    compound_rest_s: int
    isolation_rest_s: int
    weekly_sets_by_exp: dict[str, int]


_GOAL_PRESCRIPTIONS: dict[str, _GoalPrescription] = {
    "strength": _GoalPrescription(
        rep_min=3,
        rep_max=6,
        compound_rest_s=180,
        isolation_rest_s=120,
        weekly_sets_by_exp={"beginner": 8, "intermediate": 10, "advanced": 12},
    ),
    "ripped": _GoalPrescription(
        rep_min=6,
        rep_max=12,
        compound_rest_s=90,
        isolation_rest_s=60,
        weekly_sets_by_exp={"beginner": 10, "intermediate": 14, "advanced": 18},
    ),
    "fit": _GoalPrescription(
        rep_min=8,
        rep_max=15,
        compound_rest_s=75,
        isolation_rest_s=45,
        weekly_sets_by_exp={"beginner": 6, "intermediate": 8, "advanced": 10},
    ),
}

_EXERCISES_PER_DAY_BY_EXP: dict[str, int] = {
    "beginner": 4,
    "intermediate": 5,
    "advanced": 6,
}


@dataclass(frozen=True)
class ExerciseRecord:
    """Normalized exercise input record."""

    id: str
    name: str
    muscle_group: str
    equipment: str
    movement_type: str = "compound"
    instructions: str = ""
    injury_tags: Sequence[str] = ()


@dataclass(frozen=True)
class ProfileInput:
    """User profile attributes consumed by the plan generator."""

    goal: str
    days_per_week: int
    equipment: Sequence[str]
    injuries: Sequence[str] = ()
    experience: str = "intermediate"


@dataclass(frozen=True)
class PlanExercise:
    """Single prescribed exercise inside a training day."""

    exercise: ExerciseRecord
    sets: int
    rep_min: int
    rep_max: int
    rest_s: int


@dataclass(frozen=True)
class PlanDay:
    """One weekday inside the 7-day weekly plan."""

    weekday: int
    kind: str
    exercises: tuple[PlanExercise, ...]


@dataclass(frozen=True)
class WeeklyPlan:
    """Complete 7-day deterministic workout plan."""

    split: str
    goal: str
    days: tuple[PlanDay, ...]


def _norm_token(value: str) -> str:
    return value.strip().lower().replace("-", "_").replace(" ", "_")


def _normalize_goal(raw_goal: str) -> str:
    cleaned = raw_goal.strip().lower()
    if cleaned in _GOAL_ALIASES:
        return _GOAL_ALIASES[cleaned]
    raise ValueError(f"Unsupported goal '{raw_goal}'. Expected one of {sorted(ALLOWED_GOALS)}.")


def _normalize_experience(raw_experience: str) -> str:
    cleaned = raw_experience.strip().lower()
    if cleaned in ALLOWED_EXPERIENCES:
        return cleaned
    raise ValueError(
        f"Unsupported experience '{raw_experience}'. Expected one of {sorted(ALLOWED_EXPERIENCES)}."
    )


def _normalize_equipment_tag(raw_equipment: str) -> str:
    cleaned = raw_equipment.strip().lower()
    return _EQUIPMENT_ALIASES.get(cleaned, cleaned)


def _normalize_muscle(raw_muscle: str) -> str:
    token = _norm_token(raw_muscle)
    return _MUSCLE_ALIASES.get(token, token)


def _is_exercise_allowed(
    exercise: ExerciseRecord,
    allowed_equipment: frozenset[str],
    user_injuries: frozenset[str],
) -> bool:
    if _normalize_equipment_tag(exercise.equipment) not in allowed_equipment:
        return False
    exercise_injuries = {_norm_token(tag) for tag in exercise.injury_tags if tag.strip()}
    return exercise_injuries.isdisjoint(user_injuries)


def _sort_key(exercise: ExerciseRecord) -> tuple[str, str]:
    return (exercise.name.casefold(), exercise.id)


def _is_compound(exercise: ExerciseRecord) -> bool:
    return exercise.movement_type.strip().lower() == "compound"


def _select_day_exercises(
    day_kind: str,
    day_occurrence: int,
    pool: Sequence[ExerciseRecord],
    target_count: int,
) -> list[ExerciseRecord]:
    allowed_muscles = set(_DAY_MUSCLES[day_kind])
    day_pool = [ex for ex in pool if _normalize_muscle(ex.muscle_group) in allowed_muscles]
    if not day_pool:
        return []

    by_muscle_compound: dict[str, list[ExerciseRecord]] = defaultdict(list)
    by_muscle_isolation: dict[str, list[ExerciseRecord]] = defaultdict(list)

    for ex in sorted(day_pool, key=_sort_key):
        muscle = _normalize_muscle(ex.muscle_group)
        if _is_compound(ex):
            by_muscle_compound[muscle].append(ex)
        else:
            by_muscle_isolation[muscle].append(ex)

    selected: list[ExerciseRecord] = []
    seen_ids: set[str] = set()

    def _pick_from(bucket: list[ExerciseRecord], offset: int) -> ExerciseRecord | None:
        if not bucket:
            return None
        for idx in range(len(bucket)):
            candidate = bucket[(idx + offset) % len(bucket)]
            key = candidate.id or candidate.name.casefold()
            if key not in seen_ids:
                seen_ids.add(key)
                return candidate
        return None

    major_muscles = _MAJOR_MUSCLES[day_kind]
    all_day_muscles = _DAY_MUSCLES[day_kind]

    # 1) Compounds first: 1-2 per major muscle group, leaving room for isolations when available.
    has_isolations = any(by_muscle_isolation.values())
    isolation_reserve = 2 if target_count >= 5 else 1
    max_compounds = (
        max(2, target_count - isolation_reserve) if has_isolations else target_count
    )

    for pass_round in range(2):
        for muscle in major_muscles:
            if len(selected) >= max_compounds or len(selected) >= target_count:
                break
            pick = _pick_from(by_muscle_compound[muscle], day_occurrence + pass_round)
            if pick is not None:
                selected.append(pick)

    # Also include compounds from any other day muscle if still below compound budget.
    for muscle in all_day_muscles:
        if len(selected) >= max_compounds or len(selected) >= target_count:
            break
        pick = _pick_from(by_muscle_compound[muscle], day_occurrence)
        if pick is not None:
            selected.append(pick)

    # 2) Fill remaining slots with isolation exercises across the day's muscle groups.
    for pass_round in range(3):
        for muscle in all_day_muscles:
            if len(selected) >= target_count:
                break
            pick = _pick_from(by_muscle_isolation[muscle], day_occurrence + pass_round)
            if pick is not None:
                selected.append(pick)

    # 3) Fallback: if still short of target_count, fill with remaining compounds.
    for pass_round in range(3):
        for muscle in all_day_muscles:
            if len(selected) >= target_count:
                break
            pick = _pick_from(by_muscle_compound[muscle], day_occurrence + pass_round)
            if pick is not None:
                selected.append(pick)

    # Guarantee compound lifts always precede isolation work.
    selected.sort(key=lambda ex: 0 if _is_compound(ex) else 1)
    return selected


def _distribute_weekly_sets(
    day_selections: Sequence[tuple[str, list[ExerciseRecord]]],
    target_weekly_sets: int,
) -> list[list[int]]:
    slots_by_muscle: dict[str, list[tuple[int, int]]] = defaultdict(list)
    sets_matrix: list[list[int]] = []

    for day_idx, (_, ex_list) in enumerate(day_selections):
        sets_matrix.append([3] * len(ex_list))
        for ex_idx, ex in enumerate(ex_list):
            slots_by_muscle[_normalize_muscle(ex.muscle_group)].append((day_idx, ex_idx))

    for slots in slots_by_muscle.values():
        count = len(slots)
        base, remainder = divmod(target_weekly_sets, count)
        for slot_pos, (day_idx, ex_idx) in enumerate(slots):
            allocated = base + (1 if slot_pos < remainder else 0)
            sets_matrix[day_idx][ex_idx] = max(1, allocated)

    return sets_matrix


def generate_weekly_plan(
    profile: ProfileInput,
    exercises: Sequence[ExerciseRecord],
) -> WeeklyPlan:
    """Generate a deterministic 7-day weekly workout plan matching all rules."""
    if profile.days_per_week not in _SCHEDULES:
        raise ValueError("days_per_week must be between 2 and 6.")

    goal = _normalize_goal(profile.goal)
    experience = _normalize_experience(profile.experience)
    prescription = _GOAL_PRESCRIPTIONS[goal]
    target_per_day = _EXERCISES_PER_DAY_BY_EXP[experience]

    allowed_equipment = frozenset(
        _normalize_equipment_tag(eq) for eq in profile.equipment if eq.strip()
    )
    user_injuries = frozenset(_norm_token(inj) for inj in profile.injuries if inj.strip())

    filtered_pool = sorted(
        (
            ex
            for ex in exercises
            if _is_exercise_allowed(ex, allowed_equipment, user_injuries)
        ),
        key=_sort_key,
    )

    split_name, schedule = _SCHEDULES[profile.days_per_week]
    kind_counts: dict[str, int] = defaultdict(int)
    day_selections: list[tuple[str, list[ExerciseRecord]]] = []

    for kind in schedule:
        if kind == "rest":
            day_selections.append((kind, []))
        else:
            occurrence = kind_counts[kind]
            kind_counts[kind] += 1
            chosen = _select_day_exercises(kind, occurrence, filtered_pool, target_per_day)
            day_selections.append((kind, chosen))

    target_weekly_sets = prescription.weekly_sets_by_exp[experience]
    sets_matrix = _distribute_weekly_sets(day_selections, target_weekly_sets)

    plan_days: list[PlanDay] = []
    for weekday, (kind, chosen) in enumerate(day_selections):
        plan_exercises = tuple(
            PlanExercise(
                exercise=ex,
                sets=sets_matrix[weekday][idx],
                rep_min=prescription.rep_min,
                rep_max=prescription.rep_max,
                rest_s=(
                    prescription.compound_rest_s
                    if _is_compound(ex)
                    else prescription.isolation_rest_s
                ),
            )
            for idx, ex in enumerate(chosen)
        )
        plan_days.append(PlanDay(weekday=weekday, kind=kind, exercises=plan_exercises))

    return WeeklyPlan(split=split_name, goal=goal, days=tuple(plan_days))


def swap_exercise(
    plan_exercise: PlanExercise,
    profile: ProfileInput,
    exercises: Sequence[ExerciseRecord],
) -> ExerciseRecord:
    """Return a different valid exercise for the same muscle group and equipment."""
    current = plan_exercise.exercise
    target_muscle = _normalize_muscle(current.muscle_group)
    allowed_equipment = frozenset(
        _normalize_equipment_tag(eq) for eq in profile.equipment if eq.strip()
    )
    user_injuries = frozenset(_norm_token(inj) for inj in profile.injuries if inj.strip())

    candidates = [
        ex
        for ex in exercises
        if _normalize_muscle(ex.muscle_group) == target_muscle
        and ex.name.casefold() != current.name.casefold()
        and (not ex.id or not current.id or ex.id != current.id)
        and _is_exercise_allowed(ex, allowed_equipment, user_injuries)
    ]

    if not candidates:
        raise ValueError(
            f"No alternative exercise found for muscle group '{current.muscle_group}'."
        )

    current_is_compound = _is_compound(current)
    candidates.sort(
        key=lambda ex: (
            0 if _is_compound(ex) == current_is_compound else 1,
            ex.name.casefold(),
            ex.id,
        )
    )
    return replace(candidates[0])
