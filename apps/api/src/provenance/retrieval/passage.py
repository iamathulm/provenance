"""The text search sees for a chunk: its own words plus the title and heading they sit under.

A table of "Task | Data" rows never says it lists the benchmarks: only the heading above it does.
Embedding and reranking the cells alone loses that, so a question about "the benchmarks" scored
the table 0.000. The same line is added when a chunk is embedded and when it is reranked, so both
see one text. What is stored, quoted and cited stays exactly as written.

Only Word and text files carry a heading trail (`section` and `none` anchors); pages, slides and
spreadsheet rows are left alone.
"""

_WITH_CONTEXT = frozenset({"section", "none"})


def passage_text(title: str, anchor_kind: str, section_path: str | None, text: str) -> str:
    if anchor_kind not in _WITH_CONTEXT or not title:
        return text
    context = f"{title} > {section_path}" if section_path else title
    return f"{context}\n{text}"
