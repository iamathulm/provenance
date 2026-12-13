from collections.abc import Callable

import pytest
from httpx import AsyncClient

from provenance.core.config import Settings
from provenance.structured.engine import QueryResult, SqlFailedError, run_query
from provenance.structured.sql_guard import SqlRejectedError
from tests.ingest.harness import Harness
from tests.ingest.samples import xlsx_bytes

SALES = {
    "Q3": [
        ["region", "revenue"],
        ["EMEA", 120],
        [None, None],
        ["APAC", 80],
        ["AMER", 200],
    ]
}
PRICES = b"sku,price\nHM-1,1200\nTX-2,4800\n"


@pytest.fixture
async def tables(client: AsyncClient, harness: Harness) -> str:
    await client.post("/v1/auth/demo-login", json={"account": "primary"})
    await harness.upload("sales-q3.xlsx", xlsx_bytes(SALES))
    await harness.upload("prices.csv", PRICES)
    await harness.worker.run_until_idle()
    return f"/v1/workspaces/{harness.workspace_id}/tables"


async def run(harness: Harness, sql: str, settings: Settings | None = None) -> QueryResult:
    """Run guarded SQL over the workspace's tables, as a table answer does."""
    async with harness.session_factory() as db:
        return await run_query(db, harness.workspace_id, sql, settings or harness.deps.settings)


async def test_lists_tables_with_sql_names(client: AsyncClient, tables: str) -> None:
    listed = (await client.get(tables)).json()

    assert {(t["sql_name"], t["row_count"]) for t in listed} == {
        ("t_sales_q3_q3", 3),
        ("t_prices", 2),
    }
    assert next(t for t in listed if t["sql_name"] == "t_prices")["columns"] == ["sku", "price"]


async def test_no_route_runs_sql_written_by_the_caller(client: AsyncClient, tables: str) -> None:
    response = await client.post(f"{tables}/query", json={"sql": "SELECT * FROM t_prices"})

    assert response.status_code == 404


@pytest.mark.usefixtures("tables")
async def test_aggregate_is_exact(harness: Harness) -> None:
    result = await run(harness, "SELECT SUM(revenue) AS total FROM t_sales_q3_q3")

    assert result.columns == ["total"]
    assert result.rows == [[400]]
    assert result.row_refs == []
    assert result.sql.endswith("LIMIT 201")  # max rows + 1 to detect truncation


@pytest.mark.usefixtures("tables")
async def test_row_refs_point_at_spreadsheet_rows(harness: Harness) -> None:
    result = await run(
        harness, "SELECT _row, region FROM t_sales_q3_q3 WHERE revenue >= 100 ORDER BY _row"
    )

    assert [(r.sheet, r.row) for r in result.row_refs] == [("Q3", 2), ("Q3", 5)]


@pytest.mark.usefixtures("tables")
async def test_hostile_and_broken_sql_get_actionable_errors(harness: Harness) -> None:
    with pytest.raises(SqlRejectedError):
        await run(harness, "SELECT * FROM read_csv('/etc/passwd')")
    with pytest.raises(SqlFailedError):
        await run(harness, "SELECT nope FROM t_prices")


async def test_sql_sees_only_own_tables(
    tables: str, client_factory: Callable[[], AsyncClient], harness: Harness
) -> None:
    async with client_factory() as tenant_b:
        await tenant_b.post("/v1/auth/demo-login", json={"account": "secondary"})
        own = (await tenant_b.get("/v1/workspaces")).json()[0]["id"]
        foreign = await tenant_b.get(tables)
        listed = (await tenant_b.get(f"/v1/workspaces/{own}/tables")).json()

    assert foreign.status_code == 404
    assert listed == []
    async with harness.session_factory() as db:
        with pytest.raises(SqlRejectedError, match="unknown table 't_prices'"):
            await run_query(db, own, "SELECT * FROM t_prices", harness.deps.settings)


async def test_deleted_document_tables_unavailable(
    client: AsyncClient, tables: str, harness: Harness
) -> None:
    documents = (await client.get(f"/v1/workspaces/{harness.workspace_id}/documents")).json()
    prices = next(d for d in documents if d["filename"] == "prices.csv")
    await client.delete(f"/v1/workspaces/{harness.workspace_id}/documents/{prices['id']}")

    listed = (await client.get(tables)).json()

    assert [t["sql_name"] for t in listed] == ["t_sales_q3_q3"]
    with pytest.raises(SqlRejectedError):
        await run(harness, "SELECT * FROM t_prices")


@pytest.mark.usefixtures("tables")
async def test_replaced_spreadsheet_exposes_only_new_version(
    client: AsyncClient, harness: Harness
) -> None:
    base = f"/v1/workspaces/{harness.workspace_id}/documents"
    prices = next(d for d in (await client.get(base)).json() if d["filename"] == "prices.csv")
    await client.post(
        f"{base}/{prices['id']}/versions",
        files={"file": ("prices.csv", b"sku,price\nHM-1,1300\n")},
    )
    await harness.worker.run_until_idle()

    result = await run(harness, "SELECT price FROM t_prices")

    assert result.rows == [[1300]]


@pytest.mark.usefixtures("tables")
async def test_truncated_only_when_rows_were_cut(harness: Harness) -> None:
    settings = harness.deps.settings.model_copy(update={"sql_max_rows": 2})

    complete = await run(harness, "SELECT * FROM t_prices", settings)
    cut = await run(harness, "SELECT * FROM t_sales_q3_q3", settings)

    assert (len(complete.rows), complete.truncated) == (2, False)
    assert (len(cut.rows), cut.truncated) == (2, True)


async def test_listing_names_the_row_column(client: AsyncClient, tables: str) -> None:
    assert {t["row_column"] for t in (await client.get(tables)).json()} == {"_row"}
