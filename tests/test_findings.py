"""What keeps a design from being made, whatever is declared about it and whether or not a wire is in it: names
that conflict are lifted only by what refutes them, a net of mates alone is judged like any other, what a wire or
a run lacks waits for a person, and a confirmation covers what was declared when it was made (rules.py)."""
import copy
from pathlib import Path

import pytest
import yaml

from kabelschau import reader
from kabelschau.assembly import split_networks
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.kicad import board_harness
from kabelschau.rules import confirm
from kabelschau.writer import dump
from test_kicad import LIBRARY, board, harness
from test_names import two
from test_release import crossed


def found(doc, *leave) -> list:
    return [(r["rule"], r["where"], r["wires"]) for r in Design(doc).risks if r["rule"] not in leave]


def rules_of(doc) -> list:
    return [r["rule"] for r in Design(doc).risks]


def settle(doc, *rules, why="Cut to fit on the vehicle.") -> dict:
    """The design with each finding of these rules confirmed."""
    for r in Design(doc).risks:
        if r["rule"] in rules:
            got = confirm(doc, r["fingerprint"], "A. Tester", why, "2026-12-23")
            assert got["document"] is not None, got["issues"]
            doc = got["document"]
    return doc


def pinned(net, role=None, volts=None, **more) -> dict:
    return dict({"net": net}, **{k: v for k, v in dict(more, role=role, volts=volts).items() if v is not None})


# ---- names are always read, and only a declaration that refutes a conflict lifts it ------------------

@pytest.mark.parametrize("a, b", [
    (pinned("+5V", "passive"), pinned("GND", "passive")),
    (pinned("+5V", "input"), pinned("GND", "ground")),
    (pinned("+5V", "bidirectional"), pinned("GND", "bidirectional")),
    (pinned("+5V", "supply-out"), pinned("GND")),                                    # one pin of the two says nothing
    (pinned("+5V", "supply-out"), pinned("+3V3", "supply-in")),                      # supplies, of what voltage?
    (pinned("+5V", "supply-out", [4.9, 5.1]), pinned("+3V3", "supply-in")),
    (pinned("+5V", "passive"), pinned("+3V3", "passive"))])
def test_a_declaration_that_refutes_nothing_leaves_the_block(a, b):
    d = Design(two(a, b))
    assert "power-conflict" in [r["rule"] for r in d.risks] and not d.release()["formal"]
    assert [f["rule"] for f in d.release()["blocking"]] == ["power-conflict"]


@pytest.mark.parametrize("a, b", [
    (pinned("+5V", "supply-out", [4.9, 5.1]), pinned("+3V3", "supply-in", [3, 5.5])),        # the sensor takes 5 V too
    (pinned("VBAT", "supply-out", [3.2, 4.2]), pinned("+3V3", "supply-in", [3, 4.5])),
    (pinned("VCC", "supply-out", [4.9, 5.1]), pinned("PWR", "supply-in", [4.5, 5.5]))])
def test_a_declaration_that_refutes_the_conflict_lifts_it(a, b):
    assert [r for r in rules_of(two(a, b)) if r != "declared-vs-board"] == []


def test_two_pins_declared_grounds_lift_a_conflict_and_the_name_is_still_asked_about():
    assert found(two(pinned("+5V", "ground"), pinned("GND", "ground"))) == [("declared-vs-board", "W1", ["W1"])]


def test_a_declared_pin_against_a_named_one_is_judged_by_what_is_declared():
    assert rules_of(two("+5V", pinned("SHELL", "ground"))) == ["power-conflict"]
    assert rules_of(two("+5V", pinned("VBUS", "supply-in", [9, 20]))) == ["power-conflict"]
    assert rules_of(two("+5V", pinned("VBUS", "supply-in", [4.5, 5.5]))) == []


