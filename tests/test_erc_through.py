"""The electrical rules through a board, on pull-ups and on logic levels (src/kabelschau/erc.py).

``hub()`` is three boards in a row: A's J1 is wired to the hub's J1, and the hub's J2 to C's J1. The hub
joins its two connectors with its own copper, a signal on pin 1 and the ground on pin 2 of each, so that
the harness has four nets (``net-1`` to ``net-4``, W1 to W4) and the system two.
"""
import copy

import pytest

from kabelschau import erc, reader, writer
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.kicad import apply_update
from kabelschau.rules import confirm
from kabelschau.system import connectivity, path
from test_erc import declared as fc_and_sensor
from test_erc import ROOT, pin
from test_kicad import board

OUT5 = {"role": "output", "drive": "push-pull", "volts": [0, 5]}
OUT3 = {"role": "output", "drive": "push-pull", "volts": [0, 3.3]}
IN3 = {"role": "input", "volts": [-0.3, 3.6]}
PASS = {"role": "passive"}
OD = {"role": "bidirectional", "drive": "open-drain", "volts": [-0.3, 3.6]}
GND = {"role": "ground"}


def hub(a=None, h1=None, h2=None, c=None, sig="SIG") -> dict:
    """The three boards, with what is declared about pin 1 of A, of the hub's J1 and J2, and of C."""
    def interface(iid, said):
        return {"id": iid, "ref": iid.split("-")[-1], "part": "SM02B-SRSS-TB",
                "pins": [dict({"pin": "1", "net": sig}, **copy.deepcopy(said or {})), dict({"pin": "2", "net": "GND"}, **GND)]}
    ends = ("a-J1", "hub-J1", "hub-J2", "c-J1")
    return {"kabelschau": 3, "name": "hub",
            "styles": [{"id": "h2", "pincount": 2, "maker": "JST", "part": "SHR-02V-S-B", "mates": "SM02B-SRSS-TB"}],
            "connectors": [{"id": x, "style": "h2"} for x in ends],
            "topology": {"segments": [{"id": "S1", "between": ["a-J1", "hub-J1"], "length_mm": 100},
                                      {"id": "S2", "between": ["hub-J2", "c-J1"], "length_mm": 150}]},
            "wires": [{"id": "W%d" % i, "from": x, "to": y, "awg": 26, "color": "RD"} for i, (x, y) in enumerate(
                (("a-J1.1", "hub-J1.1"), ("a-J1.2", "hub-J1.2"), ("hub-J2.1", "c-J1.1"), ("hub-J2.2", "c-J1.2")), 1)],
            "devices": [{"id": "a", "source": {"file": "a"}, "interfaces": [interface("a-J1", a)]},
                        {"id": "hub", "source": {"file": "hub"}, "interfaces": [interface("hub-J1", h1), interface("hub-J2", h2)]},
                        {"id": "c", "source": {"file": "c"}, "interfaces": [interface("c-J1", c)]}],
            "bindings": [{"interface": x, "connector": x, "pins": {"1": 1, "2": 2}} for x in ends]}


def risks(doc) -> list:
    """What the rules on declared pins find (the rules on names are not this file's)."""
    return [r for r in Design(doc).risks if r["rule"] in erc.RULES]


def found(doc) -> list:
    return [(r["rule"], [e["at"] for e in r["endpoints"]]) for r in risks(doc)]


def states(doc) -> dict:
    return {n: s["state"] for n, s in Design(doc).erc.items()}


# ---- through a board --------------------------------------------------------------------------------

