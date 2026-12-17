"""Scheduled Web Push reminders."""
from pathlib import Path
from alembic import op

revision = "0005_reminders"
down_revision = "0004_workout_sets"


def upgrade() -> None:
    op.execute((Path(__file__).resolve().parents[3]/"db/migrations/0005_reminders.sql").read_text())


def downgrade() -> None:
    op.drop_table("workout_reminders")
