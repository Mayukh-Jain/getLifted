"""Keep one workout entry per set."""

from pathlib import Path

from alembic import op

revision = "0004_workout_sets"
down_revision = "0003_private_storage_rls"


def upgrade() -> None:
    sql = Path(__file__).resolve().parents[3] / "db/migrations/0004_workout_sets.sql"
    op.execute(sql.read_text(encoding="utf-8"))


def downgrade() -> None:
    op.drop_index("ux_workout_log_set", table_name="workout_logs")