def test_a_5_v_output_reaching_a_3_3_v_input_through_a_third_board_is_found_and_its_path_shows_the_board():
    doc = hub(OUT5, PASS, PASS, IN3)
    assert found(doc) == [("over-voltage", ["a-J1.1", "c-J1.1"])]
    it = risks(doc)[0]
    assert (it["severity"], it["where"], it["wires"], it["net"], it["nets"]) == ("block", "W1", ["W1", "W3"], "net-1", ["net-1", "net-3"])
    assert it["path"] == {"from": "a-J1.1", "to": "c-J1.1", "nodes": ["a-J1.1", "hub-J1.1", "hub-J2.1", "c-J1.1"],
                          "wires": ["W1", "W3"], "boards": [{"device": "hub", "net": "SIG", "from": "hub-J1.1", "to": "hub-J2.1"}]}
    assert it["message"] == ("W1, W3 and board hub (its net SIG, J1 pin 1 to J2 pin 1) join a J1 pin 1 (output, push-pull, 0 to "
                             "5 V) to c J1 pin 1 (input, -0.3 to 3.6 V): up to 5 V on a pin rated at most 3.6 V. Fix the "
                             "wiring: this cannot be confirmed.")
    assert states(doc) == {"net-1": "error", "net-2": "verified", "net-3": "error", "net-4": "verified"}
    d = Design(doc)
    assert not d.release()["formal"] and "fix the wiring of W1 and W3 (over-voltage" in d.release()["message"]
    assert found(hub(OUT3, PASS, PASS, IN3)) == []                                   # a 3.3 V output: control
    assert set(states(hub(OUT3, PASS, PASS, IN3)).values()) == {"verified"}


def test_the_harness_and_everything_made_from_it_is_as_without_the_boards_copper():
    joined, apart = hub(OUT5, PASS, PASS, IN3), hub(OUT5, PASS, PASS, IN3)
    pin(apart, "hub-J2", "1")["net"], pin(apart, "hub-J2", "2")["net"] = "OTHER", "GND2"
    a, b = Design(joined), Design(apart)
    for made in ("nets", "test_table", "cut_list", "bom"):
        assert getattr(a, made)() == getattr(b, made)()
    ga, gb = connectivity(joined), connectivity(apart)
    for part in ("edges", "links", "networks", "tests", "connectors", "devices"):
        assert ga[part] == gb[part]
    assert [n["wires"] for n in ga["nets"]] == [["W1"], ["W2"], ["W3"], ["W4"]]
    assert ga["copper"] == [{"id": "hub:SIG", "kind": "board", "device": "hub", "net": "SIG", "nodes": ["hub-J1.1", "hub-J2.1"]},
                            {"id": "hub:GND", "kind": "board", "device": "hub", "net": "GND", "nodes": ["hub-J1.2", "hub-J2.2"]}]
    assert gb["copper"] == []
    assert path(ga, "a-J1.1", "c-J1.1")["issues"][0]["code"] == "no-path"              # the harness alone does not join them
    way = path(ga, "a-J1.1", "c-J1.1", through=True)
    assert (way["wires"], [x["device"] for x in way["boards"]], way["issues"]) == (["W1", "W3"], ["hub"], [])


def test_same_named_nets_on_two_boards_and_on_two_boards_of_one_design_are_never_joined():
    doc = hub(OUT5, PASS, PASS, IN3)
    second = doc["devices"][1]["interfaces"].pop()                                    # J2 is on another board of the hub's design
    doc["devices"].insert(2, {"id": "hub-2", "source": {"file": "hub"}, "interfaces": [second]})
    g = connectivity(doc)
    assert [d["instances"] for d in g["devices"] if d["id"] == "hub"] == [["hub", "hub-2"]] and g["copper"] == []
    assert found(doc) == [] and all(s["through"] == [] for s in Design(doc).erc.values())
    doc["devices"][2]["source"]["file"] = "other"                                     # or on another board altogether
    assert found(doc) == []


@pytest.mark.parametrize("record", [
    {"net": None}, {"net": ""}, {"net": None, "nc": True}, {"net": "SIG", "nc": True}, {"net": None, "nets": ["SIG", "OTHER"]},
    {"net": "SIG", "nets": ["SIG", "OTHER"]}, {"net": "unconnected-(J1-Pin_1-Pad1)"}, {"net": "/sheet/unconnected-(J1-Pad1)"},
    {"net": "SIG", "type": "passive+no_connect"}, {"net": "SIG", "role": "nc"}])
def test_a_pin_whose_net_is_not_known_for_certain_is_not_joined(record):
    doc = hub(OUT5, PASS, PASS, IN3)
    for i in ("hub-J1", "hub-J2"):                                                   # both pins say the same, and are still apart
        p = pin(doc, i, "1")
        p.update(record)
        if p["net"] is None:
            del p["net"]
    assert [c["net"] for c in connectivity(doc)["copper"]] == ["GND"]
    assert "over-voltage" not in [r for r, _ in found(doc)]


