"""Electrical rules on a design that records its boards: what each net of the harness is given as, by
the board pins it meets and by its wires' signals, and whether those agree (src/kabelschau/rules.py).

The harness is the FC to sensor one of tests/test_kicad.py; fc-rev-c.kicad_pcb is fc with J1 renamed J7
and its +3V3 and GND pins swapped.
"""
import copy
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.kicad import apply_update, board_harness
from test_kicad import LIBRARY, board, complete, harness

ROOT = Path(__file__).resolve().parents[1]
RULES = ("power-conflict", "net-mismatch")


def accepted() -> dict:
    """The harness once rev C's swap is taken into the record, and no wire moved."""
    r = apply_update(harness()["document"], [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "accept"})
    assert r["document"] is not None, r["issues"]
    return r["document"]


def risks(doc) -> list:
    return [(i.code, i.level, i.where) for i in Design(doc).issues if i.code in RULES]


def pin(doc, interface, number) -> dict:
    itf = next(i for d in doc["devices"] for i in d["interfaces"] if i["id"] == interface)
    return next(p for p in itf["pins"] if p["pin"] == number)


def test_the_harness_as_made_meets_what_both_boards_say():
    assert risks(harness()["document"]) == []


def test_taking_the_swap_without_moving_a_wire_is_two_power_conflicts():
    d = Design(accepted())
    assert risks(accepted()) == [("power-conflict", "error", "W1"), ("power-conflict", "error", "W4")]
    w1 = next(i for i in d.issues if i.code == "power-conflict" and i.where == "W1")
    assert w1.message == ("W1 joins a ground and a supply: GND (fc J7 pin 1) and +3V3 (sensor J1 pin 1; signal of W1). "
                          "Fix the wiring: this cannot be confirmed.")
    assert [i.where for i in d.issues if i.code in RULES] == ["W1", "W4"]          # W2 and W3 are as they were


def test_a_risk_says_where_each_name_came_from():
    it = next(r for r in Design(accepted()).risks if r["where"] == "W1")
    assert (it["rule"], it["severity"], it["level"], it["wires"]) == ("power-conflict", "block", "error", ["W1"])
    assert it["endpoints"] == [
        {"at": "fc-J1.1", "device": "fc", "interface": "fc-J1", "ref": "J7", "pin": "1", "wires": ["W1"]},
        {"at": "sensor-J1.1", "device": "sensor", "interface": "sensor-J1", "ref": "J1", "pin": "1", "wires": ["W1"]}]
    assert [(e["name"], e["role"], e["basis"]) for e in it["evidence"]] == [
        ("GND", "ground", "board"), ("+3V3", "supply", "board"), ("+3V3", "supply", "signal")]
    fc = it["evidence"][0]
    assert (fc["at"], fc["file"], fc["version"], fc["type"]) == ("fc-J1.1", "fc-rev-c", "20241229", "passive")
    assert it["evidence"][2]["wire"] == "W1" and len(it["fingerprint"]) == 16


def test_the_report_carries_the_rule_with_each_issue():
    issue = next(i for i in Design(accepted()).report()["issues"] if i["code"] == "power-conflict")
    assert (issue["rule"], issue["severity"], issue["wires"], issue["refs"]) == (
        "power-conflict", "block", ["W1"], ["W1", "fc-J1.1", "sensor-J1.1"])
    assert issue["endpoints"][0]["at"] == "fc-J1.1" and issue["fingerprint"]
    json.dumps(Design(accepted()).report())                                       # still plain JSON


def test_names_that_differ_are_for_a_person_to_review():
    doc = harness()["document"]
    doc["wires"][1]["to"], doc["wires"][2]["to"] = "sensor-J1.2", "sensor-J1.3"     # SDA onto SCL, and back
    assert risks(doc) == [("net-mismatch", "warning", "W2"), ("net-mismatch", "warning", "W3")]
    msg = next(i.message for i in Design(doc).issues if i.where == "W2" and i.code == "net-mismatch")
    assert msg == ("W2 joins nets with different names: I2C_SDA (fc J1 pin 2; signal of W2) and I2C_SCL (sensor J1 pin 2). "
                   "Confirm it if it is right, or fix the wiring.")


def test_a_pin_on_no_net_is_for_a_person_to_review():
    r = board_harness({"ends": [{"board": board("fc.kicad_pcb"), "ref": "J2"}, {"board": board("sensor.kicad_pcb"), "ref": "J2"}],
                       "pairs": [["3", "2"], ["1", "1"]], "length_mm": 100}, LIBRARY)
    assert risks(r["document"]) == [("net-mismatch", "warning", "W2")]            # GND to GND (W1) is fine
    msg = next(i.message for i in Design(r["document"]).issues if i.code == "net-mismatch")
    assert "a pin on no net (sensor J2 pin 1)" in msg and "UART_TX (fc J2 pin 1)" in msg


