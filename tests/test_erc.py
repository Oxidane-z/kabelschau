"""Electrical rules on what is declared about each pin (src/kabelschau/erc.py), on the connectivity graph
(system.py), through the review and release of rules.py.

The harness is the FC to sensor one of tests/test_kicad.py: an I2C bus and its supply. ``declared()``
declares every pin of both boards as their datasheets would; as made, every net of it is verified.
"""
import copy
from pathlib import Path

import pytest

from kabelschau import reader, writer
from kabelschau.assembly import split_networks
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.kicad import apply_update
from kabelschau.rules import confirm
from kabelschau.system import connectivity
from test_kicad import board, complete, harness

ROOT = Path(__file__).resolve().parents[1]

ERC = ("nc-wired", "supply-to-ground", "supply-conflict", "over-voltage", "under-voltage", "drive-conflict",
       "pair-polarity", "domain-mismatch", "declared-vs-board", "no-pull-up", "pull-up-conflict", "logic-high", "logic-low")
SAID = {("fc-J1", "1"): {"role": "supply-out", "volts": [3.2, 3.4], "domain": "3V3"},
        ("fc-J1", "2"): {"role": "bidirectional", "drive": "open-drain", "volts": [0, 3.6]},           # SDA
        ("fc-J1", "3"): {"role": "output", "drive": "open-drain", "volts": [0, 3.6]},                  # SCL
        ("fc-J1", "4"): {"role": "ground"},
        ("sensor-J1", "1"): {"role": "supply-in", "volts": [1.7, 3.6], "domain": "3V3"},
        ("sensor-J1", "2"): {"role": "input", "volts": [-0.3, 3.6], "pull_up": {"volts": [3.2, 3.4]}},              # SCL
        ("sensor-J1", "3"): {"role": "bidirectional", "drive": "open-drain", "volts": [-0.3, 3.6],                 # SDA
                             "pull_up": {"volts": [3.2, 3.4]}},
        ("sensor-J1", "4"): {"role": "ground"}}


def pin(doc, interface, number) -> dict:
    itf = next(i for d in doc["devices"] for i in d["interfaces"] if i["id"] == interface)
    return next(p for p in itf["pins"] if p["pin"] == number)


def declared(doc=None) -> dict:
    doc = copy.deepcopy(doc or harness()["document"])
    for (itf, number), attrs in SAID.items():
        pin(doc, itf, number).update(copy.deepcopy(attrs))
    return doc


def found(doc) -> list:
    return [(r["rule"], r["where"]) for r in Design(doc).risks]


def finding(doc, rule) -> dict:
    return next(r for r in Design(doc).risks if r["rule"] == rule)


def states(doc) -> dict:
    return {n: s["state"] for n, s in Design(doc).erc.items()}


def test_the_harness_declared_as_made_is_verified_net_by_net():
    d = Design(declared())
    assert d.risks == [] and d.release()["formal"]
    assert states(declared()) == {"+3V3": "verified", "I2C_SDA": "verified", "I2C_SCL": "verified", "GND": "verified"}
    assert all(s["missing"] == [] for s in d.erc.values())
    g = connectivity(declared())
    assert [(n["name"], n["erc"]["state"]) for n in g["nets"]] == [
        ("+3V3", "verified"), ("I2C_SDA", "verified"), ("I2C_SCL", "verified"), ("GND", "verified")]


# ---- 1: supply to ground, over-voltage, a wire on a pin declared nc ----------------------------------