@pytest.mark.parametrize("net, role, wrong", [
    ("+5V", "passive", True), ("+5V", "input", True), ("GND", "passive", True), ("GND", "input", True), ("VBAT_RTN", "output", True),
    ("+5V", "supply-in", False), ("GND", "ground", False), ("SDA", "passive", False), ("PWR_EN", "input", False)])
def test_a_power_pin_declared_something_else_is_for_review(net, role, wrong):
    volts = [4.5, 5.5] if role == "supply-in" else None
    assert ("declared-vs-board" in rules_of(two(pinned(net, role, volts), net))) == wrong


# ---- a net with no wire -------------------------------------------------------------------------------

def mated(a="+5V", b="GND") -> dict:
    """Two boards whose connectors are mated pin to pin, with no wire."""
    return two(a, b, kabelschau=4, wires=[], topology={"segments": []}, mates=[{"from": "P1", "to": "P2", "pins": {"1": 1}}])


def test_two_pins_mated_with_no_wire_are_judged_as_a_wired_net_is():
    d = Design(mated())
    risk, = d.risks
    assert (risk["rule"], risk["where"], risk["wires"], risk["refs"]) == ("power-conflict", "P1.1", [], ["P1.1", "P2.1"])
    assert risk["message"] == ("The mate P1.1=P2.1 joins a ground and a supply: +5V (A J1 pin 1) and GND (B J1 pin 1). Fix the "
                               "wiring: this cannot be confirmed.")
    r = d.release()
    assert r["message"] == "Not for manufacture: fix the wiring of P1.1 (power-conflict, which cannot be confirmed)."
    assert d.report()["system"]["nets"][0]["erc"]["state"] == "error"
    assert Design(mated("+5V", "5V0")).release()["formal"]


def test_a_finding_with_no_wire_is_confirmed_kept_and_voided_like_any_other(tmp_path, capsys):
    doc = mated("CAN_H", "SPI_CLK")
    assert found(doc) == [("net-mismatch", "P1.1", [])]
    doc = settle(doc, "net-mismatch", why="One line, named by each board.")
    assert Design(doc).release()["formal"] and reader.load(dump(doc)) == doc
    doc["devices"][1]["interfaces"][0]["pins"][0]["net"] = "SPI_CS"
    d = Design(doc)
    assert [c["state"] for c in d.confirmations] == ["void"] and not d.release()["formal"]
    void = next(i for i in d.issues if i.code == "confirmation-void")
    assert void.message.startswith("The confirmation of a finding about no wire (net-mismatch) by A. Tester no longer holds")
    path = tmp_path / "d.yaml"
    path.write_text(dump(doc), encoding="utf-8")
    assert main(["check", str(path)]) == 0                                       # the command line, with no wire to name
    assert "net-mismatch" in capsys.readouterr().out


def test_what_plugs_into_a_board_with_no_wire_counts_for_its_net_and_is_held_there():
    doc = mated("SDA", "SDA")
    del doc["styles"][0]["mates"]
    assert found(doc) == [("mating-unverified", "P1", []), ("mating-unverified", "P2", [])]
    assert [s["state"] for s in Design(doc).erc.values()] == ["review"]
    doc = settle(doc, "mating-unverified", why="Tried it.")
    assert Design(doc).release()["formal"]
    doc = mated("SDA", "SDA")
    doc["devices"][0]["interfaces"][0]["dnp"] = True
    assert found(doc) == [("dnp-wired", "P1", [])] and "the mate P1-P2 ends on it" in Design(doc).risks[0]["message"]


# ---- what a design still lacks --------------------------------------------------------------------------

def bare(**over) -> dict:
    """Four wires over two runs, S1 and S2, of which each lacks something: gauge, colour, both, nothing."""
    return dict({"kabelschau": 2, "name": "t", "connectors": [{"id": "J%d" % n, "pincount": 4} for n in (1, 2)],
                 "topology": {"nodes": [{"id": "N"}], "segments": [{"id": "S1", "between": ["J1", "N"], "length_mm": 100},
                                                                  {"id": "S2", "between": ["N", "J2"]}]},
                 "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "color": "RD"}, {"id": "W2", "from": "J1.2", "to": "J2.2", "awg": 24},
                           {"id": "W3", "from": "J1.3", "to": "J2.3"}, {"id": "W4", "from": "J1.4", "to": "J2.4"}]}, **over)


