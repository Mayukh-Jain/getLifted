"""Initial Postgres schema, enums, indexes, and RLS policies.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-16
"""

from collections.abc import Sequence
from pathlib import Path

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_REPO_ROOT = Path(__file__).resolve().parents[3]
_MIGRATION_SQL_PATH = _REPO_ROOT / "db" / "migrations" / "0001_initial_schema.sql"


def upgrade() -> None:
    """Apply initial schema SQL from /db/migrations/0001_initial_schema.sql."""
    sql = _MIGRATION_SQL_PATH.read_text(encoding="utf-8")
    op.execute(sql)


def downgrade() -> None:
    """Drop all tables, indexes, and domain enums created by 0001."""
    op.execute(
        """
        DROP TABLE IF EXISTS weights;
        DROP TABLE IF EXISTS targets;
        DROP TABLE IF EXISTS meal_logs;
        DROP TABLE IF EXISTS foods;
        DROP TABLE IF EXISTS workout_logs;
        DROP TABLE IF EXISTS plan_exercises;
        DROP TABLE IF EXISTS plan_days;
        DROP TABLE IF EXISTS plans;
        DROP TABLE IF EXISTS exercises;
        DROP TABLE IF EXISTS profiles;

        DROP TYPE IF EXISTS day_kind;
        DROP TYPE IF EXISTS diet_type;
        DROP TYPE IF EXISTS sex_type;
        DROP TYPE IF EXISTS goal_type;
        """
    )
