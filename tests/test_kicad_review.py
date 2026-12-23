"""What a revised board changes that a person has to look at: a board connector that is not fitted
(DNP), a wired pin whose function or type changed, and a harness housing that may not mate its
board connector. Each is a change of its own when a board is compared, listed with the wires and
tests it meets, and the electrical rules keep it in Problems once it is taken, so taking every
change from the boards at once cannot make the harness one that may be made.

The boards are tests/fixtures/kicad/fc.kicad_pcb and fc.net, changed here as KiCad would write
them: J1 marked not fitted, a pin of J1 given another type.
"""
import copy
from pathlib import Path

import pytest

from kabelschau import reader
from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.kicad import add_board, apply_update, board_harness, combine, compare, read_board
from kabelschau import rules
from kabelschau.rules import confirm
from kabelschau.writer import dump
from test_kicad import LIBRARY, board, complete, part, text

EDITOR = Path(__file__).parent / "fixtures" / "editor" / "board-review.yaml"
PADS = {"1": "3020", "2": "3021", "3": "3022", "4": "3023"}          # the uuids of J1's pads end so
PAIRS = [["1", "1"], ["2", "3"], ["3", "2"], ["4", "4"]]
STYLES = {s["id"]: s for s in LIBRARY}


def fc(dnp=False, types=None, value=None, version=None) -> dict:
    """fc.kicad_pcb with J1 marked not fitted (``dnp``), J1's pins of the ``types`` given, J1's value
    changed, or written in another ``version`` of the format."""
    body = text("fc.kicad_pcb").replace("\r\n", "\n")
    if dnp:
        at = body.index('(path "/f0c00000-0000-4000-8000-000000000001")')
        body = body[:at] + body[at:].replace("(attr smd)", "(attr smd dnp)", 1)
    for pin, kind in (types or {}).items():
        pad = '(pintype "passive")\n\t\t\t(uuid "f0c00000-0000-4000-8000-00000000%s")' % PADS[pin]
        assert pad in body
        body = body.replace(pad, pad.replace("passive", kind))
    if value:
        body = body.replace('(property "Value" "I2C"', '(property "Value" "%s"' % value, 1)
    if version:
        body = body.replace("(version 20241229)", "(version %s)" % version)
    return board("fc.kicad_pcb", body)


def netlist(dnp=False) -> dict:
    """fc.net, with J1 marked not fitted in the schematic (``dnp``)."""
    body = text("fc.net").replace("\r\n", "\n")
    if dnp:
        at = body.index('(comp (ref "J1")')
        body = body[:at] + body[at:].replace('(property (name "Sheetname")', '(property (name "dnp"))\n      (property (name "Sheetname")', 1)
    return board("fc.net", body)


def made(first=None, pairs=PAIRS, housing="jst-sh-04") -> dict:
    """The FC to sensor harness (as test_kicad.harness), from the fc board given."""
    spec = {"ends": [{"board": first or fc(), "ref": "J1", "housing": housing},
                     {"board": board("sensor.kicad_pcb"), "ref": "J1", "housing": "jst-sh-04"}],
            "pairs": pairs, "length_mm": 250}
    r = board_harness(spec, LIBRARY)
    assert r["document"] is not None, r["issues"]
    return complete(r["document"])


def changes(doc, *boards, **kw):
    c = compare(doc, list(boards), styles=LIBRARY, **kw)
    return c, {ch["id"]: ch for ch in c["changes"]}


def take_all(doc, *boards) -> dict:
    """What "Take all from the boards" in the editor applies: every change that can be taken, taken."""
    c = compare(doc, list(boards), styles=LIBRARY)
    decisions = {ch["id"]: "accept" if "accept" in ch["options"] else ch["default"] for ch in c["changes"]}
    r = apply_update(doc, list(boards), decisions=decisions, styles=LIBRARY, token=c["token"])
    assert r["document"] is not None, r["issues"]
    return r["document"]


def found(doc, rule=None) -> list:
    return [(r["rule"], r["severity"], r["where"], r["wires"]) for r in Design(doc).risks if rule in (None, r["rule"])]


def itf(doc, iid="fc-J1") -> dict:
    return next(i for d in doc["devices"] for i in d["interfaces"] if i["id"] == iid)


# ---- reading it -------------------------------------------------------------------------------------

