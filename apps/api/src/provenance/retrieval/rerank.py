"""Cross-encoder reranking with FlashRank (local ONNX, no API quota).

The model loads lazily on first use and is cached on disk; the Docker image bakes it in. Calls are
CPU-bound: run them off the event loop.
"""

import threading
from typing import TYPE_CHECKING, Protocol

from provenance.core.config import Settings

if TYPE_CHECKING:
    from flashrank import Ranker


_BATCH = 5  # passages scored per model call


class Reranker(Protocol):
    def score(self, query: str, passages: list[str]) -> list[float]:
        """Relevance of each passage to the query, in input order (higher is better)."""
        ...


class FlashRanker:
    def __init__(self, settings: Settings) -> None:
        self._model_name = settings.reranker_model
        self._cache_dir = str(settings.flashrank_cache_dir)
        self._max_tokens = settings.rerank_max_tokens
        self._threads = settings.inference_threads
        self._ranker: Ranker | None = None
        self._load_lock = threading.Lock()  # concurrent first calls must not load twice

    def _load(self, ranker_class: "type[Ranker]") -> "Ranker":
        """FlashRank builds its ONNX session with default options, which on a CPU-limited
        container means one thread per host core fighting over the quota; give it our budget."""
        import onnxruntime as ort
        from flashrank.Ranker import model_file_map

        ranker = ranker_class(
            model_name=self._model_name, cache_dir=self._cache_dir, max_length=self._max_tokens
        )
        options = ort.SessionOptions()
        options.intra_op_num_threads = self._threads
        options.inter_op_num_threads = 1
        model_path = ranker.model_dir / model_file_map[self._model_name]
        ranker.session = ort.InferenceSession(str(model_path), sess_options=options)
        return ranker

    def score(self, query: str, passages: list[str]) -> list[float]:
        from flashrank import Ranker, RerankRequest

        if not passages:
            return []
        with self._load_lock:
            if self._ranker is None:
                self._ranker = self._load(Ranker)
        # A batch is padded to its longest passage, so mixing a 60-token chunk with a 320-token one
        # pays for 320 tokens twice. Short batches of similar length score the same for less CPU.
        by_length = sorted(range(len(passages)), key=lambda i: len(passages[i]))
        scores: dict[int, float] = {}
        for start in range(0, len(by_length), _BATCH):
            request = RerankRequest(
                query=query,
                passages=[
                    {"id": i, "text": passages[i]} for i in by_length[start : start + _BATCH]
                ],
            )
            scores.update(
                {result["id"]: float(result["score"]) for result in self._ranker.rerank(request)}
            )
        return [scores[i] for i in range(len(passages))]