@pytest.mark.parametrize("net, code", [("+5V", "power-conflict"), ("3.3V", None), ("VCC", "net-mismatch"),
                                       ("+3V3", None)])
def test_two_supplies(net, code):
    doc = harness()["document"]
    pin(doc, "sensor-J1", "1")["net"] = net
    assert [c for c, _, w in risks(doc) if w == "W1"] == ([code] if code else [])
    if code == "power-conflict":
        assert "W1 joins two different supplies" in next(i.message for i in Design(doc).issues if i.code == code)


def test_a_pin_whose_type_is_a_signal_is_not_taken_for_power():
    doc = harness()["document"]
    pin(doc, "sensor-J1", "4")["net"] = "+3V3"                      # W4: GND on fc, +3V3 on the sensor
    assert risks(doc) == [("power-conflict", "error", "W4")]
    pin(doc, "sensor-J1", "4")["type"] = "output"                   # but the board says the pin drives a signal
    assert risks(doc) == [("net-mismatch", "warning", "W4")]


def test_a_net_through_a_splice_is_one_net():
    doc = harness()["document"]
    doc["topology"]["nodes"] = [{"id": "N"}]
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100},
                                   {"id": "S2", "between": ["N", "sensor-J1"], "length_mm": 150}]
    doc["splices"] = [{"id": "SP1", "at": "N"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.4", "to": "SP1"}, {"id": "W2", "from": "sensor-J1.1", "to": "SP1"},
                    {"id": "W3", "from": "fc-J1.1", "to": "sensor-J1.1"}]
    found = Design(complete(doc)).risks
    assert [(r["rule"], r["where"], r["wires"]) for r in found] == [("power-conflict", "W1", ["W1", "W2", "W3"])]
    assert [e["at"] for e in found[0]["endpoints"]] == ["fc-J1.4", "sensor-J1.1", "fc-J1.1"]


def test_a_wire_with_one_end_on_a_board_is_checked_against_its_signal():
    doc = harness()["document"]
    doc["bindings"] = doc["bindings"][:1]                           # the sensor end is a plain connector now
    doc["devices"] = doc["devices"][:1]
    assert risks(doc) == []
    doc["wires"][0]["signal"] = "GND"                               # a wire marked GND on the board's +3V3 pin
    assert risks(doc) == [("power-conflict", "error", "W1")]
    del doc["wires"][0]["signal"]                                   # nothing else says what it carries
    assert risks(doc) == []


def test_a_wire_on_a_pin_the_board_leaves_unconnected_or_disagrees_about():
    doc = harness()["document"]
    sda, scl = pin(doc, "fc-J1", "2"), pin(doc, "fc-J1", "3")
    sda.pop("net")
    sda["nc"] = True
    scl.pop("net")
    scl["nets"] = ["/I2C_SCL (fc)", "/SCL (fc.net)"]
    assert risks(doc) == [("net-mismatch", "warning", "W2"), ("net-mismatch", "warning", "W3")]
    codes = {i.code for i in Design(doc).issues if i.where in ("W2", "W3")}
    assert {"nc-pin", "board-conflict"} <= codes                    # as before, and now held for review too


def test_board_pin_follows_the_binding():
    from kabelschau.rules import board_pin
    d = Design(accepted())
    got = board_pin(d, "fc-J1.4")
    assert {k: got[k] for k in ("at", "device", "interface", "ref", "pin")} == {
        "at": "fc-J1.4", "device": "fc", "interface": "fc-J1", "ref": "J7", "pin": "4"}
    assert got["record"]["net"] == "+3V3" and got["source"] == d.devices["fc"]["source"] and got["sources"] == []
    doc = accepted()
    doc["bindings"][0]["pins"] = {"1": 4, "4": 1}                    # the binding says which board pin a harness pin meets
    assert board_pin(Design(doc), "fc-J1.4")["pin"] == "1"
    assert board_pin(Design(doc), "fc-J1.2") is None                # a harness pin that meets no board pin
    assert board_pin(d, "nope.1") is None and board_pin(d, "SP1") is None


def test_the_rules_read_the_graph_the_system_view_draws():
    from kabelschau import system
    from kabelschau.rules import board_pin
    d = Design(accepted())
    g = system.graph(d)
    assert system.core(d) is d._graph                               # worked out once for each check
    nodes = {n["id"]: n for n in g["nodes"]}
    for at in ("fc-J1.1", "fc-J1.4", "sensor-J1.1"):
        assert board_pin(d, at)["record"] == nodes[at]["board_pin"]
    assert [(r["rule"], r["net"]) for r in d.risks] == [("power-conflict", nodes["fc-J1.1"]["net"]),
                                                       ("power-conflict", nodes["fc-J1.4"]["net"])]
    assert g["issues"] == []            # what the rules found is about what is joined: the graph is whole


@pytest.mark.parametrize("name, ptype, role, volts", [
    ("GND", "", "ground", None), ("/power/GND", "passive", "ground", None), ("AGND", "", "ground", None),
    ("GNDA", "power_in", "ground", None), ("VSS", "", "ground", None), ("0V", "", "ground", None),
    ("+3V3", "", "supply", 3.3), ("3.3V", "", "supply", 3.3), ("+5V", "power_out", "supply", 5.0),
    ("-12V", "", "supply", -12.0), ("+1V8", "", "supply", 1.8), ("+5VA", "", "supply", 5.0),
    ("+3V3_SENSOR", "", "supply", 3.3), ("VCC", "", "supply", None), ("VDD_1V8", "", "supply", 1.8),
    ("VBUS", "", "supply", None), ("+BATT", "", "supply", None),
    ("I2C_SDA", "", "other", None), ("+3V3_EN", "", "other", None), ("GND_SENSE", "", "other", None),
    ("VREF", "", "other", None), ("5VREF", "", "other", None),
    ("+3V3", "output", "unknown", None), ("GND", "input", "unknown", None),
    ("Net-(U1-RST)", "", "unknown", None), ("", "", "unknown", None)])
def test_roles_are_read_from_usual_names_only(name, ptype, role, volts):
    from kabelschau.rules import net_role
    got = net_role(name, ptype)
    assert (got["role"], got["volts"]) == (role, volts) and got["why"]


def test_the_fingerprint_names_exactly_what_was_found():
    def fp(doc):
        return [r["fingerprint"] for r in Design(doc).risks]
    first = fp(accepted())
    assert first == fp(copy.deepcopy(accepted())) and len(set(first)) == 2
    renamed = accepted()
    pin_ref = next(i for d in renamed["devices"] for i in d["interfaces"] if i["id"] == "fc-J1")
    pin_ref["ref"] = "J9"                                           # a reference is not what was found
    assert fp(renamed) == first
    other_file = accepted()
    other_file["devices"][0]["source"]["file"] = "fc-rev-d"         # another revision of the board
    assert fp(other_file)[0] != first[0] and fp(other_file)[1] != first[1]
    retyped = accepted()
    pin(retyped, "sensor-J1", "1")["type"] = "power_in"
    assert fp(retyped)[0] != first[0] and fp(retyped)[1] == first[1]
    code = ("from test_rules import accepted; from kabelschau.design import Design; "
            "print(' '.join(r['fingerprint'] for r in Design(accepted()).risks))")
    env = dict(os.environ, PYTHONPATH=os.pathsep.join([str(ROOT / "src"), str(ROOT / "tests")]))
    out = {subprocess.run([sys.executable, "-c", code], env=dict(env, PYTHONHASHSEED=seed), cwd=ROOT,
                          capture_output=True, text=True, check=True).stdout.strip() for seed in ("1", "2")}
    assert out == {" ".join(first)}


def test_a_harness_made_with_a_supply_on_ground_is_made_and_reported():
    r = board_harness({"ends": [{"board": board("fc.kicad_pcb"), "ref": "J1"}, {"board": board("sensor.kicad_pcb"), "ref": "J1"}],
                       "pairs": [["1", "4"]], "length_mm": 100}, LIBRARY)
    assert r["document"] is not None, r["issues"]                    # the person chose it; the checks say what it is
    assert risks(r["document"]) == [("power-conflict", "error", "W1")]


def test_a_design_with_a_power_conflict_still_splits_and_each_part_keeps_its_risks():
    doc = harness()["document"]
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100, "network": "A"},
                                   {"id": "S2", "between": ["sensor-J1", "M"], "length_mm": 100, "network": "B"}]
    doc["topology"]["nodes"] = [{"id": "N"}, {"id": "M"}]
    doc["splices"] = [{"id": "SP1", "at": "N"}, {"id": "SP2", "at": "M"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.1", "to": "SP1"}, {"id": "W2", "from": "fc-J1.4", "to": "SP1"},
                    {"id": "W3", "from": "sensor-J1.4", "to": "SP2"}, {"id": "W4", "from": "sensor-J1.3", "to": "SP2"}]
    assert risks(doc) == [("power-conflict", "error", "W1"), ("net-mismatch", "warning", "W3")]
    a, b = split_networks(doc)
    assert risks(a) == [("power-conflict", "error", "W1")] and risks(b) == [("net-mismatch", "warning", "W3")]


def zero_padded(doc) -> dict:
    """The same harness with its harness pins written 01..04, at the wire ends and in the bindings: the
    same cavities (Design.cavity), so the same risks and the same follow."""
    doc = copy.deepcopy(doc)
    for w in doc["wires"]:
        for end in ("from", "to"):
            cid, p = w[end].rsplit(".", 1)
            w[end] = "%s.%02d" % (cid, int(p))
    for b in doc["bindings"]:
        b["pins"] = {k: "%02d" % int(v) for k, v in b["pins"].items()}
    return doc


def test_a_cavity_written_01_meets_its_board_pin_as_1_does():
    padded = zero_padded(accepted())
    assert [i for i in Design(padded).issues if i.level == "error" and i.code not in RULES] == []
    assert risks(padded) == risks(accepted()) == [("power-conflict", "error", "W1"), ("power-conflict", "error", "W4")]


def test_follow_moves_wire_ends_written_01_as_it_moves_1():
    from kabelschau.kicad import compare
    doc = zero_padded(harness()["document"])
    cmp = compare(doc, [board("fc-rev-c.kicad_pcb")])
    moved = next(c for c in cmp["changes"] if c["id"] == "fc-J1:moved")
    assert sorted(a["wire"] for a in moved["affected"]) == ["W1", "W4"]
    r = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})
    assert r["document"] is not None, r["issues"]
    assert risks(r["document"]) == []
    assert [Design(r["document"]).cavity(*w["from"].rsplit(".", 1)) for w in r["document"]["wires"]] == ["4", "2", "3", "1"]


