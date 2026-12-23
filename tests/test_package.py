"""The tables a manufacturing package is made of (web/src/package.ts writes the files): a finished cable
assembly bought once and never cut, plugs traced to their cavities, isolation from the graph the
continuity checks come from, and what a design changed against an earlier one."""
import csv
import io
import json

import pytest

from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.drawing import draw
from kabelschau.kicad import apply_update
from kabelschau.writer import dump
from test_design import _bom_doc
from test_kicad import harness
from test_kicad_update import move_iiia_with_a_board
from test_rules import accepted
from test_shield_ends import native as shielded


def assembly(**second) -> dict:
    """A finished cable of two wires between A and B, and a wire made here from A's end to J."""
    return {"kabelschau": 2, "name": "bought",
            "styles": [{"id": "fin", "model": "Finished cable", "maker": "Acme", "part": "FC-2", "pincount": 3, "prebuilt": True},
                       {"id": "far", "model": "Its other end", "maker": "Acme", "part": "FC-2", "pincount": 3, "prebuilt": True, **second}],
            "connectors": [{"id": "A", "style": "fin"}, {"id": "B", "style": "far" if second else "fin"}, {"id": "J", "pincount": 1}],
            "topology": {"segments": [{"id": "S", "between": ["A", "B"], "length_mm": 300}, {"id": "T", "between": ["A", "J"], "length_mm": 50}]},
            "cables": [{"id": "P", "type": "inside"}],
            "wires": [{"id": "I1", "from": "A.1", "to": "B.1", "cable": "P"}, {"id": "I2", "from": "A.2", "to": "B.2", "cable": "P"},
                      {"id": "W1", "from": "A.3", "to": "J.1", "awg": 28, "color": "RD"}]}


def cli(tmp_path, capsys, command: str, doc: dict) -> list:
    path = tmp_path / "d.yaml"
    path.write_text(dump(doc), encoding="utf-8")
    capsys.readouterr()
    assert main([command, str(path)]) == 0
    return list(csv.DictReader(io.StringIO(capsys.readouterr().out)))


# ---- a finished cable assembly ---------------------------------------------------------------------

@pytest.mark.parametrize("second", [{}, {"model": "Its other end"}])
def test_an_assembly_is_bought_once_whatever_its_two_ends_are_called(second):
    rows = [r for r in Design(assembly(**second)).bom() if "A" in r["refs"]]
    assert [(r["qty"], r["part"], r["refs"]) for r in rows] == [(1, "FC-2", ["A", "B"])]
    assert "A to B, 300 mm" in rows[0]["note"]


def test_two_assemblies_are_two_and_a_loose_end_is_one():
    doc = assembly()
    doc["connectors"] += [{"id": "C", "style": "fin"}, {"id": "D", "style": "fin"}, {"id": "E", "style": "fin"}]
    doc["topology"]["segments"] += [{"id": "U", "between": ["C", "D"]}, {"id": "V", "between": ["A", "E"], "length_mm": 5}]
    doc["wires"] += [{"id": "I3", "from": "C.1", "to": "D.1"}]
    row = next(r for r in Design(doc).bom() if r["part"] == "FC-2")
    assert row["qty"] == 3 and row["refs"] == ["A", "B", "C", "D", "E"]
    assert "C to D, length not given" in row["note"]


def test_the_wires_inside_an_assembly_are_not_cut_crimped_or_added_up(tmp_path, capsys):
    d = Design(assembly())
    assert [r["wire"] for r in d.cut_list()] == ["I1", "I2", "W1"] and d.report()["cut_cables"] == []      # still known
    assert [r["wire"] for r in cli(tmp_path, capsys, "cutlist", assembly())] == ["W1"]
    assert [(r["wire"], r["at"]) for r in cli(tmp_path, capsys, "ends", assembly())] == [("W1", "A.3"), ("W1", "J.1")]
    svg = draw(d)
    assert ">I1</text>" in svg.split("CUT LIST")[0] and ">I1</text>" not in svg.split("CUT LIST")[1]


