"""The shape of an answer: prose, bullet and numbered lists, and pipe tables, as checkable units.

The verifier and the streaming guard work on units, not on raw text. A unit is one claim to check
(a sentence, a list item or a table row) or a piece of structure that depends on them (a table
header, a short lead-in line). `split_units` reads a draft into units; `Joiner` and `join_units`
write kept units back as Markdown, so removing a unit never leaves a stray marker, a broken table
or a gap in a numbered list.
"""

import re
from dataclasses import dataclass, replace
from typing import Literal

UnitKind = Literal["sentence", "item", "header", "row", "lead"]

CITATION = re.compile(r"\[\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\]")
_SENTENCE_END = re.compile(r"(?<=[.!?])(?:\s*(?:\[[^\]]*\])+)?\s+(?=[A-Z0-9\"'(])")
_ABBREVIATION = re.compile(r"\b(?:e\.g|i\.e|etc|vs|approx|no|fig|al|[A-Z])\.$")
_ITEM = re.compile(r"^\s*(?:[-*•+]|\d{1,3}[.)])\s+(\S.*)$")
_ORDERED = re.compile(r"^\s*\d{1,3}[.)]\s")
_TABLE_ROW = re.compile(r"^\s*\|.*\|\s*$")
_TABLE_RULE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$")
_LEAD_MAX_WORDS = 12
BULLET = "-"
ORDERED = "1."


@dataclass(frozen=True)
class Unit:
    kind: UnitKind
    text: str  # without its list marker; a row or header keeps its pipes
    block: int  # which paragraph, list or table of the draft it belongs to
    marker: str = ""  # items only: "-" or "1." (numbers are rewritten when joined)


def split_sentences(text: str) -> list[str]:
    """Sentences with their trailing citations attached; abbreviations do not end a sentence."""
    pieces: list[str] = []
    start = 0
    for match in _SENTENCE_END.finditer(text):
        candidate = text[start : match.start()].rstrip()
        head = candidate.split("[")[0].rstrip() if candidate.endswith("]") else candidate
        if _ABBREVIATION.search(head):
            continue
        end = match.end()
        pieces.append(text[start:end].strip())
        start = end
    pieces.append(text[start:].strip())
    return [p for p in pieces if p]


def cited_ids(sentence: str) -> list[str]:
    ids: list[str] = []
    for group in CITATION.findall(sentence):
        for part in re.split(r"[,;]", group):
            if (source_id := part.strip()) not in ids:
                ids.append(source_id)
    return ids


def strip_citations(sentence: str) -> str:
    return CITATION.sub("", sentence).strip()


def cells(row: str) -> list[str]:
    return [cell.strip() for cell in row.strip().strip("|").split("|")]


def _is_label(sentence: str) -> bool:
    """Ends in a colon, or is a bold label such as "**Steps**" (no sentence punctuation in it)."""
    bold = sentence.startswith("**") and sentence.rstrip(":").endswith("**")
    return sentence.endswith(":") or (bold and not any(ch in sentence for ch in ".!?"))


def _is_lead(sentence: str) -> bool:
    """A short line that only introduces what follows ("The options are:"): no claim in it."""
    return (
        _is_label(sentence)
        and not cited_ids(sentence)
        and not any(ch.isdigit() for ch in sentence)
        and len(sentence.split()) <= _LEAD_MAX_WORDS
    )


def split_units(answer: str) -> list[Unit]:
    units: list[Unit] = []
    block = -1
    paragraph: list[str] = []
    mode = ""  # what the previous line was: "", "paragraph", "bullets", "numbers" or "table"

    def flush() -> None:
        if paragraph:
            for sentence in split_sentences(" ".join(paragraph)):
                kind: UnitKind = "lead" if _is_lead(sentence) else "sentence"
                units.append(Unit(kind, sentence, block))
            paragraph.clear()

    lines = answer.split("\n")
    for index, raw in enumerate(lines):
        line = raw.strip()
        if not line:
            flush()
            if mode in ("paragraph", "table"):
                mode = ""
            continue
        if _TABLE_RULE.match(line) and mode == "table":
            continue  # rewritten when the table is joined
        if _TABLE_ROW.match(line):
            flush()
            if mode != "table":
                block += 1
                mode = "table"
                next_line = lines[index + 1].strip() if index + 1 < len(lines) else ""
                # A table the model wrote without its rule line still opens with a header.
                opens = _TABLE_RULE.match(next_line) or _TABLE_ROW.match(next_line)
                row_kind: UnitKind = "header" if opens else "row"
            else:
                row_kind = "row"
            units.append(Unit(row_kind, line, block))
            continue
        item = _ITEM.match(line)
        if item:
            flush()
            wanted = "numbers" if _ORDERED.match(line) else "bullets"
            if mode != wanted:
                block += 1
                mode = wanted
            marker = ORDERED if wanted == "numbers" else BULLET
            units.append(Unit("item", item.group(1).strip(), block, marker))
            continue
        if mode in ("bullets", "numbers") and raw.startswith("  "):
            units[-1] = replace(units[-1], text=f"{units[-1].text} {line}")  # wrapped item
            continue
        if mode != "paragraph":
            flush()
            block += 1
            mode = "paragraph"
        paragraph.append(line)
    flush()
    return units


def claim_count(text: str) -> int:
    """How many claims the text makes: its sentences, including those inside items, and its rows."""
    return sum(
        len(split_sentences(unit.text)) if unit.kind in ("sentence", "item") else unit.kind == "row"
        for unit in split_units(text)
    )


class Joiner:
    """Writes units out one at a time, with the whitespace and numbering Markdown needs."""

    def __init__(self) -> None:
        self._previous: Unit | None = None
        self._number = 0

    def next(self, unit: Unit) -> str:
        previous = self._previous
        self._previous = unit
        if previous is None:
            separator = ""
        elif previous.block != unit.block:
            separator = "\n\n"
        else:
            separator = " " if unit.kind in ("sentence", "lead") else "\n"
        if unit.kind == "item":
            self._number = self._number + 1 if previous and previous.block == unit.block else 1
            marker = BULLET if unit.marker == BULLET else f"{self._number}."
            return f"{separator}{marker} {unit.text}"
        if unit.kind == "header":
            rule = "| " + " | ".join("---" for _ in cells(unit.text)) + " |"
            return f"{separator}{unit.text}\n{rule}"
        return f"{separator}{unit.text}"


def join_units(units: list[Unit]) -> str:
    joiner = Joiner()
    return "".join(joiner.next(unit) for unit in units)
