"""Load the embedding and reranker models before the first search needs them.

Each model loads lazily on first use, which made the first search after a start take seconds.
Calling every model once at startup moves that cost out of the reviewer's first question.
"""

from provenance.retrieval.embeddings import Embedder
from provenance.retrieval.rerank import Reranker

_PROBE = "warm up"


def warm_models(embedder: Embedder, reranker: Reranker) -> None:
    """Run one tiny call through each model. CPU-bound: run it off the event loop."""
    embedder.embed_query_dense(_PROBE)
    embedder.embed_query_sparse(_PROBE)
    reranker.score(_PROBE, [_PROBE])