def test_what_is_missing_is_one_finding_for_all_that_lack_the_same():
    d = Design(bare())
    assert found(bare()) == [("no-length", "S2", ["W1", "W2", "W3", "W4"]), ("incomplete-wire", "W1", ["W1"]),
                             ("incomplete-wire", "W2", ["W2"]), ("incomplete-wire", "W3", ["W3", "W4"])]
    assert d.errors == [] and not d.release()["formal"] and d.release()["summary"] == "4 to confirm"
    assert "W1 has no gauge (awg or mm2)" in d.risks[1]["message"] and "colour" not in d.risks[1]["message"]
    assert "W3 and W4 have no gauge (awg or mm2) and no colour" in d.risks[3]["message"]
    whole = bare()
    whole["topology"]["segments"][1]["length_mm"] = 0
    for w in whole["wires"]:
        w.update(awg=24, color="BK")
    assert found(whole) == [] and Design(whole).release()["formal"]


def test_a_person_may_confirm_what_is_missing_with_a_reason_until_it_changes():
    doc = settle(bare(), "no-length", "incomplete-wire")
    d = Design(doc)
    assert d.release()["formal"] and [c["confirmed"]["why"] for c in d.release()["confirmed"]] == ["Cut to fit on the vehicle."] * 4
    doc["wires"].append({"id": "W5", "from": "J1.4", "to": "J2.4"})              # one more wire that lacks both, on the same run
    assert [(r["rule"], bool(r.get("confirmed"))) for r in Design(doc).risks] == [
        ("no-length", False), ("incomplete-wire", True), ("incomplete-wire", True), ("incomplete-wire", False)]
    doc["wires"].pop()
    assert Design(doc).release()["formal"]
    doc["wires"][3]["awg"] = 24                                                   # W4 given its gauge: W3 alone lacks both now
    assert not Design(doc).release()["formal"]


def test_a_split_keeps_what_was_confirmed_as_missing():
    doc = bare()
    doc["connectors"] += [{"id": "J3", "pincount": 1}, {"id": "J4", "pincount": 1}]
    for s in doc["topology"]["segments"]:
        s["network"] = "A"
    doc["topology"]["segments"].append({"id": "S3", "between": ["J3", "J4"], "network": "B"})
    doc["wires"].append({"id": "W5", "from": "J3.1", "to": "J4.1"})
    doc = settle(doc, "no-length", "incomplete-wire")
    assert Design(doc).release()["formal"]
    for part in split_networks(doc):
        d = Design(part)
        assert d.release()["formal"] and [c["state"] for c in d.confirmations] == ["confirmed"] * len(d.confirmations)


def test_what_a_cable_or_an_assembly_gives_is_not_missing():
    doc = bare()
    doc["topology"]["segments"][1]["length_mm"] = 100
    doc["cables"] = [{"id": "C1", "type": "4 x AWG 26", "shield": True}]
    for n, w in enumerate(doc["wires"], 1):
        w.clear()
        w.update({"id": "W%d" % n, "from": "J1.%d" % n, "to": "J2.%d" % n, "cable": "C1", "core": n if n < 4 else "s"})
    assert found(doc) == []                                                       # its type says the gauge, the core the colour
    doc["cables"][0]["type"] = "control cable"
    assert found(doc) == [("incomplete-wire", "W1", ["W1", "W2", "W3"])]          # but not its shield, which has no size
    doc["cables"][0]["part"] = "LIYCY-4"                                          # a part number says all of it
    assert found(doc) == []
    made = bare(styles=[{"id": "A", "prebuilt": True, "pincount": 4}], connectors=[{"id": "J1", "style": "A"}, {"id": "J2", "style": "A"}])
    assert found(made) == [("no-length", "S2", ["W1", "W2", "W3", "W4"])]         # an assembly is ordered to a length