def test_the_board_says_whether_a_part_is_fitted_and_which_file_says_so():
    j1 = part(fc(), "J1")
    assert (j1["dnp"], j1["dnp_by"]) == (False, {"kicad-pcb": False})         # KiCad 9 writes dnp when it is so
    j1 = part(fc(dnp=True), "J1")
    assert (j1["dnp"], j1["dnp_by"]) == (True, {"kicad-pcb": True})
    assert part(fc(dnp=True), "J2")["dnp"] is False
    assert (part(netlist(), "J1")["dnp_by"], part(netlist(dnp=True), "J1")["dnp_by"]) == (
        {"kicad-netlist": False}, {"kicad-netlist": True})


def test_a_board_in_a_format_older_than_the_ones_tested_cannot_say_it_is_fitted():
    j1 = part(fc(version="20221018"), "J1")                                    # KiCad 7: no DNP on a footprint
    assert (j1["dnp"], j1["dnp_by"]) == (None, {})
    assert part(read_board(text("fc.kicad_pcb").replace("(version 20241229)", "(version 20221018)").replace(
        "(attr smd)", "(attr smd dnp)", 1), "fc")["board"], "J1")["dnp_by"] == {"kicad-pcb": True}   # but marked, it is


def test_a_board_and_its_netlist_that_disagree_are_a_conflict():
    got = combine([fc(dnp=True), netlist()])
    j1 = part(got["boards"][0], "J1")
    assert (j1["dnp"], j1["dnp_by"]) == (None, {"kicad-pcb": True, "kicad-netlist": False})
    issue = next(i for i in got["issues"] if i["code"] == "dnp-conflict")
    assert issue["where"] == "J1" and "not fitted on the board and fitted in the netlist" in issue["message"]
    assert part(combine([fc(dnp=True), netlist(dnp=True)])["boards"][0], "J1")["dnp_by"] == {"kicad-pcb": True, "kicad-netlist": True}
    doc = made(got["boards"][0])
    assert itf(doc)["dnp"] == {"kicad-pcb": True, "kicad-netlist": False}       # both kept, with where each came from
    assert rules.dnp_state(itf(doc)["dnp"]) == "conflict"
    assert found(doc, "dnp-conflict") == [("dnp-conflict", "review", "fc-J1", ["W1", "W2", "W3", "W4"])]


def test_the_design_keeps_it_with_the_file_it_came_from():
    doc = made()
    assert itf(doc)["dnp"] == {"kicad-pcb": False} and rules.dnp_state(itf(doc)["dnp"]) == "no"
    assert itf(made(fc(dnp=True)))["dnp"] == {"kicad-pcb": True}
    assert reader.load(dump(doc)) == doc                                         # written and read back the same
    assert [rules.dnp_state(v) for v in (None, {}, {"kicad-pcb": True}, {"kicad-pcb": False, "kicad-netlist": True}, True, "yes")] == [
        "unknown", "unknown", "yes", "conflict", "yes", "unknown"]


# ---- not fitted -------------------------------------------------------------------------------------

def test_only_the_dnp_of_a_wired_j1_flipped_lists_its_wires_and_take_all_cannot_clear_it():
    doc = made()
    c, chs = changes(doc, fc(dnp=True))
    assert list(chs) == ["fc-J1:dnp"]                                            # its own change, and the only one
    ch = chs["fc-J1:dnp"]
    assert (ch["kind"], ch["options"], ch["default"]) == ("dnp", ["keep", "accept"], "keep")
    assert ch["wires"] == ["W1", "W2", "W3", "W4"]
    assert sorted(t["from"] for t in ch["tests"]) == ["fc-J1.1", "fc-J1.2", "fc-J1.3", "fc-J1.4"]
    assert "not fitted" in ch["message"] and "W1, W2, W3 and W4" in ch["message"]
    assert [a["as_wired"]["rule"] for a in ch["affected"]] == ["dnp-wired"] * 4

    taken = take_all(doc, fc(dnp=True))
    assert itf(taken)["dnp"] == {"kicad-pcb": True}
    rel = Design(taken).release()
    assert not rel["formal"] and [(f["rule"], f["where"], f["wires"]) for f in rel["blocking"]] == [
        ("dnp-wired", "fc-J1", ["W1", "W2", "W3", "W4"])]
    assert rel["message"] == "Not for manufacture: fix the wiring of fc-J1 (dnp-wired, which cannot be confirmed)."
    refused = confirm(taken, rel["blocking"][0]["fingerprint"], "A. Tester", "We fit it by hand.")
    assert refused["document"] is None and refused["issues"][0]["code"] == "cannot-confirm"

    kept = apply_update(doc, [fc(dnp=True)], styles=LIBRARY)["document"]          # the default: the record as it was
    assert itf(kept)["dnp"] == {"kicad-pcb": False} and Design(kept).release()["formal"]
    assert kept["devices"][0]["source"] == doc["devices"][0]["source"]           # not the revised board


