"""Wires twisted together (twist.py)."""
import copy
import csv
import io
import json
from math import pi, sqrt

import pytest

from kabelschau.assembly import split_networks
from kabelschau.changes import difference
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.findings import TWISTED
from kabelschau.formats import format_version
from kabelschau.names import half
from kabelschau.rules import confirm
from kabelschau.writer import dump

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
    assert d.report()["twists"] == [{"twist": "T1", "wires": ["W1", "W2"], "pair": True, "pitch_mm": 20, "cable": "",
                                     "take_up_percent": None}]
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


# ---- what the rules find ---------------------------------------------------------------------------------------

def found(doc, *rules) -> list:
    """``[(rule, where, wires)]`` of what the rules of twist.py find."""
    return [(r["rule"], r["where"], r["wires"]) for r in Design(doc).risks if r["rule"] in (rules or TWISTED)]


def one(doc, rule) -> dict:
    mine = [r for r in Design(doc).risks if r["rule"] == rule]
    assert len(mine) == 1, mine
    return mine[0]


def fork(doc, *wires) -> dict:
    """The same with a second way from J1 to J2, 60 mm longer, that these wires take."""
    doc["topology"]["nodes"] = [{"id": "N1"}]
    doc["topology"]["segments"] += [{"id": "S2", "between": ["J1", "N1"], "length_mm": 200}, {"id": "S3", "between": ["N1", "J2"], "length_mm": 160}]
    for w in doc["wires"]:
        w["via"] = ["N1"] if w["id"] in wires else ["S1"]
    return doc


def test_twisted_wires_that_take_different_ways():
    assert found(twisted("W1", "W2")) == found(fork(twisted("W1", "W2"), "W1", "W2")) == []
    doc = fork(twisted("W1", "W2"), "W2")
    assert found(doc) == [("twist-apart", "W1", ["W1", "W2"])]           # and not that their lengths differ: this is why
    r = one(doc, "twist-apart")
    assert r["severity"] == "review" and "W1 takes S1" in r["message"] and "W2 takes S2 > S3" in r["message"]
    assert r["evidence"] == [{"basis": "twist", "id": "T1", "wire": "W1", "route": ["S1"]},
                             {"basis": "twist", "id": "T1", "wire": "W2", "route": ["S2", "S3"]}]


def test_a_wire_drawn_from_the_other_end_takes_the_same_way():
    doc = fork(twisted("W1", "W2"), "W1", "W2")
    doc["wires"][1].update({"from": "J2.2", "to": "J1.2"})
    assert found(doc) == []


def test_of_the_cores_of_one_cable_it_is_said_once():
    doc = fork(twisted("W1", "W2"), "W2")
    doc["cables"] = [{"id": "C1", "type": "a"}]
    for w in doc["wires"][:2]:
        w["cable"] = "C1"
    assert found(doc) == [] and "cable-split" in [i.code for i in Design(doc).issues]


def test_what_was_confirmed_of_a_twist_holds_until_a_wire_goes_another_way():
    doc = fork(twisted("W1", "W2"), "W2")
    doc = confirm(doc, one(doc, "twist-apart")["fingerprint"], "A. Tester", "they part at the plug")["document"]
    assert Design(doc).confirmations[0]["state"] == "confirmed"
    turned = copy.deepcopy(doc)
    turned["wires"][1].update({"from": "J2.2", "to": "J1.2"})            # the same way, from the other end
    assert Design(turned).confirmations[0]["state"] == "confirmed"
    doc["wires"][1]["via"], doc["wires"][0]["via"] = ["S1"], ["N1"]
    assert Design(doc).confirmations[0]["state"] == "void"


def test_the_wires_of_a_pair_are_cut_to_one_length():
    doc = twisted("W1", "W2", pair=True)
    assert found(doc) == []
    doc["wires"][1]["extra_mm"] = 5
    assert found(doc) == [("pair-length", "W1", ["W1", "W2"])]
    r = one(doc, "pair-length")
    assert "W1 is cut to 300 mm and W2 to 305 mm, 5 mm apart" in r["message"]
    assert r["evidence"][-2:] == [{"basis": "twist", "id": "T1", "wire": "W1", "cut_mm": 300}, {"basis": "twist", "id": "T1", "wire": "W2", "cut_mm": 305}]
    doc["wires"][1]["extra_mm"] = 0.0001                                   # nothing that the cut list shows
    assert found(doc) == []


def test_a_length_not_known_is_no_difference():
    doc = twisted("W1", "W2", pair=True)
    doc["wires"][1]["extra_mm"] = 5
    del doc["topology"]["segments"][0]["length_mm"]
    assert found(doc) == []