def test_a_net_kicad_named_after_a_pin_is_one_net_of_its_board():
    assert found(hub(OUT5, PASS, PASS, IN3, sig="Net-(J1-Pin_1)")) == [("over-voltage", ["a-J1.1", "c-J1.1"])]


@pytest.mark.parametrize("dnp, joined", [({"kicad-pcb": True}, False), ({"kicad-pcb": False}, True), (None, True),
                                         ({"kicad-pcb": True, "kicad-netlist": False}, True)])      # held for review already
def test_a_connector_the_board_does_not_fit_carries_nothing_on(dnp, joined):
    doc = hub(OUT5, PASS, PASS, IN3)
    if dnp:
        doc["devices"][1]["interfaces"][1]["dnp"] = dnp
    assert (("over-voltage", ["a-J1.1", "c-J1.1"]) in found(doc)) is joined
    assert bool(connectivity(doc)["copper"]) is joined


def test_a_fault_is_found_once_and_not_again_from_every_board_the_net_runs_on_to():
    doc = hub(OUT3, PASS, PASS, IN3)
    pin(doc, "c-J1", "2")["role"] = "supply-in"                                       # C's pin 2 is a supply, on the hub's ground
    assert found(doc)[0] == ("supply-to-ground", ["c-J1.2", "hub-J2.2"])
    assert [r for r, _ in found(doc)].count("supply-to-ground") == 1                    # not from a-J1.2 and hub-J1.2 too
    pin(doc, "hub-J2", "2")["role"] = "passive"
    assert ("supply-to-ground", ["c-J1.2", "hub-J1.2"]) in found(doc)                   # the hub's other ground is the nearest now
    assert [r for r, _ in found(doc)].count("supply-to-ground") == 1
    assert states(doc)["net-4"] == "error"


def test_a_board_pin_with_no_wire_counts_for_what_it_says_and_needs_nothing():
    doc = hub(OUT5, PASS, PASS, IN3)
    doc["wires"] = doc["wires"][2:]                                                  # only the hub's J2 to C's J1
    assert found(doc) == []
    pin(doc, "hub-J1", "1").update(OUT5)                                             # what drives the hub's SIG, said at J1
    assert found(doc) == [("over-voltage", ["hub-J1.1", "c-J1.1"])]
    assert (risks(doc)[0]["wires"], risks(doc)[0]["net"]) == (["W3"], "net-1")
    for k in OUT5:
        del pin(doc, "hub-J1", "1")[k]
    assert Design(doc).erc["net-1"]["missing"] == [] and states(doc)["net-1"] == "verified"


def test_a_net_is_not_verified_while_what_a_board_carries_it_on_to_is_not_declared():
    d = Design(hub(OUT3, PASS, PASS))
    assert d.erc["net-1"]["state"] == d.erc["net-3"]["state"] == "not-enough-data"
    assert d.erc["net-3"]["missing"] == [{"at": "c-J1.1", "pin": "c J1 pin 1", "needs": "a role"}]
    assert d.erc["net-1"]["missing"] == [{"at": "c-J1.1", "pin": "c J1 pin 1", "needs": "a role", "net": "net-3"}]
    assert d.erc["net-1"]["through"] == [{"device": "hub", "net": "SIG", "nets": ["net-3"]}]
    assert list(d.erc) == ["net-1", "net-2", "net-3", "net-4"] and d.erc["net-2"]["state"] == "verified"


def test_a_supply_a_board_passes_on_is_not_a_second_supply_whatever_the_board_calls_it():
    feeds, takes = {"role": "supply-out", "volts": [4.9, 5.1], "domain": "5V"}, {"role": "supply-in", "volts": [4.5, 5.5], "domain": "VIN"}
    doc = hub(feeds, takes, dict(takes, role="supply-out", volts=[4.9, 5.1]), dict(takes, domain="VDD"), sig="VIN")
    assert found(doc) == []
    pin(doc, "hub-J2", "1")["volts"] = [11, 13]                                      # but 12 V on it is
    assert ("supply-conflict", ["a-J1.1", "hub-J2.1"]) in found(doc)
    pin(doc, "hub-J2", "1").update(role="supply-in", volts=[4.5, 5.5])
    pin(doc, "c-J1", "1").update(role="supply-out", volts=[5, 5.2])                    # A and C both feed the hub
    assert ("supply-conflict", ["a-J1.1", "c-J1.1"]) in found(doc)