def test_an_unwired_dnp_is_only_a_note():
    doc = made(pairs=[])                                                          # J1 of each board, no wire yet
    c, chs = changes(doc, fc(dnp=True))
    ch = chs["fc-J1:dnp"]
    assert (ch["wires"], ch["default"], ch["affected"]) == ([], "accept", [])
    taken = take_all(doc, fc(dnp=True))
    d = Design(taken)
    assert d.release()["formal"] and found(taken) == []
    assert [(i.level, i.code, i.where) for i in d.issues if "dnp" in i.code] == [("warning", "dnp-unwired", "fc-J1")]
    taken["wires"] = [{"id": "W1", "from": "fc-J1.1", "to": "sensor-J1.1"}]       # a wire on it, and it blocks
    assert found(complete(taken)) == [("dnp-wired", "block", "fc-J1", ["W1"])]


def test_an_old_v3_file_without_the_field_stays_unknown():
    doc = made()
    for i in (i for d in doc["devices"] for i in d["interfaces"]):
        del i["dnp"]                                                             # as Kabelschau wrote it before
    old = reader.load(dump(doc))
    d = Design(old)
    assert rules.dnp_state(d.interfaces["fc-J1"].get("dnp")) == "unknown" and found(old) == []
    assert "dnp" not in itf(reader.load(dump(old)))                              # never written as fitted
    c, chs = changes(old, fc())                                                  # what the board says, taken by default
    assert list(chs) == ["fc-J1:dnp"] and chs["fc-J1:dnp"]["default"] == "accept"
    assert "fitted, as kicad-pcb says; the design did not record it" in chs["fc-J1:dnp"]["message"]
    c, chs = changes(old, fc(dnp=True))                                          # not fitted: kept unless taken
    assert chs["fc-J1:dnp"]["default"] == "keep" and chs["fc-J1:dnp"]["wires"] == ["W1", "W2", "W3", "W4"]


# ---- a wired pin's function or type -----------------------------------------------------------------

def test_a_wired_pin_from_input_to_output_is_a_review_item_of_its_own():
    doc = made(fc(types={"2": "input"}))
    c, chs = changes(doc, fc(types={"2": "output"}))
    assert list(chs) == ["fc-J1:type:2"]                                         # not among the details
    ch = chs["fc-J1:type:2"]
    assert (ch["kind"], ch["options"], ch["default"], ch["wires"]) == ("pin-type", ["keep", "accept"], "keep", ["W2"])
    assert [(t["from"], t["to"]) for t in ch["tests"]] == [("fc-J1.2", "sensor-J1.3")]
    assert ch["message"] == "Pin 2 of J1: type output, was input. W2 meets it: check what the other end expects."
    assert (ch["old"], ch["new"]) == ({"type": "input"}, {"type": "output"})
    assert ch["affected"][0]["as_wired"]["rule"] == "pin-type-changed"

    taken = take_all(doc, fc(types={"2": "output"}))
    pin = itf(taken)["pins"][1]
    assert pin == {"pin": "2", "net": "/I2C_SDA", "function": "Pin_2", "type": "output", "was": {"type": "input"}}
    assert found(taken) == [("pin-type-changed", "review", "W2", ["W2"])]
    rel = Design(taken).release()
    assert rel["message"] == "Not for manufacture: confirm or fix W2 (pin-type-changed)."
    r = confirm(taken, rel["review"][0]["fingerprint"], "A. Tester", "The sensor's SDA is open drain.", date="2026-12-22")
    assert Design(r["document"]).release()["formal"]
    c, chs = changes(r["document"], fc(types={"2": "output"}))
    assert chs == {}                                                             # compared again: nothing new


def test_a_type_change_on_a_pin_no_wire_meets_is_a_detail_taken_with_the_rest():
    doc = made(pairs=PAIRS[:3])                                                  # pin 4 has no wire
    c, chs = changes(doc, fc(types={"4": "power_in"}, value="I2C bus"))
    assert list(chs) == ["fc-J1:details"]
    ch = chs["fc-J1:details"]
    assert ch["default"] == "accept" and "pin 4 type power_in, was passive" in ch["message"] and "value I2C bus" in ch["message"]
    taken = take_all(doc, fc(types={"4": "power_in"}, value="I2C bus"))
    assert itf(taken)["pins"][3] == {"pin": "4", "net": "GND", "function": "Pin_4", "type": "power_in"} and found(taken) == []