def test_two_wires_twisted_but_no_pair_may_differ_in_length():
    doc = twisted("W3", "W4")
    doc["wires"][3]["extra_mm"] = 5
    assert "pair-length" not in [f[0] for f in found(doc)]


def test_a_pair_known_by_its_signals_is_to_be_twisted():
    assert found(DOC) == [("pair-not-twisted", "W1", ["W1", "W2"])]
    r = one(DOC, "pair-not-twisted")
    assert r["severity"] == "review" and "CAN_H (W1) and CAN_L (W2)" in r["message"]
    assert [(e["basis"], e["wire"], e["name"]) for e in r["evidence"]] == [("signal", "W1", "CAN_H"), ("signal", "W2", "CAN_L")]
    assert found(twisted("W1", "W2")) == []
    assert found(twisted("W1", "W3")) == [("pair-not-twisted", "W1", ["W1", "W2"])]


def cabled(*wires, **spec) -> dict:
    """The design with these wires in cable C1."""
    doc = copy.deepcopy(DOC)
    doc["cables"] = [dict(spec, id="C1", type="a")]
    for w in doc["wires"]:
        if w["id"] in wires:
            w["cable"] = "C1"
    return doc


def test_a_cable_may_say_that_its_cores_are_twisted():
    assert found(cabled("W1", "W2")) == [("pair-not-twisted", "W1", ["W1", "W2"])]
    assert "nothing says that cable C1 has them twisted" in one(cabled("W1", "W2"), "pair-not-twisted")["message"]
    assert found(cabled("W1", "W2", twisted=True)) == found(cabled("W1", "W2", pair=True)) == []
    assert found(cabled("W1", "W2", "W3", "W4", twisted=True)) == []
    assert found(cabled("W1", twisted=True))[0][0] == "pair-not-twisted"      # the other one is not in it


def test_in_a_cable_of_several_pairs_its_groups_say_which_are():
    doc = cabled("W1", "W2", "W3", "W4", twisted=True)
    for w, t in zip(doc["wires"], ("T1", "T2", "T1", "T2")):               # each half with a wire of its own: a split pair
        w["twist"] = t
    assert found(doc) == [("pair-not-twisted", "W1", ["W1", "W2"])]
    assert "W1 is in T1 and W2 in T2" in one(doc, "pair-not-twisted")["message"]
    for w, t in zip(doc["wires"], ("T1", "T1", "T2", "T2")):
        w["twist"] = t
    assert found(doc) == []


def test_a_coax_is_twisted_with_nothing():
    doc = cabled("W1", kind="coax")
    doc["cables"].append({"id": "C2", "type": "a", "kind": "coax"})
    doc["wires"][1]["cable"] = "C2"
    assert "pair-not-twisted" not in [f[0] for f in found(doc)]


def test_a_pair_runs_between_the_same_two_places():
    doc = copy.deepcopy(DOC)
    doc["connectors"].append({"id": "J3", "style": "X4"})
    doc["topology"]["segments"].append({"id": "S2", "between": ["J1", "J3"], "length_mm": 300})
    doc["wires"][1]["to"] = "J3.2"
    assert found(doc) == []
    doc["wires"][0]["to"] = "J3.1"
    assert found(doc) == [("pair-not-twisted", "W1", ["W1", "W2"])]


def test_what_is_inside_a_finished_cable_is_as_it_is_bought():
    doc = copy.deepcopy(DOC)
    doc["finished_cables"] = [{"id": "F1", "ends": ["J1", "J2"], "maker": "M", "part": "P-1", "length_mm": 300}]
    doc["wires"][1]["extra_mm"] = 5
    assert found(doc) == []


def boards(first, second) -> dict:
    """Wires W1 and W2 without a signal between two boards, whose pins 1 and 2 are ``first`` and ``second``."""
    doc = copy.deepcopy(DOC)
    for w in doc["wires"][:2]:
        del w["signal"]
    doc["devices"] = [{"id": d, "interfaces": [{"id": d + "-J1", "ref": "J1", "pins": [dict(first, pin="1"), dict(second, pin="2")]}]} for d in ("a", "b")]
    doc["bindings"] = [{"connector": j, "interface": d + "-J1", "pins": {"1": 1, "2": 2}} for j, d in (("J1", "a"), ("J2", "b"))]
    return doc