def test_two_drivers_and_a_swapped_pair_are_found_through_a_board():
    doc = hub(OUT3, IN3, IN3, OUT3)
    assert found(doc) == [("drive-conflict", ["a-J1.1", "c-J1.1"])]
    p, n = {"pair": "CAN", "polarity": "P"}, {"pair": "CAN", "polarity": "N"}
    can = {"role": "bidirectional", "drive": "tri-state", "volts": [0, 5]}
    assert found(hub(dict(can, **p), PASS, PASS, dict(can, **n))) == [("pair-polarity", ["a-J1.1", "c-J1.1"])]
    assert found(hub(dict(can, **p), PASS, PASS, dict(can, **p))) == []


def test_confirming_one_review_finding_does_not_hide_another_further_on():
    said = {"role": "supply-in"}
    doc = hub({"role": "supply-out", "domain": "5V"}, dict(said, domain="VIN"), PASS, dict(said, domain="3V3"), sig="RAIL")
    assert found(doc) == [("domain-mismatch", ["a-J1.1", "hub-J1.1"]), ("domain-mismatch", ["a-J1.1", "c-J1.1"])]
    ok = confirm(doc, risks(doc)[0]["fingerprint"], "A. Tester", "The hub calls its 5 V input VIN.")["document"]
    assert [bool(r.get("confirmed")) for r in risks(ok)] == [True, False]
    ok = confirm(ok, risks(ok)[1]["fingerprint"], "A. Tester", "C's rail is 5 V tolerant.")["document"]
    assert states(ok)["net-1"] == states(ok)["net-3"] == "confirmed"
    ok["devices"][1]["source"]["file"] = "hub-rev-b"                                 # a board on the way is revised
    assert [c["state"] for c in Design(ok).confirmations] == ["void", "void"]


def test_a_way_with_a_mate_and_no_wire_is_found_and_named():
    doc = hub(OUT5, PASS, PASS, IN3)
    doc.update(kabelschau=4, wires=[], mates=[{"from": "a-J1", "to": "hub-J1", "pins": {"1": "1"}},
                                              {"from": "hub-J2", "to": "c-J1", "pins": {"1": "1"}}])
    it = risks(doc)[0]
    assert (it["rule"], it["where"], it["wires"]) == ("over-voltage", "a-J1.1", [])
    assert it["path"]["mates"] == ["a-J1.1=hub-J1.1", "hub-J2.1=c-J1.1"] and it["path"]["boards"][0]["device"] == "hub"
    assert it["message"].startswith("mate a-J1.1=hub-J1.1, mate hub-J2.1=c-J1.1 and board hub (its net SIG, J1 pin 1 to J2 pin 1) join a J1")
    od = hub(OD, PASS, PASS, OD)
    od.update({k: doc[k] for k in ("kabelschau", "wires", "mates")})
    assert [(r["rule"], r["where"], r["wires"]) for r in risks(od)] == [("no-pull-up", "a-J1.1", [])]


# ---- pull-ups --------------------------------------------------------------------------------------

def two(a, b) -> dict:
    """A's J1 wired to the hub's J1 alone, with what is declared about pin 1 of each."""
    doc = hub(a, b)
    doc["connectors"], doc["bindings"], doc["wires"] = doc["connectors"][:2], doc["bindings"][:2], doc["wires"][:2]
    doc["topology"]["segments"] = doc["topology"]["segments"][:1]
    doc["devices"] = doc["devices"][:2]
    doc["devices"][1]["interfaces"].pop()
    return doc


def up(said, volts=None, domain=None) -> dict:
    return dict(said, pull_up={k: v for k, v in (("volts", volts), ("domain", domain)) if v is not None} or True)