def test_taking_a_new_net_does_not_take_the_new_type_with_it():
    doc = made()
    b = fc(types={"2": "output"})
    part(b, "J1")["pins"][1]["net"] = "/SDA"
    c, chs = changes(doc, b)
    assert set(chs) == {"fc-J1:pin:2", "fc-J1:type:2"}
    d = apply_update(doc, [b], decisions={"fc-J1:pin:2": "accept"}, styles=LIBRARY)["document"]
    assert itf(d)["pins"][1] == {"pin": "2", "net": "/SDA", "function": "Pin_2", "type": "passive"}


# ---- mating -----------------------------------------------------------------------------------------

def housed(doc, style, connector="sensor-J1") -> dict:
    doc = copy.deepcopy(doc)
    if all(s["id"] != style["id"] for s in doc["styles"]):
        doc["styles"].append(style)
    next(c for c in doc["connectors"] if c["id"] == connector)["style"] = style["id"]
    return doc


def test_a_housing_that_lists_the_board_part_mates_it():
    assert found(made(), "mating-unverified") == []


def test_a_housing_changed_to_an_incompatible_one_voids_the_mating_confirmation():
    own = dict({k: v for k, v in STYLES["jst-sh-04"].items() if k != "mates"}, id="my-sh-04")   # a person's own, says nothing
    doc = housed(made(), own)
    f = next(r for r in Design(doc).risks if r["rule"] == "mating-unverified")
    assert (f["severity"], f["where"], f["wires"]) == ("review", "sensor-J1", ["W1", "W2", "W3", "W4"])
    assert "does not say what it mates" in f["message"]
    doc = confirm(doc, f["fingerprint"], "A. Tester", "Checked with the maker's drawing.", date="2026-12-22")["document"]
    assert Design(doc).release()["formal"]
    again = copy.deepcopy(doc)
    again["wires"][0]["color"] = "RD"                                            # nothing that mating depends on
    assert Design(again).release()["formal"]

    ph = housed(doc, STYLES["jst-ph-04"])                                        # PH 2.0 mm on an SH 1.0 mm header
    d = Design(ph)
    rel = d.release()
    assert not rel["formal"] and [(v["rule"], v["by"]) for v in rel["void"]] == [("mating-unverified", "A. Tester")]
    f = next(r for r in d.risks if r["rule"] == "mating-unverified")
    assert "mates S4B-PH-K-S (side) / B4B-PH-K-S (top)" in f["message"] and "BM04B-SRSS-TB(LF)(SN)" in f["message"]

    rebound = copy.deepcopy(doc)                                                 # the same housing, bound otherwise
    rebound["bindings"][1]["pins"] = {"1": 4, "2": 3, "3": 2, "4": 1}
    assert not Design(rebound).release()["formal"]
    assert Design(housed(doc, STYLES["jst-sh-04"])).release()["formal"]           # one that mates: nothing to confirm


def test_a_different_board_part_is_the_mating_change_and_lists_the_wires():
    doc = made()
    c, chs = changes(doc, board("sensor-rev-b.kicad_pcb"))
    ch = chs["sensor-J1:part"]
    assert ch["wires"] == ["W1", "W2", "W3", "W4"] and ch["default"] == "keep"
    assert ch["mating"]["state"] == "unverified" and "JST SH 1.0 mm, 4 circuits" in ch["message"]
    assert sorted(t["from"] for t in ch["tests"])[:2] == ["fc-J1.1", "fc-J1.2"]
    taken = apply_update(doc, [board("sensor-rev-b.kicad_pcb")], decisions={"sensor-J1:part": "accept"}, styles=LIBRARY)["document"]
    assert found(taken, "mating-unverified") == [("mating-unverified", "review", "sensor-J1", ["W1", "W2", "W3", "W4"])]
    assert ch["affected"][0]["as_wired"]["rule"] == "mating-unverified"


# ---- the same conclusion after saving, opening and comparing again ----------------------------------

def scenarios():
    own = dict({k: v for k, v in STYLES["jst-sh-04"].items() if k != "mates"}, id="my-sh-04")
    return {"not fitted, taken": (take_all(made(), fc(dnp=True)), fc(dnp=True)),
            "type taken": (take_all(made(fc(types={"2": "input"})), fc(types={"2": "output"})), fc(types={"2": "output"})),
            "conflict taken": (take_all(made(), combine([fc(dnp=True), netlist()])["boards"][0]),
                               combine([fc(dnp=True), netlist()])["boards"][0]),
            "mating unverified": (housed(made(), own), fc())}