# ---- the ends, and what is tested ------------------------------------------------------------------

def test_each_plug_is_traced_to_its_cavity(tmp_path, capsys):
    d = Design(_bom_doc())
    assert [(p["at"], p["plug"]) for p in d.plugs()] == [("A.4", "P-1"), ("B.4", "P-1")]
    bom = next(r for r in d.bom() if r["kind"] == "cavity plug")
    assert (bom["qty"], bom["refs"]) == (2, ["A.4", "B.4"])
    rows = cli(tmp_path, capsys, "ends", _bom_doc())
    assert [(r["at"], r["plug"], r["wire"]) for r in rows if r["end"] == "plug"] == [("A.4", "P-1", ""), ("B.4", "P-1", "")]
    terminals = {(r["at"], r["terminal"]) for r in rows if r["terminal"]}             # one terminal to a pin
    assert len(terminals) == sum(r["qty"] for r in d.bom() if r["kind"] == "terminal")


def test_every_net_is_checked_against_the_rest_once_not_pair_by_pair(tmp_path, capsys):
    d = Design(_bom_doc())
    nets = [n for n in d.nets() if len(n["pins"]) > 1]
    assert d.isolation() == [{"net": n["name"], "from": n["pins"][0], "to": "", "expect": "isolated", "probe": ""} for n in nets]
    # every net and every empty pin stands alone in one row: isolated, or open as before
    alone = [r["from"] for r in d.test_table() if r["expect"] == "open"] + [r["from"] for r in d.isolation()]
    assert len(alone) == len(set(alone)) == len(d.nets()) + 3
    assert {r["expect"] for r in d.test_table()} == {"continuity", "open"}             # as its readers know it
    assert cli(tmp_path, capsys, "testtable", _bom_doc()) == d.test_table() + d.isolation()


def test_a_net_from_a_pin_to_a_loose_end_is_checked_against_the_rest_too():
    d = Design({"kabelschau": 2, "connectors": [{"id": "A", "pincount": 1}], "loose_ends": [{"id": "L1", "at": "N"}, {"id": "L2", "at": "N"}],
                "topology": {"nodes": [{"id": "N"}], "segments": [{"id": "S", "between": ["A", "N"], "length_mm": 10}]},
                "wires": [{"id": "W1", "from": "A.1", "to": "L1"}, {"id": "W2", "from": "L2", "to": "L1"}]})
    assert [(r["from"], r["expect"]) for r in d.isolation()] == [("A.1", "isolated")]


def test_a_shield_held_at_one_end_is_open_there_and_nowhere_else():
    d = Design(shielded())
    assert not [r for r in d.test_table() + d.isolation() if "W1.s" == r["net"] and r["expect"] != "open"]
    assert not [r for r in d.isolation() if r["from"] == "B.3"]


def test_the_report_holds_every_table():
    rep = Design(_bom_doc()).report()
    assert rep["plugs"] and rep["isolation"]
    json.dumps(rep)


# ---- what changed ----------------------------------------------------------------------------------

