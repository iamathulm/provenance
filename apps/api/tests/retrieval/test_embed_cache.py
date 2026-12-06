"""Query vectors are remembered in memory, so a repeated question skips the embedding model."""

from collections.abc import Iterator

import pytest

from provenance.core.config import Settings
from provenance.retrieval.embed_cache import EmbeddingCache
from provenance.retrieval.embeddings import FastEmbedder


class Array:
    def __init__(self, values: list[float] | list[int]) -> None:
        self._values = values

    def tolist(self) -> list[float] | list[int]:
        return list(self._values)


class SparseItem:
    def __init__(self, text: str) -> None:
        self.indices = Array([len(text), 7])
        self.values = Array([1.0, 1.0])


class StubDense:
    def __init__(self) -> None:
        self.calls: list[str] = []

    def query_embed(self, query: str) -> Iterator[Array]:
        self.calls.append(query)
        yield Array([float(len(query)), 0.5, 0.25])


class StubSparse:
    def __init__(self) -> None:
        self.calls: list[str] = []

    def query_embed(self, text: str) -> Iterator[SparseItem]:
        self.calls.append(text)
        yield SparseItem(text)


def test_hit_after_put() -> None:
    cache: EmbeddingCache[tuple[float, ...]] = EmbeddingCache()
    cache.put("battery fault", (1.0, 2.0))

    assert cache.get("battery fault") == (1.0, 2.0)


def test_different_text_misses() -> None:
    cache: EmbeddingCache[tuple[float, ...]] = EmbeddingCache()
    cache.put("battery fault", (1.0,))

    assert cache.get("Battery fault") is None
    assert cache.get("battery fault ") is None


def test_evicts_least_recently_used_beyond_max_entries() -> None:
    cache: EmbeddingCache[int] = EmbeddingCache(max_entries=2)
    cache.put("a", 1)
    cache.put("b", 2)
    assert cache.get("a") == 1  # a is now the most recent
    cache.put("c", 3)

    assert cache.get("b") is None
    assert (cache.get("a"), cache.get("c")) == (1, 3)


def test_second_identical_dense_query_does_not_call_the_model(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    embedder = FastEmbedder(settings)
    model = StubDense()
    monkeypatch.setattr(embedder, "_dense_model", lambda: model)

    first = embedder.embed_query_dense("swap the pack")
    second = embedder.embed_query_dense("swap the pack")

    assert first == second
    assert len(model.calls) == 1


def test_second_identical_sparse_query_does_not_call_the_model(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    embedder = FastEmbedder(settings)
    model = StubSparse()
    monkeypatch.setattr(embedder, "_sparse_model", lambda: model)

    first = embedder.embed_query_sparse("swap the pack")
    second = embedder.embed_query_sparse("swap the pack")

    assert first == second
    assert len(model.calls) == 1


def test_mutating_a_returned_vector_does_not_change_the_cache(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    embedder = FastEmbedder(settings)
    monkeypatch.setattr(embedder, "_dense_model", StubDense)

    first = embedder.embed_query_dense("swap the pack")
    expected = list(first)
    first[0] = 999.0
    first.append(1.0)

    assert embedder.embed_query_dense("swap the pack") == expected


def test_different_questions_never_share_a_vector(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    embedder = FastEmbedder(settings)
    monkeypatch.setattr(embedder, "_dense_model", StubDense)

    assert embedder.embed_query_dense("swap the pack") != embedder.embed_query_dense("land now")
