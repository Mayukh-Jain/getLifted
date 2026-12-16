"""Align goal/diet/day_kind enums and add experience and injury_tags columns.

Revision ID: 0002_align_profile_and_plan_enums
Revises: 0001_initial_schema
Create Date: 2026-12-16
"""

from collections.abc import Sequence
from pathlib import Path

from alembic import op

revision: str = "0002_align_profile_and_plan_enums"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_REPO_ROOT = Path(__file__).resolve().parents[3]
_MIGRATION_SQL_PATH = _REPO_ROOT / "db" / "migrations" / "0002_align_profile_and_plan_enums.sql"


def upgrade() -> None:
    """Apply enum alignment and column additions."""
    op.execute(_MIGRATION_SQL_PATH.read_text(encoding="utf-8"))


def downgrade() -> None:
    """Revert enum alignment and remove added columns."""
    op.execute(
        """
        ALTER TABLE exercises DROP COLUMN IF EXISTS injury_tags;
        ALTER TABLE profiles DROP COLUMN IF EXISTS experience;

        CREATE TYPE day_kind_v1 AS ENUM ('workout', 'rest', 'recovery');
        ALTER TABLE plan_days
            ALTER COLUMN kind TYPE day_kind_v1
            USING (
                CASE kind::text
                    WHEN 'rest' THEN 'rest'
                    ELSE 'workout'
                END
            )::day_kind_v1;
        DROP TYPE day_kind;
        ALTER TYPE day_kind_v1 RENAME TO day_kind;

        CREATE TYPE diet_type_v1 AS ENUM ('none', 'vegetarian', 'vegan', 'pescatarian', 'keto', 'halal', 'gluten_free');
        ALTER TABLE profiles ALTER COLUMN diet DROP DEFAULT;
        ALTER TABLE profiles
            ALTER COLUMN diet TYPE diet_type_v1
            USING (
                CASE diet::text
                    WHEN 'veg' THEN 'vegetarian'
                    ELSE 'none'
                END
            )::diet_type_v1;
        ALTER TABLE profiles ALTER COLUMN diet SET DEFAULT 'none';
        DROP TYPE diet_type;
        ALTER TYPE diet_type_v1 RENAME TO diet_type;

        CREATE TYPE goal_type_v1 AS ENUM ('strength', 'ripped', 'stay_fit');
        ALTER TABLE profiles
            ALTER COLUMN goal TYPE goal_type_v1
            USING (
                CASE goal::text
                    WHEN 'fit' THEN 'stay_fit'
                    ELSE goal::text
                END
            )::goal_type_v1;
        DROP TYPE goal_type;
        ALTER TYPE goal_type_v1 RENAME TO goal_type;
        """
    )
