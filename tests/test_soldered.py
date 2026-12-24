"""One-pin connectors that stand for a wire soldered to a cell or an antenna, converted to soldered ends
(``loose_ends``) where a person says so: nothing of the wiring changes but what the end is."""
import copy
import json
import re
from pathlib import Path

import pytest

from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.drawing import draw
from kabelschau.reader import load
from kabelschau.rules import confirm
from kabelschau.soldered import candidates, convert
from kabelschau.writer import dump

MOVE = load((Path(__file__).resolve().parents[1] / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))
PADS = ["ANT1", "ANT2", "ANT3", "ANT4", "BB2-3", "CELL"]


def lead(style=None, connector=None, **extra):
    """J.1 to CELL.1, a connector with one pin."""
    return dict({"kabelschau": 2, "name": "lead", "styles": [dict({"id": "pad", "model": "Soldered, no connector", "pincount": 1}, **(style or {}))],
                 "connectors": [{"id": "J", "pincount": 2}, dict({"id": "CELL", "label": "cell 1 +", "style": "pad"}, **(connector or {}))],
                 "topology": {"segments": [{"id": "S1", "between": ["J", "CELL"], "length_mm": 100}]},
                 "wires": [{"id": "W1", "from": "J.1", "to": "CELL.1", "awg": 24, "color": "RD"}]}, **extra)


def test_only_a_person_can_tell_so_they_are_listed_and_not_changed():
    before = copy.deepcopy(MOVE)
    found = candidates(MOVE)
    assert [(r["connector"], r["blocked"]) for r in found if r["says_solder"]] == [(c, "") for c in PADS] and MOVE == before
    assert [r["connector"] for r in found[:6]] == PADS and len(found) == 20         # the rest are coaxial connectors
    assert next(r for r in found if r["connector"] == "CELL") == {
        "connector": "CELL", "label": "Battery cells", "model": "Soldered, no connector", "wires": ["K24-1"], "says_solder": True, "blocked": ""}
    # one that says nothing of solder is listed too, after those that do; one of two pins, or with no wire, is not
    doc = lead(connectors=[{"id": "J", "pincount": 2}, {"id": "T", "pincount": 1}, {"id": "CELL", "style": "pad"}, {"id": "X", "pincount": 1}])
    doc["topology"]["segments"].append({"id": "S2", "between": ["J", "T"], "length_mm": 50})
    doc["wires"].append({"id": "W2", "from": "J.2", "to": "T.1", "awg": 24, "color": "BK"})
    assert [(r["connector"], r["says_solder"]) for r in candidates(doc)] == [("CELL", True), ("T", False)]


def test_move_iiia_has_six_connectors_less_to_buy_and_the_same_harness():
    got = convert(MOVE, PADS)
    assert got["issues"] == [] and [c["loose_ends"] for c in got["converted"]] == [[c + "-1"] for c in PADS]
    was, d = Design(MOVE), Design(got["document"])
    row = [r for r in was.bom() if r["item"] == "Soldered, no connector"]
    assert [r["qty"] for r in row] == [6] and not [r for r in d.bom() if r["item"] == "Soldered, no connector"]
    rest = lambda x: [(r["kind"], r["item"], r["part"], r["qty"], r["note"]) for r in x.bom() if r["item"] != "Soldered, no connector"]    # noqa: E731
    assert rest(d) == rest(was)
    cut = lambda x: [(r["wire"], r["length_mm"], r["cut_mm"], r["route"]) for r in x.cut_list()]       # noqa: E731
    # the shield of a coax to an antenna is on a loose end now, which has no shell and no model
    now = lambda text: re.sub(r"\bAt (ANT\d)\.1 ", r"At \1-1 ", text).replace(" If the connector takes it on its shell, its model lacks the category RF coaxial.", "")   # noqa: E731
    assert cut(d) == cut(was) and [str(i) for i in d.issues] == [now(str(i)) for i in was.issues]
    assert got["document"]["loose_ends"][5] == {"id": "CELL-1", "at": "CELL", "finish": "soldered", "goes_to": "Battery cells"}
    assert len(split_networks(got["document"])) == 7 and json.dumps(got)
    # it is what the file says from then on, and one that was not chosen stays as it was
    assert load(dump(got["document"])) == got["document"]
    one = convert(MOVE, ["CELL"])["document"]
    assert [r["qty"] for r in Design(one).bom() if r["item"] == "Soldered, no connector"] == [5]


