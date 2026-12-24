"""The pads of a connector's shell on a KiCad board: they are soldered to a ground or a net of their own, and are no pins.
KiCad's D-Sub footprints call them 0 (KiCad 9 and older) or SH, those of other connectors MP, SH, S1.

Every board here is made up. The other half of each case is what must stay a pin: a pad with such a name on a part whose
contacts are not simply numbered, on a part that is no connector, or on a signal.
"""
import copy
import json
from pathlib import Path

import pytest

from kabelschau.design import Design
from kabelschau.kicad import add_board, apply_update, board_harness, combine, compare, read_board
from kabelschau.proposals import housings, propose_wires
from kabelschau.taking import take
from listed import EMPTY, GH4, HEAD

LIBRARY = json.loads((Path(__file__).resolve().parents[1] / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))
DSUB = "Connector_Dsub:DSUB-9_%s_Horizontal_P2.77x2.84mm_EdgePinOffset7.70mm_Housed_MountingHolesOffset9.12mm"
NINE = [(str(i), "N%d" % i if i != 5 else "GND") for i in range(1, 10)]


def pcb(pads, footprint=DSUB % "Pins", ref="J1", title="left", others=()):
    """A board of KiCad 10 with one part, whose pads are ``(number, net[, function[, type]])``, and what else is said to be on it."""
    out = ['(kicad_pcb (version 20260206) (generator "pcbnew") (generator_version "10.0") (title_block (title "%s"))' % title]
    for name, fp, its in [(ref, footprint, pads), *others]:
        out.append(' (footprint "%s" (path "/%s-%s") (attr through_hole) (property "Reference" "%s") (property "Value" "%s")' % (fp, title, name, name, name))
        for number, net, *more in its:
            said = "".join(' (%s "%s")' % (k, v) for k, v in zip(("pinfunction", "pintype"), more) if v)
            out.append('  (pad "%s" thru_hole circle%s%s)' % (number, ' (net "%s")' % net if net else "", said))
        out.append(" )")
    return "\n".join(out) + "\n)\n"


def net(pads, footprint=DSUB % "Pins", ref="J1", title="left"):
    """The netlist of the same board."""
    nets = "".join('(net (code "%d") (name "%s") (node (ref "%s") (pin "%s")%s))' % (i, n, ref, p, ' (pinfunction "%s")' % more[0] if more else "")
                   for i, (p, n, *more) in enumerate(pads, 1) if n)
    return ('(export (version "E") (design (tool "Eeschema 10.0.0")) (components (comp (ref "%s") (value "%s") (footprint "%s") '
            '(sheetpath (names "/") (tstamps "/")) (tstamps "%s-%s"))) (libparts) (nets %s))' % (ref, ref, footprint, title, ref, nets))


def board(*args, name=None, **more):
    r = read_board(pcb(*args, **more), (name or more.get("title", "left")) + ".kicad_pcb")
    assert r["board"] is not None and r["issues"] == [], r["issues"]
    return r["board"]


def part(b, ref="J1"):
    return next(p for p in b["parts"] if p["ref"] == ref)


def numbers(p):
    return [q["pin"] for q in p["pins"]]


COUNTED = [str(i) for i in range(1, 10)]


# ---- a pad of the shell --------------------------------------------------------------------------------------

