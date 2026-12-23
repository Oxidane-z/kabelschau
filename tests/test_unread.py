"""The editor saves a malformed file with everything in it as it was (web/src/unread.ts): the checks find
the same in what it saved as in the file. web/tests/unread.test.ts holds the editor to malformed-saved.yaml."""
from pathlib import Path

from kabelschau import reader
from kabelschau.design import Design

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "editor"


def found(name):
    return [(i.level, i.code, i.where, i.message) for i in
            Design(reader.load((FIXTURES / name).read_text(encoding="utf-8"))).issues]


def test_the_checks_find_the_same_after_the_editor_saved_a_malformed_file():
    before = found("malformed.yaml")
    assert found("malformed-saved.yaml") == before
    codes = [code for level, code, _where, _message in before if level == "error"]
    assert len(codes) == 19 and {"bad-section", "bad-item", "missing-id", "bad-segment", "bad-endpoint", "bad-via", "bad-binding",
                                 "bad-mate", "bad-label", "bad-allowance", "bad-terminal"} <= set(codes)