def test_a_net_only_open_drain_pins_drive_with_no_pull_up_is_for_review():
    doc = two(OD, OD)
    assert found(doc) == [("no-pull-up", ["a-J1.1", "hub-J1.1"])]
    it = risks(doc)[0]
    assert (it["severity"], it["where"], it["wires"], it["net"], "path" in it) == ("review", "W1", ["W1"], "net-1", False)
    assert it["message"].startswith("W1 joins only pins that pull the net low and never drive it high, a J1 pin 1 (bidirectional, "
                                    "open-drain, -0.3 to 3.6 V) and hub J1 pin 1 (")
    ok = confirm(doc, it["fingerprint"], "A. Tester", "The sensor module has its own.")["document"]
    assert states(ok)["net-1"] == "confirmed" and Design(ok).release()["formal"]
    assert found(two(up(OD, 3.3), OD)) == [] and states(two(up(OD, 3.3), OD))["net-1"] == "verified"
    assert found(two(dict(OUT3, drive="open-drain"), IN3)) == [("no-pull-up", ["a-J1.1"])]     # an interrupt line
    assert found(two(OD, dict(OD, drive="push-pull"))) == []                           # something drives it high


def test_with_a_pin_not_declared_a_missing_pull_up_is_not_enough_data():
    d = Design(two(OD, None))
    assert found(two(OD, None)) == [] and d.erc["net-1"]["missing"] == [{"at": "hub-J1.1", "pin": "hub J1 pin 1", "needs": "a role"}]
    d = Design(two(OD, {"role": "bidirectional", "volts": [-0.3, 3.6]}))
    assert (d.erc["net-1"]["state"], d.erc["net-1"]["missing"]) == (
        "not-enough-data", [{"at": "hub-J1.1", "pin": "hub J1 pin 1", "needs": "its drive"}])
    assert states(two(up(OD, 3.3), {"role": "bidirectional", "volts": [-0.3, 3.6]}))["net-1"] == "verified"     # nothing hangs on it


def test_a_pull_up_across_a_board_is_the_buss_pull_up():
    assert found(hub(OD, OD, OD, OD)) == [("no-pull-up", ["a-J1.1", "hub-J1.1", "hub-J2.1", "c-J1.1"])]
    it = risks(hub(OD, OD, OD, OD))[0]
    assert (it["wires"], it["nets"]) == (["W1", "W3"], ["net-1", "net-3"])
    assert it["message"].startswith("W1, W3 and board hub (its net SIG) join only pins")
    assert states(hub(OD, OD, OD, OD)) == {"net-1": "review", "net-2": "verified", "net-3": "review", "net-4": "verified"}
    assert found(hub(up(OD, 3.3), OD, OD, OD)) == []


def test_a_pull_up_over_what_another_pin_may_take_is_an_over_voltage():
    doc = two(up(OD, [4.75, 5.25]), OD)
    assert found(doc) == [("over-voltage", ["a-J1.1", "hub-J1.1"])]
    it = risks(doc)[0]
    assert it["severity"] == "block" and it["message"].startswith(
        "W1 joins a J1 pin 1 (bidirectional, open-drain, -0.3 to 3.6 V, a pull-up to 4.75 to 5.25 V) to hub J1 pin 1 (bidirectional, "
        "open-drain, -0.3 to 3.6 V): its pull-up gives up to 5.25 V, on a pin rated at most 3.6 V.")
    assert it["evidence"][0]["pull_up"] == {"volts": [4.75, 5.25], "domain": None}
    assert found(two(up(OD, 5), {"role": "input", "volts": [0, 5.5]})) == []             # a 5 V tolerant input: control
    assert found(two(up(OD, 5), dict(OUT3, drive="open-drain"))) == [("over-voltage", ["a-J1.1", "hub-J1.1"])]
    assert found(hub(up(OD, 5), PASS, PASS, OD)) == [("over-voltage", ["a-J1.1", "c-J1.1"])]    # through a board


