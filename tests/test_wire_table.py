"""The table of single wires (wires.json), and what a line of a list that names one need not say. The editor's side is in
web/tests/wireTypes.test.ts."""
import re

import pytest

from kabelschau import wiretypes
from listed import HEAD, TIES
from test_connections import codes, taken as taking

TWO = {k: TIES[k] for k in ("fc", "sensor-A")}
LINE = "K1;fc;J1;sensor-A;J1;loose;%s;100;%s;%s;;\n"


def taken(line: str, **spec) -> dict:
    return taking(HEAD + line, ties=TWO, **spec)


def test_a_name_stands_for_one_type_and_a_size_for_one_row():
    names = [wiretypes._name(n) for t in wiretypes.TYPES for n in (t["type"], *t.get("also", ()))]
    assert len(names) == len(set(names))
    for t in wiretypes.TYPES:
        sizes = [(s.get("awg"), s.get("mm2")) for s in t["sizes"]]
        assert len(sizes) == len(set(sizes)) and all((a is None) != (b is None) for a, b in sizes), t["type"]


def test_each_size_has_its_figures_from_a_data_sheet():
    for t in wiretypes.TYPES:
        assert set(t) <= {"type", "also", "insulation", "sizes", "source"} and re.search(r"\S.*: https://\S+$", t["source"]), t["type"]
        areas = []
        for s in t["sizes"]:
            assert set(s) - {"awg", "mm2"} <= set(wiretypes.FIGURES) and "od_mm" in s, (t["type"], s)
            area = s["mm2"] if "mm2" in s else 0.012668 * 92 ** ((36 - s["awg"]) / 19.5)
            areas.append(area)
            # a slip in a unit (inches, ohm per 1000 ft) would be far outside these
            assert 1.05 < s["od_mm"] / (2 * (area / 3.1416) ** 0.5) < 5, (t["type"], s)
            assert 0.85 <= s.get("ohm_per_m", 0.01724 / area) / (0.01724 / area) <= 1.35, (t["type"], s)
            assert 1 <= s.get("g_per_m", 12 * area) / (8.9 * area) <= 4, (t["type"], s)
        ods = [s["od_mm"] for _, s in sorted(zip(areas, t["sizes"]), key=lambda x: x[0])]
        assert ods == sorted(ods), t["type"]                                    # a thicker conductor has no thinner insulation


@pytest.mark.parametrize("name", ["UL1061", "ul 1061", "UL-1061"])
def test_a_type_is_known_by_its_name_however_it_is_written(name):
    assert wiretypes.called(name) == "UL1061"
    assert wiretypes.figures({"type": name, "awg": 28})["od_mm"] == wiretypes.figures({"type": "UL1061", "awg": 28.0})["od_mm"]


def test_what_is_not_in_the_table_is_not_known_and_no_error():
    assert wiretypes.called(" Own wire ") == "Own wire" and wiretypes.called(None) == ""
    for wire in ({"type": "Own wire", "awg": 28}, {"type": "UL1061"}, {"type": "UL1061", "awg": 12}, {"type": "UL1061", "mm2": 0.08}, {"awg": 28}, {}):
        assert wiretypes.figures(wire) == {}, wire


def test_a_line_that_names_a_known_type_is_not_asked_for_its_diameter():
    asked, known = (taken(LINE % ("28", "", kind)) for kind in ("", "UL3302"))
    assert codes(asked["lines"][0]) == ["insulation-missing"] * 2 and asked["sizes"] == [{"size": "28 AWG", "od_mm": None}]
    assert codes(known["lines"][0]) == [] and known["sizes"] == []
    # one that is not known is asked for as before, and what is written in the line goes before the table
    assert codes(taken(LINE % ("28", "", "Own wire"))["lines"][0]) == ["insulation-missing"] * 2
    assert codes(taken(LINE % ("28", "3", "UL3302"))["lines"][0]) == ["no-terminal"] * 2


def test_the_wires_made_of_a_line_have_its_type_and_the_figures_of_it():
    row = wiretypes.figures({"type": "UL3302", "awg": 28})
    for said, od in (("", row["od_mm"]), ("0.9", 0.9)):
        got = taken(LINE % ("28", said, "ul 3302"), make=True)
        assert got["made"] == ["K1"], got["lines"][0]["reasons"]
        for w in got["document"]["wires"]:
            assert {k: w.get(k) for k in ("type", "awg", *row)} == dict(row, type="UL3302", awg=28, od_mm=od) and "part" not in w