def test_an_explicit_supply_on_a_ground_is_a_block_naming_both_ends_and_the_wire():
    doc = declared()
    doc["wires"][0]["to"], doc["wires"][3]["to"] = "sensor-J1.4", "sensor-J1.1"      # the supply pair crossed
    assert found(doc) == [("supply-to-ground", "W1"), ("supply-to-ground", "W4")]
    it = finding(doc, "supply-to-ground")
    assert (it["severity"], it["level"], it["wires"]) == ("block", "error", ["W1"])
    assert [e["at"] for e in it["endpoints"]] == ["fc-J1.1", "sensor-J1.4"]
    assert it["path"] == {"from": "fc-J1.1", "to": "sensor-J1.4", "nodes": ["fc-J1.1", "sensor-J1.4"], "wires": ["W1"]}
    assert it["message"] == ("W1 joins a supply and a ground: fc J1 pin 1 (supply-out, 3.2 to 3.4 V, domain 3V3) and "
                             "sensor J1 pin 4 (ground). Fix the wiring: this cannot be confirmed.")
    assert [(e["basis"], e["role"], e["net"], e["type"], e["file"]) for e in it["evidence"]] == [
        ("declared", "supply-out", "+3V3", "passive", "fc"), ("declared", "ground", "GND", "passive", "sensor")]
    assert [r["rule"] for r in Design(doc).risks if r["rule"] == "power-conflict"] == []     # names are not read
    assert states(doc)["+3V3"] == "error"
    assert not Design(doc).release()["formal"]