def test_a_harness_made_from_two_boards_without_a_length_waits_for_one():
    r = board_harness({"ends": [{"board": board("fc.kicad_pcb"), "ref": "J1", "housing": "jst-sh-04"},
                                {"board": board("sensor.kicad_pcb"), "ref": "J1", "housing": "jst-sh-04"}],
                       "pairs": [["1", "1"], ["4", "4"]]}, LIBRARY)
    assert found(r["document"]) == [("no-length", "S1", ["W1", "W2"]), ("incomplete-wire", "W1", ["W1", "W2"])]
    assert found(harness()["document"]) == []


def test_move_iiia_waits_for_what_its_cable_list_does_not_say():
    doc = yaml.safe_load((Path(__file__).resolve().parents[1] / "examples/move-iiia/harness.yaml").read_text(encoding="utf-8"))
    d = Design(doc)
    assert not d.release()["formal"] and d.errors == [] and not doc.get("confirmations")
    assert [(r["rule"], r["where"], len(r["wires"])) for r in d.risks] == [
        ("no-length", "K03", 4), ("no-length", "K46", 4), ("no-length", "K47", 6),
        # four antenna feeds are soldered to the antenna, and nothing says what becomes of the shield there
        ("coax-shield", "K06", 1), ("coax-shield", "K07", 1), ("coax-shield", "K08", 1), ("coax-shield", "K09", 1),
        # RS485_A and _B, RS485_Z and _Y: loose wires that nothing says are twisted
        ("pair-not-twisted", "K27-1", 2), ("pair-not-twisted", "K27-3", 2)]
    for c in doc["cables"]:                                                 # the control: without saying what it is, a coax wants a gauge
        c.pop("kind", None)
    assert [(r["where"], len(r["wires"])) for r in Design(doc).risks if r["rule"] == "incomplete-wire"] == [("K01-1", 7), ("K29-1", 1)]


# ---- names with no board: signals, connector models, pins not bound -------------------------------------

def spliced(a, b) -> dict:
    """Two wires of these signals into one splice; no board."""
    return {"kabelschau": 2, "name": "t", "connectors": [{"id": "J1", "pincount": 1}, {"id": "J2", "pincount": 1}],
            "topology": {"nodes": [{"id": "N"}], "segments": [{"id": "S1", "between": ["J1", "N"], "length_mm": 100},
                                                             {"id": "S2", "between": ["N", "J2"], "length_mm": 100}]},
            "splices": [{"id": "SP1", "at": "N"}],
            "wires": [{"id": "W1", "from": "J1.1", "to": "SP1", "signal": a, "awg": 24, "color": "RD"},
                      {"id": "W2", "from": "J2.1", "to": "SP1", "signal": b, "awg": 24, "color": "RD"}]}


@pytest.mark.parametrize("a, b, rule", [("+12V", "GND", "power-conflict"), ("+12V", "+5V", "power-conflict"), ("BAT-", "VBAT", "power-conflict"),
                                        ("MOTOR", "LED", "signal-conflict"), ("+12V", "LED", "signal-conflict"),
                                        ("+12V", "12V_IN", None), ("GND", "RTN", None), ("I2C_SDA", "SDA", None)])
def test_signals_joined_with_no_board_are_judged_by_their_names(a, b, rule):
    assert found(spliced(a, b)) == ([(rule, "W1", ["W1", "W2"])] if rule else [])
    d = Design(spliced(a, b))
    assert [i.code for i in d.issues] == ([rule] if rule else [])                  # said once
    assert d.release()["formal"] == (rule is None) and bool(d.errors) == (rule == "power-conflict")


