"""A wire may say which type it is. The figures are the wire's own: the type keeps apart in the lists what is not one wire."""
import copy

import pytest

from kabelschau.assembly import _COMPARED
from kabelschau.changes import difference
from kabelschau.design import Design
from kabelschau.drawing import draw
from kabelschau.formats import format_version
from kabelschau.kicad import _look


def harness(*wires, **more):
    n = len(wires)
    return dict({"kabelschau": 2, "name": "types",
                 "styles": [{"id": "a", "model": "A", "pincount": n}],
                 "connectors": [{"id": "J1", "style": "a"}, {"id": "J2", "style": "a"}],
                 "topology": {"segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 100}]},
                 "wires": [dict({"id": "W%d" % i, "from": "J1.%d" % i, "to": "J2.%d" % i, "awg": 28, "color": "RD"}, **w)
                           for i, w in enumerate(wires, 1)]}, **more)


TWO = harness({"type": "UL1061", "od_mm": 0.9}, {"type": "UL1007", "od_mm": 1.2}, {"type": "UL1061", "od_mm": 0.9})


def test_two_types_of_one_gauge_and_colour_are_two_lines():
    d = Design(TWO)
    assert [(r["type"], r["gauge"], r["color"], r["wires"], r["total_mm"]) for r in d.cut_summary()] == [
        ("UL1007", "AWG 28", "RD", 1, 100), ("UL1061", "AWG 28", "RD", 2, 200)]
    assert [(b["item"], b["qty"], b["refs"]) for b in d.bom() if b["kind"] == "wire"] == [
        ("UL1061 AWG 28 RD", 200, ["W1", "W3"]), ("UL1007 AWG 28 RD", 100, ["W2"])]
    assert [r["type"] for r in d.cut_list()] == ["UL1061", "UL1007", "UL1061"]


def test_without_a_type_the_lists_are_as_they_were():
    d = Design(harness({}, {}))
    assert [r["type"] for r in d.cut_summary()] == [""] and [b["item"] for b in d.bom() if b["kind"] == "wire"] == ["AWG 28 RD"]
    assert "TYPE" not in draw(d) and ">UL" not in draw(d)


def test_the_drawing_says_which_wire_to_cut():
    page = draw(Design(TWO))
    assert page.count(">UL1007<") >= 2 and page.count(">UL1061<") >= 3           # by the wire, and in the wire to cut


def test_one_part_number_is_one_wire_whatever_its_type_is_called():
    d = Design(harness({"part": "P1", "type": "UL1061"}, {"part": "P1"}))
    assert [(r["part"], r["wires"], r["type"]) for r in d.cut_summary()] == [("P1", 2, "UL1061")]


def test_a_type_makes_no_finding_and_no_newer_format():
    plain = copy.deepcopy(TWO)
    for w in plain["wires"]:
        del w["type"]
    said = lambda doc: [(i.code, i.where, i.message, i.item.get("fingerprint")) for i in Design(doc).issues]      # noqa: E731
    assert said(TWO) == said(plain) and format_version(TWO) == 2


def test_another_type_is_a_change_to_the_wire():
    other = copy.deepcopy(TWO)
    other["wires"][0]["type"] = "UL1571"
    assert "type" in _COMPARED
    assert "UL1571" in str(difference(TWO, other))


def test_a_harness_from_boards_takes_the_type_with_the_gauge():
    assert _look({"type": "UL1061", "awg": 28, "od_mm": 0.9}, 1) == ({"type": "UL1061", "awg": 28, "od_mm": 0.9}, "", "")
    assert _look({"type": 7, "awg": 28}, 1)[1] == "bad-spec"


@pytest.mark.parametrize("raw", ["", None])
def test_an_empty_type_is_none(raw):
    assert [r["type"] for r in Design(harness({"type": raw})).cut_list()] == [""]