def test_a_5_v_tolerant_open_drain_output_puts_on_the_net_what_the_pull_up_does():
    tolerant = {"role": "output", "drive": "open-drain", "volts": [0, 5.5]}
    assert found(two(up(tolerant, 3.3), IN3)) == [] and states(two(up(tolerant, 3.3), IN3))["net-1"] == "verified"
    assert found(two(tolerant, up(IN3, 3.3))) == []                                    # wherever the pull-up is
    assert found(hub(tolerant, up(PASS, 3.3), PASS, IN3)) == []
    assert found(two(up(tolerant, 5), IN3)) == [("over-voltage", ["a-J1.1", "hub-J1.1"])]
    assert found(two(tolerant, IN3))[0] == ("over-voltage", ["a-J1.1", "hub-J1.1"])      # not said what it is pulled up to: as before
    assert found(two(up(tolerant), IN3)) == [("over-voltage", ["a-J1.1", "hub-J1.1"])]


def test_a_pull_up_whose_voltage_is_not_known_is_not_enough_data_and_a_domain_may_decide_it():
    d = Design(two(up(OD), OD))
    assert (d.erc["net-1"]["state"], d.erc["net-1"]["missing"]) == (
        "not-enough-data", [{"at": "a-J1.1", "pin": "a J1 pin 1", "needs": "the voltage of its pull-up"}])
    assert states(two(up(OD, domain="3V3"), dict(OD, domain="3V3")))["net-1"] == "verified"
    assert found(two(up(OD, domain="5V"), dict(OD, volts=None, domain="3V3"))) == [("domain-mismatch", ["a-J1.1", "hub-J1.1"])]


def test_two_pull_ups_to_different_voltages_are_for_review():
    tolerant = dict(OD, volts=[-0.3, 5.5])
    doc = two(up(tolerant, 3.3), up(tolerant, 5))
    assert found(doc) == [("pull-up-conflict", ["a-J1.1", "hub-J1.1"])]
    assert risks(doc)[0]["severity"] == "review" and "two pull-ups to different voltages (3.3 V and 5 V)" in risks(doc)[0]["message"]
    assert found(two(up(tolerant, 3.3), up(tolerant, [3.2, 3.4]))) == []
    assert found(two(up(tolerant, domain="3V3"), up(tolerant, domain="5V"))) == [("pull-up-conflict", ["a-J1.1", "hub-J1.1"])]
    assert Design(two(up(tolerant, 3.3), up(tolerant, domain="5V"))).erc["net-1"]["missing"] == [
        {"at": "hub-J1.1", "pin": "hub J1 pin 1", "needs": "the voltage of its pull-up"}]
    assert found(hub(up(tolerant, 3.3), PASS, PASS, up(tolerant, 5))) == [("pull-up-conflict", ["a-J1.1", "c-J1.1"])]


# ---- logic levels ------------------------------------------------------------------------------------

LEVELS_OUT, LEVELS_IN = dict(OUT3, voh=2.4, vol=0.4), dict(IN3, vih=2.0, vil=0.8)


def test_a_high_below_what_the_other_reads_as_one_and_a_low_above_it_are_found_with_both_numbers():
    assert found(two(LEVELS_OUT, LEVELS_IN)) == [] and states(two(LEVELS_OUT, LEVELS_IN))["net-1"] == "verified"
    doc = two(LEVELS_OUT, dict(LEVELS_IN, vih=3.5, volts=[-0.3, 5.5]))                   # a 5 V CMOS input
    assert found(doc) == [("logic-high", ["a-J1.1", "hub-J1.1"])]
    it = risks(doc)[0]
    assert (it["severity"], it["path"]["wires"]) == ("review", ["W1"])
    assert "it drives a high of at least 2.4 V, and the other reads a high only from 3.5 V" in it["message"]
    assert (it["evidence"][0]["voh"], it["evidence"][1]["vih"]) == (2.4, 3.5)
    low = two(dict(LEVELS_OUT, vol=0.9), LEVELS_IN)
    assert found(low) == [("logic-low", ["a-J1.1", "hub-J1.1"])]
    assert "it drives a low of up to 0.9 V, and the other reads a low only up to 0.8 V" in risks(low)[0]["message"]
    assert found(two(dict(LEVELS_OUT, voh=2.0, vol=0.8), LEVELS_IN)) == []               # just enough
    far = hub(LEVELS_OUT, PASS, PASS, dict(LEVELS_IN, vih=3.5))
    assert found(far) == [("logic-high", ["a-J1.1", "c-J1.1"])] and risks(far)[0]["path"]["boards"]


