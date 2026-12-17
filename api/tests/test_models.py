"""Unit tests for SQLAlchemy models, Alembic configuration, and SQL migration."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
import pytest

from app.db import Base

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATION_SQL = REPO_ROOT / "db" / "migrations" / "0001_initial_schema.sql"
ALEMBIC_INI = REPO_ROOT / "api" / "alembic.ini"


def test_metadata_contains_all_expected_tables_and_indexes() -> None:
    """Base.metadata registers every domain table and required (user_id, date) indexes."""
    expected_tables = {
        "profiles",
        "exercises",
        "plans",
        "plan_days",
        "plan_exercises",
        "workout_logs",
        "foods",
        "meal_logs",
        "targets",
        "weights",
    }
    assert expected_tables.issubset(set(Base.metadata.tables.keys()))

    workout_indexes = {idx.name: [c.name for c in idx.columns] for idx in Base.metadata.tables["workout_logs"].indexes}
    meal_indexes = {idx.name: [c.name for c in idx.columns] for idx in Base.metadata.tables["meal_logs"].indexes}
    weight_indexes = {idx.name: [c.name for c in idx.columns] for idx in Base.metadata.tables["weights"].indexes}

    assert workout_indexes["ix_workout_logs_user_id_date"] == ["user_id", "date"]
    assert meal_indexes["ix_meal_logs_user_id_date"] == ["user_id", "date"]
    assert weight_indexes["ix_weights_user_id_date"] == ["user_id", "date"]


def test_user_owned_foreign_keys_cascade_on_delete() -> None:
    """User-owned foreign keys use ON DELETE CASCADE."""
    cascade_tables = [
        ("profiles", "user_id"),
        ("plans", "user_id"),
        ("plan_days", "plan_id"),
        ("plan_exercises", "plan_day_id"),
        ("workout_logs", "user_id"),
        ("workout_logs", "plan_exercise_id"),
        ("meal_logs", "user_id"),
        ("targets", "user_id"),
        ("weights", "user_id"),
    ]
    for table_name, col_name in cascade_tables:
        table = Base.metadata.tables[table_name]
        fks = list(table.c[col_name].foreign_keys)
        assert len(fks) == 1, f"{table_name}.{col_name} must define a foreign key"
        assert fks[0].ondelete == "CASCADE", f"{table_name}.{col_name} must ON DELETE CASCADE"


def test_alembic_script_directory_loads_head_revision() -> None:
    """Alembic configuration resolves 0006_weekly cleanly."""
    cfg = Config(str(ALEMBIC_INI))
    cfg.set_main_option("script_location", str(REPO_ROOT / "api" / "alembic"))
    script = ScriptDirectory.from_config(cfg)
    assert script.get_current_head() == "0006_weekly"


def test_alembic_offline_sql_renders_cleanly(capsys: pytest.CaptureFixture[str]) -> None:
    """Alembic offline mode emits upgrade SQL without errors."""
    cfg = Config(str(ALEMBIC_INI))
    cfg.set_main_option("script_location", str(REPO_ROOT / "api" / "alembic"))
    cfg.set_main_option(
        "sqlalchemy.url",
        "postgresql+psycopg2://postgres:postgres@localhost:5432/getlifted",
    )
    command.upgrade(cfg, "head", sql=True)
    rendered = capsys.readouterr().out
    for table in ("weekly_reports","workout_reminders"):
        assert f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY" in rendered
        assert f"CREATE TABLE {table}" in rendered
    assert "CREATE TABLE profiles" in rendered
    assert "CREATE TYPE goal_type AS ENUM" in rendered
    assert "CREATE TYPE day_kind_v2 AS ENUM" in rendered


def test_migration_sql_enables_rls_on_all_tables() -> None:
    """SQL migration enables RLS and defines catalog and owner policies."""
    sql = MIGRATION_SQL.read_text(encoding="utf-8")
    for table in [
        "profiles",
        "exercises",
        "plans",
        "plan_days",
        "plan_exercises",
        "workout_logs",
        "foods",
        "meal_logs",
        "targets",
        "weights",
    ]:
        assert f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;" in sql

    assert "CREATE POLICY exercises_select_all ON exercises" in sql
    assert "CREATE POLICY foods_select_all ON foods" in sql
    assert "REVOKE INSERT, UPDATE, DELETE ON exercises, foods FROM anon, authenticated;" in sql
