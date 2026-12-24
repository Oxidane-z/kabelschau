"""Coaxial cables and wires twisted together on the manufacturing drawing: whoever builds from it sees which they are."""
import copy

import pytest
from test_coax import coax
from test_drawing_sheets import SVG, Sheet, cells, lines, many, printed
from test_twist import twisted

from kabelschau.design import Design
from kabelschau.drawing import sheets


def said(got, title) -> list:
    """The rows of a table, each as its texts."""
    out = []
    for s in printed(got):
        for g in s.root.iter(SVG + "g"):
            if g.get("data-table") == title:
                out += [[t.text for t in r.findall(SVG + "text")] for r in g if r.get("data-row") is not None]
    return out


def notes(got) -> str:
    return " ".join(x for s in printed(got) for x in lines(s, "NOTES"))


def text(got) -> str:
    return " ".join(t["s"] for s in printed(got) for t in s.texts)


# ---- coax --------------------------------------------------------------------------------------------
def test_a_coax_is_listed_as_one_with_its_impedance():
    got = sheets(Design(coax()))
    row, = said(got, "CABLES")
    assert row[0] == "K1" and "RG316 coax, 50 Ω" in row
    assert "RG316 coax, impedance not given" in said(sheets(Design(coax(impedance_ohm=None))), "CABLES")[0]
    assert "coax, 50 Ω" in said(sheets(Design(coax(type=""))), "CABLES")[0]                       # what is not said is not made up
    assert "Coaxial 1.13, 50 Ω" in said(sheets(Design(coax(type="Coaxial 1.13"))), "CABLES")[0]   # nor said twice
    plain = said(sheets(Design(coax(kind=None))), "CABLES")[0]                                     # control: any other cable as before
    assert "RG316" in plain and "coax" not in " ".join(plain) and "Ω" not in " ".join(plain)


def test_the_centre_conductor_of_a_coax_shows_its_cable_where_a_wire_has_its_size():
    doc = coax()
    doc["loose_ends"] = [{"id": "LE1", "at": "N1", "finish": "cut", "strip_mm": 4}]
    doc["topology"] = {"nodes": [{"id": "N1"}], "segments": [{"id": "S1", "between": ["J1", "N1"], "length_mm": 300}]}
    doc["connectors"] = doc["connectors"][:1]
    doc["wires"][0]["to"] = "LE1"
    doc["styles"][0]["terminals"] = [{"part": "T-1", "strip_mm": 3}]
    d = Design(doc)
    got = sheets(d)
    assert any("K1: RG316 coax" in " ".join(r) for r in said(got, "J1"))
    assert "K1: RG316 coax" in said(got, "ENDS IN NO CONNECTOR")[0]
    assert any("K1: RG316 coax" in r for r in said(got, "WIRE ENDS"))
    assert said(got, "CUT LIST")[0].count("RG316 coax") == 1 and "K1" in said(got, "CUT LIST")[0]    # the cable has a column of its own there
    assert "its shield goes on the shell" in notes(got)
    assert "RG316 coax" not in text(sheets(Design(dict(doc, name="T", cables=[{"id": "K1", "type": "RG316"}]))))     # control


def test_a_run_says_how_many_of_its_wires_are_coax_and_how_many_are_twisted():
    assert "S1 · 1 coax" in text(sheets(Design(coax()))) and "S1 · 1 wire · " in text(sheets(Design(coax(kind=None))))
    assert "34 wires (18 coax, 16 twisted)" in text(sheets(many()))
    assert "4 wires (2 twisted)" in text(sheets(Design(twisted("W1", "W2"))))


def test_a_wire_that_is_the_shield_of_a_coax_is_not_taken_for_its_centre_conductor():
    doc = coax()
    doc["connectors"] = [{"id": "J1", "pincount": 2}, {"id": "J2", "pincount": 2}]
    doc["wires"].append({"id": "W2", "from": "J1.2", "to": "J2.2", "signal": "GND", "cable": "K1", "core": "s"})
    got = sheets(Design(doc))
    pins = [" ".join(r) for r in said(got, "J1")]
    assert "K1: RG316 coax" in pins[0] and "K1: shield" in pins[1] and "coax" not in pins[1]
    assert "2 wires (1 coax)" in text(got)