def test_a_finding_on_a_net_through_a_splice_lists_every_wire_between_the_two_pins():
    doc = declared()
    doc["topology"]["nodes"] = [{"id": "N"}]
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100},
                                   {"id": "S2", "between": ["N", "sensor-J1"], "length_mm": 150}]
    doc["splices"] = [{"id": "SP1", "at": "N"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.1", "to": "SP1"}, {"id": "W2", "from": "SP1", "to": "sensor-J1.1"},
                    {"id": "W3", "from": "SP1", "to": "sensor-J1.4"}]
    risks = Design(complete(doc)).risks
    assert [(r["rule"], [e["at"] for e in r["endpoints"]], r["wires"]) for r in risks] == [
        ("supply-to-ground", ["fc-J1.1", "sensor-J1.4"], ["W1", "W3"]),
        ("supply-to-ground", ["sensor-J1.1", "sensor-J1.4"], ["W2", "W3"])]
    assert risks[0]["path"]["nodes"] == ["fc-J1.1", "SP1", "sensor-J1.4"]
    assert risks[0]["message"].startswith("W1 and W3 join a supply and a ground: fc J1 pin 1")


def test_a_5_v_output_on_an_input_rated_at_most_3_6_v_is_a_block():
    doc = declared()
    pin(doc, "fc-J1", "3").update(drive="push-pull", volts=[0, 5])
    assert found(doc) == [("over-voltage", "W3")]
    it = finding(doc, "over-voltage")
    assert [e["at"] for e in it["endpoints"]] == ["fc-J1.3", "sensor-J1.2"] and it["path"]["wires"] == ["W3"]
    assert it["message"] == ("W3 joins fc J1 pin 3 (output, push-pull, 0 to 5 V) to sensor J1 pin 2 (input, -0.3 to "
                             "3.6 V): up to 5 V on a pin rated at most 3.6 V. Fix the wiring: this cannot be confirmed.")
    pin(doc, "fc-J1", "3")["volts"] = [0, 3.3]                                      # a 3.3 V output: control
    assert found(doc) == []


def test_a_supply_below_what_a_pin_needs_is_a_block():
    doc = declared()
    pin(doc, "sensor-J1", "1").update(net="+5V", volts=[4.5, 5.5])                 # a 5 V sensor
    assert found(doc) == [("under-voltage", "W1")]
    assert "as low as 3.2 V on a pin rated at least 4.5 V" in finding(doc, "under-voltage")["message"]


def test_a_wire_on_a_pin_declared_nc_is_a_block():
    doc = declared()
    pin(doc, "sensor-J1", "2").update(role="nc", volts=None)
    assert found(doc) == [("nc-wired", "W3")]
    it = finding(doc, "nc-wired")
    assert [e["at"] for e in it["endpoints"]] == ["sensor-J1.2", "fc-J1.3"] and it["wires"] == ["W3"]
    assert it["message"] == ("W3 joins sensor J1 pin 2, which is not to be connected (declared nc), to fc J1 pin 3 "
                             "(output, open-drain, 0 to 3.6 V). Fix the wiring: this cannot be confirmed.")


def test_a_pin_kicad_marks_no_connect_is_declared_nc_by_the_board():
    doc = harness()["document"]                                    # nothing declared by a person
    p = pin(doc, "sensor-J1", "2")
    p.pop("net")
    p.update(nc=True, type="output+no_connect")
    it = finding(doc, "nc-wired")
    assert (it["where"], it["evidence"][0]["basis"], it["evidence"][0]["type"]) == ("W3", "board", "output+no_connect")
    assert "(KiCad marks it no_connect)" in it["message"]
    assert "nc-pin" not in [i.code for i in Design(doc).issues]    # said once, as the block it is
    p["type"] = "passive"                                           # only unconnected on the board: a warning, as before
    assert "nc-wired" not in [r["rule"] for r in Design(doc).risks]
    assert "nc-pin" in [i.code for i in Design(doc).issues]


def test_the_command_line_names_the_rules_and_refuses_the_outputs(tmp_path, capsys):
    doc = declared()
    pin(doc, "fc-J1", "3").update(drive="push-pull", volts=[0, 5])
    path = tmp_path / "over.yaml"
    path.write_text(writer.dump(doc), encoding="utf-8")
    assert main(["check", str(path)]) == 1
    out = capsys.readouterr().out
    assert "error: [W3] W3 joins fc J1 pin 3 (output, push-pull, 0 to 5 V)" in out and "(rule over-voltage)" in out
    assert "fix the wiring of W3 (over-voltage, which cannot be confirmed)" in out
    assert main(["cutlist", str(path), "-o", str(tmp_path / "cut.csv")]) == 1
    assert not (tmp_path / "cut.csv").exists() and "(rule over-voltage)" in capsys.readouterr().err


# ---- 2: drivers that fight, a pair swapped, and an open-drain bus that is fine -------------------------

def test_two_push_pull_outputs_on_one_net_are_a_drive_conflict():
    doc = declared()
    pin(doc, "fc-J1", "3").update(drive="push-pull", volts=[0, 3.3])
    pin(doc, "sensor-J1", "2").update(role="output", drive="push-pull", volts=[0, 3.3])
    assert found(doc) == [("drive-conflict", "W3")]
    it = finding(doc, "drive-conflict")
    assert [e["at"] for e in it["endpoints"]] == ["fc-J1.3", "sensor-J1.2"] and it["path"]["wires"] == ["W3"]
    assert it["message"].startswith("W3 joins fc J1 pin 3 (output, push-pull, 0 to 3.3 V), which drives the net push-pull, "
                                    "to sensor J1 pin 2 (output, push-pull, 0 to 3.3 V), which drives it too.")


def test_an_open_drain_bus_is_not_a_drive_conflict_but_a_push_pull_output_on_it_is():
    doc = declared()
    pin(doc, "sensor-J1", "2").update(role="output", drive="open-drain", volts=[0, 3.6])
    assert found(doc) == [] and states(doc)["I2C_SCL"] == "verified"                 # two open-drain outputs
    pin(doc, "fc-J1", "3")["drive"] = "push-pull"
    assert found(doc) == [("drive-conflict", "W3")]


def test_a_declared_pair_with_p_and_n_swapped_is_found_on_both_wires():
    doc = declared()
    for w in doc["wires"]:
        if w["id"] in ("W2", "W3"):
            w["twist"] = "T1"                                       # as a pair is made: test_twist.py has the rule that asks for it
    for (itf, number), polarity in {("fc-J1", "2"): "P", ("fc-J1", "3"): "N",
                                    ("sensor-J1", "3"): "P", ("sensor-J1", "2"): "N"}.items():
        pin(doc, itf, number).update(pair="CAN" if itf == "fc-J1" else "CANBUS", polarity=polarity)
    assert found(doc) == []                                         # P to P and N to N, whatever the pair is named
    pin(doc, "sensor-J1", "3")["polarity"], pin(doc, "sensor-J1", "2")["polarity"] = "N", "P"
    assert found(doc) == [("pair-polarity", "W2"), ("pair-polarity", "W3")]
    it = finding(doc, "pair-polarity")
    assert [e["at"] for e in it["endpoints"]] == ["fc-J1.2", "sensor-J1.3"]
    assert "the P half of a pair to the N half" in it["message"] and "P of pair CAN" in it["message"]


# ---- 3: names only hint; what is unknown is said, never taken as verified -------------------------------

def test_two_names_that_differ_pass_when_what_is_declared_agrees():
    doc = harness()["document"]
    pin(doc, "sensor-J1", "1")["net"] = "VDD"
    assert [(r["rule"], r["where"]) for r in Design(doc).risks] == [("net-mismatch", "W1")]   # names alone: a review
    doc = declared(doc)
    assert found(doc) == [] and states(doc)["+3V3"] == "verified"


def test_pins_with_only_names_are_not_enough_data():
    d = Design(harness()["document"])
    assert d.risks == []
    assert {n: s["state"] for n, s in d.erc.items()} == {
        "+3V3": "not-enough-data", "I2C_SDA": "not-enough-data", "I2C_SCL": "not-enough-data", "GND": "not-enough-data"}
    assert d.erc["+3V3"]["missing"] == [{"at": "fc-J1.1", "pin": "fc J1 pin 1", "needs": "a role"},
                                        {"at": "sensor-J1.1", "pin": "sensor J1 pin 1", "needs": "a role"}]


def test_what_is_declared_is_checked_again_on_every_change_and_unknown_is_never_verified():
    doc = harness()["document"]
    pin(doc, "fc-J1", "1").update(role="supply-out")
    assert states(doc)["+3V3"] == "not-enough-data"
    pin(doc, "sensor-J1", "1").update(role="supply-in")
    assert states(doc)["+3V3"] == "not-enough-data"                 # no voltages, no domains: not decided
    assert [m["needs"] for m in Design(doc).erc["+3V3"]["missing"]] == ["its voltages", "its voltages"]
    pin(doc, "fc-J1", "1")["volts"] = 3.3
    pin(doc, "sensor-J1", "1")["volts"] = [3.0, 3.6]
    assert states(doc)["+3V3"] == "verified"
    pin(doc, "sensor-J1", "1").update(net="+1V8", volts=[1.7, 1.9])                # a 1.8 V sensor
    assert found(doc) == [("over-voltage", "W1")] and states(doc)["+3V3"] == "error"


def test_two_supplies_of_one_voltage_are_not_verified_until_their_domains_are_said():
    """Two regulators of 3.3 V on one net fight as two of any voltage do: their voltages alone do not say it is one."""
    doc = harness()["document"]
    one, two = pin(doc, "fc-J1", "1"), pin(doc, "sensor-J1", "1")

    def needs():
        return [(m["at"], m["needs"]) for m in Design(doc).erc["+3V3"]["missing"]]
    one.update(role="supply-out")
    two.update(role="supply-out")
    both = [("fc-J1.1", "its domain"), ("sensor-J1.1", "its domain")]
    assert (states(doc)["+3V3"], needs()) == ("not-enough-data", both)
    one["volts"] = two["volts"] = 3.3
    assert (states(doc)["+3V3"], needs(), found(doc)) == ("not-enough-data", both, [])
    one["domain"] = "3V3"
    assert needs() == both[1:]
    two["domain"] = "3V3"                                             # one supply, by two ways: as before
    assert (states(doc)["+3V3"], needs(), found(doc)) == ("verified", [], [])
    two["domain"] = "3V3_SENSOR"
    assert found(doc) == [("supply-conflict", "W1")]
    del one["domain"], two["domain"]
    two["volts"] = [4.9, 5.1]                                        # what the voltages decide needs no domain
    two["net"] = "+5V"
    assert found(doc) == [("supply-conflict", "W1")] and needs() == []


def test_two_pins_of_one_supply_of_a_board_need_no_domain():
    doc = harness()["document"]
    pin(doc, "fc-J1", "4")["net"] = "+3V3"                            # the board gives its supply on two pins
    for number in "14":
        pin(doc, "fc-J1", number).update(role="supply-out", volts=3.3)
    pin(doc, "sensor-J1", "1").update(role="supply-in", volts=[3.0, 3.6])
    pin(doc, "sensor-J1", "4").update(net="+3V3", role="supply-in", volts=[3.0, 3.6])
    doc["topology"]["nodes"] = [{"id": "N"}]
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100},
                                   {"id": "S2", "between": ["N", "sensor-J1"], "length_mm": 150}]
    doc["splices"] = [{"id": "SP1", "at": "N"}]
    doc["wires"] = [{"id": "W%d" % i, "from": a, "to": b} for i, (a, b) in enumerate(
        (("fc-J1.1", "SP1"), ("fc-J1.4", "SP1"), ("SP1", "sensor-J1.1"), ("SP1", "sensor-J1.4")), 1)]
    d = Design(complete(doc))
    assert [(s["state"], s["missing"]) for s in d.erc.values()] == [("verified", [])]


