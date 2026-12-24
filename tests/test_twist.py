"""Wires twisted together (twist.py)."""
import copy

import pytest

from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.formats import format_version

STYLE = {"id": "X4", "model": "X4", "pincount": 4}
DOC = {
    "kabelschau": 5, "name": "twist", "styles": [STYLE],
    "connectors": [{"id": "J1", "style": "X4"}, {"id": "J2", "style": "X4"}],
    "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 300}]},
    "splices": [],
    "wires": [{"id": "W%d" % n, "from": "J1.%d" % n, "to": "J2.%d" % n, "awg": 24, "color": c, "signal": s}
              for n, c, s in ((1, "YE", "CAN_H"), (2, "GN", "CAN_L"), (3, "BK", "GND"), (4, "RD", "+5V"))],
}


def twisted(*wires, **said) -> dict:
    """Four wires between two connectors, of which some are the group T1."""
    doc = copy.deepcopy(DOC)
    for w in doc["wires"]:
        if w["id"] in wires:
            w["twist"] = "T1"
    if said:
        doc["twists"] = [dict(said, id="T1")]
    return doc


def codes(doc) -> list:
    return [(i.level, i.code, i.where) for i in Design(doc).issues if "twist" in i.code]


def test_a_group_is_the_wires_that_name_it():
    d = Design(twisted("W1", "W2", pitch_mm=20, pair=True))
    assert d.report()["twists"] == [{"twist": "T1", "wires": ["W1", "W2"], "pair": True, "pitch_mm": 20, "cable": ""}]
    assert codes(twisted("W1", "W2", pitch_mm=20, pair=True)) == []
    assert Design(twisted("W1", "W2")).report()["twists"][0]["pitch_mm"] is None
    assert Design(DOC).report()["twists"] == []
    assert (format_version(twisted("W1", "W2")), format_version(DOC)) == (5, 2)


@pytest.mark.parametrize("doc,expected", [
    (twisted("W1"), ("warning", "idle-twist", "T1")),
    (twisted(pitch_mm=20), ("warning", "idle-twist", "T1")),
    (twisted("W1", "W2", pitch_mm=0), ("error", "bad-twist", "T1")),
    (twisted("W1", "W2", "W3", pair=True), ("error", "bad-twist", "T1")),
])
def test_what_cannot_be_twisted_is_said_once(doc, expected):
    assert [c for c in codes(doc) if c[1] in ("bad-twist", "idle-twist")] == [expected]


def test_cores_of_two_cables_cannot_be_twisted_together():
    doc = twisted("W1", "W2")
    doc["cables"] = [{"id": "C1", "type": "a"}, {"id": "C2", "type": "b"}]
    doc["wires"][0]["cable"] = "C1"
    assert ("error", "bad-twist", "T1") in codes(doc)
    doc["wires"][1]["cable"] = "C1"
    assert ("error", "bad-twist", "T1") not in codes(doc)


def test_a_twist_goes_with_its_wires_when_the_networks_are_split():
    doc = twisted("W1", "W2", pitch_mm=20)
    doc["topology"]["segments"][0]["network"] = "bus"
    doc["connectors"] += [{"id": "J3", "style": "X4"}, {"id": "J4", "style": "X4"}]
    doc["topology"]["segments"].append({"id": "S2", "between": ["J3", "J4"], "length_mm": 90, "network": "power"})
    doc["wires"].append({"id": "W5", "from": "J3.1", "to": "J4.1", "awg": 20, "color": "RD"})
    bus, power = split_networks(doc)
    assert bus["twists"] == [{"id": "T1", "pitch_mm": 20}] and "twists" not in power