@pytest.mark.parametrize("on_board, cable_side", [("Male", "f"), ("Pins", "f"), ("Female", "m"), ("Socket", "m")])
@pytest.mark.parametrize("shell", ["0", "SH"])
@pytest.mark.parametrize("on", ["GND", "CHASSIS", "Net-(J1-PAD)", "unconnected-(J1-PAD-Pad0)", None])
def test_a_d_sub_gets_its_housing_and_a_harness_whatever_its_shell_is_on(on_board, cable_side, shell, on):
    pads = NINE + [(shell, on), (shell, on)]
    a, b = board(pads, DSUB % on_board), board(pads, DSUB % on_board, title="right")
    assert numbers(part(a)) == COUNTED and part(a)["mechanical"] == [shell, shell]
    offered = [h["style"] for h in housings(part(a), LIBRARY)]
    assert offered == ["dsub-crimp-%s-09" % cable_side, "dsub-cup-%s-09" % cable_side]
    wired = propose_wires(part(a), part(b))
    assert [(p["a"], p["b"]) for p in wired["pairs"]] == [(p, p) for p in COUNTED] and wired["unmatched"] == {"a": [], "b": []}
    made = board_harness({"boards": [a, b], "ends": [{"board": 0, "ref": "J1", "housing": offered[0]}, {"board": 1, "ref": "J1", "housing": offered[1]}],
                          "pairs": [[p["a"], p["b"]] for p in wired["pairs"]], "length_mm": 500}, LIBRARY)
    assert made["issues"] == [] and len(Design(made["document"]).wires) == 9
    [record] = made["document"]["devices"][0]["interfaces"]
    assert record["mechanical"] == [shell, shell] and [p["pin"] for p in record["pins"]] == COUNTED
    assert made["document"]["bindings"][0]["pins"] == {p: int(p) for p in COUNTED}


def test_the_net_of_the_shell_is_kept_with_the_part():
    p = part(board(NINE + [("SH", "GND", "Shield", "passive"), ("SH", "GND", "Shield", "passive")]))
    assert p["shell"] == [{"pin": "SH", "state": "net", "net": "GND", "function": "Shield", "type": "passive", "pads": 2}]
    assert "shell" not in part(board(NINE))


@pytest.mark.parametrize("pads, apart", [
    ([("MP", "GND"), ("MP", "GND")], ["MP", "MP"]),                             # a JST header with its tabs on the ground
    ([("MP", None), ("MP", "GND")], ["MP", "MP"]),
    ([("S1", "GND"), ("S2", "GND")], ["S1", "S2"]),
    ([("SHIELD", "SHIELD_IN")], ["SHIELD"]),
    ([("SH", "/CAN_DRAIN", "Shield_SH", "passive")], ["SH"]),                   # KiCad 10 writes the pin's number after its name
    ([("MP", "Net-(J1-MountPin)", "MountPin", "passive")], ["MP"])])
def test_a_connector_of_another_family_has_them_set_apart_too(pads, apart):
    p = part(board([("1", "+5V"), ("2", "CANH"), ("3", "CANL"), ("4", "GND"), *pads], GH4))
    assert (numbers(p), sorted(p["mechanical"])) == (["1", "2", "3", "4"], apart)
    assert [h["part"] for h in housings(p, LIBRARY)] == ["GHR-04V-S"]


def test_a_board_connector_is_added_to_a_harness_without_its_shell():
    a, b, c = (board(NINE + [("0", "GND")], title=t) for t in ("left", "right", "third"))
    made = board_harness({"boards": [a, b], "ends": [{"board": i, "ref": "J1", "housing": "dsub-cup-f-09"} for i in (0, 1)], "pairs": [["1", "1"]], "length_mm": 300}, LIBRARY)
    to = made["document"]["connectors"][0]["id"]
    more = add_board(made["document"], {"boards": [c], "to": to, "end": {"board": 0, "ref": "J1", "housing": "dsub-crimp-f-09"}, "pairs": [["2", "2"]], "length_mm": 200}, LIBRARY)
    assert more["document"] is not None, more["issues"]
    assert more["document"]["bindings"][-1]["pins"] == {p: int(p) for p in COUNTED}


def test_a_list_of_cables_finds_the_housing_of_such_a_connector():
    boards = [board(NINE + [("SH", "GND")], title=t) for t in ("left", "right")]
    cups = [s for s in LIBRARY if s["id"].startswith("dsub-cup-")]
    [line] = take(EMPTY, {"name": "cables.csv", "ties": {"a": "left.kicad_pcb", "b": "right.kicad_pcb"}}, boards, cups,
                  (HEAD + "K1;a;J1;b;J1;loose;22;500;1.6;;;\n").encode())["lines"]
    assert line["reasons"] == [] and [p["pin"] for p in line["ends"]["from"]["pins"]] == COUNTED


