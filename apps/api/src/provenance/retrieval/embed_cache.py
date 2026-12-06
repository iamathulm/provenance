"""A small in-memory memory of query vectors: a repeated question skips the embedding model.

Keys are the exact text that was embedded, so a hit returns the vector the model would have
produced and retrieval is unchanged. Nothing is written to disk, logged or sent anywhere; values
must be immutable so no caller can alter what is stored.
"""

import threading
from collections import OrderedDict


class EmbeddingCache[V]:
    def __init__(self, max_entries: int = 256) -> None:
        self._max_entries = max_entries
        self._entries: OrderedDict[str, V] = OrderedDict()
        self._lock = threading.Lock()  # embedding runs in worker threads

    def get(self, text: str) -> V | None:
        with self._lock:
            value = self._entries.get(text)
            if value is not None:
                self._entries.move_to_end(text)
            return value

    def put(self, text: str, value: V) -> None:
        with self._lock:
            self._entries[text] = value
            self._entries.move_to_end(text)
            while len(self._entries) > self._max_entries:
                self._entries.popitem(last=False)