@pytest.mark.parametrize("name", list(scenarios()))
def test_save_reopen_and_compare_again_give_the_same_conclusion(name):
    doc, b = scenarios()[name]
    before = Design(doc).release()
    reopened = reader.load(dump(doc))
    assert reopened == doc
    after = Design(reopened).release()
    keep = lambda r: (r["formal"], r["message"], [f["fingerprint"] for f in r["blocking"] + r["review"]])   # noqa: E731
    assert keep(after) == keep(before) and not after["formal"]
    c = compare(reopened, [b], styles=LIBRARY)
    assert c["changes"] == [] and keep(Design(reopened).release()) == keep(before)


def test_a_second_board_added_not_fitted_is_reported_when_wired():
    doc = made()
    r = add_board(doc, {"boards": [fc(dnp=True)], "end": {"board": 0, "ref": "J1", "device": "fc2", "housing": "jst-sh-04"},
                        "to": "fc-J1", "pairs": [["1", "1"]], "length_mm": 100}, LIBRARY)
    assert itf(r["document"], r["added"]["interface"])["dnp"] == {"kicad-pcb": True}
    assert found(complete(r["document"])) == [("dnp-wired", "block", r["added"]["connector"], r["added"]["wires"])]


def test_python_and_the_editor_read_and_write_it_alike():
    """tests/fixtures/editor/board-review.yaml, which web/tests/boardReview.test.ts reads too."""
    written = EDITOR.read_text(encoding="utf-8")
    doc = reader.load(written)
    assert dump(doc) == "".join(line for line in written.splitlines(True) if not line.startswith("#"))
    assert itf(doc)["dnp"] == {"kicad-pcb": True, "kicad-netlist": False} and "dnp" not in itf(doc, "sensor-J1")
    assert itf(doc)["pins"][1]["was"] == {"type": "input"}
    assert [(r["rule"], r["where"]) for r in Design(doc).risks] == [
        ("dnp-conflict", "fc-J1"), ("pin-type-changed", "W2"), ("mating-unverified", "fc-J1"), ("mating-unverified", "sensor-J1")]
    assert reader.load("devices: [{id: a, interfaces: [{id: i, dnp: {kicad-pcb: yes, kicad-netlist: 'no'}, "
                       "pins: [{pin: 1, was: {type: 0123}}]}]}]")["devices"][0]["interfaces"][0] == {
        "id": "i", "dnp": {"kicad-pcb": True, "kicad-netlist": False}, "pins": [{"pin": "1", "was": {"type": "0123"}}]}


def test_split_keeps_them_with_the_board():
    doc = take_all(made(fc(types={"2": "input"})), fc(dnp=True, types={"2": "output"}))
    for seg in doc["topology"]["segments"]:
        seg["network"] = "I2C"
    doc["connectors"] += [{"id": "X1", "pincount": 1}, {"id": "X2", "pincount": 1}]          # and a second network
    doc["topology"]["segments"].append({"id": "S9", "between": ["X1", "X2"], "length_mm": 50, "network": "PWR"})
    doc["wires"].append({"id": "W9", "from": "X1.1", "to": "X2.1", "awg": 28, "color": "BK"})
    one = next(d for d in split_networks(doc) if d.get("devices"))
    assert itf(one)["dnp"] == {"kicad-pcb": True} and itf(one)["pins"][1]["was"] == {"type": "input"}
    assert found(one) == found(doc)


def test_a_shield_ended_on_a_connector_not_fitted_blocks_as_a_wire_does():
    """A cable's shield terminated on the harness connector of a board connector the board does not fit
    (format 4, cables[].shield_ends): held there as a wire end is, so not made."""
    taken = take_all(made(pairs=[]), fc(dnp=True))
    taken["cables"] = [{"id": "C1", "shield": True, "shield_ends": [{"to": "fc-J1.2"}]}]
    d = Design(taken)
    assert found(taken) == [("dnp-wired", "block", "fc-J1", [])]
    it = next(r for r in d.risks if r["rule"] == "dnp-wired")
    assert it["refs"] == ["fc-J1", "C1.s"]
    assert "and the shield C1.s ends on it. Take the shield off it" in it["message"]
    assert not d.release()["formal"]
    assert "dnp-unwired" not in [i.code for i in d.issues]                        # something is on it
    # control: the shield ended on the sensor's connector, which is fitted
    taken["cables"][0]["shield_ends"] = [{"to": "sensor-J1.2"}]
    assert found(taken) == [] and [i.code for i in Design(taken).issues if "dnp" in i.code] == ["dnp-unwired"]
