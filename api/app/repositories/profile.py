"""Profile, targets, and weekly plan repository interfaces and SQLAlchemy implementation."""

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Protocol
import uuid

from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload

from app.db.models import (
    DayKind,
    Exercise,
    Plan,
    PlanDay,
    PlanExercise,
    Profile,
    Target,
)
from app.engine.nutrition import Targets as EngineTargets
from app.engine.plan import ExerciseRecord, WeeklyPlan
from app.schemas.profile import (
    ExperienceLevel,
    PlanDayResponse,
    PlanExerciseResponse,
    PlanResponse,
    ProfileBundleResponse,
    ProfileCreateRequest,
    ProfileResponse,
    TargetsResponse,
)


class ProfileRepository(Protocol):
    """Persistence contract for profile, targets, and active plan bundles."""

    def list_exercises(self) -> list[ExerciseRecord]:
        """Return all catalog exercises mapped to engine ExerciseRecord."""

    def get_bundle(self, user_id: uuid.UUID) -> ProfileBundleResponse | None:
        """Fetch a user's profile, targets, and active plan, or None if missing."""

    def create_bundle(
        self,
        user_id: uuid.UUID,
        payload: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        """Persist a new profile, computed targets, and initial weekly plan."""

    def update_bundle(
        self,
        user_id: uuid.UUID,
        updated: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        """Update profile, recomputed targets, and regenerate current week's plan."""


def _to_profile_response(row: Profile) -> ProfileResponse:
    return ProfileResponse(
        user_id=row.user_id,
        height_cm=float(row.height_cm),
        weight_kg=float(row.weight_kg),
        age=row.age,
        sex=row.sex,
        goal=row.goal,
        days_per_week=row.days_per_week,
        equipment=list(row.equipment),
        injuries=list(row.injuries),
        diet=row.diet,
        experience=ExperienceLevel(row.experience),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _to_targets_response(row: Target) -> TargetsResponse:
    return TargetsResponse(
        user_id=row.user_id,
        kcal=row.kcal,
        protein_g=float(row.protein_g),
        carbs_g=float(row.carbs_g),
        fat_g=float(row.fat_g),
        updated_at=row.updated_at,
    )


def _to_plan_response(plan: Plan) -> PlanResponse:
    sorted_days = sorted(plan.days, key=lambda day: day.weekday)
    days_out: list[PlanDayResponse] = []
    for day in sorted_days:
        sorted_exercises = sorted(day.exercises, key=lambda item: item.position)
        ex_out = [
            PlanExerciseResponse(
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
            for item in sorted_exercises
        ]
        days_out.append(
            PlanDayResponse(
                id=day.id,
                weekday=day.weekday,
                kind=day.kind,
                exercises=ex_out,
            )
        )
    return PlanResponse(
        id=plan.id,
        user_id=plan.user_id,
        week_start=plan.week_start,
        split=plan.split,
        status=plan.status,
        days=days_out,
    )


class SqlAlchemyProfileRepository:
    """PostgreSQL + RLS-backed implementation of ProfileRepository."""

    def __init__(self, session: Session) -> None:
        self._session = session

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

    def get_bundle(self, user_id: uuid.UUID) -> ProfileBundleResponse | None:
        profile = self._session.scalar(
            select(Profile).where(Profile.user_id == user_id)
        )
        if profile is None:
            return None

        target = self._session.scalar(
            select(Target).where(Target.user_id == user_id)
        )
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
        if target is None or plan is None:
            return None

        return ProfileBundleResponse(
            profile=_to_profile_response(profile),
            targets=_to_targets_response(target),
            plan=_to_plan_response(plan),
        )

    def create_bundle(
        self,
        user_id: uuid.UUID,
        payload: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        now = datetime.now(timezone.utc)
        profile = Profile(
            user_id=user_id,
            height_cm=Decimal(str(payload.height_cm)),
            weight_kg=Decimal(str(payload.weight_kg)),
            age=payload.age,
            sex=payload.sex,
            goal=payload.goal,
            days_per_week=payload.days_per_week,
            equipment=list(payload.equipment),
            injuries=list(payload.injuries),
            diet=payload.diet,
            experience=payload.experience.value,
            created_at=now,
            updated_at=now,
        )
        target = Target(
            user_id=user_id,
            kcal=targets.kcal,
            protein_g=Decimal(str(targets.protein_g)),
            carbs_g=Decimal(str(targets.carbs_g)),
            fat_g=Decimal(str(targets.fat_g)),
            updated_at=now,
        )
        self._session.add(profile)
        self._session.add(target)
        plan = self._persist_plan(user_id, weekly_plan, week_start)
        self._session.flush()

        bundle = self.get_bundle(user_id)
        if bundle is None:
            raise RuntimeError("Failed to reload created profile bundle.")
        _ = plan
        return bundle

    def update_bundle(
        self,
        user_id: uuid.UUID,
        updated: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        now = datetime.now(timezone.utc)
        profile = self._session.scalar(
            select(Profile).where(Profile.user_id == user_id)
        )
        if profile is None:
            raise LookupError("Profile not found.")

        profile.height_cm = Decimal(str(updated.height_cm))
        profile.weight_kg = Decimal(str(updated.weight_kg))
        profile.age = updated.age
        profile.sex = updated.sex
        profile.goal = updated.goal
        profile.days_per_week = updated.days_per_week
        profile.equipment = list(updated.equipment)
        profile.injuries = list(updated.injuries)
        profile.diet = updated.diet
        profile.experience = updated.experience.value
        profile.updated_at = now

        target = self._session.scalar(
            select(Target).where(Target.user_id == user_id)
        )
        if target is None:
            target = Target(
                user_id=user_id,
                kcal=targets.kcal,
                protein_g=Decimal(str(targets.protein_g)),
                carbs_g=Decimal(str(targets.carbs_g)),
                fat_g=Decimal(str(targets.fat_g)),
                updated_at=now,
            )
            self._session.add(target)
        else:
            target.kcal = targets.kcal
            target.protein_g = Decimal(str(targets.protein_g))
            target.carbs_g = Decimal(str(targets.carbs_g))
            target.fat_g = Decimal(str(targets.fat_g))
            target.updated_at = now

        self._session.execute(
            update(Plan)
            .where(Plan.user_id == user_id, Plan.status == "active", Plan.week_start == week_start)
            .values(status="archived")
        )
        self._persist_plan(user_id, weekly_plan, week_start)
        self._session.flush()

        bundle = self.get_bundle(user_id)
        if bundle is None:
            raise RuntimeError("Failed to reload updated profile bundle.")
        return bundle

    def _persist_plan(
        self,
        user_id: uuid.UUID,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> Plan:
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
                plan_ex = PlanExercise(
                    plan_day_id=plan_day.id,
                    exercise_id=uuid.UUID(ex.exercise.id),
                    sets=ex.sets,
                    rep_min=ex.rep_min,
                    rep_max=ex.rep_max,
                    rest_s=ex.rest_s,
                    position=pos,
                )
                self._session.add(plan_ex)
        return plan
