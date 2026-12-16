"""Pydantic request and response schemas for /api/v1/profile."""

from datetime import date, datetime
from enum import StrEnum
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.db.models import DayKind, DietType, GoalType, SexType


class ExperienceLevel(StrEnum):
    """Training experience levels supported by the plan generator."""

    BEGINNER = "beginner"
    INTERMEDIATE = "intermediate"
    ADVANCED = "advanced"


def _clean_string_list(values: list[str]) -> list[str]:
    return [item.strip() for item in values if item.strip()]


class ProfileCreateRequest(BaseModel):
    """Payload to create a user's profile, targets, and initial weekly plan."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "height_cm": 176.0,
                "weight_kg": 74.5,
                "age": 27,
                "sex": "male",
                "goal": "ripped",
                "days_per_week": 4,
                "equipment": ["bodyweight", "dumbbell", "barbell"],
                "injuries": ["knee"],
                "diet": "veg",
                "experience": "intermediate",
            }
        }
    )

    height_cm: float = Field(..., ge=100, le=250, description="Height in centimeters (100-250).")
    weight_kg: float = Field(..., ge=30, le=300, description="Weight in kilograms (30-300).")
    age: int = Field(..., ge=13, le=100, description="Age in years (13-100).")
    sex: SexType
    goal: GoalType
    days_per_week: int = Field(..., ge=2, le=6, description="Training days per week (2-6).")
    equipment: list[str] = Field(default_factory=lambda: ["bodyweight"])
    injuries: list[str] = Field(default_factory=list)
    diet: DietType
    experience: ExperienceLevel = ExperienceLevel.INTERMEDIATE

    @field_validator("equipment", "injuries")
    @classmethod
    def normalize_list_items(cls, value: list[str]) -> list[str]:
        """Strip whitespace and drop empty strings."""
        return _clean_string_list(value)


class ProfileUpdateRequest(BaseModel):
    """Partial update payload for /api/v1/profile."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "weight_kg": 72.0,
                "goal": "strength",
                "days_per_week": 5,
                "equipment": ["barbell", "dumbbell", "cable"],
            }
        }
    )

    height_cm: float | None = Field(default=None, ge=100, le=250)
    weight_kg: float | None = Field(default=None, ge=30, le=300)
    age: int | None = Field(default=None, ge=13, le=100)
    sex: SexType | None = None
    goal: GoalType | None = None
    days_per_week: int | None = Field(default=None, ge=2, le=6)
    equipment: list[str] | None = None
    injuries: list[str] | None = None
    diet: DietType | None = None
    experience: ExperienceLevel | None = None

    @field_validator("equipment", "injuries")
    @classmethod
    def normalize_optional_list_items(cls, value: list[str] | None) -> list[str] | None:
        """Strip whitespace and drop empty strings when provided."""
        if value is None:
            return None
        return _clean_string_list(value)

    @model_validator(mode="after")
    def require_at_least_one_field(self) -> "ProfileUpdateRequest":
        """Reject empty PATCH bodies."""
        if not self.model_fields_set:
            raise ValueError("Provide at least one profile field to update.")
        return self


class ProfileResponse(BaseModel):
    """Serialized user profile."""

    user_id: uuid.UUID
    height_cm: float
    weight_kg: float
    age: int
    sex: SexType
    goal: GoalType
    days_per_week: int
    equipment: list[str]
    injuries: list[str]
    diet: DietType
    experience: ExperienceLevel
    created_at: datetime
    updated_at: datetime


class TargetsResponse(BaseModel):
    """Daily calorie and macronutrient targets."""

    user_id: uuid.UUID
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float
    updated_at: datetime


class PlanExerciseResponse(BaseModel):
    """Serialized exercise prescription inside a plan day."""

    id: uuid.UUID
    exercise_id: uuid.UUID
    name: str
    muscle_group: str
    equipment: str
    movement_type: str
    instructions: str = ""
    sets: int
    rep_min: int
    rep_max: int
    rest_s: int
    position: int


class PlanDayResponse(BaseModel):
    """Serialized weekday inside a weekly plan."""

    id: uuid.UUID
    weekday: int
    kind: DayKind
    exercises: list[PlanExerciseResponse]


class PlanResponse(BaseModel):
    """Serialized weekly workout plan."""

    id: uuid.UUID
    user_id: uuid.UUID
    week_start: date
    split: str
    status: str
    days: list[PlanDayResponse]


class ProfileBundleResponse(BaseModel):
    """Combined profile, computed targets, and active weekly plan."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "profile": {
                    "user_id": "11111111-1111-1111-1111-111111111111",
                    "height_cm": 176.0,
                    "weight_kg": 74.5,
                    "age": 27,
                    "sex": "male",
                    "goal": "ripped",
                    "days_per_week": 4,
                    "equipment": ["bodyweight", "dumbbell", "barbell"],
                    "injuries": ["knee"],
                    "diet": "veg",
                    "experience": "intermediate",
                    "created_at": "2026-12-16T12:00:00Z",
                    "updated_at": "2026-12-16T12:00:00Z",
                },
                "targets": {
                    "user_id": "11111111-1111-1111-1111-111111111111",
                    "kcal": 2254,
                    "protein_g": 149.0,
                    "carbs_g": 273.8,
                    "fat_g": 62.6,
                    "updated_at": "2026-12-16T12:00:00Z",
                },
                "plan": {
                    "id": "22222222-2222-2222-2222-222222222222",
                    "user_id": "11111111-1111-1111-1111-111111111111",
                    "week_start": "2026-12-14",
                    "split": "upper_lower",
                    "status": "active",
                    "days": [],
                },
            }
        }
    )

    profile: ProfileResponse
    targets: TargetsResponse
    plan: PlanResponse
