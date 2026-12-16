"""SQLAlchemy 2.0 ORM models matching the PostgreSQL schema."""

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Table,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class GoalType(StrEnum):
    """Supported fitness goals."""

    STRENGTH = "strength"
    RIPPED = "ripped"
    FIT = "fit"


class SexType(StrEnum):
    """Biological sex options used for calorie/target formulas."""

    FEMALE = "female"
    MALE = "male"
    OTHER = "other"


class DietType(StrEnum):
    """Supported dietary preferences."""

    VEG = "veg"
    EGG = "egg"
    ANY = "any"


class DayKind(StrEnum):
    """Kind of day within a weekly workout plan."""

    FULL = "full"
    UPPER = "upper"
    LOWER = "lower"
    PUSH = "push"
    PULL = "pull"
    LEGS = "legs"
    REST = "rest"


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [member.value for member in enum_cls]


goal_type_enum = ENUM(
    GoalType,
    name="goal_type",
    values_callable=_enum_values,
    create_type=False,
)
sex_type_enum = ENUM(
    SexType,
    name="sex_type",
    values_callable=_enum_values,
    create_type=False,
)
diet_type_enum = ENUM(
    DietType,
    name="diet_type",
    values_callable=_enum_values,
    create_type=False,
)
day_kind_enum = ENUM(
    DayKind,
    name="day_kind",
    values_callable=_enum_values,
    create_type=False,
)

# Stub table reference for Supabase's auth.users so foreign keys validate in MetaData.
auth_users_table = Table(
    "users",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    schema="auth",
)


