"""Repository contract and SQLAlchemy implementation for plans, workout logs, and weights."""

from datetime import date
from decimal import Decimal
from typing import Protocol
import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.db.models import (
    DayKind,
    Exercise,
    Plan,
    PlanDay,
    PlanExercise,
    Profile,
    Weight,
    WorkoutLog,
)
from app.engine.plan import ExerciseRecord, PlanExercise as EnginePlanExercise, ProfileInput, WeeklyPlan
from app.repositories.profile import _to_plan_response
from app.schemas.profile import PlanExerciseResponse, PlanResponse
from app.schemas.workout import (
    ExerciseLastWeightResponse,
    WeightCreateRequest,
    WeightEntryResponse,
    WorkoutLogCreateRequest,
    WorkoutLogResponse,
)


class WorkoutRepository(Protocol):
    """Persistence contract for plan operations, workout logs, weights, and progress."""

    def get_user_profile_input(self, user_id: uuid.UUID) -> ProfileInput | None:
        """Return the user's ProfileInput for plan generation/swapping, or None."""

    def list_exercises(self) -> list[ExerciseRecord]:
        """Return all catalog exercises."""

    def get_current_plan(self, user_id: uuid.UUID) -> PlanResponse | None:
        """Return the user's active plan with joined exercise details, or None."""

    def apply_flex(self, user_id: uuid.UUID, day_id: uuid.UUID, other_id: uuid.UUID | None,
                   moves: list[EnginePlanExercise]) -> None:
        ...

    def replace_current_plan(
        self,
        user_id: uuid.UUID,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> PlanResponse:
        """Archive current week's active plan (if any) and store a fresh plan."""

    def get_plan_exercise_for_swap(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> EnginePlanExercise | None:
        """Return an engine PlanExercise if owned by user_id, else None."""

    def update_plan_exercise(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
        new_exercise_id: uuid.UUID,
    ) -> PlanExerciseResponse:
        """Persist a swapped exercise_id on a user-owned PlanExercise row."""

    def plan_exercise_exists_for_user(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> bool:
        """Return True if plan_exercise_id belongs to user_id."""

    def upsert_workout_log(
        self,
        user_id: uuid.UUID,
        payload: WorkoutLogCreateRequest,
    ) -> WorkoutLogResponse:
        """Insert or update a workout log keyed by (user_id, plan_exercise_id, date)."""

    def remove_set(self, user_id: uuid.UUID, log_id: uuid.UUID) -> bool:
        """Remove one owned set."""

    def list_workout_logs(
        self,
        user_id: uuid.UUID,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[WorkoutLogResponse]:
        """Return workout logs for user_id optionally filtered by date range."""

    def upsert_weight(
        self,
        user_id: uuid.UUID,
        payload: WeightCreateRequest,
    ) -> WeightEntryResponse:
        """Insert or update a bodyweight entry keyed by (user_id, date)."""

    def list_weights(self, user_id: uuid.UUID) -> list[WeightEntryResponse]:
        """Return all bodyweight entries for user_id ordered chronologically."""

    def list_completed_workout_dates(self, user_id: uuid.UUID) -> set[date]:
        """Return distinct dates on which user_id logged at least one workout."""

    def list_last_logged_weights(
        self,
        user_id: uuid.UUID,
    ) -> list[ExerciseLastWeightResponse]:
        """Return the most recent logged weight entry per exercise for user_id."""


def build_last_logged_weights(
    rows: list[tuple[uuid.UUID, str, str, date, int, float, int, int]],
    required_sets: dict[tuple[uuid.UUID, date], int] | None = None,
) -> list[ExerciseLastWeightResponse]:
    """Summarize each exercise's latest session weight and whether every set hit rep_max.

    Expects rows ordered by (exercise_id, date desc, created_at desc).
    """
    latest_rows: dict[uuid.UUID, list[tuple[str, str, date, int, float, int, int]]] = {}
    for ex_id, ex_name, muscle_group, log_date, reps, weight_kg, rep_min, rep_max in rows:
        bucket = latest_rows.setdefault(ex_id, [])
        if not bucket or bucket[0][2] == log_date:
            bucket.append(
                (ex_name, muscle_group, log_date, reps, float(weight_kg), rep_min, rep_max)
            )

    summaries: list[ExerciseLastWeightResponse] = []
    for ex_id, session_rows in latest_rows.items():
        ex_name, muscle_group, log_date, reps, weight_kg, rep_min, rep_max = session_rows[0]
        expected = (required_sets or {}).get((ex_id, log_date), 1)
        hit_top = len(session_rows) >= expected and all(r_max > 0 and r_reps >= r_max for _, _, _, r_reps, _, _, r_max in session_rows)
        summaries.append(
            ExerciseLastWeightResponse(
                exercise_id=ex_id,
                exercise_name=ex_name,
                muscle_group=muscle_group,
                date=log_date,
                reps=reps,
                weight_kg=weight_kg,
                rep_min=rep_min,
                rep_max=rep_max,
                hit_top_rep_range=hit_top,
            )
        )

    return sorted(summaries, key=lambda item: item.exercise_name.casefold())


def _to_plan_exercise_response(item: PlanExercise) -> PlanExerciseResponse:
    return PlanExerciseResponse(
        id=item.id,
        exercise_id=item.exercise_id,
        name=item.exercise.name,
        muscle_group=item.exercise.muscle_group,
        equipment=item.exercise.equipment,
        movement_type=item.exercise.movement_type,
        instructions=item.exercise.instructions,
        sets=item.sets,
        rep_min=item.rep_min,
        rep_max=item.rep_max,
        rest_s=item.rest_s,
        position=item.position,
    )


class SqlAlchemyWorkoutRepository:
    """PostgreSQL + RLS-backed implementation of WorkoutRepository."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_user_profile_input(self, user_id: uuid.UUID) -> ProfileInput | None:
        profile = self._session.scalar(select(Profile).where(Profile.user_id == user_id))
        if profile is None:
            return None
        return ProfileInput(
            goal=profile.goal.value,
            days_per_week=profile.days_per_week,
            equipment=list(profile.equipment),
            injuries=list(profile.injuries),
            experience=profile.experience,
        )

    def list_exercises(self) -> list[ExerciseRecord]:
        rows = self._session.scalars(select(Exercise).order_by(Exercise.name)).all()
        return [
            ExerciseRecord(
                id=str(row.id),
                name=row.name,
                muscle_group=row.muscle_group,
                equipment=row.equipment,
                movement_type=row.movement_type,
                instructions=row.instructions,
                injury_tags=tuple(row.injury_tags),
            )
            for row in rows
        ]

    def get_current_plan(self, user_id: uuid.UUID) -> PlanResponse | None:
        plan = self._session.scalar(
            select(Plan)
            .where(Plan.user_id == user_id, Plan.status == "active")
            .order_by(Plan.week_start.desc(), Plan.created_at.desc())
            .options(
                selectinload(Plan.days)
                .selectinload(PlanDay.exercises)
                .selectinload(PlanExercise.exercise)
            )
        )
        return _to_plan_response(plan) if plan is not None else None

    def apply_flex(self, user_id: uuid.UUID, day_id: uuid.UUID, other_id: uuid.UUID | None,
                   moves: list[EnginePlanExercise]) -> None:
        ids = [day_id,other_id] if other_id else [day_id]
        days = {day.id: day for day in self._session.scalars(
            select(PlanDay).join(Plan).where(Plan.user_id==user_id,Plan.status=="active",
            PlanDay.id.in_(ids)).order_by(PlanDay.id).with_for_update())}
        if len(days)!=len(ids):
            raise ValueError("Plan changed. Reload before adjusting.")
        rows = list(self._session.scalars(select(PlanExercise).where(
            PlanExercise.plan_day_id.in_(ids)).with_for_update()))
        if self._session.scalar(select(WorkoutLog.id).where(
                WorkoutLog.plan_exercise_id.in_([x.id for x in rows]))):
            raise ValueError("Started sessions cannot be replaced.")
        if other_id:
            days[day_id].kind, days[other_id].kind = days[other_id].kind, days[day_id].kind
            for row in rows:
                row.position += 1000
            self._session.flush()
            for row in rows:
                row.position -= 1000
                row.plan_day_id = other_id if row.plan_day_id==day_id else day_id
        else:
            for row in rows:
                self._session.delete(row)
            self._session.flush()
            if not moves:
                days[day_id].kind=DayKind.REST
            for i,item in enumerate(moves):
                self._session.add(PlanExercise(plan_day_id=day_id,exercise_id=uuid.UUID(item.exercise.id),
                    position=i,sets=item.sets,rep_min=item.rep_min,rep_max=item.rep_max,rest_s=item.rest_s))
        self._session.flush()
        self._session.expire_all()

    def replace_current_plan(
        self,
        user_id: uuid.UUID,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> PlanResponse:
        self._session.execute(
            update(Plan)
            .where(Plan.user_id == user_id, Plan.status == "active")
            .values(status="archived")
        )
        plan = Plan(
            user_id=user_id,
            week_start=week_start,
            split=weekly_plan.split,
            status="active",
        )
        self._session.add(plan)
        self._session.flush()

        for day in weekly_plan.days:
            plan_day = PlanDay(
                plan_id=plan.id,
                weekday=day.weekday,
                kind=DayKind(day.kind),
            )
            self._session.add(plan_day)
            self._session.flush()

            for pos, ex in enumerate(day.exercises):
                self._session.add(
                    PlanExercise(
                        plan_day_id=plan_day.id,
                        exercise_id=uuid.UUID(ex.exercise.id),
                        sets=ex.sets,
                        rep_min=ex.rep_min,
                        rep_max=ex.rep_max,
                        rest_s=ex.rest_s,
                        position=pos,
                    )
                )

        self._session.flush()
        reloaded = self.get_current_plan(user_id)
        if reloaded is None:
            raise RuntimeError("Failed to reload regenerated plan.")
        return reloaded

    def _get_owned_plan_exercise(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> PlanExercise | None:
        return self._session.scalar(
            select(PlanExercise)
            .join(PlanDay, PlanDay.id == PlanExercise.plan_day_id)
            .join(Plan, Plan.id == PlanDay.plan_id)
            .where(PlanExercise.id == plan_exercise_id, Plan.user_id == user_id)
            .options(selectinload(PlanExercise.exercise))
        )

    def get_plan_exercise_for_swap(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> EnginePlanExercise | None:
        row = self._get_owned_plan_exercise(user_id, plan_exercise_id)
        if row is None:
            return None
        ex = row.exercise
        return EnginePlanExercise(
            exercise=ExerciseRecord(
                id=str(ex.id),
                name=ex.name,
                muscle_group=ex.muscle_group,
                equipment=ex.equipment,
                movement_type=ex.movement_type,
                instructions=ex.instructions,
                injury_tags=tuple(ex.injury_tags),
            ),
            sets=row.sets,
            rep_min=row.rep_min,
            rep_max=row.rep_max,
            rest_s=row.rest_s,
        )

    def update_plan_exercise(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
        new_exercise_id: uuid.UUID,
    ) -> PlanExerciseResponse:
        row = self._get_owned_plan_exercise(user_id, plan_exercise_id)
        if row is None:
            raise LookupError("Plan exercise not found.")
        row.exercise_id = new_exercise_id
        self._session.flush()
        self._session.expire(row, ["exercise"])
        reloaded = self._get_owned_plan_exercise(user_id, plan_exercise_id)
        if reloaded is None:
            raise RuntimeError("Failed to reload swapped plan exercise.")
        return _to_plan_exercise_response(reloaded)

    def plan_exercise_exists_for_user(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> bool:
        return self._get_owned_plan_exercise(user_id, plan_exercise_id) is not None

    def upsert_workout_log(
        self,
        user_id: uuid.UUID,
        payload: WorkoutLogCreateRequest,
    ) -> WorkoutLogResponse:
        statement = insert(WorkoutLog).values(
            user_id=user_id,
            plan_exercise_id=payload.plan_exercise_id,
            date=payload.date,
            set_no=payload.set_no,
            reps=payload.reps,
            weight_kg=Decimal(str(payload.weight_kg)),
        )
        upsert = statement.on_conflict_do_update(
            index_elements=["user_id", "plan_exercise_id", "date", "set_no"],
            set_={"reps": statement.excluded.reps, "weight_kg": statement.excluded.weight_kg},
        )
        row = self._session.scalars(
            upsert.returning(WorkoutLog), execution_options={"populate_existing": True}
        ).one()

        return WorkoutLogResponse(
            id=row.id,
            user_id=row.user_id,
            plan_exercise_id=row.plan_exercise_id,
            date=row.date,
            set_no=row.set_no,
            reps=row.reps,
            weight_kg=float(row.weight_kg),
            created_at=row.created_at,
        )

    def remove_set(self, user_id: uuid.UUID, log_id: uuid.UUID) -> bool:
        removed = self._session.scalar(
            delete(WorkoutLog)
            .where(WorkoutLog.id == log_id, WorkoutLog.user_id == user_id)
            .returning(WorkoutLog.id)
        )
        return removed is not None

    def list_workout_logs(
        self,
        user_id: uuid.UUID,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[WorkoutLogResponse]:
        stmt = (
            select(WorkoutLog, PlanExercise.exercise_id)
            .join(PlanExercise, PlanExercise.id == WorkoutLog.plan_exercise_id)
            .where(WorkoutLog.user_id == user_id)
        )
        if date_from is not None:
            stmt = stmt.where(WorkoutLog.date >= date_from)
        if date_to is not None:
            stmt = stmt.where(WorkoutLog.date <= date_to)
        rows = self._session.execute(
            stmt.order_by(WorkoutLog.date.asc(), WorkoutLog.created_at.asc())
        ).all()
        return [
            WorkoutLogResponse(
                exercise_id=exercise_id,
                id=row.id,
                user_id=row.user_id,
                plan_exercise_id=row.plan_exercise_id,
                date=row.date,
                set_no=row.set_no,
                reps=row.reps,
                weight_kg=float(row.weight_kg),
                created_at=row.created_at,
            )
            for row, exercise_id in rows
        ]

    def upsert_weight(
        self,
        user_id: uuid.UUID,
        payload: WeightCreateRequest,
    ) -> WeightEntryResponse:
        existing = self._session.scalar(
            select(Weight).where(
                Weight.user_id == user_id,
                Weight.date == payload.date,
            )
        )
        if existing is not None:
            existing.weight_kg = Decimal(str(payload.weight_kg))
            row = existing
        else:
            row = Weight(
                user_id=user_id,
                date=payload.date,
                weight_kg=Decimal(str(payload.weight_kg)),
            )
            self._session.add(row)
        self._session.flush()

        return WeightEntryResponse(
            user_id=row.user_id,
            date=row.date,
            weight_kg=float(row.weight_kg),
        )

    def list_weights(self, user_id: uuid.UUID) -> list[WeightEntryResponse]:
        rows = self._session.scalars(
            select(Weight)
            .where(Weight.user_id == user_id)
            .order_by(Weight.date.asc())
        ).all()
        return [
            WeightEntryResponse(
                user_id=row.user_id,
                date=row.date,
                weight_kg=float(row.weight_kg),
            )
            for row in rows
        ]

    def list_completed_workout_dates(self, user_id: uuid.UUID) -> set[date]:
        # A quick completion records the prescribed final set. Earlier sets
        # alone do not complete a day, and extra sets cannot replace a move.
        expected = (
            select(func.count(PlanExercise.id))
            .where(PlanExercise.plan_day_id == PlanDay.id)
            .correlate(PlanDay)
            .scalar_subquery()
        )
        dates = self._session.scalars(
            select(WorkoutLog.date)
            .join(PlanExercise, PlanExercise.id == WorkoutLog.plan_exercise_id)
            .join(PlanDay, PlanDay.id == PlanExercise.plan_day_id)
            .where(WorkoutLog.user_id == user_id, WorkoutLog.set_no == PlanExercise.sets)
            .group_by(WorkoutLog.date, PlanDay.id)
            .having(func.count(PlanExercise.id.distinct()) == expected)
        ).all()
        return set(dates)

    def list_last_logged_weights(
        self,
        user_id: uuid.UUID,
    ) -> list[ExerciseLastWeightResponse]:
        rows = self._session.execute(
            select(
                Exercise.id,
                Exercise.name,
                Exercise.muscle_group,
                WorkoutLog.date,
                WorkoutLog.reps,
                WorkoutLog.weight_kg,
                PlanExercise.rep_min,
                PlanExercise.rep_max,
                PlanExercise.sets,
            )
            .join(PlanExercise, PlanExercise.exercise_id == Exercise.id)
            .join(WorkoutLog, WorkoutLog.plan_exercise_id == PlanExercise.id)
            .where(WorkoutLog.user_id == user_id)
            .order_by(
                Exercise.id,
                WorkoutLog.date.desc(),
                WorkoutLog.created_at.desc(),
            )
        ).all()

        normalized = [
            (
                ex_id,
                ex_name,
                muscle_group,
                log_date,
                reps,
                float(weight_kg),
                rep_min,
                rep_max,
            )
            for ex_id, ex_name, muscle_group, log_date, reps, weight_kg, rep_min, rep_max, _sets in rows
        ]
        required = {(row[0], row[3]): row[8] for row in rows}
        return build_last_logged_weights(normalized, required)
