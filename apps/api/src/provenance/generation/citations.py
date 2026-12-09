"""Citation verification: keep only the claims that cite real sources which support them.

A claim is a sentence, a list item or a table row (see `layout`). Each must cite at least
one packed source (`[S1]`, `[S1][S3]` or `[S1, S3]`); ids that were never given to the model
are ignored. A claim's support is the best score of its text against the sources it cites: the
FlashRank cross-encoder for passages, an exact-number check for
SQL rows, and word overlap when the reranker is unavailable. Every number in a claim must also
appear in its cited sources, which catches invented figures and dates.

The cross-encoder scores relevance, not entailment: a fluent claim about the right topic can pass
("launches in Europe first" against a launch plan that never says so). RAGAS faithfulness in the
evaluation measures that residual risk. Unsupported sentences are removed and reported; if nothing
survives, the answer abstains instead of guessing.
"""

import re
import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from itertools import zip_longest

import structlog

from provenance.generation.context import Source
from provenance.generation.layout import (
    Unit,
    cells,
    cited_ids,
    join_units,
    split_sentences,
    split_units,
    strip_citations,
)

log = structlog.get_logger()

ABSTAIN_MARKER = "NO_ANSWER"
ABSTENTION = "I couldn't find support for that in this workspace's documents."

_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "can",
        "for",
        "from",
        "has",
        "have",
        "in",
        "is",
        "it",
        "its",
        "not",
        "of",
        "on",
        "or",
        "that",
        "the",
        "this",
        "to",
        "was",
        "were",
        "which",
        "who",
        "will",
        "with",
    }
)

Scorer = Callable[[str, list[str]], list[float]]


@dataclass(frozen=True)
class CitedSource:
    source: Source
    support: float


@dataclass
class VerifiedAnswer:
    text: str
    citations: list[CitedSource] = field(default_factory=list)
    removed_sentences: int = 0
    abstained: bool = False


def _content_words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in _STOPWORDS}


def lexical_support(claim: str, passage: str) -> float:
    words = _content_words(claim)
    return len(words & _content_words(passage)) / len(words) if words else 0.0


def _numbers(text: str) -> set[str]:
    return {n.replace(",", "") for n in _NUMBER.findall(text)}


_IDENTIFIER = re.compile(r"\b[A-Za-z]+-?(\d+)\b|\b((?:19|20)\d\d)\b")


def _identifier_numbers(question: str) -> set[str]:
    """Digits a claim may restate from the question: names like S1, Q3, X2 and years, never
    bare quantities, so "Is the cap 300 dollars?" cannot vouch for a claim of 300 dollars."""
    return {a or b for a, b in _IDENTIFIER.findall(question)}


def _supported(
    claim: str,
    sources: Sequence[Source],
    question: str,
    scorer: Scorer | None,
    support_min: float,
    lexical_min: float,
) -> float | None:
    """The claim's support score if it clears the bar for the method used, else None.

    Identifiers a claim restates from the question ("S1 tickets in Q3 2026") need no source."""
    claimed = _numbers(claim)
    if claimed - _identifier_numbers(question) - _numbers(" ".join(s.text for s in sources)):
        return None
    rows = [s for s in sources if s.kind == "rows"]
    if any(claimed & _numbers(s.text) for s in rows):
        return 1.0  # the claim states a figure the SQL result computed
    passages = [s.text for s in sources if s.kind == "chunk"]
    if passages and scorer is not None:
        score = _cross_encoder(scorer, claim, passages)
        if score is not None:
            return score if score >= support_min else None
    score = max((lexical_support(claim, s.text) for s in sources), default=0.0)
    return score if score >= lexical_min else None


def _cross_encoder(scorer: Scorer, claim: str, passages: list[str]) -> float | None:
    try:
        return max(scorer(claim, passages))
    except Exception as error:
        log.warning("citation_scorer_failed", error_class=type(error).__name__)
        return None


