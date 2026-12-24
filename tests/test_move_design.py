"""The whole MOVE-IIIa harness as a version-2 design (examples/move-iiia/harness.yaml)."""
import importlib.util
from collections import Counter
from pathlib import Path

import yaml

from kabelschau import Design
from kabelschau import drawing, render
from kabelschau.assembly import split_networks, summarize
from kabelschau.coax import known

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "examples" / "move-iiia" / "harness.yaml"
BUILDER = ROOT / "tools" / "examples" / "move_iiia.py"


def _doc():
    return yaml.safe_load(HARNESS.read_text(encoding="utf-8"))


def _builder():
    spec = importlib.util.spec_from_file_location("move_iiia", BUILDER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_the_file_is_what_the_builder_makes_of_the_cable_list():
    mod = _builder()
    assert mod.dump(mod.build()) == HARNESS.read_text(encoding="utf-8")


def test_it_has_no_errors_and_waits_only_for_what_the_cable_list_lacks():
    d = Design(_doc())
    assert not d.errors
    assert sorted((i.code, i.where) for i in d.warnings) == [
        # the four coaxes soldered to an antenna: where their shield goes there
        ("coax-shield", "K06"), ("coax-shield", "K07"), ("coax-shield", "K08"), ("coax-shield", "K09"),
        # "RF coax, 50 ohm" does not say which it is, so not whether a connector is made for it
        *(("coax-unchecked", k) for k in ("K01", "K02", "K04", "K06", "K07", "K08", "K09", "K10", "K29")),
        ("no-length", "K03"), ("no-length", "K46"), ("no-length", "K47"),
        # the two pairs of an RS-485 link, of which nothing says that they are twisted
        ("pair-not-twisted", "K27-1"), ("pair-not-twisted", "K27-3"),
        # no insulation diameter is given: said once for each of the four terminals, not for each of 400 pins
        ("terminal-diameter-unknown", "K05-1"), ("terminal-diameter-unknown", "K11-1"),
        ("terminal-diameter-unknown", "K26-1"), ("terminal-diameter-unknown", "K41-1")]
    assert (len(d.connectors), len(d.segments)) == (99, 54)


def test_every_crimped_wire_has_a_gauge_a_terminal_and_a_colour_of_its_own_in_its_cable():
    d = Design(_doc())
    terminals = d.pin_terminals()
    crimped = [w for w in d.wires if any((terminals.get(ep["key"]) or {}).get("part") for ep in (w["_from"], w["_to"]))]
    assert len(crimped) == 190                # all but the RF, soldered and Samtec ends
    for w in crimped:
        assert w.get("awg") and w.get("color"), w["id"]
        for ep in (w["_from"], w["_to"]):
            if ep["key"] in terminals:
                assert terminals[ep["key"]]["part"] and not terminals[ep["key"]]["problem"], ep["key"]
    by_cable = {}
    for w in crimped:
        by_cable.setdefault(w["cable"], []).append(w["color"])
    shared = {c for c, colours in by_cable.items() if len(set(colours)) < len(colours)}
    assert shared == {"K27", "K28"}           # crimped already, in the cable list's own colours


def test_its_nine_coaxial_cables_are_said_to_be_that():
    doc = _doc()
    coax = [c for c in doc["cables"] if c.get("kind") == "coax"]
    assert doc["kabelschau"] == 5 and [c["id"] for c in coax] == ["K01", "K02", "K04", "K06", "K07", "K08", "K09", "K10", "K29"]
    # the cable list names no type of coax, so the design has none that coax.json knows
    assert {(c["type"], c["impedance_ohm"], known(c["type"]) is None) for c in coax} == {("RF coax, 50 ohm", 50, True)}
    assert [r["cable"] for r in Design(doc).report()["cables"] if r["kind"] == "coax"] == [c["id"] for c in coax]
    assert not [w["id"] for w in doc["wires"] if w.get("cable") in {c["id"] for c in coax} and {"awg", "mm2", "color"} & set(w)]


def test_red_and_black_are_only_supply_and_return():
    for w in Design(_doc()).wires:
        if w.get("color") == "BK":
            assert w["signal"] == "GND", w["id"]
        if w.get("color") == "RD":
            assert w["signal"] == "5V", w["id"]


def test_pin_maps_from_the_cable_list_comments():
    wires = {w["id"]: (w["from"], w["to"]) for w in _doc()["wires"]}
    assert wires["K05-1"] == ("UAS-2.1", "CDH-2.5")           # "standard 1 to 5 cable"
    assert wires["K41-3"] == ("BP-1.3", "SPYM-1.4")           # "3 to 4, 4 to 3"
    assert wires["K42-6"] == ("BP-2.6", "SPYP-1.5")           # "5 to 6, 6 to 5"
    assert wires["K22-1"] == ("BB-1.1", "BB2-1.1")            # "1 to 1 cable (not standard)"


def test_the_bill_of_materials_counts_terminals_and_leaves_the_finished_assembly_whole():
    d = Design(_doc())
    bom = d.bom()
    qty = {(r["kind"], r["item"]): r["qty"] for r in bom}
    assert qty[("terminal", "503765-0098")] == 294             # Pico-Lock 1.00, one per populated pin
    assert qty[("terminal", "G125-0020005")] == 44             # CDH's two Gecko housings
    # K25 is a Samtec assembly: its pairs, its grounds and its shield joints come with it
    assert not any(r["kind"] in ("splice",) or r["item"] in ("wire", "twinax, 100 ohm, 34 AWG") for r in bom)
    assert not any(ref.startswith("K25") for r in bom if r["kind"] in ("wire", "cable") for ref in r["refs"])
    assert qty[("connector", "AcceleRate cable, 8 differential pairs")] == 1       # bought once, with both its ends


def test_it_splits_into_its_seven_networks_with_their_labels():
    doc = _doc()
    parts = split_networks(doc)
    assert sorted(p["name"] for p in parts) == ["BP", "Battery", "CDH", "PL SB", "SUS",
                                                "Solar panel Y+", "Solar panel Y-"]
    assert sum(len(p["labels"]) for p in parts) == len(doc["labels"]) == 98
    for p in parts:
        assert not Design(p).errors, p["name"]
    summary = summarize(parts)
    assert not summary["missing"]
    assert sum(n["wires"] for n in summary["networks"]) == len(doc["wires"])


def test_a_prebuilt_cable_of_pairs_is_one_thing_to_buy():
    doc = {
        "kabelschau": 2,
        "styles": [{"id": "arc", "model": "Pairs cable", "pincount": 4, "prebuilt": True}],
        "connectors": [{"id": "A", "style": "arc"}, {"id": "B", "style": "arc"}, {"id": "J", "pincount": 1}],
        "topology": {"segments": [{"id": "S", "between": ["A", "B"], "length_mm": 100},
                                  {"id": "T", "between": ["A", "J"], "length_mm": 50}]},
        "splices": [{"id": "SH1", "at": "A"}, {"id": "SH2", "at": "B"}],
        "cables": [{"id": "P1", "type": "twinax", "pair": True}],
        "wires": [{"from": "A.1", "to": "B.1", "cable": "P1"}, {"from": "A.2", "to": "B.2", "cable": "P1"},
                  {"from": "A.3", "to": "SH1"}, {"from": "B.3", "to": "SH2"}, {"from": "SH1", "to": "SH2"},
                  {"from": "A.4", "to": "J.1", "awg": 28, "color": "RD"}],
    }
    kinds = Counter(r["kind"] for r in Design(doc).bom())
    assert kinds == {"connector": 2, "wire": 1}               # the pigtail to J is still made here


def test_every_colour_the_renderer_knows_is_drawn():
    assert set(render._WIRE_HEX) <= set(drawing.COLORS)
    assert all(drawing.COLORS[k].lower() == render._WIRE_HEX[k].lower()
               for k in ("OL", "LB", "BG", "IV", "SL", "CU", "SN", "SR", "GD"))
