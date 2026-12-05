"""Load the embedding and reranker models before the first search needs them.

Each model loads lazily on first use, which made the first search after a start take seconds.
Calling every model once at startup moves that cost out of the reviewer's first question.
"""

from provenance.retrieval.embeddings import Embedder
from provenance.retrieval.rerank import Reranker

_PROBE = "warm up"


_LONG_PASSAGE = (_PROBE + " ") * 200  # long enough to fill the reranker's token window


def warm_models(embedder: Embedder, reranker: Reranker, passages: int = 1) -> None:
    """Run one call through each model; the reranker gets `passages` full-length passages.

    A one-passage warm-up leaves the first real search to size the ONNX buffers for a full batch,
    which on one CPU is slow enough to hit the rerank timeout. CPU-bound: run off the event loop.
    """
    embedder.embed_query_dense(_PROBE)
    embedder.embed_query_sparse(_PROBE)
    reranker.score(_PROBE, [_LONG_PASSAGE] * passages if passages > 1 else [_PROBE])
