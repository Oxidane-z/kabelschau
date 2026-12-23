"""Wire, cable and covering are bought by a part number: ``maker`` and ``part`` on a wire and a cable,
``covering_maker`` and ``covering_part`` on a segment. The bill of materials adds up the length of each
number, and says of what has none that it is missing."""
from pathlib import Path

from kabelschau.design import Design, format_version
from kabelschau.drawing import draw
from kabelschau.reader import load
from kabelschau.writer import dump

MOVE = Path(__file__).resolve().parents[1] / "examples" / "move-iiia" / "harness.yaml"
WIRE = {"maker": "Acme", "part": "M22759/33-26"}


def lead(*wires, cables=(), **runs):
    """A and B with a run of 100 mm, and B and C with one of 50; ``runs`` adds fields to S1 and S2."""
    return {"kabelschau": 2, "name": "lead", "connectors": [{"id": c, "pincount": 9} for c in "ABC"],
            "topology": {"segments": [dict({"id": "S1", "between": ["A", "B"], "length_mm": 100}, **runs.get("S1", {})),
                                      dict({"id": "S2", "between": ["B", "C"], "length_mm": 50}, **runs.get("S2", {}))]},
            **({"cables": list(cables)} if cables else {}),
            "wires": [dict({"id": "W%d" % n, "from": "A.%d" % n, "to": "B.%d" % n, "awg": 26, "color": "RD"}, **w) for n, w in enumerate(wires, 1)]}


def bought(doc, kind):
    return [(r["item"], r["maker"], r["part"], r["qty"], r["missing"]) for r in Design(doc).bom() if r["kind"] == kind]


def codes(doc):
    """What is found, but for C where nothing is wired to it."""
    return [(i.level, i.code, i.where) for i in Design(doc).issues if i.code not in ("unwired-connector", "empty-segment")]


# ---- length by part number -------------------------------------------------------------------------

def test_wire_is_added_up_by_its_part_number_and_without_one_it_is_missing():
    doc = lead(WIRE, WIRE, {})
    assert bought(doc, "wire") == [("AWG 26 RD", "Acme", "M22759/33-26", 200, []), ("AWG 26 RD", "", "", 100, ["part"])]
    # the list of wire to cut has the same rows
    assert [(t["gauge"], t["color"], t["maker"], t["part"], t["wires"], t["total_mm"]) for t in Design(doc).cut_summary()] == [
        ("AWG 26", "RD", "", "", 1, 100), ("AWG 26", "RD", "Acme", "M22759/33-26", 2, 200)]
    # one number in two colours is two reels
    assert [r[:4] for r in bought(lead(WIRE, dict(WIRE, color="BK")), "wire")] == [
        ("AWG 26 RD", "Acme", "M22759/33-26", 100), ("AWG 26 BK", "Acme", "M22759/33-26", 100)]
    assert codes(doc) == [] and format_version(doc) == 2 and load(dump(doc)) == doc


def test_a_part_number_gives_the_gauge_of_its_wire_and_not_its_colour():
    doc = lead(WIRE, dict(WIRE, awg=None), dict(WIRE, awg=None, color=""))
    assert codes(doc) == [("warning", "incomplete-wire", "W3")]
    said = next(i.message for i in Design(doc).issues if i.code == "incomplete-wire")
    assert "no colour" in said and "no gauge" not in said
    assert [(r[0], r[3]) for r in bought(doc, "wire")] == [("AWG 26 RD", 200), ("AWG 26", 100)]
    assert codes(lead({"awg": None}))[0][1] == "incomplete-wire"                  # control: no number, no gauge
    # one number is one size
    assert ("error", "wire-spec-conflict", "W2") in codes(lead(WIRE, dict(WIRE, awg=24)))
    assert codes(lead(WIRE, dict(WIRE, awg=24, maker="Other"))) == []


def test_the_number_of_a_wire_that_is_not_bought_as_wire_is_reported():
    doc = lead(dict(WIRE, cable="K1"), WIRE, cables=[{"id": "K1", "type": "one core"}])
    assert codes(doc) == [("warning", "part-not-ordered", "W1")]
    assert [r[3] for r in bought(doc, "wire")] == [100]


def test_cable_and_covering_are_added_up_by_their_part_number():
    cables = [{"id": "K1", "type": "CAN", "maker": "Lapp", "part": "LC-2"}, {"id": "K2", "type": "CAN bus", "maker": "Lapp", "part": "LC-2"}, {"id": "K3", "type": "CAN"}]
    doc = lead({"cable": "K1"}, {"cable": "K2"}, {"cable": "K3"}, cables=cables)
    assert bought(doc, "cable") == [("CAN", "Lapp", "LC-2", 200, []), ("CAN", "", "", 100, ["part"])]
    assert "also called CAN bus" in next(r["note"] for r in Design(doc).bom() if r["part"] == "LC-2")
    sleeve = {"covering": "sleeve", "covering_maker": "Acme", "covering_part": "SL-6"}
    assert bought(lead({}, S1=sleeve, S2=sleeve), "covering") == [("sleeve", "Acme", "SL-6", 150, [])]
    assert bought(lead({}, S1=sleeve, S2={"covering": "sleeve"}), "covering") == [("sleeve", "", "", 50, ["part"]), ("sleeve", "Acme", "SL-6", 100, [])]
    assert [r[0] for r in bought(lead({}, S1={"covering_part": "SL-6"}), "covering")] == ["SL-6"]


def test_what_is_missing_is_listed_and_never_left_out():
    doc = lead(WIRE, {"to": "C.1"}, parts=())
    doc["topology"]["segments"][1].pop("length_mm")
    doc["parts"] = [{"item": "tie", "qty": 3}, {"part": "TB-1"}]
    doc["splices"] = [{"id": "X", "at": "B"}]
    rows = {(r["kind"], r["item"]): (r["missing"], r["unknown"], r["qty"]) for r in Design(doc).bom()}
    assert rows == {("connector", "9-pin connector"): (["part"], 0, 3), ("wire", "AWG 26 RD"): (["part", "length"], 1, 0),
                    ("splice", "splice"): ([], 0, 1), ("part", "tie"): (["part"], 0, 3), ("part", "TB-1"): ([], 0, 1)}
    wires = [(r["part"], r["qty"], r["missing"], r["unknown"]) for r in Design(doc).bom() if r["kind"] == "wire"]
    assert wires == [("M22759/33-26", 100, [], 0), ("", 0, ["part", "length"], 1)]
    # MOVE-IIIa: none of its wire has a number yet, and each row of it says so
    d = Design(load(MOVE.read_text(encoding="utf-8")))
    assert all("part" in r["missing"] for r in d.bom() if r["kind"] == "wire")
    assert sum(r["qty"] for r in d.bom() if r["kind"] == "wire") == 22494


def test_the_drawing_takes_wire_with_a_part_number():
    svg = draw(Design(lead(WIRE, WIRE, {})))
    assert ">M22759/33-26</text>" in svg.split(">BILL OF MATERIALS<")[1]
