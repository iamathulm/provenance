import uuid

from provenance.generation.citations import ABSTENTION, VerifiedAnswer, verify
from provenance.generation.context import Source

DOC = uuid.uuid4()


def chunk(source_id: str, text: str) -> Source:
    return Source(source_id, "chunk", "Runbook", "Faults", text, DOC, uuid.uuid4(), uuid.uuid4())


SOURCES = [
    chunk("S1", "Land within 90 seconds at the nearest safe location after a battery fault."),
    chunk("S2", "General availability of the Sentinel Dock is on 3 February 2027."),
]


def everything_fits(claim: str, passages: list[str]) -> list[float]:  # noqa: ARG001 - scorer shape
    return [1.0] * len(passages)


def check(answer: str) -> VerifiedAnswer:
    return verify(
        answer, SOURCES, question="", scorer=everything_fits, support_min=0.5, lexical_min=0.6
    )


def test_cited_bullets_are_kept_as_written() -> None:
    answer = "- Land within 90 seconds [S1]\n- General availability is on 3 February 2027 [S2]"

    result = check(answer)

    assert result.text == answer
    assert result.removed_sentences == 0
    assert [c.source.id for c in result.citations] == ["S1", "S2"]


def test_an_uncited_bullet_is_removed_and_counted() -> None:
    result = check(
        "- Land within 90 seconds [S1]\n- Pilots love the dock\n- GA is 3 February 2027 [S2]"
    )

    assert result.text == "- Land within 90 seconds [S1]\n- GA is 3 February 2027 [S2]"
    assert result.removed_sentences == 1


def test_a_numbered_list_is_renumbered_after_a_removal() -> None:
    result = check(
        "1. Land within 90 seconds [S1]\n2. Nobody cited this\n3. GA is 3 February 2027 [S2]"
    )

    assert result.text == "1. Land within 90 seconds [S1]\n2. GA is 3 February 2027 [S2]"


def test_an_item_keeps_only_its_supported_sentences() -> None:
    result = check("- Land within 90 seconds [S1]. Pilots love it [S9].")

    assert result.text == "- Land within 90 seconds [S1]."
    assert result.removed_sentences == 1


def test_a_lead_in_line_goes_without_counting_as_a_removal() -> None:
    result = check("The facts are:\n- Land within 90 seconds [S1]")

    assert result.text == "- Land within 90 seconds [S1]"
    assert result.removed_sentences == 0


def test_a_table_is_kept_with_its_header_and_rule() -> None:
    table = (
        "| Item | Rule |\n| --- | --- |\n"
        "| Landing | 90 seconds [S1] |\n| Availability | 3 February 2027 [S2] |"
    )

    result = check(table)

    assert result.text == table
    assert result.removed_sentences == 0


def test_a_row_with_a_number_no_source_has_is_removed() -> None:
    result = check(
        "| Item | Rule |\n| --- | --- |\n| Landing | 90 seconds [S1] |\n"
        "| Price | 99,000 dollars [S2] |"
    )

    assert result.text == "| Item | Rule |\n| --- | --- |\n| Landing | 90 seconds [S1] |"
    assert result.removed_sentences == 1


def test_a_row_without_a_citation_is_removed() -> None:
    result = check("| Item | Rule |\n| --- | --- |\n| Landing | 90 seconds [S1] |\n| Dock | open |")

    assert "Dock" not in result.text
    assert result.removed_sentences == 1


def test_a_table_with_no_surviving_rows_loses_its_header_too() -> None:
    result = check(
        "Land within 90 seconds [S1].\n\n"
        "| Item | Rule |\n| --- | --- |\n| Price | 99,000 dollars [S2] |"
    )

    assert result.text == "Land within 90 seconds [S1]."
    assert "|" not in result.text
    assert result.removed_sentences == 1


def test_a_header_number_no_surviving_row_supports_drops_the_table() -> None:
    result = check(
        "Land within 90 seconds [S1].\n\n"
        "| Item | 2031 |\n| --- | --- |\n| Landing | 90 seconds [S1] |"
    )

    assert result.text == "Land within 90 seconds [S1]."
    assert result.removed_sentences == 1


def test_only_unsupported_structure_abstains() -> None:
    result = check("The facts are:\n- Pilots love the dock")

    assert result.abstained
    assert result.text == ABSTENTION


def test_two_paragraphs_keep_their_break() -> None:
    answer = "Land within 90 seconds [S1].\n\nGeneral availability is on 3 February 2027 [S2]."

    assert check(answer).text == answer


def test_a_removed_first_sentence_does_not_glue_paragraphs_together() -> None:
    result = check("Nobody cited this. Land within 90 seconds [S1].\n\nGA is 3 February 2027 [S2].")

    assert result.text == "Land within 90 seconds [S1].\n\nGA is 3 February 2027 [S2]."


def test_a_wrapped_item_is_checked_as_one_claim() -> None:
    result = check(
        "- Land within 90 seconds\n  at the nearest safe location [S1]\n- Pilots love it"
    )

    assert result.text == "- Land within 90 seconds at the nearest safe location [S1]"
    assert result.removed_sentences == 1  # only the uncited item


def test_a_bold_label_before_a_list_goes_without_counting_as_a_removal() -> None:
    result = check("**Steps**\n- Land within 90 seconds [S1]")

    assert result.text == "- Land within 90 seconds [S1]"
    assert result.removed_sentences == 0


def test_a_table_without_its_rule_line_is_repaired() -> None:
    result = check("| Item | Rule |\n| Landing | 90 seconds [S1] |")

    assert result.text == "| Item | Rule |\n| --- | --- |\n| Landing | 90 seconds [S1] |"