def test_domains_decide_where_no_voltages_are_declared_and_a_person_may_confirm_two_names():
    doc = declared()
    for p in (pin(doc, "fc-J1", "1"), pin(doc, "sensor-J1", "1")):
        p.pop("volts")
    assert states(doc)["+3V3"] == "verified"                         # one domain, 3V3, on both
    pin(doc, "sensor-J1", "1")["domain"] = "VDD_SENSOR"
    assert found(doc) == [("domain-mismatch", "W1")]
    it = finding(doc, "domain-mismatch")
    assert it["severity"] == "review" and not Design(doc).release()["formal"]
    ok = confirm(doc, it["fingerprint"], "A. Tester", "The sensor names its 3.3 V supply VDD_SENSOR.", "2026-12-22")
    assert Design(ok["document"]).release()["formal"] and states(ok["document"])["+3V3"] == "confirmed"
    changed = copy.deepcopy(ok["document"])
    pin(changed, "sensor-J1", "1")["domain"] = "VDD_IO"              # what was confirmed is not what is found now
    assert [c["state"] for c in Design(changed).confirmations] == ["void"]
    assert not Design(changed).release()["formal"]


def test_what_is_declared_against_what_the_board_says_is_for_review():
    doc = declared()
    pin(doc, "fc-J1", "4")["role"] = "supply-out"                    # on the board's GND
    assert ("declared-vs-board", "W4") in found(doc)
    it = next(r for r in Design(doc).risks if r["rule"] == "declared-vs-board")
    assert it["message"] == ("fc J1 pin 4 is declared supply-out, but the board names its net GND. Confirm it if it is "
                             "right, or correct what is declared.")


