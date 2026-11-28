"""Add archived_at column to projects and goals.

Revision ID: e4f5a6b7c8d9
Revises: d3e4f5a6b7c8
Create Date: 2026-11-28 22:25:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = "e4f5a6b7c8d9"
down_revision: Union[str, None] = "d3e4f5a6b7c8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP WITHOUT TIME ZONE"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_projects_archived_at ON projects (archived_at)"
    )
    op.execute(
        "ALTER TABLE goals ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP WITHOUT TIME ZONE"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_goals_archived_at ON goals (archived_at)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_goals_archived_at")
    op.execute("ALTER TABLE goals DROP COLUMN IF EXISTS archived_at")
    op.execute("DROP INDEX IF EXISTS ix_projects_archived_at")
    op.execute("ALTER TABLE projects DROP COLUMN IF EXISTS archived_at")
