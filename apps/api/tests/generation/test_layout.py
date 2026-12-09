import pytest

from provenance.generation.layout import Joiner, Unit, cells, claim_count, join_units, split_units

TABLE = "| Name | Value |\n| --- | --- |\n| A | 1 [S1] |\n| B | 2 [S2] |"
FULL = (
    "Two facts apply [S1]. They differ by tier [S2].\n\n"
    "- Alpha [S1]\n- Beta [S2]\n\n"
    "1. First [S1]\n2. Second [S2]\n\n" + TABLE
)


def kinds(text: str) -> list[str]:
    return [unit.kind for unit in split_units(text)]


def test_every_shape_survives_a_round_trip() -> None:
    assert join_units(split_units(FULL)) == FULL


def test_units_come_out_in_reading_order_with_their_kind() -> None:
    assert kinds(FULL) == [
        "sentence",
        "sentence",
        "item",
        "item",
        "item",
        "item",
        "header",
        "row",
        "row",
    ]


def test_a_list_number_does_not_end_a_sentence() -> None:
    units = split_units("1. Alpha [S1]\n2. Beta [S1]")

    assert [(u.kind, u.text) for u in units] == [("item", "Alpha [S1]"), ("item", "Beta [S1]")]


def test_a_numbered_list_is_renumbered_when_an_item_is_dropped() -> None:
    units = split_units("1. First [S1]\n2. Second [S1]\n3. Third [S1]")

    assert join_units([units[0], units[2]]) == "1. First [S1]\n2. Third [S1]"


def test_other_bullet_marks_become_dashes() -> None:
    assert join_units(split_units("* Alpha [S1]\n• Beta [S1]")) == "- Alpha [S1]\n- Beta [S1]"


def test_a_table_without_a_rule_line_still_has_its_first_row_as_header() -> None:
    text = "| A | B |\n| 1 [S1] | 2 [S1] |"

    assert kinds(text) == ["header", "row"]
    assert join_units(split_units(text)) == "| A | B |\n| --- | --- |\n| 1 [S1] | 2 [S1] |"


def test_a_lone_pipe_line_is_a_row_not_a_header() -> None:
    assert kinds("| 1 [S1] | 2 [S1] |") == ["row"]


def test_an_indented_line_continues_the_list_item_above_it() -> None:
    units = split_units(
        "- Land within 90 seconds\n  at the nearest safe location [S1]\n- Swap [S2]"
    )

    assert [(u.kind, u.text) for u in units] == [
        ("item", "Land within 90 seconds at the nearest safe location [S1]"),
        ("item", "Swap [S2]"),
    ]
    assert kinds("1. First\n   goes on [S1]\n2. Second [S1]") == ["item", "item"]


def test_a_plus_sign_starts_a_bullet() -> None:
    assert join_units(split_units("+ Alpha [S1]\n+ Beta [S1]")) == "- Alpha [S1]\n- Beta [S1]"


def test_a_bold_label_on_its_own_line_is_a_lead() -> None:
    assert kinds("**Steps**\n- Alpha [S1]") == ["lead", "item"]
    assert kinds("**Steps:**\n- Alpha [S1]") == ["lead", "item"]
    assert kinds("**Step 2**\n- Alpha [S1]") == ["sentence", "item"]  # has a digit
    assert kinds("**Land at once [S1]**") == ["sentence"]  # cited


def test_prose_keeps_its_sentences_and_paragraph_breaks() -> None:
    text = "One [S1]. Two [S1].\n\nThree [S1]."

    units = split_units(text)

    assert [u.text for u in units] == ["One [S1].", "Two [S1].", "Three [S1]."]
    assert join_units(units) == text


def test_soft_wrapped_lines_join_into_one_paragraph() -> None:
    assert (
        join_units(split_units("Land within\n90 seconds [S1].")) == "Land within 90 seconds [S1]."
    )


def test_a_short_uncited_line_ending_in_a_colon_is_a_lead() -> None:
    assert kinds("The patterns are:\n- Alpha [S1]") == ["lead", "item"]
    assert kinds("The 3 patterns are:") == ["sentence"]  # has a digit: a claim
    assert kinds("The patterns are: Alpha [S1]") == ["sentence"]  # cited
    assert kinds("This is a rather long line that introduces something and goes on and on:") == [
        "sentence"
    ]


def test_a_dropped_first_sentence_leaves_no_leading_space_and_blocks_stay_apart() -> None:
    units = split_units("Intro [S1]. More [S1].\n\n- Alpha [S1]")

    assert join_units(units[1:]) == "More [S1].\n\n- Alpha [S1]"


def test_a_table_loses_its_header_only_when_asked() -> None:
    units = split_units(TABLE)

    assert join_units(units) == TABLE
    assert cells(units[0].text) == ["Name", "Value"]
    assert cells(units[1].text) == ["A", "1 [S1]"]


def test_claims_are_counted_per_sentence_and_row() -> None:
    assert claim_count("One [S1]. Two [S1].\n\n- Alpha [S1]. Beta [S1].\n\n" + TABLE) == 6


def test_the_joiner_matches_joining_all_at_once() -> None:
    joiner = Joiner()

    streamed = "".join(joiner.next(unit) for unit in split_units(FULL))

    assert streamed == FULL


@pytest.mark.parametrize("size", [1, 3, 7])
def test_a_draft_cut_anywhere_never_changes_what_was_already_complete(size: int) -> None:
    """Whatever the cut points, every unit but the last two is the same as in the whole draft.

    The second to last can still change: a first table line is a header only once its rule line
    has arrived."""
    whole = split_units(FULL)
    for end in range(0, len(FULL), size):
        partial = split_units(FULL[:end])
        for index, unit in enumerate(partial[:-2]):
            assert unit == whole[index], (end, unit)


def test_units_are_plain_values() -> None:
    assert Unit("sentence", "x", 0) == Unit("sentence", "x", 0)