def test_same_named_nets_on_two_boards_are_never_joined_by_name():
    doc = harness()["document"]
    doc["connectors"].append({"id": "X1", "pincount": 2, "electrical": [
        {"pin": 1, "role": "supply-in", "volts": [4.5, 5.5]}, {"pin": 2, "role": "supply-out", "volts": [3.2, 3.4]}]})
    doc["topology"]["segments"].append({"id": "S2", "between": ["fc-J1", "X1"], "length_mm": 50})
    doc["wires"] = [{"id": "W1", "from": "fc-J1.1", "to": "X1.1"}, {"id": "W2", "from": "sensor-J1.1", "to": "X1.2"}]
    doc = declared(complete(doc))
    g = connectivity(doc)
    assert [(n["name"], [p["node"] for p in n["board_pins"]]) for n in g["nets"]] == [
        ("net-1", ["fc-J1.1"]), ("net-2", ["sensor-J1.1"])]                     # both +3V3 on their boards: two nets
    assert found(doc) == [("under-voltage", "W1")]
    assert [e["at"] for e in finding(doc, "under-voltage")["endpoints"]] == ["fc-J1.1", "X1.1"]
    assert states(doc) == {"net-1": "error", "net-2": "verified"}


# ---- where it is kept --------------------------------------------------------------------------------