def test_a_pair_is_known_by_the_nets_of_its_boards():
    doc = boards({"net": "/USB_D+"}, {"net": "/USB_D-"})
    r = one(doc, "pair-not-twisted")
    assert r["wires"] == ["W1", "W2"] and [(e["basis"], e["at"], e["name"]) for e in r["evidence"]] == [("board", "J1.1", "USB_D+"), ("board", "J1.2", "USB_D-")]
    assert found(boards({"net": "/USB_D+"}, {"net": "GND"})) == []


def test_what_is_declared_of_the_pins_comes_before_their_names():
    p, n = ({"net": net, "role": "bidirectional", "pair": "LINK", "polarity": half} for net, half in (("X1", "P"), ("X2", "N")))
    r = one(boards(p, n), "pair-not-twisted")
    assert [(e["basis"], e["at"], e["pair"], e["polarity"]) for e in r["evidence"]] == [("declared", "J1.1", "LINK", "P"), ("declared", "J1.2", "LINK", "N")]
    assert found(boards(p, dict(n, pair="OTHER"))) == []
    supply = [{"net": "SIG+", "role": "supply-out"}, {"net": "SIG-", "role": "ground"}]
    assert found(boards({"net": "SIG+"}, {"net": "SIG-"})) and found(boards(*supply)) == []


def test_a_pair_that_a_board_declares_needs_nothing_else_said_of_its_pins():
    """A pin with a pair and a polarity, and neither a role nor a type: a board of a harness of boards has them so."""
    pins = [{"pin": str(n), "net": net, **({"pair": "USB", "polarity": "PN"[n - 1]} if n < 3 else {})} for n, net in enumerate(("USB_P", "USB_N", "GND"), 1)]
    doc = {"kabelschau": 3, "styles": [{"id": "s", "model": "x", "pincount": 3}], "connectors": [{"id": "A", "style": "s"}, {"id": "B", "style": "s"}],
           "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
           "wires": [{"id": "W%d" % n, "from": "A.%d" % n, "to": "B.%d" % n} for n in (1, 2, 3)],
           "devices": [{"id": d, "name": d, "interfaces": [{"id": d + "-J1", "ref": "J1", "pins": [p if d == "hub" else {k: p[k] for k in ("pin", "net")} for p in pins]}]}
                       for d in ("hub", "port")],
           "bindings": [{"interface": d + "-J1", "connector": c, "pins": {"1": "1", "2": "2", "3": "3"}} for d, c in (("hub", "A"), ("port", "B"))]}
    [r] = [r for r in Design(doc).risks if r["rule"] == "pair-not-twisted"]
    assert r["wires"] == ["W1", "W2"] and "declared as a differential pair (USB)" in r["message"]
    assert [(e["basis"], e["pair"], e["polarity"]) for e in r["evidence"]] == [("declared", "USB", "P"), ("declared", "USB", "N")]


def test_a_pair_is_known_by_what_the_connector_model_calls_its_pins():
    doc = copy.deepcopy(DOC)
    for w in doc["wires"]:
        del w["signal"]
    assert found(doc) == []
    doc["styles"][0]["signals"] = ["CANH", "CANL", "GND", "VCC"]
    r = one(doc, "pair-not-twisted")
    assert r["wires"] == ["W1", "W2"] and [(e["basis"], e["at"], e["name"]) for e in r["evidence"]] == [("connector", "J1.1", "CANH"), ("connector", "J1.2", "CANL")]


def test_each_run_of_a_bus_through_splices_is_a_pair_of_its_own():
    """The wires on from the splice have no signal: their net has."""
    doc = copy.deepcopy(DOC)
    doc["topology"] = {"nodes": [{"id": "N1"}], "segments": [{"id": "S1", "between": ["J1", "N1"], "length_mm": 300}, {"id": "S2", "between": ["N1", "J2"], "length_mm": 90}]}
    doc["splices"] = [{"id": "H", "at": "N1"}, {"id": "L", "at": "N1"}]
    doc["wires"] = [dict(doc["wires"][0], to="H"), dict(doc["wires"][1], to="L"),
                    {"id": "W5", "from": "L", "to": "J2.2", "awg": 24, "color": "GN"}, {"id": "W6", "from": "H", "to": "J2.1", "awg": 24, "color": "YE"}]
    assert [f[1:] for f in found(doc)] == [("W1", ["W1", "W2"]), ("W5", ["W5", "W6"])]


def test_two_links_at_one_connector_have_no_run_to_be_twisted_along():
    doc = copy.deepcopy(DOC)
    doc["wires"] = [dict(doc["wires"][0], to="J1.3", extra_mm=30), dict(doc["wires"][1], to="J1.4", extra_mm=30)]
    assert found(doc) == []


