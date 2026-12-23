"""Each end of a cable's shield on its own (format 4): terminated on a pin or a splice, insulated
and left floating, or not given. A shield terminated at one end only is not a wire: it joins the
pin it is on and nothing at the cable's other end."""
import textwrap
from pathlib import Path

import pytest
import yaml

from kabelschau.design import Design, format_version
from kabelschau.wireviz import export_wireviz, import_wireviz
from kabelschau.writer import dump

# the handoff's input (7E.1): two 3-pin connectors, a 2-wire shielded cable, the shield on A.3 only
ONE_END = """
connectors: {A: {pincount: 3}, B: {pincount: 3}}
cables: {W1: {wirecount: 2, shield: true}}
connections:
  - [{A: [1, 2]}, {W1: [1, 2]}, {B: [1, 2]}]
  - [{A: 3}, {W1: s}]
"""


def native(**cable):
    """A and B with a cavity plug for every empty cavity, and cable W1 of two wires between them."""
    return {"kabelschau": 4, "name": "t",
            "styles": [{"id": "s", "pincount": 3, "plug": "P-1", "terminals": [{"part": "T-1", "awg": 24}]}],
            "connectors": [{"id": "A", "style": "s"}, {"id": "B", "style": "s"}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 300}]},
            "cables": [dict({"id": "W1", "type": "2-core shielded", "shield": True}, **cable)],
            "wires": [{"id": "W1-%d" % n, "from": "A.%d" % n, "to": "B.%d" % n, "cable": "W1", "core": n, "awg": 24,
                       "color": c} for n, c in ((1, "RD"), (2, "BK"))]}


def codes(d, level=None):
    return sorted((i.code, i.where) for i in d.issues if level in (None, i.level))


def test_the_handoff_input_keeps_one_end_of_the_shield_and_invents_nothing():
    r = import_wireviz(textwrap.dedent(ONE_END), "t")
    doc = r["document"]
    assert doc["kabelschau"] == 4
    assert doc["cables"][0]["shield_ends"] == [{"to": "A.3"}]      # nothing said of the other end
    assert [w["id"] for w in doc["wires"]] == ["W1-1", "W1-2"]      # no third wire through the cable
    assert not [i for i in r["issues"] if i["code"] in ("shield-end", "open-end")]
    assert r["sourceMap"]["shields"]["W1.s"] == {"cable": "W1", "to": "A.3", "sets": [1]}
    d = Design(doc)
    assert not d.errors
    assert d.populated() == {"A": ["1", "2", "3"], "B": ["1", "2"]}     # A.3 is taken, B.3 is not
    assert [c["wire"] for c in d.cut_list()] == ["W1-1", "W1-2"]
    assert [(e["wire"], e["end"], e["at"]) for e in d.ends()][-1] == ("W1.s", "shield", "A.3")
    tests = d.test_table()
    assert {"net": "W1.s", "from": "A.3", "to": "", "expect": "open", "probe": ""} in tests
    assert not [t for t in tests if t["expect"] == "continuity" and "B.3" in (t["from"], t["to"])]
    assert {"net": "", "from": "B.3", "to": "", "expect": "open", "probe": ""} in tests


def test_it_reads_back_from_its_own_file_and_is_still_found_on_its_pin():
    doc = import_wireviz(textwrap.dedent(ONE_END), "t")["document"]
    text = dump(doc)
    assert yaml.safe_load(text)["cables"][0]["shield_ends"] == [{"to": "A.3"}]
    again = Design(yaml.safe_load(text))
    assert not again.errors
    assert [(e["ref"], e["to"], e["at"], e["insulated"]) for e in again.shield_ends] == [("W1.s", "A.3", "A", False)]
    assert ("W1.s", "shield", "A.3") in [(e["wire"], e["end"], e["at"]) for e in again.ends()]


def test_a_terminated_end_takes_a_terminal_and_no_plug_and_the_other_cavity_keeps_its_plug():
    d = Design(native(shield_ends=[{"to": "A.3", "terminal": "T-1"}]))
    assert not d.issues
    bom = {b["item"]: b for b in d.bom()}
    assert bom["P-1"]["qty"] == 1 and bom["P-1"]["refs"] == ["B.3"]          # B.3 only
    assert bom["T-1"]["qty"] == 5                                         # four wire ends and the shield
    assert d.pin_terminals()["A.3"]["wires"] == ["W1.s"]
    # a shield has no size to choose its terminal by, so one it does not name is not guessed
    unnamed = Design(native(shield_ends=[{"to": "A.3"}]))
    assert codes(unnamed) == [("terminal-needs-gauge", "A.3")]
    assert {b["item"]: b["qty"] for b in unnamed.bom()}["T-1"] == 4
    # control: the same design with no shield end plugs both third cavities
    control = Design(native())
    assert {b["item"]: b["qty"] for b in control.bom()}["P-1"] == 2