def followed() -> dict:
    from test_kicad import board
    return apply_update(harness()["document"], [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]


def changes(before, after):
    from kabelschau.changes import changes as made
    out = made(before, after)
    json.dumps(out)
    return out


def test_nothing_changed_is_said_as_nothing():
    doc = harness()["document"]
    c = changes(doc, doc)
    assert c["same"] and (c["wires"], c["pins"], c["tests"], c["items"], c["bom"]) == ([], [], [], [], [])


def test_a_board_taken_as_it_is_changes_what_the_pins_meet():
    c = changes(harness()["document"], accepted())
    assert [(p["pin"], p["fields"], p["wires"]) for p in c["pins"]] == [
        ("fc-J1.1", ["board_net"], ["W1"]), ("fc-J1.4", ["board_net"], ["W4"])]
    assert c["pins"][0]["values"] == [{"field": "board_net", "before": "+3V3", "after": "GND"}]
    assert {f for w in c["wires"] for f in w["fields"]} == {"from_board"}       # no end moved


def test_the_wires_moved_with_it_are_named_with_the_checks_to_make_again():
    c = changes(harness()["document"], followed())
    moved = {w["wire"]: next(v for v in w["values"] if v["field"] == "from") for w in c["wires"] if "from" in w["fields"]}
    assert moved == {"W1": {"field": "from", "before": "fc-J1.1", "after": "fc-J1.4"}, "W4": {"field": "from", "before": "fc-J1.4", "after": "fc-J1.1"}}
    assert {w["wire"]: w["fields"] for w in c["wires"] if w["wire"] not in moved} == {     # J1 of the board is J7 now
        "W2": ["from_board"], "W3": ["from_board"]}
    assert {p["pin"]: p["fields"] for p in c["pins"]} == {       # each end of both wires: what the pin meets, or where it leads
        "fc-J1.1": ["signal", "on", "to", "board_net"], "fc-J1.4": ["signal", "on", "to", "board_net"],
        "sensor-J1.1": ["to"], "sensor-J1.4": ["to"]}
    gone = {(t["from"], t["to"]) for t in c["tests"] if t["change"] == "removed" and t["expect"] == "continuity"}
    new = {(t["from"], t["to"]) for t in c["tests"] if t["change"] == "added" and t["expect"] == "continuity"}
    assert gone == {("fc-J1.1", "sensor-J1.1"), ("fc-J1.4", "sensor-J1.4")}
    assert new == {("fc-J1.4", "sensor-J1.1"), ("fc-J1.1", "sensor-J1.4")}
    assert {w for t in c["tests"] if t["change"] != "repeat" for w in t["wires"]} == {"W1", "W4"}
    assert {(t["expect"], t["from"]) for t in c["tests"] if t["change"] == "repeat" and "W1" in t["wires"]} == {("isolated", "fc-J1.4")}


def test_k28_revised_names_its_two_wires_and_their_checks_and_nothing_else_of_the_241():
    doc, new = move_iiia_with_a_board()
    after = apply_update(doc, [new], decisions={"PLSB-J4:moved": "follow"})["document"]
    c = changes(doc, after)
    assert [w["wire"] for w in c["wires"]] == ["K28-1", "K28-2"]
    assert {p["pin"] for p in c["pins"]} == {"PLSB-4.1", "PLSB-4.2", "SSTV-2.5", "SSTV-2.6"}      # and their far ends
    assert c["tests"] and all(set(t["wires"]) <= {"K28-1", "K28-2"} for t in c["tests"])


def test_a_length_changed_asks_for_the_same_checks_again():
    before, after = _bom_doc(), _bom_doc()
    after["wires"][0]["extra_mm"] = 20
    c = changes(before, after)
    assert [(w["wire"], [v["field"] for v in w["values"]]) for w in c["wires"]] == [("W1", ["cut_mm", "extra_mm"])]
    assert [(t["change"], t["expect"], t["wires"]) for t in c["tests"]] == [("repeat", "continuity", ["W1"]), ("repeat", "isolated", ["W1"])]


def test_a_net_nobody_named_is_not_a_change_when_only_its_number_moved():
    before = {"kabelschau": 2, "connectors": [{"id": "A", "pincount": 3}, {"id": "B", "pincount": 3}],
              "topology": {"segments": [{"id": "S", "between": ["A", "B"], "length_mm": 10}]},
              "wires": [{"id": "W1", "from": "A.1", "to": "B.1"}, {"id": "W2", "from": "A.2", "to": "B.2"}]}
    after = dict(before, wires=[{"id": "W0", "from": "A.3", "to": "B.3"}] + before["wires"])      # net-1 is now net-2
    c = changes(before, after)
    assert [w["wire"] for w in c["wires"]] == ["W0"] and {p["pin"] for p in c["pins"]} == {"A.3", "B.3"}
    assert {tuple(t["wires"]) for t in c["tests"] if t["change"] == "added"} == {("W0",)}
