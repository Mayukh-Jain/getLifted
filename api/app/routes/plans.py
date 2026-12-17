"""Authenticated /api/v1 routes for plans, swaps, workout logs, weights, and progress."""

from datetime import date
from typing import Annotated
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.services.reminders import Reminder, schedule
from app.services.flex import flex, library, recommend, Preview
from app.engine.flex import FlexRequest, Target
from app.engine.plan import ExerciseRecord
from app.auth import get_current_user_id
from app.errors import ErrorResponse
from app.repositories.workout import SqlAlchemyWorkoutRepository, WorkoutRepository
from app.routes.profile import get_db_session
from app.schemas.profile import PlanExerciseResponse, PlanResponse
from app.schemas.workout import (
    ProgressResponse,
    WeightCreateRequest,
    WeightEntryResponse,
    WorkoutLogCreateRequest,
    WorkoutLogResponse,
)
from app.services.workout_service import (
    add_weight_entry,
    get_current_plan,
    get_progress_summary,
    list_workout_logs,
    log_workout_set,
    regenerate_current_plan,
    swap_plan_exercise,
    undo_set,
)

router = APIRouter(prefix="/api/v1", tags=["plans & workouts"])

_AUTH_ERROR_RESPONSES: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Missing or invalid bearer token."},
    422: {"model": ErrorResponse, "description": "Validation error."},
}


def get_workout_repo(
    session: Annotated[Session, Depends(get_db_session)],
) -> WorkoutRepository:
    """Construct the workout repository bound to the current RLS session."""
    return SqlAlchemyWorkoutRepository(session)


@router.get(
    "/plans/current",
    response_model=PlanResponse,
    status_code=status.HTTP_200_OK,
    summary="Get the active weekly plan",
    responses={
        **_AUTH_ERROR_RESPONSES,
        404: {"model": ErrorResponse, "description": "No active plan found."},
    },
)
def read_current_plan(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> PlanResponse:
    """Return this week's active plan with days and exercise instructions."""
    return get_current_plan(repo, user_id)


@router.post(
    "/plans/regenerate",
    response_model=PlanResponse,
    status_code=status.HTTP_200_OK,
    summary="Regenerate the active weekly plan",
    responses={
        **_AUTH_ERROR_RESPONSES,
        404: {"model": ErrorResponse, "description": "Profile not found."},
    },
)
def regenerate_plan(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> PlanResponse:
    """Build and persist a fresh plan from the current profile."""
    return regenerate_current_plan(repo, user_id)


@router.post(
    "/plan-exercises/{id}/swap",
    response_model=PlanExerciseResponse,
    status_code=status.HTTP_200_OK,
    summary="Swap a prescribed exercise",
    responses={
        **_AUTH_ERROR_RESPONSES,
        404: {"model": ErrorResponse, "description": "Plan exercise or profile not found."},
        409: {"model": ErrorResponse, "description": "No compatible swap available."},
    },
)
def swap_exercise_route(
    id: uuid.UUID,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> PlanExerciseResponse:
    """Swap a plan exercise using the deterministic engine and persist the change."""
    return swap_plan_exercise(repo, user_id, id)


@router.post(
    "/workout-logs",
    response_model=WorkoutLogResponse,
    status_code=status.HTTP_200_OK,
    summary="Log a completed exercise or set",
    responses={
        **_AUTH_ERROR_RESPONSES,
        404: {"model": ErrorResponse, "description": "Plan exercise not found."},
    },
)
def create_workout_log(
    payload: WorkoutLogCreateRequest,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> WorkoutLogResponse:
    """Record a completed exercise or set idempotently for (plan_exercise_id, date, set_no)."""
    return log_workout_set(repo, user_id, payload)


@router.get(
    "/workout-logs",
    response_model=list[WorkoutLogResponse],
    status_code=status.HTTP_200_OK,
    summary="List completed workout logs",
    responses={401: _AUTH_ERROR_RESPONSES[401]},
)
def read_workout_logs(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
) -> list[WorkoutLogResponse]:
    """Return the authenticated user's workout logs, optionally filtered by date range."""
    return list_workout_logs(repo, user_id, date_from=date_from, date_to=date_to)


@router.get(
    "/progress",
    response_model=ProgressResponse,
    status_code=status.HTTP_200_OK,
    summary="Get training streak, bodyweight history, and latest exercise weights",
    responses={401: _AUTH_ERROR_RESPONSES[401]},
)
def read_progress(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> ProgressResponse:
    """Return current streak, bodyweight entries, and last logged weight per exercise."""
    return get_progress_summary(repo, user_id)


@router.post(
    "/weights",
    response_model=WeightEntryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add or update a bodyweight entry",
    responses=_AUTH_ERROR_RESPONSES,
)
def create_weight_entry(
    payload: WeightCreateRequest,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> WeightEntryResponse:
    """Record or update a daily bodyweight entry."""
    return add_weight_entry(repo, user_id, payload)


@router.delete("/workout-logs/{log_id}", status_code=204)
def delete_workout_log(
    log_id: uuid.UUID,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> Response:
    """Undo one saved set."""
    undo_set(repo, user_id, log_id)
    return Response(status_code=204)


@router.get("/exercises")
def exercise_library(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
) -> list[ExerciseRecord]:
    return library(repo,user_id)


@router.post("/plans/flex")
def adjust_session(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
    payload: FlexRequest,
) -> Preview:
    return flex(repo,user_id,payload)


@router.get("/plan-exercises/{item_id}/target")
def suggest_target(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[WorkoutRepository, Depends(get_workout_repo)],
    item_id: uuid.UUID, before: date, effort: str,
) -> Target | None:
    return recommend(repo,user_id,item_id,before,effort)


@router.put("/reminder", status_code=204)
def reminder(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    session: Annotated[Session, Depends(get_db_session)],
    payload: Reminder | None = None,
) -> Response:
    schedule(session,user_id,payload)
    return Response(status_code=204)