def test_an_insulated_end_is_kept_and_takes_no_pin():
    d = Design(native(shield_ends=[{"to": "A.3", "terminal": "T-1"}, {"at": "B", "insulated": True}]))
    assert not d.issues
    assert [(e["at"], e["to"], e["insulated"]) for e in d.shield_ends] == [("A", "A.3", False), ("B", None, True)]
    assert d.populated()["B"] == ["1", "2"]
    assert "W1.s" not in [e["wire"] for e in d.ends() if e["at"].startswith("B")]


def test_a_shield_end_shares_a_pin_with_a_drain_wire_as_a_double_crimp():
    doc = native(shield_ends=[{"to": "A.2"}])
    d = Design(doc)
    assert d.double_crimps() == {"A.2": ["W1-2", "W1.s"]}
    assert next(n for n in d.nets() if "A.2" in n["pins"])["shields"] == ["W1"]


@pytest.mark.parametrize("cable, code, where", [
    ({"shield": False, "shield_ends": [{"to": "A.3"}]}, "bad-shield", "W1"),
    ({"shield_ends": {"to": "A.3"}}, "bad-shield", "W1"),
    ({"shield_ends": [{"to": "A.3", "insulated": True}]}, "bad-shield", "W1.s"),
    ({"shield_ends": [{"to": "A.3"}, {"to": "B.3"}]}, "bad-shield", "W1.s"),
    ({"shield_ends": [{"to": "A.3"}, {"at": "A", "insulated": True}]}, "bad-shield", "W1.s"),
    ({"shield_ends": [{"insulated": True}]}, "bad-shield", "W1.s"),
    ({"shield_ends": [{"to": "C.3"}]}, "bad-endpoint", "W1.s"),
    ({"shield_ends": [{"to": "A.4"}]}, "pin-out-of-range", "W1.s"),
    ({"shield_ends": [{"at": "Z", "insulated": True}]}, "unknown-node", "W1.s"),
    ({"shield_ends": [{"to": "A.3", "insulated": "maybe"}]}, "bad-shield", "W1.s"),
])
def test_what_a_shield_end_cannot_be(cable, code, where):
    d = Design(native(**cable))
    assert (code, where) in codes(d, "error")


def test_a_shield_wire_and_a_listed_end_of_the_same_shield_are_refused():
    doc = native(shield_ends=[{"to": "A.3"}])
    doc["wires"].append({"id": "W1-s", "from": "A.3", "to": "B.3", "cable": "W1", "core": "s"})
    assert ("bad-shield", "W1") in codes(Design(doc), "error")


def test_an_end_away_from_the_cable_is_a_warning():
    doc = native(shield_ends=[{"to": "C.1"}])
    doc["styles"].append({"id": "lug", "pincount": 1})
    doc["connectors"].append({"id": "C", "style": "lug"})
    doc["topology"]["segments"].append({"id": "S2", "between": ["A", "C"], "length_mm": 50})
    assert ("shield-off-end", "W1.s") in codes(Design(doc), "warning")


def test_the_format_is_4_only_when_a_shield_end_is_listed_and_an_older_number_is_warned_about():
    assert format_version(native(shield_ends=[{"to": "A.3"}])) == 4
    assert format_version(native()) == 2 and format_version(native(shield_ends=[])) == 2
    old = dict(native(shield_ends=[{"to": "A.3"}]), kabelschau=3)
    assert ("format-version", "") in codes(Design(old), "warning")
    assert not codes(Design(dict(native(), kabelschau=4)))      # a 4 with nothing new in it is still read


def test_the_wireviz_copy_writes_the_terminated_end_and_names_the_insulated_one():
    out = export_wireviz(import_wireviz(textwrap.dedent(ONE_END), "t")["document"])
    assert out["data"]["connections"][-1] == [{"A": [3]}, {"W1": ["s"]}]
    back = import_wireviz(out["text"], "t")["document"]
    assert back["cables"][0]["shield_ends"] == [{"to": "A.3"}]
    lost = export_wireviz(native(shield_ends=[{"to": "A.3"}, {"at": "B", "insulated": True}]))
    assert [i for i in lost["issues"] if i["code"] == "not-written" and i["refs"] == ["W1.s"]]


def test_a_shield_end_follows_its_pin_when_a_revised_board_moves_the_net():
    from kabelschau.kicad import apply_update, compare
    from test_kicad import board, harness
    doc = harness()["document"]
    doc["kabelschau"] = 4
    doc["cables"] = [{"id": "C1", "shield": True, "shield_ends": [{"to": "fc-J1.4"}]}]   # on GND
    for w in doc["wires"]:
        w["cable"] = "C1"
    assert ("shield-off-end", "C1.s") not in codes(Design(doc))
    moved, = [c for c in compare(doc, [board("fc-rev-c.kicad_pcb")])["changes"] if c["kind"] == "moved"]
    assert "the wire and the shield C1.s on pin 4 to pin 1" in moved["follow"]          # said before it is done
    # fc-rev-c swaps +3V3 and GND on J1: following the nets moves the shield end with GND, to pin 1
    d = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert d["cables"][0]["shield_ends"] == [{"to": "fc-J1.1"}] and d["kabelschau"] == 4
    kept = apply_update(doc, [board("fc-rev-c.kicad_pcb")])["document"]
    assert kept["cables"][0]["shield_ends"] == [{"to": "fc-J1.4"}]


