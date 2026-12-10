"""Search sees a chunk with the title and heading it sits under; the stored text stays as written.

A Word table of benchmarks says nothing about "benchmarks" in its cells: the word is only in the
heading above it. Without that heading the reranker scored the question 0.000 and the answer
was "Not enough evidence".
"""

import uuid
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from provenance.core.context import RequestContext
from provenance.documents.models import Chunk, Document
from provenance.retrieval.passage import passage_text
from provenance.retrieval.search import RerankStage, SearchRequest, _Work


def test_a_section_chunk_leads_with_title_and_heading() -> None:
    text = passage_text("SketchVLM paper", "section", "3.7 The seven tasks", "# | Task | Data")

    assert text == "SketchVLM paper > 3.7 The seven tasks\n# | Task | Data"


def test_a_chunk_before_any_heading_leads_with_the_title() -> None:
    assert passage_text("SketchVLM paper", "none", None, "Abstract text.") == (
        "SketchVLM paper\nAbstract text."
    )


def test_pages_slides_and_rows_are_left_alone() -> None:
    for kind in ("page", "slide", "rows"):
        assert passage_text("Deck", kind, None, "Body.") == "Body."


def _chunk(kind: str, path: str | None, text: str) -> Chunk:
    return Chunk(
        id=uuid.uuid4(),
        anchor_kind=kind,
        section_path=path,
        text=text,
    )


class _Recording:
    def __init__(self) -> None:
        self.passages: list[str] = []

    def score(self, query: str, passages: list[str]) -> list[float]:  # noqa: ARG002 - protocol
        self.passages = passages
        return [1.0] * len(passages)


async def test_the_reranker_scores_the_chunk_with_its_title_and_heading() -> None:
    reranker = _Recording()
    stage = RerankStage(reranker, candidates=10, timeout_s=5.0, max_pending=4)
    chunk = _chunk("section", "3.7 The seven tasks (benchmarks)", "#: 1; Task: Connect-the-Dots")
    document = Document(id=uuid.uuid4(), title="SketchVLM")
    work = _Work(
        db=cast(AsyncSession, None),
        workspace_id=uuid.uuid4(),
        request=SearchRequest("what are the benchmarks"),
        authorized=[(cast("object", None), chunk, document)],  # type: ignore[list-item]
    )

    await stage.run(cast(RequestContext, None), work)

    assert reranker.passages == [
        "SketchVLM > 3.7 The seven tasks (benchmarks)\n#: 1; Task: Connect-the-Dots"
    ]
    assert chunk.text == "#: 1; Task: Connect-the-Dots"  # the stored text is untouched
