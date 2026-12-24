"""Harnesses of 0.2.0 give what they gave there, item by item, but for what the changelog of 0.3.0 says.

``tests/fixtures/release-0.2.0`` was written by version 0.2.0 (27ed92a) itself, none of it by hand:
``bench.yaml`` by its editor's own functions (connectors of its catalogue, a differential pair, cables of
one type, a cable bought finished with its shields, a splice, a loop), ``branch.yaml`` is an example it
shipped, and the tables are ``kabelschau cutlist``, ``bom`` and ``testtable`` of its command line. Those of
``move-iiia`` are of the cable list ``examples/move-iiia/cables.yaml`` as its ``convert`` made it.
``demo.yaml`` is in test_version.py. ``browser.json`` is for the editor (web/tests/release020.test.ts)."""
import csv
import re
from pathlib import Path

import pytest

from kabelschau import reader, writer
from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.file_format import detect

ROOT = Path(__file__).resolve().parents[1]
OLD = ROOT / "tests" / "fixtures" / "release-0.2.0"
SAYS = " ".join(re.search(r"^## 0\.3\.0.*?(?=^## )", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M | re.S).group(0).split())


def table(name):
    with (OLD / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def text(v):
    return "" if v is None else " > ".join(v) if isinstance(v, list) else "%g" % v if isinstance(v, float) else str(v)


def design(name):
    if name == "move-iiia":
        cables, models = [reader.load((ROOT / "examples" / "move-iiia" / f).read_text(encoding="utf-8"), kind)
                          for f, kind in (("cables.yaml", "cables-v1"), ("connectors.yaml", "library"))]
        return Design(v1_to_v2(cables, models["styles"]))
    return Design(reader.load((OLD / (name + ".yaml")).read_text(encoding="utf-8")))


def bought(rows):
    """Each row of a bill of materials, with how much of it; the part number of a terminal was its item only."""
    return sorted((r["kind"], r["item"], text(r.get("part")) or (r["item"] if r["kind"] in ("terminal", "seal", "cavity plug") else ""),
                   text(r["qty"]), r["unit"]) for r in rows)


@pytest.mark.parametrize("name", ["bench", "branch", "move-iiia"])
def test_the_cut_list_is_that_of_0_2_0(name):
    """The wires with their ids, pins, signals, colours and gauges, and the length and way of each."""
    then = table(name + "-cutlist.csv")
    assert [{k: text(r[k]) for k in then[0]} for r in design(name).cut_list()] == then


@pytest.mark.parametrize("name", ["branch", "move-iiia"])
def test_the_bill_of_materials_is_that_of_0_2_0(name):
    assert bought(design(name).bom()) == bought(table(name + "-bom.csv"))


def test_the_test_table_is_that_of_0_2_0_and_also_says_what_must_be_apart():
    d = design("bench")
    then = table("bench-testtable.csv")
    assert [{k: r[k] for k in then[0]} for r in d.test_table()] == then
    assert {r["expect"] for r in d.report()["isolation"]} == {"isolated"}
    assert "the test table also lists the nets that must be apart" in SAYS


# What the bench harness counts otherwise: the rows of 0.2.0, the rows now, and the words of the changelog that say so.
OTHERWISE = [
    ([("connector", "AcceleRate cable, 8 differential pairs", "ARC6-08-xx.x-LU-LU-3-1", "2", "pcs"),
      ("cable", "twinax, 100 ohm, 34 AWG", "", "2528", "mm"),
      ("wire", "wire", "", "516", "mm"),
      ("splice", "splice", "", "3", "pcs")],
     [("connector", "AcceleRate cable, 8 differential pairs", "ARC6-08-xx.x-LU-LU-3-1", "1", "pcs"),
      ("splice", "splice", "", "1", "pcs")],
     "A cable bought finished is one item, not one for each end, and its wires, shields and joints are no longer bought again."),
    ([("cable", "2-core 28 AWG", "", "530", "mm")],
     [("cable", "2-core 28 AWG", "", "316", "mm"), ("cable", "2-core 28 AWG", "", "214", "mm")],
     "Cables of one type that differ in cores, gauge or shield are separate lines."),
]


def test_what_the_bill_of_materials_counts_otherwise_is_in_the_changelog():
    then, now = bought(table("bench-bom.csv")), bought(design("bench").bom())
    for before, after, words in OTHERWISE:
        assert words in SAYS
        for row in before:
            then.remove(row)
        then += after
    assert now == sorted(then)


def test_the_wire_to_cut_no_longer_has_the_cores_of_cables():
    d = design("bench")
    cores = {w["id"] for w in d.wires if w.get("cable")}
    rows = [r for r in table("bench-cutlist.csv") if r["awg"]]
    assert sum(t["total_mm"] for t in d.cut_summary()) == pytest.approx(sum(float(r["cut_mm"]) for r in rows if r["wire"] not in cores))
    assert cores & {r["wire"] for r in rows}
    assert "The totals of wire to cut leave out the cores of cables." in SAYS


def test_two_wires_with_the_names_of_a_pair_wait_for_a_person():
    release = design("bench").release()
    assert not release["formal"] and not release["faults"]
    assert [(r["rule"], r["where"]) for r in release["review"]] == [("pair-not-twisted", "W9")]
    assert "Two wires named as a differential pair have to be twisted together" in SAYS
    assert design("branch").release()["formal"]


def test_a_jumper_of_no_length_is_an_error_until_it_gets_one():
    """0.2.0 gave a cut list with a wire of 0 mm in it."""
    def jumper(**more):
        return Design({"kabelschau": 2, "name": "t", "connectors": [{"id": "J1", "pincount": 2}],
                       "wires": [{"id": "W1", "from": "J1.1", "to": "J1.2", "awg": 24, "color": "RD", **more}]})
    assert [(i.code, i.where) for i in jumper().errors] == [("zero-cut", "W1")]
    assert jumper(extra_mm=40).errors == []
    assert "A wire that comes out 0 mm long" in SAYS


def test_what_is_written_by_hand_is_read_as_it_is_written():
    """0.2.0 read these as 5349, 1.1, True and 64 mm (its engine) or 12345, 1.1, ON and 100 mm (its editor)."""
    d = Design(reader.load("""kabelschau: 2
styles: [{id: a, pincount: 2, part: 0012345, terminal: 1.10}]
connectors: [{id: J1, style: a}, {id: J2, style: a}]
topology: {segments: [{id: S1, between: [J1, J2], length_mm: 0100}]}
wires: [{from: J1.1, to: J2.1, signal: ON, color: RD, awg: 24}]
"""))
    assert [r["part"] for r in d.bom() if r["kind"] in ("connector", "terminal")] == ["0012345", "1.10"]
    assert [(r["signal"], r["cut_mm"]) for r in d.cut_list()] == [("ON", 100)]
    assert "What is written by hand is read as it is written" in SAYS


@pytest.mark.parametrize("name", ["bench", "branch", "demo"])
def test_saved_again_by_the_command_line_nothing_is_lost(name):
    was = detect((OLD / (name + ".yaml")).read_text(encoding="utf-8"))
    assert was["format"] == "kabelschau-2" and was["status"] == "supported"
    again = detect(writer.dump(was["data"]))
    assert again["format"] == "kabelschau-2" and again["data"] == was["data"]