def test_a_split_gives_each_network_the_format_of_what_it_holds():
    from kabelschau.assembly import split_networks
    doc = native(shield_ends=[{"to": "A.3", "terminal": "T-1"}])
    doc["connectors"] += [{"id": "C", "style": "s"}, {"id": "D", "style": "s"}]
    doc["topology"]["segments"][0]["network"] = "N1"
    doc["topology"]["segments"].append({"id": "S2", "between": ["C", "D"], "length_mm": 100, "network": "N2"})
    doc["wires"].append({"id": "W9", "from": "C.1", "to": "D.1", "awg": 24, "color": "BU"})
    parts = {p["name"]: p for p in split_networks(doc)}
    assert parts["N1"]["kabelschau"] == 4 and parts["N1"]["cables"][0]["shield_ends"] == [{"to": "A.3", "terminal": "T-1"}]
    assert parts["N2"]["kabelschau"] == 2 and parts["N2"]["cables"] == []


def test_the_system_graph_holds_the_pin_of_a_shield_end_and_joins_it_to_nothing():
    from kabelschau.system import connectivity
    g = connectivity(native(shield_ends=[{"to": "A.3"}]))
    nodes = {n["id"]: n for n in g["nodes"]}
    assert nodes["A.3"]["shields"] == ["W1.s"] and nodes["A.3"]["wires"] == [] and nodes["A.3"]["net"] == "W1.s"
    assert "B.3" not in nodes and nodes["A.1"]["shields"] == []
    net, = [n for n in g["nets"] if n["name"] == "W1.s"]
    assert (net["nodes"], net["wires"], net["shields"]) == (["A.3"], [], ["W1"])
    assert [e["kind"] for e in g["edges"]] == ["wire", "wire"]                      # no edge for the shield


def test_confirmations_the_system_view_and_dnp_do_not_make_a_design_format_4():
    from kabelschau.writer import dump
    from test_kicad import harness
    doc = harness()["document"]
    doc["kabelschau"] = 3
    doc["system_view"] = {"devices": {"fc": [40, 40]}}
    doc["confirmations"] = [{"rule": "net-mismatch", "wires": ["W2"], "fingerprint": "0123abcd0123abcd",
                             "by": "A. Tester", "why": "names differ only", "date": "2026-12-22"}]
    doc["devices"][0]["interfaces"][0]["dnp"] = {"kicad-pcb": True, "kicad-netlist": False}
    assert format_version(doc) == 3
    assert dump(doc).startswith("kabelschau: 3\n")
    assert "format-version" not in [c for c, _ in codes(Design(doc))]
    assert format_version({"kabelschau": 2, "system_view": {"connectors": {"X1": [0, 0]}}, "confirmations": []}) == 2
    # control: one shield end, and it is 4
    doc["cables"] = [{"id": "C1", "shield": True, "shield_ends": [{"to": "fc-J1.4"}]}]
    assert format_version(doc) == 4


def test_a_shield_end_on_a_pin_not_to_be_connected_is_found_and_named():
    doc = native(shield_ends=[{"to": "A.3"}])
    doc["connectors"][0]["electrical"] = [{"pin": 3, "role": "nc"}]
    found = [r for r in Design(doc).risks if r["rule"] == "nc-wired"]
    assert [(r["where"], r["wires"], r["message"]) for r in found] == [
        ("A.3", [], "A pin 3 is not to be connected (declared nc), but shield W1.s is on it. Fix the wiring: this "
                    "cannot be confirmed.")]
    # control: the same pin with no shield end is in no net, and nothing is found
    assert not [r for r in Design(native()).risks if r["rule"] == "nc-wired"]
    # a wire from a pin not to be connected to a splice alone is found, and named, too
    lone = native()
    lone["connectors"][0]["electrical"] = [{"pin": 3, "role": "nc"}]
    lone["splices"] = [{"id": "SP1", "at": "A"}]
    lone["wires"].append({"id": "W9", "from": "A.3", "to": "SP1", "awg": 24, "color": "BK"})
    assert [r["message"] for r in Design(lone).risks if r["rule"] == "nc-wired"] == [
        "A pin 3 is not to be connected (declared nc), but W9 is on it. Fix the wiring: this cannot be confirmed."]


def test_the_editor_fixture_reads_as_written_and_follows_the_revised_board():
    from kabelschau import reader
    from kabelschau.kicad import apply_update
    from test_kicad import board
    text = (Path(__file__).parent / "fixtures" / "editor" / "shield-follow.yaml").read_text(encoding="utf-8")
    doc = reader.load(text)
    assert dump(doc) == text[text.index("kabelschau:"):]                         # web/e2e/format4.e2e.ts opens it
    assert [i for i in Design(doc).issues if i.level == "error"] == []
    d = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert d["cables"][0]["shield_ends"] == [{"to": "fc-J1.1"}] and [w["from"] for w in d["wires"]] == [
        "fc-J1.4", "fc-J1.2", "fc-J1.3", "fc-J1.1"]
