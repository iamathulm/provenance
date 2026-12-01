"""deferrable active version

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-30 15:15:51.901231
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        op.f("fk_documents_active_version_id_document_versions"), "documents", type_="foreignkey"
    )
    op.create_foreign_key(
        op.f("fk_documents_active_version_id_document_versions"),
        "documents",
        "document_versions",
        ["active_version_id"],
        ["id"],
        ondelete="SET NULL",
        initially="IMMEDIATE",
        deferrable=True,
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_documents_active_version_id_document_versions"), "documents", type_="foreignkey"
    )
    op.create_foreign_key(
        op.f("fk_documents_active_version_id_document_versions"),
        "documents",
        "document_versions",
        ["active_version_id"],
        ["id"],
        ondelete="SET NULL",
    )
