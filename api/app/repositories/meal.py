"""Food catalog and meal log repository."""

from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Protocol
import uuid

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.db.models import DietType, Food, MealLog, Profile, Target
from app.schemas.meal import MealLogResponse, MealLogSavedItem, MealSlot
from app.schemas.profile import TargetsResponse


@dataclass(frozen=True)
class FoodCatalogItem:
    """Read-only food row from the foods table."""

    id: uuid.UUID
    name: str
    serving: str
    kcal: int
    protein_g: float
    carbs_g: float
    fat_g: float
    diet_tags: tuple[str, ...] = ("any",)


class MealRepository(Protocol):
    """Data access contract for foods, targets, and user-scoped meal logs."""

    def list_foods(self) -> list[FoodCatalogItem]:
        """Return all foods from the foods table."""

    def search_foods(self, query: str, limit: int = 20) -> list[FoodCatalogItem]:
        """Search foods by name substring (case-insensitive)."""

    def get_foods_by_ids(self, food_ids: list[uuid.UUID]) -> dict[uuid.UUID, FoodCatalogItem]:
        """Return a mapping of food_id -> FoodCatalogItem for the requested IDs."""

    def get_user_targets(self, user_id: uuid.UUID) -> TargetsResponse | None:
        """Return the user's daily calorie and macro targets, or None."""

    def get_user_diet(self, user_id: uuid.UUID) -> DietType | None:
        """Return the user's configured diet preference, or None if no profile."""

    def list_meals(self, user_id: uuid.UUID, target_date: date) -> list[MealLogResponse]:
        """Return meal logs for user_id on target_date."""

    def create_meal(
        self,
        user_id: uuid.UUID,
        target_date: date,
        slot: MealSlot,
        photo_path: str | None,
        description: str,
        items: list[MealLogSavedItem],
        kcal: int,
        protein_g: float,
        carbs_g: float,
        fat_g: float,
        confirmed: bool,
        replace_id: uuid.UUID | None = None,
    ) -> MealLogResponse | None:
        """Persist a confirmed meal log row for user_id."""

    def clear_photo(self, user_id: uuid.UUID, path: str) -> None:
        """Remove references to an erased photo."""

    def delete_meal(self, user_id: uuid.UUID, meal_id: uuid.UUID) -> bool:
        """Delete a meal log owned by user_id, returning True if deleted."""


def _to_food_item(row: Food) -> FoodCatalogItem:
    return FoodCatalogItem(
        id=row.id,
        name=row.name,
        serving=row.serving,
        kcal=row.kcal,
        protein_g=float(row.protein_g),
        carbs_g=float(row.carbs_g),
        fat_g=float(row.fat_g),
        diet_tags=tuple(row.diet_tags),
    )


def _to_meal_response(row: MealLog) -> MealLogResponse:
    saved_items = [MealLogSavedItem.model_validate(item) for item in row.items]
    return MealLogResponse(
        id=row.id,
        user_id=row.user_id,
        date=row.date,
        slot=MealSlot(row.slot),
        photo_path=row.photo_path,
        description=row.description,
        items=saved_items,
        kcal=row.kcal,
        protein_g=float(row.protein_g),
        carbs_g=float(row.carbs_g),
        fat_g=float(row.fat_g),
        confirmed=row.confirmed,
        created_at=row.created_at,
    )


class SqlAlchemyMealRepository:
    """PostgreSQL + RLS-backed implementation of MealRepository."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def list_foods(self) -> list[FoodCatalogItem]:
        rows = self._session.scalars(select(Food).order_by(Food.name)).all()
        return [_to_food_item(row) for row in rows]

    def search_foods(self, query: str, limit: int = 20) -> list[FoodCatalogItem]:
        cleaned = query.strip()
        stmt = select(Food)
        if cleaned:
            stmt = stmt.where(Food.name.ilike(f"%{cleaned}%"))
        rows = self._session.scalars(stmt.order_by(Food.name).limit(limit)).all()
        return [_to_food_item(row) for row in rows]

    def get_foods_by_ids(self, food_ids: list[uuid.UUID]) -> dict[uuid.UUID, FoodCatalogItem]:
        if not food_ids:
            return {}
        rows = self._session.scalars(select(Food).where(Food.id.in_(food_ids))).all()
        return {row.id: _to_food_item(row) for row in rows}

    def get_user_targets(self, user_id: uuid.UUID) -> TargetsResponse | None:
        row = self._session.scalar(select(Target).where(Target.user_id == user_id))
        if row is None:
            return None
        return TargetsResponse(
            user_id=row.user_id,
            kcal=row.kcal,
            protein_g=float(row.protein_g),
            carbs_g=float(row.carbs_g),
            fat_g=float(row.fat_g),
            updated_at=row.updated_at,
        )

    def get_user_diet(self, user_id: uuid.UUID) -> DietType | None:
        return self._session.scalar(select(Profile.diet).where(Profile.user_id == user_id))

    def list_meals(self, user_id: uuid.UUID, target_date: date) -> list[MealLogResponse]:
        rows = self._session.scalars(
            select(MealLog)
            .where(MealLog.user_id == user_id, MealLog.date == target_date)
            .order_by(MealLog.created_at.asc())
        ).all()
        return [_to_meal_response(row) for row in rows]

    def create_meal(
        self,
        user_id: uuid.UUID,
        target_date: date,
        slot: MealSlot,
        photo_path: str | None,
        description: str,
        items: list[MealLogSavedItem],
        kcal: int,
        protein_g: float,
        carbs_g: float,
        fat_g: float,
        confirmed: bool,
        replace_id: uuid.UUID | None = None,
    ) -> MealLogResponse | None:
        serialized_items: list[dict[str, str | int | float]] = [
            item.model_dump() for item in items
        ]
        if replace_id is None:
            row = MealLog(user_id=user_id, created_at=datetime.now(timezone.utc))
            self._session.add(row)
        else:
            existing = self._session.scalar(
                select(MealLog).where(MealLog.id == replace_id, MealLog.user_id == user_id)
            )
            if existing is None:
                return None
            row = existing
        row.date = target_date
        row.slot = slot.value
        row.photo_path = photo_path
        row.description = description
        row.items = serialized_items
        row.kcal = kcal
        row.protein_g = Decimal(str(protein_g))
        row.carbs_g = Decimal(str(carbs_g))
        row.fat_g = Decimal(str(fat_g))
        row.confirmed = confirmed
        self._session.flush()
        return _to_meal_response(row)

    def clear_photo(self, user_id: uuid.UUID, path: str) -> None:
        self._session.execute(
            update(MealLog).where(MealLog.user_id == user_id, MealLog.photo_path == path).values(photo_path=None)
        )

    def delete_meal(self, user_id: uuid.UUID, meal_id: uuid.UUID) -> bool:
        result = self._session.execute(
            delete(MealLog).where(MealLog.id == meal_id, MealLog.user_id == user_id)
        )
        return (result.rowcount or 0) > 0