# ---- what stays a pin ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("ref, footprint, pads", [
    ("U1", "Package_DFN_QFN:QFN-9-1EP", NINE + [("0", "GND")]),                                      # the cooling pad of an IC
    ("U1", "RF_Module:Radio", NINE + [("S1", "GND"), ("S2", "GND")]),                                # a module, whatever its pads are called
    ("U1", "RF_Module:Radio", [("A1", "GND"), ("A2", "TX"), ("S1", "RX"), ("0", "GND")]),
    ("J1", "Module:Stack", [("A1", "GND"), ("B1", "TX"), ("S1", "GND")]),                            # which are the contacts?
    ("J1", "Module:Stack", [("1", "VBAT"), ("2", "TX"), ("4", "RX"), ("SH", "GND")]),                # a gap: not known
    ("J1", "Connector_Audio:Jack", [("T", "OUT_L"), ("R", "OUT_R"), ("S", "GND")]),                  # tip, ring and sleeve
    ("J1", "Connector_Card:Socket", NINE + [("S1", "CARD_DETECT"), ("S2", "GND")]),                  # a switch
    ("J1", "Connector_Card:Socket", NINE + [("CD", "CARD_DETECT"), ("SH", "GND")]),                  # what else is there is not known
    ("J1", "Connector_Odd:Odd", NINE + [("SH", "SENSE")]),
    ("J1", "Connector_Odd:Odd", NINE + [("SH", "SENSE", "SHIELD_DETECT_SH", "passive")]),            # it senses a shield, and is none
    ("J1", "Connector_Odd:Odd", NINE + [("G", "GND"), ("TAB", "GND")]),
    ("J1", "Connector_Odd:Odd", [("1", "A"), ("2", "B"), ("0", "GND")]),                             # 0 is a shell on a D-Sub, and else not known
    ("J1", "Connector_Odd:Odd", [("0", "GND"), ("S1", "GND")])])                                     # no contact at all
def test_a_pin_that_only_has_such_a_name_stays_one(ref, footprint, pads):
    p = part(board(pads, footprint, ref, others=[("R1", "R:R", [(str(i), p[1]) for i, p in enumerate(pads, 1)])]), ref)
    assert sorted(numbers(p)) == sorted(q[0] for q in pads) and p["mechanical"] == [] and "shell" not in p


def test_a_switch_beside_the_contacts_stays_a_pin_and_the_shell_does_not():
    p = part(board([("1", "CLK"), ("2", "DATA"), ("S1", "CARD_DETECT"), ("SH", "GND")], "Connector_Card:Socket"))
    assert (numbers(p), p["mechanical"]) == (["1", "2", "S1"], ["SH"])


def test_the_other_pins_are_read_as_they_were():
    # pin 5 is on a net with the shell and nothing else: it is still not alone on it
    with_shell, without = (part(board(NINE + more)) for more in ([("SH", "GND")], []))
    assert "alone" not in with_shell["pins"][4] and without["pins"][4]["alone"]
    assert with_shell["pins"][:4] == without["pins"][:4]


# ---- a board and its netlist, and a design that has the pad as a pin ------------------------------------------

@pytest.mark.parametrize("on_board, in_netlist", [("GND", "GND"), (None, "GND"), ("GND", "CHASSIS")])
def test_a_board_and_its_netlist_agree_that_it_is_no_pin(on_board, in_netlist):
    a, b = (read_board(t, n)["board"] for t, n in ((pcb(NINE + [("SH", on_board), ("SH", on_board)]), "left.kicad_pcb"), (net(NINE + [("SH", in_netlist)]), "left.net")))
    got = combine([a, b])
    p = part(got["boards"][0])
    assert len(got["boards"]) == 1 and numbers(p) == COUNTED and set(p["mechanical"]) == {"SH"}
    assert [i["code"] for i in got["issues"]] == (["source-conflict"] if on_board and on_board != in_netlist else [])