def test_the_levels_are_optional_and_the_verdict_says_they_were_not_checked():
    d = Design(two(OUT3, IN3))
    assert (d.erc["net-1"]["state"], d.erc["net-1"]["unchecked"]) == ("verified", ["logic-high", "logic-low"])
    assert (d.erc["net-2"]["state"], d.erc["net-2"]["unchecked"]) == ("verified", [])       # a ground has none to check
    assert Design(two(LEVELS_OUT, LEVELS_IN)).erc["net-1"]["unchecked"] == []


def test_with_only_some_given_only_that_check_is_not_enough_data():
    d = Design(two(dict(OUT3, voh=2.4), IN3))
    assert d.erc["net-1"] == {"state": "not-enough-data", "rules": [], "unchecked": ["logic-low"], "through": [], "missing": [
        {"at": "hub-J1.1", "pin": "hub J1 pin 1", "needs": "the level it reads as a high (vih)"}]}
    d = Design(two(dict(OUT3, voh=2.4), dict(IN3, vil=0.8)))
    assert [(m["at"], m["needs"]) for m in d.erc["net-1"]["missing"]] == [
        ("hub-J1.1", "the level it reads as a high (vih)"), ("a-J1.1", "its low level (vol)")]


def test_a_pull_up_gives_the_high_of_an_open_drain_net():
    reads = dict(OD, vih=2.3, vil=0.9, vol=0.4)
    assert found(two(up(reads, 3.3), reads)) == [] and states(two(up(reads, 3.3), reads))["net-1"] == "verified"
    doc = two(up(reads, [1.7, 1.9]), reads)
    assert found(doc) == [("logic-high", ["a-J1.1", "hub-J1.1"])]
    assert "its pull-up gives a high of at least 1.7 V, and the other reads a high only from 2.3 V" in risks(doc)[0]["message"]


# ---- where it is kept -----------------------------------------------------------------------------------

# what Kabelschau found, and a person confirmed, before a net was followed through a board and before
# pull-ups and logic levels could be declared: the fingerprints commit 40df689 gave
BEFORE = [{"rule": "domain-mismatch", "wires": ["W1"], "fingerprint": "939faaf69a8145d2"},
          {"rule": "domain-mismatch", "wires": ["W3"], "fingerprint": "9cd755892c95c64a"},
          {"rule": "declared-vs-board", "wires": ["W4"], "fingerprint": "cbee6b73d82eff2b"}]


def test_a_confirmation_made_before_these_rules_holds_until_what_it_covers_changes():
    doc = confirmed_before()
    doc["confirmations"] = [dict(c, by="A. Tester", why="Checked.") for c in BEFORE]
    assert [(c["rule"], c["state"]) for c in Design(doc).confirmations] == [(c["rule"], "confirmed") for c in BEFORE]
    for i, said in (("a-J1", up({"voh": 4, "vol": 0.4}, 5)), ("c-J1", {"vih": 2.0, "vil": 0.8})):
        pin(doc, i, "1").update(said)                                                  # neither is what they are about
    assert [c["state"] for c in Design(doc).confirmations] == ["confirmed"] * len(BEFORE)
    pin(doc, "c-J1", "1")["domain"] = "3V3_IO"
    assert [c["state"] for c in Design(doc).confirmations] == ["confirmed", "void", "confirmed"]


def confirmed_before() -> dict:
    feeds, takes = {"role": "supply-out", "domain": "5V"}, {"role": "supply-in", "domain": "VIN"}
    doc = hub(feeds, takes, dict(takes, role="supply-out"), dict(takes, domain="3V3"), sig="VIN")
    pin(doc, "c-J1", "2")["role"] = "input"                                           # declared against the board's GND
    return doc


