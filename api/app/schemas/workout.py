"""Pydantic request and response schemas for plans, workout logs, weights, and progress."""

from datetime import date as dt_date
from datetime import datetime, timezone
import uuid

from pydantic import BaseModel, ConfigDict, Field


def _today_utc() -> dt_date:
    return datetime.now(timezone.utc).date()


class WorkoutLogCreateRequest(BaseModel):
    """Payload to record a completed exercise or set (idempotent per plan_exercise_id + date + set_no)."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "plan_exercise_id": "33333333-3333-3333-3333-333333333333",
                "date": "2026-12-16",
                "set_no": 1,
                "reps": 8,
                "weight_kg": 60.0,
            }
        }
    )

    plan_exercise_id: uuid.UUID
    date: dt_date = Field(default_factory=_today_utc)
    set_no: int = Field(default=1, ge=1, le=20)
    reps: int = Field(..., ge=0, le=200)
    weight_kg: float = Field(..., ge=0, le=1000)


class WorkoutLogResponse(BaseModel):
    """Serialized workout log record."""

    id: uuid.UUID
    user_id: uuid.UUID
    plan_exercise_id: uuid.UUID
    exercise_id: uuid.UUID | None = None
    date: dt_date
    set_no: int
    reps: int
    weight_kg: float
    created_at: datetime


class WeightCreateRequest(BaseModel):
    """Payload to record or update a daily bodyweight entry."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "date": "2026-12-16",
                "weight_kg": 74.2,
            }
        }
    )

    date: dt_date = Field(default_factory=_today_utc)
    weight_kg: float = Field(..., ge=30, le=300)


class WeightEntryResponse(BaseModel):
    """Serialized bodyweight entry."""

    user_id: uuid.UUID
    date: dt_date
    weight_kg: float


class ExerciseLastWeightResponse(BaseModel):
    """Most recent logged weight and reps for an exercise."""

    exercise_id: uuid.UUID
    exercise_name: str
    muscle_group: str
    date: dt_date
    reps: int
    weight_kg: float
    rep_min: int | None = None
    rep_max: int | None = None
    hit_top_rep_range: bool = False


class ProgressResponse(BaseModel):
    """User's workout streak, bodyweight history, and latest weights per exercise."""

    streak_days: int
    weekly_days_trained: int = 0
    weekly_days_planned: int = 0
    weights: list[WeightEntryResponse]
    last_logged_weights: list[ExerciseLastWeightResponse]
