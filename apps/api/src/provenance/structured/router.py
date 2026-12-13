"""Table endpoint: list the workspace's queryable tables. SQL over them is written and run only by
the answer pipeline (`provenance.structured.engine`), never taken from a caller."""

import uuid

from fastapi import APIRouter
from pydantic import BaseModel

from provenance.db.engine import DbSession
from provenance.ingest.parsers.tables import ROW_COLUMN
from provenance.structured.catalog import load_catalog
from provenance.workspaces.dependencies import OwnedWorkspace

router = APIRouter(prefix="/workspaces/{workspace_id}/tables", tags=["tables"])


class TableOut(BaseModel):
    sql_name: str
    document_id: uuid.UUID
    document_title: str
    filename: str
    sheet: str
    columns: list[str]
    row_column: str = ROW_COLUMN  # select it to get row-level citations back
    row_count: int


@router.get("")
async def list_tables(workspace: OwnedWorkspace, db: DbSession) -> list[TableOut]:
    return [
        TableOut(
            sql_name=entry.sql_name,
            document_id=entry.document_id,
            document_title=entry.document_title,
            filename=entry.filename,
            sheet=entry.sheet,
            columns=entry.columns,
            row_count=entry.row_count,
        )
        for entry in await load_catalog(db, workspace.id)
    ]
