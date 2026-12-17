"""Repository interface and SQLAlchemy implementation for complete account data deletion."""

from typing import Protocol
import uuid

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.db.models import MealLog, Plan, PlanDay, PlanExercise, Profile, Target, Weight, WorkoutLog


class AccountRepository(Protocol):
    """Data access contract for deleting all user-owned data."""

    def export_records(self, user_id: uuid.UUID) -> dict[str, list[dict[str, object]]]:
        """Return the authenticated user's records, excluding auth credentials and images."""

    def list_user_photo_paths(self, user_id: uuid.UUID) -> list[str]:
        """Return all stored photo_path values referenced in user_id's meal logs."""

    def delete_user_data(self, user_id: uuid.UUID) -> None:
        """Delete all database rows owned by user_id across every table."""


class SqlAlchemyAccountRepository:
    """PostgreSQL + RLS-backed implementation of AccountRepository."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def export_records(self, user_id: uuid.UUID) -> dict[str, list[dict[str, object]]]:
        plans = select(Plan.id).where(Plan.user_id == user_id)
        days = select(PlanDay.id).where(PlanDay.plan_id.in_(plans))
        queries = {
            model.__tablename__: select(model.__table__).where(model.user_id == user_id)
            for model in (Profile, Target, Plan, WorkoutLog, Weight, MealLog)
        }
        queries["plan_days"] = select(PlanDay.__table__).where(PlanDay.plan_id.in_(plans))
        queries["plan_exercises"] = select(PlanExercise.__table__).where(PlanExercise.plan_day_id.in_(days))
        reports = self._session.execute(text("SELECT * FROM weekly_reports WHERE user_id=:uid"),{"uid":user_id})
        result = {
            name: [dict(row) for row in self._session.execute(query).mappings()]
            for name, query in queries.items()
        }

        result["weekly_reports"] = [dict(row) for row in reports.mappings()]
        return result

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
        self._session.execute(text("DELETE FROM weekly_reports WHERE user_id=:uid"),{"uid":user_id})
        self._session.execute(text("DELETE FROM workout_reminders WHERE user_id=:uid"),{"uid":user_id})
        self._session.execute(delete(MealLog).where(MealLog.user_id == user_id))
        self._session.execute(delete(WorkoutLog).where(WorkoutLog.user_id == user_id))
        self._session.execute(delete(Weight).where(Weight.user_id == user_id))
        self._session.execute(delete(Target).where(Target.user_id == user_id))
        self._session.execute(delete(Plan).where(Plan.user_id == user_id))
        self._session.execute(delete(Profile).where(Profile.user_id == user_id))
        self._session.flush()
