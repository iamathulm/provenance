from provenance.answers.pipeline import _GuardedStream

TABLE = "| Name | Value |\n| --- | --- |\n| A | 1 [S1] |\n| B | 2 [S2] |"
DRAFT = (
    "Two facts apply [S1].\n\n- Alpha [S1]\n- Beta [S2]\n\n1. First [S1]\n2. Second [S2]\n\n"
    + TABLE
)


def stream(
    draft: str, *, size: int, forbidden: list[str] | None = None
) -> tuple[str, _GuardedStream]:
    guarded = _GuardedStream([], forbidden or [])
    shown: list[str] = []
    for start in range(0, len(draft), size):
        shown += guarded.feed(draft[start : start + size])
    shown += guarded.flush()
    return "".join(shown), guarded


def test_a_draft_streamed_in_any_size_arrives_whole() -> None:
    for size in (1, 2, 5, 11, 1000):
        shown, guarded = stream(DRAFT, size=size)

        assert shown == DRAFT, size
        assert guarded.draft == DRAFT
        assert not guarded.blocked


def test_a_table_header_is_never_released_without_its_rule_line() -> None:
    guarded = _GuardedStream([], [])
    shown = guarded.feed("| Name | Value |\n| --")
    shown += guarded.feed("- | --- |\n| A | 1 [S1] |\n")

    assert "".join(shown) == "| Name | Value |\n| --- | --- |"


def test_text_comes_out_a_unit_at_a_time_not_a_character_at_a_time() -> None:
    guarded = _GuardedStream([], [])

    first = guarded.feed("- Alpha [S1]\n- Be")
    second = guarded.feed("ta [S2]\n- Gamma")

    assert first == ["- Alpha [S1]"]  # complete once the next item has begun
    assert second == ["\n- Beta [S2]"]


def test_an_echo_of_excluded_text_in_a_list_item_is_stopped() -> None:
    secret = "the hidden account number is nine four four seven two"

    shown, guarded = stream(
        f"- Fine [S1]\n- Note that {secret} [S1]\n- After [S1]", size=4, forbidden=[secret]
    )

    assert guarded.blocked
    assert "hidden account" not in shown
    assert "After" not in shown


def test_personal_data_in_a_table_cell_is_redacted() -> None:
    shown, guarded = stream(
        "| Name | Mail |\n| --- | --- |\n| Jane | jane.doe@example.com [S1] |", size=6
    )

    assert "jane.doe@example.com" not in shown
    assert "[REDACTED:email]" in shown
    assert not guarded.blocked