def test_two_pairs_of_one_name_are_told_apart_by_their_twists():
    doc = twisted("W1", "W4")
    doc["wires"][2]["signal"], doc["wires"][3]["signal"] = "CAN_H", "CAN_L"
    doc["wires"][1]["twist"] = doc["wires"][2]["twist"] = "T2"
    assert found(doc) == []
    for w in doc["wires"]:
        del w["twist"]
    assert [f[2] for f in found(doc)] == [["W1", "W2"], ["W3", "W4"]]


def test_a_confirmation_of_a_pair_not_twisted_holds_until_its_wiring_changes():
    doc = confirm(DOC, one(DOC, "pair-not-twisted")["fingerprint"], "A. Tester", "it is 300 mm long")["document"]
    assert Design(doc).confirmations[0]["state"] == "confirmed"
    doc["wires"][0]["awg"] = 26
    assert Design(doc).confirmations[0]["state"] == "confirmed"
    doc["wires"][0]["signal"], doc["wires"][1]["signal"] = "CAN2_H", "CAN2_L"
    assert Design(doc).confirmations[0]["state"] == "void"


@pytest.mark.parametrize("a,b", [
    ("CAN_H", "CAN_L"), ("CANH", "CANL"), ("CAN1_H", "CAN1L"), ("/bus/FDCAN2_H", "/bus/FDCAN2_L"), ("CAN_HIGH", "CAN_LOW"), ("CAN_P", "CAN_N"),
    ("CAN_H_EXT", "CAN_L_EXT"), ("USB_DP", "USB_DM"), ("USB_DP", "USB_DN"), ("D+", "D-"), ("USB D+", "USB D-"), ("DP1", "DM1"), ("TX+", "TX-"), ("TXP", "TXN"),
    ("UART1_RX_P", "UART1_RX_N"), ("RS485_A", "RS485_B"), ("RS-485 A", "RS-485 B"), ("RS422_TX_A", "RS422_TX_B"), ("RS485_Y", "RS485_Z"), ("RS485+", "RS485-"),
    ("LVDS0_P", "LVDS0_N"), ("MDI_P0", "MDI_N0"), ("AUDIO_OUT+", "AUDIO_OUT-"), ("ETH_TD+", "ETH_TD-"),
])
def test_names_of_the_two_halves_of_a_pair(a, b):
    x, y = half(a), half(b)
    assert x and y and x[0] == y[0] and {x[1], y[1]} == {0, 1}


@pytest.mark.parametrize("a,b", [
    ("+5V", "-5V"), ("+12V", "-12V"), ("VIN+", "VIN-"), ("BAT+", "BAT-"), ("BAT_P", "BAT_N"), ("5V_P", "5V_N"), ("V+", "V-"), ("PWR+", "PWR-"), ("GND_P", "GND_N"),
    ("HV+", "HV-"), ("LED+", "LED-"), ("MOTOR1+", "MOTOR1-"), ("B+", "B-"), ("A+", "A-"), ("OUT+", "OUT-"), ("A", "B"), ("H", "L"), ("P", "N"), ("Y", "Z"),
    ("LEVEL_H", "LEVEL_L"), ("PORT_A", "PORT_B"), ("RS485_A_TX", "RS485_B_TX"), ("CAN1_H", "CAN2_L"), ("/a/CAN_H", "/b/CAN_L"), ("TX", "RX"), ("RS232_TX", "RS232_RX"),
    ("SDA", "SCL"), ("SWCLK", "SWDIO"), ("RESET_N", "RESET"), ("Net-(J1-P)", "Net-(J1-N)"), ("", ""),
])
def test_names_that_are_no_pair(a, b):
    x, y = half(a), half(b)
    assert not (x and y and x[0] == y[0] and x[1] != y[1])


# ---- what the turns take up --------------------------------------------------------------------------------------

def cuts(doc) -> list:
    return [r["cut_mm"] for r in Design(doc).cut_list()]


def with_od(doc, **ods) -> dict:
    for w in doc["wires"]:
        if w["id"] in ods:
            w["od_mm"] = ods[w["id"]]
    return doc


def test_twisted_wires_are_cut_longer_than_their_run():
    doc = with_od(twisted("W1", "W2", pitch_mm=20), W1=1.2, W2=1.4)
    more = sqrt(1 + (pi * 1.3 / 20) ** 2)                                   # both by the mean of their diameters
    assert cuts(doc) == [round(300 * more, 3)] * 2 + [300, 300]
    assert Design(doc).report()["twists"][0]["take_up_percent"] == round((more - 1) * 100, 3) == 2.064
    doc["allowance"] = {"percent": 10, "per_end_mm": 5}
    doc["wires"][1]["extra_mm"] = 7
    assert cuts(doc)[:2] == [round(300 * more * 1.1 + 10, 3), round(300 * more * 1.1 + 17, 3)]
    assert Design(doc).cut_list()[0]["length_mm"] == 300                    # the run itself is as long as before