def test_a_pin_only_the_netlist_has_can_make_it_uncertain_again():
    a = read_board(pcb(NINE + [("SH", "GND")]), "left.kicad_pcb")["board"]
    b = read_board(net(NINE + [("SH", "GND"), ("X", "SENSE")]), "left.net")["board"]
    assert part(a)["shell"] and "shell" not in part(b)
    p = part(combine([a, b])["boards"][0])
    assert numbers(p) == COUNTED + ["SH", "X"] and p["mechanical"] == [] and "shell" not in p


def saved_before(on, shell="SH"):
    """A design made while such a pad was read as a pin: a plug of ten pins, and a wire on the shell."""
    pins = [{"pin": p, "net": n} for p, n in NINE] + [dict({"pin": shell}, **({"net": on} if on else {}))]
    device = lambda t: {"id": t, "name": t, "source": {"file": t + ".kicad_pcb", "format": "kicad-pcb", "version": "20260206", "tool": "pcbnew 10.0"},      # noqa: E731
                        "interfaces": [{"id": t + "-J1", "ref": "J1", "uuid": "/%s-J1" % t, "footprint": DSUB % "Pins", "value": "J1", "dnp": {"kicad-pcb": False}, "pins": copy.deepcopy(pins)}]}
    bind = {p["pin"]: i for i, p in enumerate(pins, 1)}
    return {"kabelschau": 3, "name": "Before", "connectors": [{"id": t, "model": "10-pin connector", "pincount": 10} for t in ("left", "right")],
            "topology": {"segments": [{"id": "S1", "between": ["left", "right"], "length_mm": 300}]},
            "wires": [{"id": "W1", "from": "left.1", "to": "right.1"}, {"id": "W10", "from": "left.10", "to": "right.10"}],
            "devices": [device("left"), device("right")], "bindings": [{"interface": t + "-J1", "connector": t, "pins": dict(bind)} for t in ("left", "right")]}


@pytest.mark.parametrize("shell, on", [("SH", "GND"), ("0", "GND"), ("0", None)])
def test_a_design_that_has_it_as_a_pin_keeps_it_and_hears_nothing(shell, on):
    doc = saved_before(on, shell)
    now = [board(NINE + [(shell, on), (shell, on)], title=t) for t in ("left", "right")]
    got = compare(doc, now)
    assert got["ready"] and got["changes"] == [] and {i["status"] for i in got["interfaces"]} == {"same"}
    # nor where the connector's path is gone, and it is known by its pins
    for d in doc["devices"]:
        d["interfaces"][0]["uuid"] = "/another"
    got = compare(doc, now)
    assert got["ready"] and {c["kind"] for c in got["changes"]} <= {"details"}


def test_a_net_that_changed_on_such_a_pin_is_still_said_and_taken():
    doc = saved_before("GND")
    now = [board(NINE + [("SH", "CHASSIS"), ("SH", "CHASSIS")], title=t) for t in ("left", "right")]
    got = compare(doc, now)
    assert [(c["id"], c["message"], c["wires"]) for c in got["changes"]][0] == ("left-J1:pin:SH", "Pin SH of J1: CHASSIS, was GND.", ["W10"])
    assert len(got["changes"]) == 2
    out = apply_update(doc, now, decisions={c["id"]: "accept" for c in got["changes"]}, token=got["token"])
    assert out["issues"] == [] and out["document"]["devices"][0]["interfaces"][0]["pins"][-1] == {"pin": "SH", "net": "CHASSIS"}
    assert out["document"]["bindings"] == doc["bindings"]


def test_a_design_that_never_had_it_as_a_pin_does_not_get_one():
    doc = saved_before("GND")
    for d, b in zip(doc["devices"], doc["bindings"]):
        d["interfaces"][0]["pins"].pop()
        d["interfaces"][0]["mechanical"] = ["SH", "SH"]                         # they were on no net then
        b["pins"].pop("SH")
    now = [board(NINE + [("SH", "GND"), ("SH", "GND")], title=t) for t in ("left", "right")]
    assert compare(doc, now)["changes"] == []
