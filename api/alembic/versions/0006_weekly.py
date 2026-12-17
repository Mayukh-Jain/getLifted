"""Weekly report snapshots."""
from pathlib import Path
from alembic import op

revision = "0006_weekly"
down_revision = "0005_reminders"


def upgrade() -> None:
    op.execute((Path(__file__).resolve().parents[3]/"db/migrations/0006_weekly.sql").read_text())


def downgrade() -> None:
    op.drop_table("weekly_reports")
