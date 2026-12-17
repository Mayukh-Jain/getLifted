"""Service functions for plans, exercise swaps, workout logging, weights, and progress."""

from datetime import date, datetime, timedelta, timezone
import uuid

from fastapi import status

from app.db.models import DayKind
from app.engine.plan import generate_weekly_plan, swap_exercise
from app.errors import AppError
from app.repositories.workout import WorkoutRepository
from app.schemas.profile import PlanExerciseResponse, PlanResponse
from app.schemas.workout import (
    ProgressResponse,
    WeightCreateRequest,
    WeightEntryResponse,
    WorkoutLogCreateRequest,
    WorkoutLogResponse,
)
from app.services.profile_service import current_week_start


def get_current_plan(repo: WorkoutRepository, user_id: uuid.UUID) -> PlanResponse:
    """Fetch the user's current active weekly plan."""
    plan = repo.get_current_plan(user_id)
    if plan is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="plan_not_found",
            message="No active weekly plan found.",
        )
    return plan


def regenerate_current_plan(
    repo: WorkoutRepository,
    user_id: uuid.UUID,
) -> PlanResponse:
    """Generate and persist a fresh weekly plan from the user's current profile."""
    profile_input = repo.get_user_profile_input(user_id)
    if profile_input is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="profile_not_found",
            message="Profile not found.",
        )

    exercises = repo.list_exercises()
    weekly_plan = generate_weekly_plan(profile_input, exercises)
    return repo.replace_current_plan(user_id, weekly_plan, current_week_start())


def swap_plan_exercise(
    repo: WorkoutRepository,
    user_id: uuid.UUID,
    plan_exercise_id: uuid.UUID,
) -> PlanExerciseResponse:
    """Swap a prescribed exercise using the deterministic engine and persist it."""
    profile_input = repo.get_user_profile_input(user_id)
    if profile_input is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="profile_not_found",
            message="Profile not found.",
        )

    current_item = repo.get_plan_exercise_for_swap(user_id, plan_exercise_id)
    if current_item is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="plan_exercise_not_found",
            message="Plan exercise not found.",
        )

    if any(row.plan_exercise_id == plan_exercise_id for row in repo.list_workout_logs(user_id)):
        raise AppError(status_code=409, code="started", message="A logged exercise cannot be swapped.")
    catalog = repo.list_exercises()
    try:
        replacement = swap_exercise(current_item, profile_input, catalog)
    except ValueError as exc:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="no_swap_available",
            message=str(exc),
        ) from exc

    return repo.update_plan_exercise(
        user_id=user_id,
        plan_exercise_id=plan_exercise_id,
        new_exercise_id=uuid.UUID(replacement.id),
    )


def log_workout_set(
    repo: WorkoutRepository,
    user_id: uuid.UUID,
    payload: WorkoutLogCreateRequest,
) -> WorkoutLogResponse:
    """Record a completed exercise or set idempotently per (plan_exercise_id, date, set_no)."""
    if not repo.plan_exercise_exists_for_user(user_id, payload.plan_exercise_id):
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="plan_exercise_not_found",
            message="Plan exercise not found.",
        )
    return repo.upsert_workout_log(user_id, payload)


def undo_set(repo: WorkoutRepository, user_id: uuid.UUID, log_id: uuid.UUID) -> None:
    if not repo.remove_set(user_id, log_id):
        raise AppError(status_code=404, code="set_not_found", message="Set not found.")


def list_workout_logs(
    repo: WorkoutRepository,
    user_id: uuid.UUID,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[WorkoutLogResponse]:
    """Return the user's logged workouts optionally filtered by date range."""
    return repo.list_workout_logs(user_id, date_from=date_from, date_to=date_to)


def add_weight_entry(
    repo: WorkoutRepository,
    user_id: uuid.UUID,
    payload: WeightCreateRequest,
) -> WeightEntryResponse:
    """Record or update a daily bodyweight measurement."""
    return repo.upsert_weight(user_id, payload)


def compute_training_streak(
    plan: PlanResponse | None,
    completed_dates: set[date],
    today: date | None = None,
) -> int:
    """Count consecutive planned training days completed, bridging over rest days."""
    if plan is None or not completed_dates:
        return 0

    ref_today = today or datetime.now(timezone.utc).date()
    day_kinds = {day.weekday: day.kind for day in plan.days}
    earliest_completed = min(completed_dates)

    cursor = ref_today if ref_today in completed_dates else ref_today - timedelta(days=1)
    streak = 0

    while cursor >= earliest_completed:
        kind = day_kinds.get(cursor.weekday())
        if kind is None or kind == DayKind.REST:
            cursor -= timedelta(days=1)
            continue
        if cursor in completed_dates:
            streak += 1
            cursor -= timedelta(days=1)
        else:
            break

    return streak


def compute_weekly_completion(
    plan: PlanResponse | None,
    completed_dates: set[date],
) -> tuple[int, int]:
    """Return (days_trained, days_planned) for the current active weekly plan."""
    if plan is None:
        return (0, 0)

    planned_dates = [
        plan.week_start + timedelta(days=day.weekday)
        for day in plan.days
        if day.kind != DayKind.REST
    ]
    days_planned = len(planned_dates)
    days_trained = sum(1 for day_date in planned_dates if day_date in completed_dates)
    return (days_trained, days_planned)


def get_progress_summary(
    repo: WorkoutRepository,
    user_id: uuid.UUID,
    today: date | None = None,
) -> ProgressResponse:
    """Compute current streak, weekly completion, bodyweight history, and latest weights."""
    plan = repo.get_current_plan(user_id)
    completed_dates = repo.list_completed_workout_dates(user_id)
    streak = compute_training_streak(plan, completed_dates, today=today)
    days_trained, days_planned = compute_weekly_completion(plan, completed_dates)
    weights = repo.list_weights(user_id)
    last_weights = repo.list_last_logged_weights(user_id)

    return ProgressResponse(
        streak_days=streak,
        weekly_days_trained=days_trained,
        weekly_days_planned=days_planned,
        weights=weights,
        last_logged_weights=last_weights,
    )
