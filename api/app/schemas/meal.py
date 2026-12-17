"""Pydantic schemas for meal analysis, recommendations, and meal logging."""

from datetime import date as dt_date
from datetime import datetime, timezone
from enum import StrEnum
import uuid

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.db.models import DietType


def _today_utc() -> dt_date:
    return datetime.now(timezone.utc).date()


class MealSlot(StrEnum):
    """Supported daily meal slots."""

    BREAKFAST = "breakfast"
    LUNCH = "lunch"
    SNACK = "snack"
    DINNER = "dinner"


class AnalyzedMealItem(BaseModel):
    """Single dish matched (or unmatched) against the foods table."""

    dish_name: str
    matched: bool
    food_id: uuid.UUID | None = None
    matched_food_name: str | None = None
    serving: str | None = None
    servings: float
    kcal: int | None = None
    protein_g: float | None = None
    carbs_g: float | None = None
    fat_g: float | None = None


class MealAnalyzeResponse(BaseModel):
    """Non-persisted meal estimate returned by POST /api/v1/meals/analyze."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "estimate": True,
                "photo_path": "11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.jpg",
                "description": "2 rotis and 1 bowl dal",
                "items": [
                    {
                        "dish_name": "Roti (Whole Wheat)",
                        "matched": True,
                        "food_id": "33333333-3333-3333-3333-333333333333",
                        "matched_food_name": "Roti (Whole Wheat)",
                        "serving": "1 medium (35 g)",
                        "servings": 2.0,
                        "kcal": 210,
                        "protein_g": 6.8,
                        "carbs_g": 41.0,
                        "fat_g": 2.4,
                    }
                ],
                "total_kcal": 210,
                "total_protein_g": 6.8,
                "total_carbs_g": 41.0,
                "total_fat_g": 2.4,
            }
        }
    )

    estimate: bool = True
    photo_path: str | None
    photo_url: str | None = None
    description: str
    items: list[AnalyzedMealItem]
    total_kcal: int
    total_protein_g: float
    total_carbs_g: float
    total_fat_g: float


class RecommendedFoodItem(BaseModel):
    """Single recommended food entry backed by the foods table."""

    food_id: uuid.UUID
    name: str
    serving: str
    servings: float
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float


class RecommendedMealSlotResponse(BaseModel):
    """Recommended meal slot with food items and macro totals."""

    slot: MealSlot
    meal_name: str
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float
    items: list[RecommendedFoodItem]


class FoodAlternativeResponse(BaseModel):
    """Alternative food from the foods catalog for swapping a meal slot."""

    food_id: uuid.UUID
    name: str
    serving: str
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float
    diet_tags: list[str]


class FoodQuery(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=100)


class FoodEstimate(BaseModel):
    """Estimated values for one specified serving, kept private to the meal."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)
    name: str = Field(min_length=1, max_length=120)
    serving: str = Field(min_length=1, max_length=100)
    kcal: int = Field(ge=0, le=20000, strict=True)
    protein_g: float = Field(ge=0, le=2000, strict=True)
    carbs_g: float = Field(ge=0, le=2000, strict=True)
    fat_g: float = Field(ge=0, le=2000, strict=True)


class MealItemInput(BaseModel):
    """Confirmed food item and serving count to save in a meal log."""

    food_id: uuid.UUID | None = None
    estimate: FoodEstimate | None = None
    servings: float = Field(..., gt=0, le=20)

    @model_validator(mode="after")
    def one_source(self) -> "MealItemInput":
        if (self.food_id is None) == (self.estimate is None):
            raise ValueError("Provide exactly one food ID or estimate.")
        return self


class MealLogCreateRequest(BaseModel):
    """Payload to save a confirmed meal log with catalog items or reviewed estimates."""

    date: dt_date = Field(default_factory=_today_utc)
    slot: MealSlot
    items: list[MealItemInput] = Field(..., min_length=1)
    description: str = Field(default="", max_length=300)
    photo_path: str | None = None
    confirmed: bool = True


class MealLogSavedItem(BaseModel):
    """Persisted food item snapshot stored in meal_logs.items."""

    food_id: str | None
    estimate: FoodEstimate | None = None
    name: str
    serving: str
    servings: float
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float


class MealLogResponse(BaseModel):
    """Serialized meal log row."""

    id: uuid.UUID
    user_id: uuid.UUID
    date: dt_date
    slot: MealSlot
    photo_path: str | None = None
    photo_url: str | None = None
    description: str
    items: list[MealLogSavedItem]
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float
    confirmed: bool
    created_at: datetime


class SignedPhotoUrlResponse(BaseModel):
    """Short-lived signed URL for viewing a private meal photo."""

    photo_path: str
    signed_url: str
    expires_in_s: int


class RecommendationsQueryDiet(StrEnum):
    """Diet query enum mirroring DietType."""

    VEG = DietType.VEG.value
    EGG = DietType.EGG.value
    ANY = DietType.ANY.value