class Profile(Base):
    """User fitness profile and preferences."""

    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint("height_cm > 0", name="ck_profiles_height_positive"),
        CheckConstraint("weight_kg > 0", name="ck_profiles_weight_positive"),
        CheckConstraint("age BETWEEN 13 AND 120", name="ck_profiles_age_range"),
        CheckConstraint("days_per_week BETWEEN 1 AND 7", name="ck_profiles_days_range"),
        CheckConstraint(
            "experience IN ('beginner', 'intermediate', 'advanced')",
            name="ck_profiles_experience",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    height_cm: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    age: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    sex: Mapped[SexType] = mapped_column(sex_type_enum, nullable=False)
    goal: Mapped[GoalType] = mapped_column(goal_type_enum, nullable=False)
    days_per_week: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    equipment: Mapped[list[str]] = mapped_column(
        ARRAY(Text),
        nullable=False,
        server_default=text("'{}'::text[]"),
    )
    injuries: Mapped[list[str]] = mapped_column(
        ARRAY(Text),
        nullable=False,
        server_default=text("'{}'::text[]"),
    )
    diet: Mapped[DietType] = mapped_column(
        diet_type_enum,
        nullable=False,
        server_default=text("'any'::diet_type"),
    )
    experience: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("'intermediate'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Exercise(Base):
    """Shared read-only exercise catalog."""

    __tablename__ = "exercises"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    name: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    muscle_group: Mapped[str] = mapped_column(Text, nullable=False)
    equipment: Mapped[str] = mapped_column(Text, nullable=False)
    movement_type: Mapped[str] = mapped_column(Text, nullable=False)
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    injury_tags: Mapped[list[str]] = mapped_column(
        ARRAY(Text),
        nullable=False,
        server_default=text("'{}'::text[]"),
    )


class Plan(Base):
    """User's generated weekly workout plan."""

    __tablename__ = "plans"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'archived')", name="ck_plans_status"),
        Index("ix_plans_user_id_week_start", "user_id", "week_start"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    week_start: Mapped[date] = mapped_column(Date, nullable=False)
    split: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("'active'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    days: Mapped[list["PlanDay"]] = relationship(
        back_populates="plan",
        cascade="all, delete-orphan",
    )


class PlanDay(Base):
    """Individual weekday entry inside a weekly plan."""

    __tablename__ = "plan_days"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 0 AND 6", name="ck_plan_days_weekday_range"),
        UniqueConstraint("plan_id", "weekday", name="uq_plan_days_plan_weekday"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("plans.id", ondelete="CASCADE"),
        nullable=False,
    )
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    kind: Mapped[DayKind] = mapped_column(day_kind_enum, nullable=False)

    plan: Mapped[Plan] = relationship(back_populates="days")
    exercises: Mapped[list["PlanExercise"]] = relationship(
        back_populates="plan_day",
        cascade="all, delete-orphan",
    )


class PlanExercise(Base):
    """Prescribed exercise, sets, rep range, and rest inside a plan day."""

    __tablename__ = "plan_exercises"
    __table_args__ = (
        CheckConstraint("sets > 0", name="ck_plan_exercises_sets_positive"),
        CheckConstraint("rep_min > 0", name="ck_plan_exercises_rep_min_positive"),
        CheckConstraint("rep_max >= rep_min", name="ck_plan_exercises_rep_range"),
        CheckConstraint("rest_s >= 0", name="ck_plan_exercises_rest_nonnegative"),
        CheckConstraint("position >= 0", name="ck_plan_exercises_position_nonnegative"),
        UniqueConstraint("plan_day_id", "position", name="uq_plan_exercises_day_position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    plan_day_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("plan_days.id", ondelete="CASCADE"),
        nullable=False,
    )
    exercise_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("exercises.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sets: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    rep_min: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    rep_max: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    rest_s: Mapped[int] = mapped_column(Integer, nullable=False)
    position: Mapped[int] = mapped_column(SmallInteger, nullable=False)

    plan_day: Mapped[PlanDay] = relationship(back_populates="exercises")
    exercise: Mapped[Exercise] = relationship()


class WorkoutLog(Base):
    """Completed set logged by a user."""

    __tablename__ = "workout_logs"
    __table_args__ = (
        CheckConstraint("set_no > 0", name="ck_workout_logs_set_no_positive"),
        CheckConstraint("reps >= 0", name="ck_workout_logs_reps_nonnegative"),
        CheckConstraint("weight_kg >= 0", name="ck_workout_logs_weight_nonnegative"),
        Index("ix_workout_logs_user_id_date", "user_id", "date"),
        Index("ux_workout_log_set", "user_id", "plan_exercise_id", "date", "set_no", unique=True),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    plan_exercise_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("plan_exercises.id", ondelete="CASCADE"),
        nullable=False,
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    set_no: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    reps: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Food(Base):
    """Shared read-only food nutrition catalog."""

    __tablename__ = "foods"
    __table_args__ = (
        CheckConstraint("kcal >= 0", name="ck_foods_kcal_nonnegative"),
        CheckConstraint("protein_g >= 0", name="ck_foods_protein_nonnegative"),
        CheckConstraint("carbs_g >= 0", name="ck_foods_carbs_nonnegative"),
        CheckConstraint("fat_g >= 0", name="ck_foods_fat_nonnegative"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    name: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    kcal: Mapped[int] = mapped_column(Integer, nullable=False)
    protein_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    carbs_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    fat_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    diet_tags: Mapped[list[str]] = mapped_column(
        ARRAY(Text),
        nullable=False,
        server_default=text("'{}'::text[]"),
    )
    serving: Mapped[str] = mapped_column(Text, nullable=False)


class MealLog(Base):
    """User meal entry with photo path, analyzed items, and macros."""

    __tablename__ = "meal_logs"
    __table_args__ = (
        CheckConstraint(
            "slot IN ('breakfast', 'lunch', 'dinner', 'snack')",
            name="ck_meal_logs_slot",
        ),
        CheckConstraint("kcal >= 0", name="ck_meal_logs_kcal_nonnegative"),
        CheckConstraint("protein_g >= 0", name="ck_meal_logs_protein_nonnegative"),
        CheckConstraint("carbs_g >= 0", name="ck_meal_logs_carbs_nonnegative"),
        CheckConstraint("fat_g >= 0", name="ck_meal_logs_fat_nonnegative"),
        Index("ix_meal_logs_user_id_date", "user_id", "date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    slot: Mapped[str] = mapped_column(Text, nullable=False)
    photo_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    description: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("''"),
    )
    items: Mapped[list[dict[str, str | int | float]]] = mapped_column(
        JSONB,
        nullable=False,
        server_default=text("'[]'::jsonb"),
    )
    kcal: Mapped[int] = mapped_column(Integer, nullable=False)
    protein_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    carbs_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    fat_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    confirmed: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("false"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Target(Base):
    """User's daily calorie and macro targets."""

    __tablename__ = "targets"
    __table_args__ = (
        CheckConstraint("kcal > 0", name="ck_targets_kcal_positive"),
        CheckConstraint("protein_g >= 0", name="ck_targets_protein_nonnegative"),
        CheckConstraint("carbs_g >= 0", name="ck_targets_carbs_nonnegative"),
        CheckConstraint("fat_g >= 0", name="ck_targets_fat_nonnegative"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    kcal: Mapped[int] = mapped_column(Integer, nullable=False)
    protein_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    carbs_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    fat_g: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


class Weight(Base):
    """Daily body weight check-in."""

    __tablename__ = "weights"
    __table_args__ = (
        CheckConstraint("weight_kg > 0", name="ck_weights_weight_positive"),
        Index("ix_weights_user_id_date", "user_id", "date"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    date: Mapped[date] = mapped_column(Date, primary_key=True)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
