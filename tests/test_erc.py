"""What a person declares about each pin for the electrical rules (src/kabelschau/erc.py): kept with the
pin, written and read back, kept through a board revision and a split, and said where it cannot be read.

The harness is the FC to sensor one of tests/test_kicad.py: an I2C bus and its supply. ``declared()``
declares every pin of both boards as their datasheets would.
"""
import copy

import pytest

from kabelschau import reader, writer
from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.kicad import apply_update
from test_kicad import board, harness

SAID = {("fc-J1", "1"): {"role": "supply-out", "volts": [3.2, 3.4], "domain": "3V3"},
        ("fc-J1", "2"): {"role": "bidirectional", "drive": "open-drain", "volts": [0, 3.6]},           # SDA
        ("fc-J1", "3"): {"role": "output", "drive": "open-drain", "volts": [0, 3.6]},                  # SCL
        ("fc-J1", "4"): {"role": "ground"},
        ("sensor-J1", "1"): {"role": "supply-in", "volts": [1.7, 3.6], "domain": "3V3"},
        ("sensor-J1", "2"): {"role": "input", "volts": [-0.3, 3.6]},                                  # SCL
        ("sensor-J1", "3"): {"role": "bidirectional", "drive": "open-drain", "volts": [-0.3, 3.6]},   # SDA
        ("sensor-J1", "4"): {"role": "ground"}}


def pin(doc, interface, number) -> dict:
    itf = next(i for d in doc["devices"] for i in d["interfaces"] if i["id"] == interface)
    return next(p for p in itf["pins"] if p["pin"] == number)


def declared(doc=None) -> dict:
    doc = copy.deepcopy(doc or harness()["document"])
    for (itf, number), attrs in SAID.items():
        pin(doc, itf, number).update(copy.deepcopy(attrs))
    return doc


# ---- where it is kept --------------------------------------------------------------------------------

def test_what_is_declared_is_written_and_read_back_as_it_was():
    doc = declared()
    doc["connectors"][0]["electrical"] = [{"pin": "1", "role": "ground"}]
    text = writer.dump(doc)
    assert "{pin: '1', net: +3V3, function: Pin_1, type: passive, role: supply-out, volts: [3.2, 3.4], domain: 3V3}" in text
    assert reader.load(text) == doc


def test_a_domain_or_a_pair_written_as_a_number_is_read_as_the_name_it_is():
    back = reader.load("kabelschau: 3\nname: t\nconnectors:\n"
                       "  - {id: X1, pincount: 2, electrical: [{pin: 1, role: bidirectional, domain: 5, pair: 1, polarity: P, volts: 5}]}\n"
                       "devices:\n  - id: fc\n    interfaces:\n      - id: fc-J1\n"
                       "        pins: [{pin: 1, net: +5V, domain: 5, volts: [4.5, 5.5]}]\n")
    assert back["connectors"][0]["electrical"] == [
        {"pin": "1", "role": "bidirectional", "domain": "5", "pair": "1", "polarity": "P", "volts": 5}]
    assert back["devices"][0]["interfaces"][0]["pins"] == [{"pin": "1", "net": "+5V", "domain": "5", "volts": [4.5, 5.5]}]


@pytest.mark.parametrize("attrs, words", [({"role": "power"}, "role 'power' is not one of"),
                                          ({"volts": [5, 3]}, "volts must be a number or [min, max]"),
                                          ({"drive": "strong"}, "drive 'strong' is not one of"),
                                          ({"pair": "CAN"}, "pair CAN needs its polarity"),
                                          ({"polarity": "P"}, "polarity P needs the pair")])
def test_a_value_the_rules_cannot_read_is_said_and_left_out(attrs, words):
    doc = harness()["document"]
    pin(doc, "fc-J1", "1").update(attrs)
    bad = [i for i in Design(doc).issues if i.code == "bad-pin-data"]
    assert len(bad) == 1 and words in bad[0].message and bad[0].level == "warning" and bad[0].where == "fc-J1"


def test_a_board_revision_takes_what_was_declared_about_a_net_to_the_pin_it_moved_to():
    doc = declared()
    r = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "accept"})
    taken = r["document"]
    assert (pin(taken, "fc-J1", "1")["net"], pin(taken, "fc-J1", "1")["role"]) == ("GND", "ground")
    assert (pin(taken, "fc-J1", "4")["net"], pin(taken, "fc-J1", "4")["role"]) == ("+3V3", "supply-out")
    assert pin(taken, "fc-J1", "2") == dict(pin(doc, "fc-J1", "2"))          # a pin whose net is the same keeps all


def test_a_split_keeps_what_is_declared_with_each_project():
    doc = declared()
    doc["topology"]["nodes"] = [{"id": "N"}, {"id": "M"}]
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100, "network": "A"},
                                   {"id": "S2", "between": ["sensor-J1", "M"], "length_mm": 100, "network": "B"}]
    doc["splices"] = [{"id": "SP1", "at": "N"}, {"id": "SP2", "at": "M"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.1", "to": "SP1"}, {"id": "W2", "from": "sensor-J1.4", "to": "SP2"}]
    a, b = split_networks(doc)
    assert pin(a, "fc-J1", "1")["role"] == "supply-out" and pin(b, "sensor-J1", "4")["role"] == "ground"


def test_a_new_pin_type_taken_from_a_revised_board_keeps_what_was_declared():
    from test_kicad_review import fc, made, take_all
    doc = declared(made(fc(types={"2": "input"})))
    taken = take_all(doc, fc(types={"2": "output"}))                 # a wired pin's new type, taken (PR 7D)
    assert pin(taken, "fc-J1", "2") == dict(pin(doc, "fc-J1", "2"), type="output", was={"type": "input"})
