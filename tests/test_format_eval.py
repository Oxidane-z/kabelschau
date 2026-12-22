"""The measurements behind docs/format-evaluation.md (tools/format_eval.py) still hold.

The editor's YAML layout is measured only where Node and the editor's packages are installed; the
other formats everywhere.
"""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import format_eval as fe  # noqa: E402


@pytest.fixture(scope="module")
def rows():
    return fe.measure()


def test_every_format_reads_each_sample_back_as_it_was(rows):
    assert {r["sample"] for r in rows} == {"WireViz example", "Two boards (format 3)", "MOVE-IIIa"}
    assert [(r["sample"], r["format"], r["error"]) for r in rows if not r["lossless"]] == []


def test_one_item_a_line_keeps_a_change_to_one_line(rows):
    for r in rows:
        if r["format"] == "JSON":                                # an item over several lines
            assert r["add_wire"] >= 4, r
        else:
            assert (r["recolour"], r["add_wire"]) == (2, 1), r


def test_the_command_line_writes_the_editors_layout(rows):
    by = {(r["sample"], r["format"]): r for r in rows}
    editor = [k for k in by if k[1] == "YAML, as the editor writes it"]
    if not editor:
        pytest.skip("Node or the editor's packages (web/node_modules) are not installed")
    for sample, _ in editor:
        cli, ed = by[sample, "YAML, as the command line writes it"], by[sample, "YAML, as the editor writes it"]
        assert [cli[k] for k in ("lines", "recolour", "add_wire")] == [ed[k] for k in ("lines", "recolour", "add_wire")], sample


def test_the_prototype_keeps_text_numbers_and_yes_no_apart():
    doc = {"kabelschau": 2, "name": "001", "styles": [], "connectors": [{"id": "X1", "pincount": 2, "note": "ON"}],
           "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["X1", "N1"], "length_mm": 1.5}]},
           "wires": [{"id": "W1", "from": "X1.1", "to": "X1.2", "via": ["S1"], "twist": True, "core": None,
                      "label": 'a "quoted" \\ word\nand a line'}],
           "extra_field": {"pins": {"1": [0.5, 2]}, "empty": {}}}
    text = fe.write_sexpr(doc)
    assert '(name "001")' in text and '(via "S1")' in text and "(twist yes)" in text
    assert '("1" (list 0.5 2))' in text                            # a list the reader is not told of is marked
    assert fe.same(fe.read_sexpr(text), doc)
    assert not fe.same({"a": "1"}, {"a": 1}) and not fe.same({"a": True}, {"a": 1}) and fe.same({"a": 1.0}, {"a": 1})


def test_a_list_of_one_word_needs_the_schema():
    text = fe.write_sexpr({"kabelschau": 2, "name": "x", "wires": [{"id": "W1", "via": ["S1"]}]})
    assert fe.read_sexpr(text)["wires"][0]["via"] == ["S1"]
    told = fe.LIST_KEYS
    try:
        fe.LIST_KEYS = frozenset()                                 # a reader not told that via is a list
        assert fe.read_sexpr(text)["wires"][0]["via"] == "S1"      # reads a word
    finally:
        fe.LIST_KEYS = told