def test_pull_ups_and_levels_are_written_and_read_back_and_a_bad_one_is_said():
    doc = two(dict(up(OD, [3.2, 3.4], "3V3"), voh=2.4, vol=0.4), dict(up(OD), vih=2.1, vil=0.8))
    doc["connectors"][0]["electrical"] = [dict({"pin": "1"}, **up({"role": "input", "vih": 2}, 5))]
    text = writer.dump(doc)
    assert "pull_up: {volts: [3.2, 3.4], domain: 3V3}, voh: 2.4, vol: 0.4}" in text and "pull_up: true, vih: 2.1, vil: 0.8}" in text
    assert reader.load(text) == doc
    typed = reader.load("connectors: [{id: X, electrical: [{pin: 1, pull_up: {volts: 5, domain: 5}, voh: 2.40}]}]")
    assert typed["connectors"][0]["electrical"] == [{"pin": "1", "pull_up": {"volts": 5, "domain": "5"}, "voh": 2.4}]
    for bad, words in (({"pull_up": "3V3"}, "pull_up must be what it pulls up to"), ({"pull_up": {"ohms": 4700}}, "pull_up needs the volts or the domain"),
                       ({"pull_up": {"volts": "high"}}, "the volts of pull_up must be a number"), ({"voh": "high"}, "voh must be a number of volts"),
                       ({"voh": 0.4, "vol": 2.4}, "vol, 2.4 V, is above voh, 0.4 V")):
        said = [i for i in Design(two(dict(OUT3, **bad), IN3)).issues if i.code == "bad-pin-data"]
        assert len(said) == 1 and words in said[0].message, bad


def test_a_board_revision_keeps_a_pins_pull_up_and_levels_and_takes_them_with_a_net_that_moved():
    said = {"pull_up": {"volts": [3.2, 3.4], "domain": "3V3"}, "voh": 2.4, "vol": 0.4, "vih": 2.0, "vil": 0.8}
    doc = fc_and_sensor()
    pin(doc, "fc-J1", "2").update(copy.deepcopy(said))                                 # SDA stays where it is
    pin(doc, "fc-J1", "4").update(copy.deepcopy(said))                                 # GND moves to pin 1
    taken = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "accept"})["document"]
    assert {k: pin(taken, "fc-J1", "2").get(k) for k in said} == said
    assert (pin(taken, "fc-J1", "1")["net"], {k: pin(taken, "fc-J1", "1").get(k) for k in said}) == ("GND", said)
    assert not set(said) & set(pin(taken, "fc-J1", "4"))


def test_a_pin_type_from_kicad_declares_nothing():
    doc = two(None, None)
    pin(doc, "a-J1", "1")["type"], pin(doc, "hub-J1", "1")["type"] = "open_collector", "input"
    d = Design(doc)
    assert found(doc) == [] and [m["needs"] for m in d.erc["net-1"]["missing"]] == ["a role", "a role"]


def test_the_command_line_says_what_a_board_carries_on_and_what_was_not_checked(tmp_path, capsys):
    f = tmp_path / "hub.yaml"
    f.write_text(writer.dump(hub(OUT3, PASS, PASS)), encoding="utf-8")
    assert main(["check", str(f)]) == 0
    out = capsys.readouterr().out
    assert "not enough data: [W1] net net-1: a board carries it on to net-3, which needs more data" in out
    assert "not enough data: [W3] net net-3: c J1 pin 1 needs a role\n" in out
    f.write_text(writer.dump(hub(OUT5, PASS, PASS, IN3)), encoding="utf-8")
    assert main(["check", str(f)]) == 1
    out = capsys.readouterr().out
    assert "error: [W1] W1, W3 and board hub (its net SIG, J1 pin 1 to J2 pin 1) join a J1 pin 1" in out and "(rule over-voltage)" in out
    assert "not checked: the logic levels of 2 net(s) (net-1, net-3)" in out


def test_the_editors_three_boards_are_verified_or_not_by_what_is_declared_at_both_ends():
    """tests/fixtures/editor/erc-through.yaml, which web/e2e/ercThrough.e2e.ts opens in the editor."""
    doc = reader.load((ROOT / "tests" / "fixtures" / "editor" / "erc-through.yaml").read_text(encoding="utf-8"))
    assert states(doc) == {"UART_TX": "not-enough-data", "GND": "verified", "UART_TX#2": "not-enough-data", "GND#2": "verified"}
    pin(doc, "mcu-J1", "1").update(OUT5)
    pin(doc, "radio-J1", "1").update(IN3)
    assert found(doc) == [("over-voltage", ["mcu-J1.1", "radio-J1.1"])] and risks(doc)[0]["path"]["boards"][0]["device"] == "hub"
