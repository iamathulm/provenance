import pytest

from provenance.core.config import Settings
from provenance.retrieval.rerank import FlashRanker


@pytest.mark.slow
def test_flashrank_prefers_the_relevant_passage(settings: Settings) -> None:
    ranker = FlashRanker(settings)

    scores = ranker.score(
        "How long may a drone hover after a battery fault?",
        [
            "Expense reports are due within 30 days of travel.",
            "After a battery fault, land within 90 seconds and swap the pack.",
        ],
    )

    assert scores[1] > scores[0]
    assert ranker.score("anything", []) == []


@pytest.mark.slow
def test_flashrank_session_uses_the_thread_budget(settings: Settings) -> None:
    ranker = FlashRanker(settings.model_copy(update={"onnx_threads": 1}))

    ranker.score("battery", ["Swap the battery before landing."])

    options = ranker._ranker.session.get_session_options()  # type: ignore[union-attr]
    assert options.intra_op_num_threads == 1


@pytest.mark.slow
def test_flashrank_scores_short_batches_of_similar_length_without_changing_scores(
    settings: Settings,
) -> None:
    from flashrank import RerankRequest

    ranker = FlashRanker(settings)
    ranker.score("battery", ["warm up"])
    inner = ranker._ranker
    assert inner is not None
    batches: list[int] = []
    original = inner.rerank

    def recording(request: RerankRequest) -> list[dict[str, object]]:
        batches.append(len(request.passages))
        return original(request)  # type: ignore[no-any-return]

    passages = [("Swap the battery pack. " * (1 + (i * 7) % 11)).strip() for i in range(12)]
    inner.rerank = recording  # type: ignore[method-assign]

    scores = ranker.score("How do I swap the battery?", passages)

    inner.rerank = original  # type: ignore[method-assign]
    whole = original(
        RerankRequest(
            query="How do I swap the battery?",
            passages=[{"id": i, "text": text} for i, text in enumerate(passages)],
        )
    )
    expected = {r["id"]: float(r["score"]) for r in whole}
    assert batches == [5, 5, 2]
    # Padding changes the quantised model's output slightly (about 0.005); the eval gate checks
    # that rankings hold.
    for index, score in enumerate(scores):
        assert score == pytest.approx(expected[index], abs=0.02)
