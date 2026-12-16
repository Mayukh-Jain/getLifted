"""Business logic orchestrating profile persistence, nutrition targets, and weekly plans."""

from datetime import date, datetime, timedelta, timezone
import uuid

from fastapi import status

from app.engine.nutrition import NutritionProfile, Targets, compute_targets
from app.engine.plan import ProfileInput, WeeklyPlan, generate_weekly_plan
from app.errors import AppError
from app.repositories.profile import ProfileRepository
from app.schemas.profile import (
    ProfileBundleResponse,
    ProfileCreateRequest,
    ProfileUpdateRequest,
)


def current_week_start(today: date | None = None) -> date:
    """Return the Monday date for the week containing today (UTC)."""
    ref = today or datetime.now(timezone.utc).date()
    return ref - timedelta(days=ref.weekday())


def _compute_plan_and_targets(
    repo: ProfileRepository,
    payload: ProfileCreateRequest,
) -> tuple[Targets, WeeklyPlan]:
    targets = compute_targets(
        NutritionProfile(
            weight_kg=payload.weight_kg,
            height_cm=payload.height_cm,
            age=payload.age,
            sex=payload.sex.value,
            days_per_week=payload.days_per_week,
            goal=payload.goal.value,
        )
    )
    exercises = repo.list_exercises()
    weekly_plan = generate_weekly_plan(
        ProfileInput(
            goal=payload.goal.value,
            days_per_week=payload.days_per_week,
            equipment=payload.equipment,
            injuries=payload.injuries,
            experience=payload.experience.value,
        ),
        exercises,
    )
    return targets, weekly_plan


def create_profile_bundle(
    repo: ProfileRepository,
    user_id: uuid.UUID,
    payload: ProfileCreateRequest,
) -> ProfileBundleResponse:
    """Create a profile, compute targets, and generate the first weekly plan."""
    if repo.get_bundle(user_id) is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="profile_exists",
            message="Profile already exists for this user. Use PATCH /api/v1/profile to update it.",
        )

    targets, weekly_plan = _compute_plan_and_targets(repo, payload)
    return repo.create_bundle(
        user_id=user_id,
        payload=payload,
        targets=targets,
        weekly_plan=weekly_plan,
        week_start=current_week_start(),
    )


def get_profile_bundle(
    repo: ProfileRepository,
    user_id: uuid.UUID,
) -> ProfileBundleResponse:
    """Return the authenticated user's profile, targets, and active plan."""
    bundle = repo.get_bundle(user_id)
    if bundle is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="profile_not_found",
            message="Profile not found.",
        )
    return bundle


def update_profile_bundle(
    repo: ProfileRepository,
    user_id: uuid.UUID,
    patch: ProfileUpdateRequest,
) -> ProfileBundleResponse:
    """Update profile fields, recompute targets, and regenerate the current week's plan."""
    existing = get_profile_bundle(repo, user_id)
    p = existing.profile

    merged = ProfileCreateRequest(
        height_cm=patch.height_cm if patch.height_cm is not None else p.height_cm,
        weight_kg=patch.weight_kg if patch.weight_kg is not None else p.weight_kg,
        age=patch.age if patch.age is not None else p.age,
        sex=patch.sex if patch.sex is not None else p.sex,
        goal=patch.goal if patch.goal is not None else p.goal,
        days_per_week=(
            patch.days_per_week if patch.days_per_week is not None else p.days_per_week
        ),
        equipment=patch.equipment if patch.equipment is not None else p.equipment,
        injuries=patch.injuries if patch.injuries is not None else p.injuries,
        diet=patch.diet if patch.diet is not None else p.diet,
        experience=patch.experience if patch.experience is not None else p.experience,
    )

    targets, weekly_plan = _compute_plan_and_targets(repo, merged)
    return repo.update_bundle(
        user_id=user_id,
        updated=merged,
        targets=targets,
        weekly_plan=weekly_plan,
        week_start=current_week_start(),
    )
