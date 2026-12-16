"""Ensure private meal-photos Supabase Storage bucket and folder RLS policies.

Revision ID: 0003_private_storage_bucket_rls
Revises: 0002_align_profile_and_plan_enums
Create Date: 2026-12-16
"""

from collections.abc import Sequence
from pathlib import Path

from alembic import op

revision: str = "0003_private_storage_bucket_rls"
down_revision: str | Sequence[str] | None = "0002_align_profile_and_plan_enums"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_REPO_ROOT = Path(__file__).resolve().parents[3]
_MIGRATION_SQL_PATH = _REPO_ROOT / "db" / "migrations" / "0003_private_storage_bucket_rls.sql"


def upgrade() -> None:
    """Apply private bucket and folder-scoped RLS policies when storage schema exists."""
    op.execute(_MIGRATION_SQL_PATH.read_text(encoding="utf-8"))


def downgrade() -> None:
    """Remove meal-photos storage RLS policies if storage schema exists."""
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = 'storage' AND table_name = 'objects'
            ) THEN
                DROP POLICY IF EXISTS meal_photos_delete_own ON storage.objects;
                DROP POLICY IF EXISTS meal_photos_insert_own ON storage.objects;
                DROP POLICY IF EXISTS meal_photos_select_own ON storage.objects;
            END IF;
        END $$;
        """
    )