def test_three_wires_lie_on_a_wider_circle():
    doc = with_od(twisted("W1", "W2", "W3", pitch_mm=20), W1=1.2, W2=1.2, W3=1.2)
    more = sqrt(1 + (pi * 1.2 * 2 / sqrt(3) / 20) ** 2)                     # three touching circles: their centres are 2/sqrt(3) apart
    assert cuts(doc) == [round(300 * more, 3)] * 3 + [300]


@pytest.mark.parametrize("doc", [
    with_od(twisted("W1", "W2"), W1=1.2, W2=1.2), twisted("W1", "W2", pitch_mm=20), with_od(twisted("W1", "W2", pitch_mm=20), W1=1.2),
], ids=["no pitch", "no diameter", "one diameter"])
def test_what_is_not_known_is_not_worked_in_and_said_so(doc):
    assert cuts(doc) == [300] * 4
    assert Design(doc).report()["twists"][0]["take_up_percent"] is None


def test_a_cable_is_cut_whole_and_its_cores_take_up_nothing():
    doc = with_od(twisted("W1", "W2", pitch_mm=20), W1=1.2, W2=1.2)
    doc["cables"] = [{"id": "C1", "type": "a"}]
    for w in doc["wires"][:2]:
        w["cable"] = "C1"
    assert cuts(doc) == [300] * 4 and Design(doc).report()["twists"][0]["take_up_percent"] == 0


def test_the_wire_to_buy_has_what_the_turns_take_up():
    doc = with_od(twisted("W1", "W2", pitch_mm=10), W1=1.5, W2=1.5)
    long = round(300 * sqrt(1 + (pi * 0.15) ** 2), 3)
    assert {r["color"]: r["total_mm"] for r in Design(doc).cut_summary()} == {"YE": long, "GN": long, "BK": 300, "RD": 300}


# ---- the cut list and the comparison of two releases ---------------------------------------------------------------

def test_the_cut_list_names_the_twist_of_each_wire(tmp_path, capsys):
    doc = twisted("W1", "W2")
    doc["wires"][0]["twist"] = " T1 "                                       # as it is read elsewhere
    assert [r["twist"] for r in Design(doc).cut_list()] == ["T1", "T1", "", ""]
    (tmp_path / "h.yaml").write_text(dump(doc), encoding="utf-8")
    assert main(["cutlist", str(tmp_path / "h.yaml")]) == 0
    rows = list(csv.reader(io.StringIO(capsys.readouterr().out)))
    assert rows[0][-1] == "twist" and [r[-1] for r in rows[1:5]] == ["T1", "T1", "", ""]


def test_a_comparison_says_that_wires_were_twisted_or_their_pitch_changed():
    was, now = with_od(copy.deepcopy(DOC), W1=1.2, W2=1.2), with_od(twisted("W1", "W2"), W1=1.2, W2=1.2)
    d = difference(was, now)
    assert [(w["wire"], w["values"]) for w in d["wires"]] == [(w, [{"field": "twist", "before": "", "after": "T1"}]) for w in ("W1", "W2")]
    pitched = with_od(twisted("W1", "W2", pitch_mm=20), W1=1.2, W2=1.2)
    d = difference(now, pitched)
    assert [(i["section"], i["id"], i["change"], i["wires"]) for i in d["items"]] == [("twists", "T1", "added", ["W1", "W2"])]
    assert [(w["wire"], w["fields"]) for w in d["wires"]] == [("W1", ["cut_mm"]), ("W2", ["cut_mm"])]
    closer = copy.deepcopy(pitched)
    closer["twists"][0]["pitch_mm"] = 15
    assert [(i["id"], i["values"], i["wires"]) for i in difference(pitched, closer)["items"]] == [
        ("T1", [{"field": "pitch_mm", "before": 20, "after": 15}], ["W1", "W2"])]


def test_a_report_with_all_of_it_is_plain_data():
    doc = fork(with_od(twisted("W1", "W2", pitch_mm=20, pair=True), W1=1.2, W2=1.2), "W2")
    assert json.loads(json.dumps(Design(doc).report()))["twists"][0]["take_up_percent"] == 1.761