class _Checker:
    """Checks one claim at a time against the sources it cites, and remembers what it cited."""

    def __init__(
        self,
        sources: Sequence[Source],
        question: str,
        scorer: Scorer | None,
        support_min: float,
        lexical_min: float,
    ) -> None:
        self._by_id = {s.id: s for s in sources}
        self._question = question
        self._scorer = scorer
        self._support_min = support_min
        self._lexical_min = lexical_min
        self.cited: dict[str, float] = {}
        self.removed = 0

    def claim(self, claim: str, cited_in: str) -> list[Source] | None:
        """The sources the claim rests on if it is cited and supported, else None (counted)."""
        cited_sources = [self._by_id[i] for i in cited_ids(cited_in) if i in self._by_id]
        score = (
            _supported(
                claim,
                cited_sources,
                self._question,
                self._scorer,
                self._support_min,
                self._lexical_min,
            )
            if cited_sources and claim
            else None
        )
        if score is None:
            self.removed += 1
            return None
        for source in cited_sources:
            self.cited[source.id] = max(self.cited.get(source.id, 0.0), score)
        return cited_sources

    def sentences(self, text: str) -> str | None:
        """The supported sentences of a sentence or list item, or None if none is."""
        kept = [s for s in split_sentences(text) if self.claim(strip_citations(s), s) is not None]
        return " ".join(kept) if kept else None

    def row(self, header: Unit | None, row: Unit) -> list[Source] | None:
        values = [strip_citations(c) for c in cells(row.text)]
        names = cells(header.text) if header else []
        pairs = [f"{n}: {v}" if n else v for n, v in zip_longest(names, values, fillvalue="") if v]
        return self.claim("; ".join(pairs), row.text)


def _table_numbers_supported(header: Unit, kept: list[list[Source]]) -> bool:
    """Numbers in a header (a year, a unit count) must come from the rows that remain."""
    in_sources = _numbers(" ".join(s.text for sources in kept for s in sources))
    return not _numbers(header.text) - in_sources


def verify(
    answer: str,
    sources: Sequence[Source],
    *,
    question: str,
    scorer: Scorer | None,
    support_min: float,
    lexical_min: float,
) -> VerifiedAnswer:
    """Keep supported, cited claims; abstain when none remain. `lexical_min` applies when the
    cross-encoder is unavailable and support is measured by word overlap."""
    answer = unicodedata.normalize("NFKC", answer)  # e.g. narrow no-break spaces from the model
    if not answer.strip() or answer.strip().upper().startswith(ABSTAIN_MARKER):
        return VerifiedAnswer(ABSTENTION, abstained=True)
    check = _Checker(sources, question, scorer, support_min, lexical_min)
    units = split_units(answer)
    kept: list[Unit] = []
    claims = 0
    index = 0
    while index < len(units):
        unit = units[index]
        index += 1
        if unit.kind in ("sentence", "item"):
            if (text := check.sentences(unit.text)) is not None:
                kept.append(replace(unit, text=text))
                claims += 1
        elif unit.kind in ("header", "row"):
            header = unit if unit.kind == "header" else None
            rows = [] if header else [unit]
            while (
                index < len(units)
                and units[index].kind == "row"
                and units[index].block == unit.block
            ):
                rows.append(units[index])
                index += 1
            table = [(row, check.row(header, row)) for row in rows]
            survivors = [(row, found) for row, found in table if found is not None]
            if header and not (
                survivors and _table_numbers_supported(header, [f for _, f in survivors])
            ):
                check.removed += len(survivors)  # a table whose header is not backed goes whole
                survivors = []
            if survivors:
                kept += ([header] if header else []) + [row for row, _ in survivors]
                claims += len(survivors)
        # a lead-in line makes no claim: it goes with its list if the list goes, and is not counted
    if not claims:
        return VerifiedAnswer(ABSTENTION, removed_sentences=check.removed, abstained=True)
    return VerifiedAnswer(
        join_units([u for u in kept if u.kind != "lead"]),
        [CitedSource(by_id_source, score) for by_id_source, score in _cited(sources, check.cited)],
        check.removed,
    )


def _cited(sources: Sequence[Source], cited: dict[str, float]) -> list[tuple[Source, float]]:
    by_id = {s.id: s for s in sources}
    return [(by_id[i], score) for i, score in cited.items()]
