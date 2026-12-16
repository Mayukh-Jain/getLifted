"""Repository interface and SQLAlchemy implementation for complete account data deletion."""

from typing import Protocol
import uuid

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.db.models import MealLog, Plan, Profile, Target, Weight, WorkoutLog


class AccountRepository(Protocol):
    """Data access contract for deleting all user-owned data."""

    def list_user_photo_paths(self, user_id: uuid.UUID) -> list[str]:
        """Return all stored photo_path values referenced in user_id's meal logs."""

    def delete_user_data(self, user_id: uuid.UUID) -> None:
        """Delete all database rows owned by user_id across every table."""


class SqlAlchemyAccountRepository:
    """PostgreSQL + RLS-backed implementation of AccountRepository."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def list_user_photo_paths(self, user_id: uuid.UUID) -> list[str]:
        rows = self._session.scalars(
            select(MealLog.photo_path).where(
                MealLog.user_id == user_id,
                MealLog.photo_path.is_not(None),
            )
        ).all()
        return [path for path in rows if isinstance(path, str) and path]

    def delete_user_data(self, user_id: uuid.UUID) -> None:
        # Plans delete cascades through plan_days -> plan_exercises and workout_logs.
        self._session.execute(delete(MealLog).where(MealLog.user_id == user_id))
        self._session.execute(delete(WorkoutLog).where(WorkoutLog.user_id == user_id))
        self._session.execute(delete(Weight).where(Weight.user_id == user_id))
        self._session.execute(delete(Target).where(Target.user_id == user_id))
        self._session.execute(delete(Plan).where(Plan.user_id == user_id))
        self._session.execute(delete(Profile).where(Profile.user_id == user_id))
        self._session.flush()