def test_what_a_connector_model_says_its_pins_are_is_read_too():
    doc = spliced("+12V", "+12V")
    doc["styles"] = [{"id": "G", "pincount": 1, "signals": ["GND"]}]
    doc["connectors"][1] = {"id": "J2", "style": "G"}
    assert found(doc) == [("power-conflict", "W1", ["W1", "W2"])]
    assert "GND (J2 pin 1)" in Design(doc).risks[0]["message"]
    for name in ("VCC", "+12V", "P1a", "SIG1", ""):                               # a rail with no voltage, the same, or nothing
        doc["styles"][0]["signals"] = [name]
        assert found(doc) == [], name
    doc["styles"][0].update(signals=[], pins=["GND"])
    assert found(doc) == [("power-conflict", "W1", ["W1", "W2"])]


def test_a_pin_that_meets_no_board_pin_is_for_review_and_blocked_where_only_a_ground_is_left():
    doc = two("+5V", "GND")
    doc["bindings"][1]["pins"] = {}
    assert found(doc) == [("power-conflict", "W1", ["W1"]), ("unbound-pin", "W1", ["W1"])]
    doc["styles"][0]["pincount"] = 2                                              # a cavity the board says nothing about
    assert "power-conflict" not in rules_of(doc)
    doc["styles"][0]["pincount"] = 1
    doc["devices"][1]["interfaces"][0]["pins"][0]["net"] = "SDA"
    assert found(doc) == [("unbound-pin", "W1", ["W1"])]
    assert Design(settle(doc, "unbound-pin", why="A test pin; nothing is on it.")).release()["formal"]
    doc["bindings"][1]["pins"] = {"1": 1}
    assert found(doc) == [("net-mismatch", "W1", ["W1"])]


def test_connectors_mated_as_a_whole_are_stopped_where_no_pin_could_meet_rightly():
    doc = {"kabelschau": 4, "name": "t", "styles": [{"id": "A", "pincount": 2, "signals": ["+5V", "+5V"]},
                                                   {"id": "B", "pincount": 2, "signals": ["GND", "GND"]}],
           "connectors": [{"id": "J1", "style": "A"}, {"id": "J2", "style": "B"}], "mates": [{"from": "J1", "to": "J2"}]}
    assert found(doc) == [("power-conflict", "J1", [])]
    doc["styles"][0]["signals"], doc["styles"][1]["signals"] = ["+5V", "GND"], ["GND", "+5V"]
    assert found(doc) == [("net-mismatch", "J1", [])]                             # by number they would not match
    doc["mates"][0]["pins"] = {"1": 2, "2": 1}                                    # said which meets which: right
    assert found(doc) == []
    doc["mates"][0]["pins"] = {"1": 1, "2": 2}
    assert found(doc) == [("power-conflict", "J1.1", []), ("power-conflict", "J1.2", [])]


# ---- what a confirmation covers ---------------------------------------------------------------------------

def test_a_confirmation_made_before_pins_were_declared_holds_as_it_did():
    assert [r["fingerprint"] for r in Design(crossed()).risks] == ["4d2138174df9647c", "b74f9e64b2efe475"]       # as released before


@pytest.mark.parametrize("said", [{"role": "input"}, {"role": "output", "drive": "push-pull"}, {"volts": [0, 5]}, {"domain": "5V"}])
def test_declaring_something_about_a_pin_afterwards_voids_the_confirmation_of_its_names(said):
    doc = settle(two("CAN_H", "SPI_CLK"), "net-mismatch")
    assert Design(doc).release()["formal"]
    later = copy.deepcopy(doc)
    later["devices"][1]["interfaces"][0]["pins"][0].update(said)
    d = Design(later)
    assert [c["state"] for c in d.confirmations] == ["void"] and [r["rule"] for r in d.release()["review"]] == ["net-mismatch"]
    later["devices"][1]["interfaces"][0]["pins"][0] = {"pin": "1", "net": "SPI_CLK"}         # taken back: as it was confirmed
    assert Design(later).release()["formal"]