# ---- twists ------------------------------------------------------------------------------------------
def test_wires_twisted_together_are_marked_listed_and_a_thing_to_do():
    got = sheets(Design(twisted("W1", "W2", pitch_mm=20, pair=True)))
    cut, = cells(got, "CUT LIST")
    assert "TWIST" in cut and [r.count("T1") for r in said(got, "CUT LIST")] == [1, 1, 0, 0]
    assert said(got, "TWISTED WIRES") == [["T1", "W1, W2", "yes", "20"]]
    assert "Twist W1 and W2 together, 20 mm per turn." in notes(got)
    plain = sheets(Design(dict(twisted(), name="T")))                                                 # control
    assert said(plain, "TWISTED WIRES") == [] and "TWIST" not in cells(plain, "CUT LIST")[0] and "Twist " not in notes(plain)


def test_a_pitch_that_is_not_given_is_said_not_to_be():
    got = sheets(Design(twisted("W1", "W2", "W3")))
    assert said(got, "TWISTED WIRES") == [["T1", "W1, W2, W3", "not given"]]
    assert "Twist W1, W2 and W3 together; the pitch is not given." in notes(got)
    assert "The cut lengths of W1, W2 and W3 leave out what their turns take up: allow for it." in notes(got)
    known = twisted("W1", "W2", pitch_mm=20)
    for w in known["wires"][:2]:
        w["od_mm"] = 1.2
    assert "turns take up" not in notes(sheets(Design(known)))
    assert "12.75" in said(sheets(Design(twisted("W1", "W2", pitch_mm=12.75))), "TWISTED WIRES")[0]    # and one that is, not rounded


def test_the_cores_of_a_cable_are_bought_twisted_and_nobody_is_told_to_twist_them():
    doc = twisted("W1", "W2", pitch_mm=20)
    doc["cables"] = [{"id": "C1", "type": "2 pairs", "cores": 4}]
    for w in doc["wires"]:
        w["cable"] = "C1"
    got = sheets(Design(doc))
    assert said(got, "TWISTED WIRES") == [["T1", "W1, W2", "20", "C1"]] and "Twist W1" not in notes(got)
    # loose wires listed with a run they are in are loose all the same
    doc = twisted("W1", "W2", pitch_mm=20)
    for w in doc["wires"]:
        w["cable"] = "S1"
    got = sheets(Design(doc))
    assert said(got, "TWISTED WIRES") == [["T1", "W1, W2", "20"]] and "Twist W1 and W2 together" in notes(got)


def test_nothing_is_to_be_done_for_a_twist_in_a_finished_cable_or_of_one_wire():
    doc = twisted("W1", "W2", pitch_mm=20)
    doc["finished_cables"] = [{"id": "F1", "ends": ["J1", "J2"], "maker": "M", "part": "P", "length_mm": 300}]
    got = sheets(Design(doc))
    assert said(got, "TWISTED WIRES") == [] and "Twist W1" not in notes(got)
    assert "Twist" not in notes(sheets(Design(twisted("W1", pitch_mm=20))))                           # one is a problem, which the drawing counts


# ---- many --------------------------------------------------------------------------------------------
@pytest.mark.parametrize("paper", ["A3", "A4"])
def test_many_of_them_are_all_listed_and_the_notes_stay_short(paper):
    d = many()
    got = sheets(d, "2026-12-24", paper)
    assert len(said(got, "CABLES")) == 18 and all("RG316 coax, 50 Ω" in r for r in said(got, "CABLES"))
    assert [r[0] for r in said(got, "TWISTED WIRES")] == ["T%d" % i for i in range(1, 9)]
    told = [r for r in said(got, "NOTES") if "Twist " in " ".join(r)]
    assert len(told) == 2                                                                             # one for each pitch, not one for each pair
    whole = notes(got)
    for i in range(1, 9):
        assert "P%d+ and P%d-" % (i, i) in whole


def test_a_twist_is_on_the_sheets_of_each_network_its_wires_are_in():
    doc = copy.deepcopy(twisted("W1", "W2", pitch_mm=20))
    doc["topology"]["segments"][0]["network"] = "bus"
    doc["connectors"] += [{"id": "J3", "pincount": 1}, {"id": "J4", "pincount": 1}]
    doc["topology"]["segments"].append({"id": "S2", "between": ["J3", "J4"], "length_mm": 90, "network": "power"})
    doc["wires"].append({"id": "W5", "from": "J3.1", "to": "J4.1", "awg": 20, "color": "RD"})
    got = sheets(Design(doc))
    where = {g["network"] for g in got for t in Sheet(g["svg"]).tables if t["title"] == "TWISTED WIRES"}
    assert where == {"bus"}