def test_what_is_declared_is_written_and_read_back_as_it_was():
    doc = declared()
    doc["connectors"][0]["electrical"] = [{"pin": "1", "role": "ground"}]
    text = writer.dump(doc)
    assert "{pin: '1', net: +3V3, function: Pin_1, type: passive, role: supply-out, volts: [3.2, 3.4], domain: 3V3}" in text
    back = reader.load(text)
    assert back == doc
    assert found(back) == found(doc) and states(back) == states(doc)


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
    assert found(taken) == [("supply-to-ground", "W1"), ("supply-to-ground", "W4")]
    followed = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert found(followed) == [] and set(states(followed).values()) == {"verified"}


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
    assert found(taken) == [("pin-type-changed", "W2")]          # held for a person, and the net with it
    assert states(taken) == {"+3V3": "verified", "I2C_SDA": "review", "I2C_SCL": "verified", "GND": "verified"}


def test_the_editors_sample_reads_back_and_a_supply_declared_a_ground_is_found_along_its_path():
    """tests/fixtures/editor/erc-declared.yaml, which web/e2e/erc.e2e.ts opens in the editor."""
    text = (ROOT / "tests" / "fixtures" / "editor" / "erc-declared.yaml").read_text(encoding="utf-8")
    doc = reader.load(text)
    assert reader.load(writer.dump(doc)) == doc
    d = Design(doc)
    assert d.risks == [] and [i for i in d.issues if i.level == "error"] == []
    assert states(doc) == {"+3V3": "verified", "I2C_SDA": "verified", "I2C_SCL": "verified", "GND": "not-enough-data"}
    assert d.erc["GND"]["missing"] == [{"at": "sensor-J1.4", "pin": "sensor J1 pin 4", "needs": "a role"}]
    doc["connectors"][2]["electrical"][0]["role"] = "ground"            # the fan's supply pin declared a ground
    assert [(r["rule"], r["wires"], r["path"]["nodes"]) for r in Design(doc).risks] == [
        ("supply-to-ground", ["W1", "W5"], ["fc-J1.1", "SP1", "X1.1"]),
        ("supply-to-ground", ["W2", "W5"], ["sensor-J1.1", "SP1", "X1.1"])]
    assert Design(doc).release()["message"] == ("Not for manufacture: fix the wiring of W1, W5 and W2 "
                                                "(supply-to-ground, which cannot be confirmed).")     # every wire of each path
    assert Design(doc).risks[0]["message"].startswith("W1 and W5 join a supply and a ground: fc J1 pin 1 (supply-out, "
                                                      "3.2 to 3.4 V, domain 3V3) and X1 pin 1 (ground, 3 to 5.5 V, "
                                                      "domain 3V3).")


def test_check_says_which_nets_have_not_enough_data(tmp_path, capsys):
    path = tmp_path / "names.yaml"
    path.write_text(writer.dump(harness()["document"]), encoding="utf-8")
    assert main(["check", str(path)]) == 0
    out = capsys.readouterr().out
    assert "not enough data: [W1] net +3V3: fc J1 pin 1 needs a role; sensor J1 pin 1 needs a role" in out
    assert "electrical rules: 4 net(s): 4 not enough data" in out
    path.write_text(writer.dump(declared()), encoding="utf-8")
    assert main(["check", str(path)]) == 0
    out = capsys.readouterr().out
    assert "not enough data" not in out and "electrical rules: 4 net(s): 4 verified" in out