def named(doc) -> dict:
    """The same harness on a housing that names its pins V, D, C, G (cavities 1 to 4): the wire ends
    written by those names, the bindings still by number. The same cavities, so the same risks."""
    doc = copy.deepcopy(doc)
    doc["kabelschau"] = 4
    doc["styles"] = [dict(doc["styles"][0], pins=["V", "D", "C", "G"])]
    for w in doc["wires"]:
        for end in ("from", "to"):
            cid, p = w[end].rsplit(".", 1)
            w[end] = "%s.%s" % (cid, "VDCG"[int(p) - 1])
    return doc


def test_a_pin_named_by_its_housing_meets_its_board_pin_as_its_number_does():
    from kabelschau.rules import board_pin
    doc = named(accepted())
    d = Design(doc)
    assert [i for i in d.issues if i.level == "error" and i.code not in RULES] == []
    assert risks(doc) == risks(accepted()) == [("power-conflict", "error", "W1"), ("power-conflict", "error", "W4")]
    got = [board_pin(d, at) for at in ("fc-J1.G", "fc-J1.4", "fc-J1.04")]
    assert [(g["at"], g["pin"], g["record"]["net"]) for g in got] == [
        ("fc-J1.G", "4", "+3V3"), ("fc-J1.4", "4", "+3V3"), ("fc-J1.04", "4", "+3V3")]
    assert board_pin(d, "fc-J1.X") is None                          # a name the housing does not have
    # the binding written by name is the same binding
    by_name = copy.deepcopy(doc)
    by_name["bindings"][0]["pins"] = {"1": "V", "2": "D", "3": "C", "4": "G"}
    assert risks(by_name) == risks(doc)


def test_follow_moves_wire_ends_written_by_name_and_keeps_writing_them_by_name():
    from kabelschau.kicad import compare
    doc = named(harness()["document"])
    moved = next(c for c in compare(doc, [board("fc-rev-c.kicad_pcb")])["changes"] if c["id"] == "fc-J1:moved")
    assert sorted(a["wire"] for a in moved["affected"]) == ["W1", "W4"]
    assert [e["pin"] for a in moved["affected"] for e in a["ends"] if e["at"].startswith("fc-")] == ["1", "4"]
    r = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})
    assert r["document"] is not None, r["issues"]
    assert risks(r["document"]) == [] and r["document"]["kabelschau"] == 4
    assert [w["from"] for w in r["document"]["wires"]] == ["fc-J1.G", "fc-J1.D", "fc-J1.C", "fc-J1.V"]