@pytest.mark.parametrize("doc, why", [
    (lead(style={"part": "R-4"}), "part number"), (lead(style={"terminal": "T-1"}), "terminal"), (lead(style={"prebuilt": True}), "finished cable"),
    (lead(style={"signals": ["BAT"]}), "signal"), (lead(connector={"electrical": [{"pin": "1", "role": "supply-out"}]}), "electrical"),
    (lead(wires=[{"id": "W1", "from": "J.1", "to": "CELL.1", "to_terminal": "T-1"}]), "terminal is chosen"),
    (lead(wires=[{"id": "W1", "from": "J.1", "to": "CELL.1"}, {"id": "W2", "from": "J.2", "to": "CELL.2"}]), "error"),
    (lead(kabelschau=4, mates=[{"from": "J", "to": "CELL"}]), "mated"),
])
def test_one_that_says_more_than_a_soldered_end_can_is_left_alone(doc, why):
    assert [why in r["blocked"] for r in candidates(doc)] == [True]
    got = convert(doc, ["CELL"])
    assert got["document"] is None and [(i["level"], i["code"], i["where"]) for i in got["issues"]] == [("error", "not-soldered", "CELL")]


def test_each_wire_on_it_has_an_end_of_its_own_and_what_names_the_pin_follows():
    doc = lead(style={"strip_mm": 4}, connector={"pos": [10, 20]}, kabelschau=4,
               cables=[{"id": "K1", "type": "shielded", "shield": True, "shield_ends": [{"to": "CELL.1"}]}],
               system_view={"connectors": {"CELL": [1, 2], "J": [3, 4]}})
    doc["wires"][0]["cable"] = "K1"
    got = convert(doc, ["CELL"], at={"CELL": [55, 32]})["document"]
    assert got["wires"][0]["to"] == "CELL-1" and got["cables"][0]["shield_ends"] == [{"to": "CELL-2"}]
    assert got["loose_ends"] == [{"id": "CELL-%d" % n, "at": "CELL", "finish": "soldered", "strip_mm": 4, "goes_to": "cell 1 +"} for n in (1, 2)]
    assert got["topology"]["nodes"] == [{"id": "CELL", "pos": [55, 32]}] and got["system_view"]["connectors"] == {"J": [3, 4]}
    assert not Design(got).errors
    # an id that is taken is not used again
    taken = lead(splices=[{"id": "CELL-1", "at": "J"}])
    assert convert(taken, ["CELL"])["converted"] == [{"connector": "CELL", "loose_ends": ["CELL-2"]}]
    # a load that ends there ends on the soldered end
    load_ = {"id": "LD1", "supply": ["J.1", "CELL.1"], "return": ["T.1", "J.2"], "amps": 1}
    doc = lead(loads=[load_])
    doc["connectors"].append({"id": "T", "pincount": 2})
    doc["topology"]["segments"].append({"id": "S2", "between": ["J", "T"], "length_mm": 50})
    doc["wires"].append({"id": "W2", "from": "J.2", "to": "T.1", "awg": 24, "color": "BK"})
    got = convert(doc, ["CELL"])["document"]
    assert got["loads"][0]["supply"] == ["J.1", "CELL-1"] and not Design(got).errors


def test_a_confirmation_about_the_pin_is_said_to_lapse():
    doc = lead()
    del doc["wires"][0]["color"]
    found = next(i.item for i in Design(doc).issues if i.code == "incomplete-wire")
    doc = confirm(doc, found["fingerprint"], "A. Tester", "any colour will do")["document"]
    asked = convert(doc, ["CELL"])
    assert asked["document"] is None and [(i["level"], i["code"], i["where"]) for i in asked["issues"]] == [("warning", "confirmation-void", "W1")]
    got = convert(doc, ["CELL"], accept_loss=True)
    assert got["issues"] == asked["issues"] and got["converted"]
    assert not Design(got["document"]).release()["formal"] and Design(doc).release()["formal"]


def test_a_design_with_loose_ends_goes_through_every_output():
    """The tables, the tests, the drawing and the networks of one design with soldered ends in it."""
    d = Design(convert(MOVE, PADS)["document"])
    report = d.report()
    json.dumps(report)
    ends = {e["at"]: e for e in report["ends"] if e["kind"] == "loose"}
    assert sorted(ends) == sorted(p + "-1" for p in PADS) and {e["finish"] for e in ends.values()} == {"soldered"}
    assert ends["CELL-1"]["goes_to"] == "Battery cells" and ends["CELL-1"]["terminal"] == ""
    tests = report["test_table"] + report["isolation"]
    assert any("CELL-1 by hand: soldered, goes to Battery cells" in t["probe"] for t in tests)
    assert not any(t["from"].startswith("CELL.") or t["to"].startswith("CELL.") for t in tests)
    assert not {r for b in report["bom"] for r in b["refs"]} & set(PADS)
    svg = draw(d)
    assert "ENDS IN NO CONNECTOR" in svg and svg.count('data-loose="') == 6
