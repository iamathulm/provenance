"""conversations belong to the login session that started them

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-04 13:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("conversations", sa.Column("session_id", sa.Uuid(), nullable=True))
    op.create_index(op.f("ix_conversations_session_id"), "conversations", ["session_id"])
    op.create_foreign_key(
        op.f("fk_conversations_session_id_auth_sessions"),
        "conversations",
        "auth_sessions",
        ["session_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_conversations_session_id_auth_sessions"), "conversations", type_="foreignkey"
    )
    op.drop_index(op.f("ix_conversations_session_id"), table_name="conversations")
    op.drop_column("conversations", "session_id")
