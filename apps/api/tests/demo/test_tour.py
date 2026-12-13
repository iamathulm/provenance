"""The "Try this" questions that promise an answer must clear the relevance floor on the demo files.

A question under the floor is declined before any model call, so this needs no key: it runs search
with the real reranker over the company files that answer the tour's questions.
"""

import json
import re

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from provenance.core.config import REPO_ROOT, Settings
from provenance.core.context import RequestContext
from provenance.guardrails.guards import check_input, retrieval_query
from provenance.retrieval.rerank import FlashRanker
from provenance.retrieval.search import Searcher, SearchRequest
from tests.ingest.harness import Harness

TOUR = REPO_ROOT / "apps" / "web" / "src" / "app" / "w" / "[workspaceId]" / "chat" / "tour.ts"
COMPANY_FILES = REPO_ROOT / "data" / "company" / "files"
ANSWERING_FILES = (
    "runbook-battery-fault.txt",
    "travel-and-expense-policy.pdf",
    "vendor-faq.txt",
    "vendor-onboarding-guide.docx",
)
pytestmark = pytest.mark.slow


def _question(step: str) -> str:
    """The first tour step with this id, which is the company one."""
    found = re.search(
        rf'id: "{step}",\s*shows: ".*?",\s*question: (".*?"),\n', TOUR.read_text("utf-8")
    )
    assert found, f"no tour step {step!r} in {TOUR.name}"
    return str(json.loads(found[1]))


@pytest.mark.parametrize("step", ["cited", "pii"])
async def test_a_tour_question_that_promises_an_answer_finds_one(
    step: str, harness: Harness, settings: Settings, db: AsyncSession
) -> None:
    for name in ANSWERING_FILES:
        await harness.upload(name, (COMPANY_FILES / name).read_bytes())
    await harness.worker.run_until_idle()
    deps = harness.deps
    searcher = Searcher(deps.embedder, deps.index, FlashRanker(settings), deps.recorder, settings)
    query = retrieval_query(check_input(_question(step)).question)

    result = await searcher.search(
        db,
        RequestContext("tour", workspace_id=harness.workspace_id),
        harness.workspace_id,
        SearchRequest(query, "hybrid_rerank", 5),
    )

    score = result.hits[0].rerank_score
    assert score is not None
    assert score >= settings.relevance_floor, f"{query!r} would be declined ({score:.3f})"
