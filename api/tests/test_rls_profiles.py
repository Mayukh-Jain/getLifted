"""PostgreSQL integration test verifying migrations and RLS isolation across every table."""

import os
from pathlib import Path
import uuid

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError

REPO_ROOT = Path(__file__).resolve().parents[2]
ALEMBIC_INI = REPO_ROOT / "api" / "alembic.ini"


def _get_test_db_url() -> str | None:
    return os.getenv("TEST_DATABASE_URL") or None


def test_migrations_and_profile_rls_isolation() -> None:
    """Apply migrations to Postgres and prove cross-user access fails for every table."""
    db_url = _get_test_db_url()
    if not db_url:
        pytest.skip("TEST_DATABASE_URL is not set; skipping live Postgres RLS test")

    engine = create_engine(db_url)
    try:
        with engine.connect() as probe:
            probe.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        engine.dispose()
        pytest.skip(f"Postgres test database is unreachable: {exc}")

    cfg = Config(str(ALEMBIC_INI))
    cfg.set_main_option("script_location", str(REPO_ROOT / "api" / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")

    user_a = uuid.uuid4()
    user_b = uuid.uuid4()
    plan_a = uuid.uuid4()
    plan_b = uuid.uuid4()
    day_a = uuid.uuid4()
    day_b = uuid.uuid4()
    pe_a = uuid.uuid4()
    pe_b = uuid.uuid4()

    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO auth.users (id) VALUES (:a), (:b)"),
            {"a": user_a, "b": user_b},
        )
        ex_id = conn.execute(
            text(
                """
                INSERT INTO exercises (name, muscle_group, equipment, movement_type, instructions)
                VALUES ('Barbell Squat', 'legs', 'barbell', 'compound', 'Squat down and drive up.')
                ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
                RETURNING id
                """
            )
        ).scalar_one()
        conn.execute(
            text(
                """
                INSERT INTO foods (name, kcal, protein_g, carbs_g, fat_g, diet_tags, serving)
                VALUES ('Oats', 150, 5.0, 27.0, 3.0, ARRAY['veg'], '40 g')
                ON CONFLICT (name) DO NOTHING
                """
            )
        )
        conn.execute(
            text(
                """
                INSERT INTO profiles (
                    user_id, height_cm, weight_kg, age, sex, goal, days_per_week, equipment, injuries, diet
                ) VALUES
                    (:a, 178.0, 76.5, 28, 'male', 'strength', 4, ARRAY['barbell'], ARRAY[]::text[], 'any'),
                    (:b, 165.0, 60.0, 26, 'female', 'fit', 3, ARRAY['dumbbells'], ARRAY[]::text[], 'veg')
                """
            ),
            {"a": user_a, "b": user_b},
        )
        conn.execute(
            text(
                """
                INSERT INTO targets (user_id, kcal, protein_g, carbs_g, fat_g) VALUES
                    (:a, 2400, 150, 280, 70),
                    (:b, 1800, 120, 200, 55)
                """
            ),
            {"a": user_a, "b": user_b},
        )
        conn.execute(
            text(
                """
                INSERT INTO plans (id, user_id, week_start, split, status) VALUES
                    (:pa, :a, CURRENT_DATE, 'upper_lower', 'active'),
                    (:pb, :b, CURRENT_DATE, 'full_body', 'active')
                """
            ),
            {"pa": plan_a, "pb": plan_b, "a": user_a, "b": user_b},
        )
        conn.execute(
            text(
                """
                INSERT INTO plan_days (id, plan_id, weekday, kind) VALUES
                    (:da, :pa, 0, 'upper'),
                    (:db, :pb, 0, 'full')
                """
            ),
            {"da": day_a, "pa": plan_a, "db": day_b, "pb": plan_b},
        )
        conn.execute(
            text(
                """
                INSERT INTO plan_exercises (id, plan_day_id, exercise_id, sets, rep_min, rep_max, rest_s, position) VALUES
                    (:pea, :da, :ex, 3, 6, 10, 120, 0),
                    (:peb, :db, :ex, 3, 8, 12, 90, 0)
                """
            ),
            {"pea": pe_a, "peb": pe_b, "da": day_a, "db": day_b, "ex": ex_id},
        )
        conn.execute(
            text(
                """
                INSERT INTO workout_logs (user_id, plan_exercise_id, date, set_no, reps, weight_kg) VALUES
                    (:a, :pea, CURRENT_DATE, 1, 8, 80.0),
                    (:b, :peb, CURRENT_DATE, 1, 10, 50.0)
                """
            ),
            {"a": user_a, "b": user_b, "pea": pe_a, "peb": pe_b},
        )
        conn.execute(
            text(
                """
                INSERT INTO meal_logs (user_id, date, slot, description, items, kcal, protein_g, carbs_g, fat_g, confirmed) VALUES
                    (:a, CURRENT_DATE, 'breakfast', 'A oats', '[]'::jsonb, 150, 5, 27, 3, true),
                    (:b, CURRENT_DATE, 'breakfast', 'B oats', '[]'::jsonb, 150, 5, 27, 3, true)
                """
            ),
            {"a": user_a, "b": user_b},
        )
        conn.execute(
            text(
                """
                INSERT INTO weights (user_id, date, weight_kg) VALUES
                    (:a, CURRENT_DATE, 76.5),
                    (:b, CURRENT_DATE, 60.0)
                """
            ),
            {"a": user_a, "b": user_b},
        )

    try:
        with engine.begin() as conn:
            conn.execute(text("SET LOCAL ROLE authenticated"))
            conn.execute(
                text("SELECT set_config('request.jwt.claim.sub', :sub, true)"),
                {"sub": str(user_a)},
            )

            # User A sees only their own rows across all 8 user-owned tables
            assert conn.execute(text("SELECT user_id FROM profiles")).scalars().all() == [user_a]
            assert conn.execute(text("SELECT user_id FROM targets")).scalars().all() == [user_a]
            assert conn.execute(text("SELECT user_id FROM plans")).scalars().all() == [user_a]
            assert conn.execute(text("SELECT id FROM plan_days")).scalars().all() == [day_a]
            assert conn.execute(text("SELECT id FROM plan_exercises")).scalars().all() == [pe_a]
            assert conn.execute(text("SELECT user_id FROM workout_logs")).scalars().all() == [user_a]
            assert conn.execute(text("SELECT user_id FROM meal_logs")).scalars().all() == [user_a]
            assert conn.execute(text("SELECT user_id FROM weights")).scalars().all() == [user_a]

            # Cross-user DELETE affects 0 rows
            assert (
                conn.execute(
                    text("DELETE FROM profiles WHERE user_id = :b"), {"b": user_b}
                ).rowcount
                == 0
            )
            assert (
                conn.execute(
                    text("DELETE FROM meal_logs WHERE user_id = :b"), {"b": user_b}
                ).rowcount
                == 0
            )

            # Cross-user INSERT blocked by RLS WITH CHECK
            with pytest.raises(SQLAlchemyError):
                with conn.begin_nested():
                    conn.execute(
                        text(
                            "INSERT INTO weights (user_id, date, weight_kg) VALUES (:b, CURRENT_DATE + 1, 61.0)"
                        ),
                        {"b": user_b},
                    )

            # Shared catalog tables readable by all, writable by no one
            assert conn.execute(text("SELECT count(*) FROM exercises")).scalar_one() >= 1
            assert conn.execute(text("SELECT count(*) FROM foods")).scalar_one() >= 1
            for sql_stmt in [
                "INSERT INTO exercises (name, muscle_group, equipment, movement_type, instructions) VALUES ('Denied Lift', 'chest', 'barbell', 'compound', 'Denied.')",
                "INSERT INTO foods (name, kcal, protein_g, carbs_g, fat_g, diet_tags, serving) VALUES ('Denied Food', 100, 1, 1, 1, ARRAY['any'], '100 g')",
            ]:
                with pytest.raises(SQLAlchemyError):
                    with conn.begin_nested():
                        conn.execute(text(sql_stmt))
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("DELETE FROM auth.users WHERE id IN (:a, :b)"),
                {"a": user_a, "b": user_b},
            )
        engine.dispose()
