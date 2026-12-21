"""The S-expression reader that KiCad files go through."""
import pytest

from kabelschau import sexpr
from kabelschau.sexpr import SexprError, atoms, child, children, head, parse, value


def test_lists_words_and_quoted_text():
    tree = parse('(kicad_pcb (version 20241229) (net 3 "GND") (title "a \\"b\\" \\\\ c\\nd") (empty ""))')
    assert head(tree) == "kicad_pcb"
    assert value(tree, "version") == "20241229"            # numbers stay text
    assert atoms(child(tree, "net")) == ["3", "GND"]
    assert value(tree, "title") == 'a "b" \\ c\nd'
    assert value(tree, "empty") == "" and value(tree, "missing", "-") == "-"
    assert all(type(a) is str for a in atoms(child(tree, "net")))


def test_children_by_name():
    tree = parse("(a (b 1) (c 2) (b 3) x)")
    assert [atoms(b) for b in children(tree, "b")] == [["1"], ["3"]]
    assert atoms(tree) == ["x"] and child(tree, "z") is None and children("not a list", "b") == []


def test_skipped_lists_are_passed_over_but_never_the_root():
    text = '(kicad_pcb (segment (start 0 0) (net 1)) (footprint "X" (fp_line (start 1 1)) (pad "1")) ("segment" kept))'
    tree = parse(text, skip=frozenset({"segment", "fp_line", "kicad_pcb"}))
    assert [head(c) for c in tree[1:]] == ["footprint", "segment"]       # a quoted head is not a name
    assert [head(c) for c in child(tree, "footprint")[2:]] == ["pad"]
    assert parse('(a "(" ")" "\\"")') == ["a", "(", ")", '"']


@pytest.mark.parametrize("text, words", [
    ("(a (b)", "ends before"), ("(a))", "after the closing"), ('(a "b)', "never closed"), ("(a) (b)", "after the closing"),
    ("", "no S-expression"), ("a", "outside any list"), (")", "closes nothing")])
def test_broken_text_says_why(text, words):
    with pytest.raises(SexprError, match=words):
        parse(text)


def test_limits():
    with pytest.raises(SexprError, match="nested more than"):
        parse("(" * 120 + ")" * 120)
    with pytest.raises(SexprError, match="larger than"):
        parse("(a " + "x " * 600 + ")", max_bytes=1024)
    assert parse("\ufeff(a)") == ["a"]


def test_the_line_of_an_error():
    with pytest.raises(SexprError) as e:
        parse("(a\n(b\n\"c)\n")
    assert e.value.line == 3
