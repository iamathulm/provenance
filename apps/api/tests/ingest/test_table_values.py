"""Spreadsheet values reach SQL and answers as they were written."""

from provenance.ingest.parsers.tables import parse_csv, parse_xlsx
from tests.ingest.samples import xlsx_bytes


def columns(content: bytes) -> dict[str, list[object]]:
    table = parse_csv(content, "t", 20, 100).tables[0].rows
    return {name: table.column(name).to_pylist() for name in table.column_names if name != "_row"}


def test_codes_with_leading_zeros_stay_text() -> None:
    parsed = parse_csv(b"zip,item\n00742,a\n1234,b\n", "t", 20, 100)

    assert parsed.tables[0].rows.column("zip").to_pylist() == ["00742", "1234"]
    assert "zip: 00742" in parsed.blocks[1].text


def test_numbers_too_big_for_the_database_stay_text() -> None:
    values = columns(b"account,ref\n12345678901234567890,-9999999999999999999\n7,1\n")

    assert values == {
        "account": ["12345678901234567890", "7"],
        "ref": ["-9999999999999999999", "1"],
    }


def test_ordinary_numbers_are_still_numbers() -> None:
    values = columns(b"whole,signed,part\n0,-5,0.5\n120,9223372036854775807,-0.25\n")

    assert values == {
        "whole": [0, 120],
        "signed": [-5, 9223372036854775807],
        "part": [0.5, -0.25],
    }


def test_a_code_typed_as_text_in_a_workbook_stays_text() -> None:
    content = xlsx_bytes({"S": [["zip"], ["00742"], [1234]]})

    table = parse_xlsx(content, "t", 20, 100).tables[0].rows

    assert table.column("zip").to_pylist() == ["00742", "1234"]
