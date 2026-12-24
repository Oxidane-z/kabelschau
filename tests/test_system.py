"""One connectivity graph from the boards, the bindings and the wires (src/kabelschau/system.py).

The graph is derived: it is what Design.report()["system"] says, and nothing in a file is written for
it. The two-board harness of test_kicad.py is the small case; MOVE-IIIa (examples/move-iiia) the large
one, with its seven system networks and the board K28 plugs into (test_kicad_update.py).
"""
import copy
import json
import re
from pathlib import Path

import yaml

from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.kicad import board_harness, compare
from kabelschau.system import connectivity, graph, path
from test_kicad import LIBRARY, board, harness
from test_kicad_update import move_iiia_with_a_board

ROOT = Path(__file__).resolve().parents[1]


def by_id(items, key="id"):
    return {x[key]: x for x in items}


def test_a_two_board_harness_as_one_graph():
    g = connectivity(harness()["document"])
    assert [(d["id"], d["name"], d["board"], d["instances"], d["connectors"]) for d in g["devices"]] == [
        ("fc", "Flight computer", "fc", ["fc"], ["fc-J1"]), ("sensor", "Sensor board", "sensor", ["sensor"], ["sensor-J1"])]
    assert g["devices"][0]["interfaces"] == [{"id": "fc-J1", "ref": "J1", "connector": "fc-J1", "pins": 4}]
    assert g["connectors"] == [{"id": "fc-J1", "device": "fc", "interface": "fc-J1", "network": None},
                               {"id": "sensor-J1", "device": "sensor", "interface": "sensor-J1", "network": None}]
    nodes = by_id(g["nodes"])
    assert nodes["fc-J1.2"] == {"id": "fc-J1.2", "kind": "pin", "connector": "fc-J1", "pin": "2", "device": "fc",
                                "interface": "fc-J1", "board_net": "/I2C_SDA", "splice": None, "at": "fc-J1",
                                "network": None, "net": "I2C_SDA", "wires": ["W2"], "shields": [], "mates": [],
                                "board_pin": {"pin": "2", "net": "/I2C_SDA", "function": "Pin_2", "type": "passive"}}
    assert by_id(g["edges"])["W2"] == {"id": "W2", "kind": "wire", "from": "fc-J1.2", "to": "sensor-J1.3", "route": ["S1"], "length_mm": 250,
                                       "cable": None, "signal": "I2C_SDA", "network": None, "net": "I2C_SDA"}
    sda = by_id(g["nets"], "name")["I2C_SDA"]
    assert (sda["nodes"], sda["wires"], sda["devices"]) == (["fc-J1.2", "sensor-J1.3"], ["W2"], ["fc", "sensor"])
    assert [(p["device"], p["pin"], p["net"]) for p in sda["board_pins"]] == [("fc", "2", "/I2C_SDA"), ("sensor", "3", "I2C_SDA")]
    assert g["links"] == [{"id": "device:fc|device:sensor", "between": [{"device": "fc"}, {"device": "sensor"}],
                           "interfaces": ["fc-J1", "sensor-J1"], "connectors": ["fc-J1", "sensor-J1"],
                           "nets": ["+3V3", "I2C_SDA", "I2C_SCL", "GND"], "wires": ["W1", "W2", "W3", "W4"], "mates": []}]
    assert g["tests"][:2] == [{"net": "+3V3", "from": "fc-J1.1", "to": "sensor-J1.1", "expect": "continuity", "probe": "",
                               "wires": ["W1"]},
                              {"net": "I2C_SDA", "from": "fc-J1.2", "to": "sensor-J1.3", "expect": "continuity", "probe": "",
                               "wires": ["W2"]}]
    assert g["networks"] == [] and g["issues"] == []
    assert Design(harness()["document"]).report()["system"] == g          # the same graph, in the report
    json.dumps(g)


def test_a_board_pin_the_harness_meets_without_a_wire_is_a_node_on_no_net():
    g = connectivity(harness(pairs=[["2", "3"]])["document"])
    nodes = by_id(g["nodes"])
    assert [k for k in nodes if k.startswith("fc-J1.")] == ["fc-J1.1", "fc-J1.2", "fc-J1.3", "fc-J1.4"]
    assert (nodes["fc-J1.1"]["wires"], nodes["fc-J1.1"]["net"], nodes["fc-J1.1"]["board_net"]) == ([], None, "+3V3")
    assert [n["name"] for n in g["nets"]] == ["I2C_SDA"]


def three_boards_on_a_splice():
    """fc's J1 to two sensors, each wire of the bus joined at a splice at a branch node."""
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    doc = board_harness({"ends": [{"board": fc, "ref": "J1", "device": "fc"}, {"board": s, "ref": "J1", "device": "sensor-a"}],
                         "pairs": [["4", "4"]], "length_mm": 100}, LIBRARY)["document"]
    other = board_harness({"ends": [{"board": s, "ref": "J1", "device": "sensor-b"}, {"board": fc, "ref": "J2", "device": "fc2"}],
                           "pairs": [["4", "3"]]}, LIBRARY)["document"]
    doc["devices"].append(other["devices"][0])
    doc["bindings"].append(other["bindings"][0])
    doc["connectors"].append({"id": "sensor-b-J1", "model": "4-pin connector", "pincount": 4})
    doc["topology"] = {"nodes": [{"id": "B1"}], "segments": [{"id": "S1", "between": ["fc-J1", "B1"], "length_mm": 100},
                                                              {"id": "S2", "between": ["B1", "sensor-a-J1"], "length_mm": 50},
                                                              {"id": "S3", "between": ["B1", "sensor-b-J1"], "length_mm": 70}]}
    doc["splices"] = [{"id": "SP1", "at": "B1"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.4", "to": "SP1", "signal": "GND"},
                    {"id": "W2", "from": "SP1", "to": "sensor-a-J1.4"}, {"id": "W3", "from": "SP1", "to": "sensor-b-J1.4"}]
    assert Design(doc).errors == []
    return doc


def test_a_splice_joins_three_boards_each_to_each():
    g = connectivity(three_boards_on_a_splice())
    gnd = g["nets"][0]
    assert (gnd["name"], gnd["nodes"], gnd["splices"], gnd["devices"]) == (
        "GND", ["fc-J1.4", "SP1", "sensor-a-J1.4", "sensor-b-J1.4"], ["SP1"], ["fc", "sensor-a", "sensor-b"])
    sp = by_id(g["nodes"])["SP1"]
    assert (sp["kind"], sp["at"], sp["wires"], sp["net"]) == ("splice", "B1", ["W1", "W2", "W3"], "GND")
    assert {l["id"]: l["wires"] for l in g["links"]} == {
        "device:fc|device:sensor-a": ["W1", "W2"], "device:fc|device:sensor-b": ["W1", "W3"],
        "device:sensor-a|device:sensor-b": ["W2", "W3"]}
    assert [(e["id"], e["route"], e["length_mm"]) for e in g["edges"]] == [("W1", ["S1"], 100), ("W2", ["S2"], 50), ("W3", ["S3"], 70)]
    assert [(t["from"], t["to"], t["wires"]) for t in g["tests"] if t["net"]] == [
        ("fc-J1.4", "sensor-a-J1.4", ["W1", "W2"]), ("fc-J1.4", "sensor-b-J1.4", ["W1", "W3"])]   # what each check proves


def test_a_bus_through_one_boards_pin_joins_the_others_to_it_not_to_each_other():
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    doc = board_harness({"ends": [{"board": fc, "ref": "J1", "device": "fc"}, {"board": s, "ref": "J1", "device": "sensor-a"}],
                         "pairs": [["4", "4"]], "length_mm": 100}, LIBRARY)["document"]
    doc["connectors"].append({"id": "sensor-b-J1", "model": "4-pin connector", "pincount": 4})
    doc["topology"]["segments"].append({"id": "S2", "between": ["fc-J1", "sensor-b-J1"], "length_mm": 80})
    doc["wires"].append({"id": "W2", "from": "fc-J1.4", "to": "sensor-b-J1.4"})        # two wires in fc's pin 4
    g = connectivity(doc)
    assert {l["id"]: l["wires"] for l in g["links"]} == {
        "connector:sensor-b-J1|device:fc": ["W2"], "device:fc|device:sensor-a": ["W1"]}
    assert by_id(g["connectors"])["sensor-b-J1"] == {"id": "sensor-b-J1", "device": None, "interface": None, "network": None}
    assert path(g, "sensor-a-J1.4", "sensor-b-J1.4")["wires"] == ["W1", "W2"]          # still one net, through fc


def test_the_wires_along_a_path_and_why_there_is_none():
    g = connectivity(three_boards_on_a_splice())
    assert path(g, "fc-J1.4", "sensor-b-J1.4") == {"from": "fc-J1.4", "to": "sensor-b-J1.4",
                                                   "nodes": ["fc-J1.4", "SP1", "sensor-b-J1.4"], "wires": ["W1", "W3"],
                                                   "mates": [], "issues": []}
    assert path(g, "SP1", "SP1")["nodes"] == ["SP1"] and path(g, "SP1", "SP1")["wires"] == []
    lone = connectivity(harness(pairs=[["2", "3"], ["1", "1"]])["document"])
    none = path(lone, "fc-J1.2", "sensor-J1.1")
    assert (none["wires"], [i["code"] for i in none["issues"]]) == ([], ["no-path"])
    unknown = path(lone, "fc-J1.2", "X9.1")
    assert [(i["code"], i["level"], i["refs"]) for i in unknown["issues"]] == [("unknown-node", "error", ["X9.1"])]


def test_every_net_of_the_test_table_is_a_net_of_the_graph():
    for doc in (harness()["document"], three_boards_on_a_splice(), yaml.safe_load(
            (ROOT / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))):
        d = Design(doc)
        g = graph(d)
        nets = by_id(g["nets"], "name")
        shells = [r for r in d.test_table() if ".shell" in r["from"]]              # points to test, and no pins: on no net of the graph
        assert {r["net"] for r in shells} == ({"K0%d.s" % n for n in (1, 2, 4)} | {"K10.s", "K29.s"} if "cables" in doc else set())
        for row in d.test_table():
            if row["net"] and row not in shells:
                assert row["from"] in nets[row["net"]]["nodes"]
                assert not row["to"] or row["to"] in nets[row["net"]]["nodes"]
        assert sorted(w for n in g["nets"] for w in n["wires"]) == sorted(w["id"] for w in d.wires)
        assert [{k: v for k, v in t.items() if k != "wires"} for t in g["tests"]] == d.test_table()
        for t in g["tests"]:
            if t["expect"] == "continuity":
                of = nets.get(t["net"]) or next(n for n in g["nets"] if t["wires"][0] in n["wires"])     # of a shell: the coax it is on
                assert t["wires"] and set(t["wires"]) <= set(of["wires"])


def test_a_design_with_errors_gives_the_graph_of_what_is_left_and_says_so():
    doc = harness()["document"]
    doc["wires"].append({"id": "W9", "from": "fc-J1.1", "to": "nowhere.1"})
    g = connectivity(doc)
    assert [(i["code"], i["refs"]) for i in g["issues"]] == [("partial-graph", ["W9"])]
    assert "W9" not in by_id(g["edges"])


# ---- MOVE-IIIa ------------------------------------------------------------------------------------

def move_iiia():
    return yaml.safe_load((ROOT / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))


def test_each_of_move_iiias_seven_networks_is_found_with_exactly_its_wires():
    doc = move_iiia()
    g = connectivity(doc)
    projects = {p["name"]: p for p in split_networks(doc)}
    assert len(projects) == 7 and [n["name"] for n in g["networks"]] == sorted(projects)
    for n in g["networks"]:
        p = projects[n["name"]]
        assert n["wires"] == [w["id"] for w in p["wires"]], n["name"]
        assert n["segments"] == [s["id"] for s in p["topology"]["segments"]]
        assert sorted(n["connectors"]) == sorted(c["id"] for c in p["connectors"])
    assert sum(len(n["wires"]) for n in g["networks"]) == len(g["edges"]) == 241
    assert {e["network"] for e in g["edges"]} == set(projects)                  # every wire in one of them
    assert len(g["connectors"]) == 99 and all(c["device"] is None for c in g["connectors"])


def test_the_k28_change_comes_down_to_its_two_wires():
    """The board K28 plugs into, revised with 5V and GND swapped: the board pins the change names lead,
    through the graph, to K28-1 and K28-2, and to nothing else of the 241 wires."""
    doc, new = move_iiia_with_a_board()
    moved = next(c for c in compare(doc, [new])["changes"] if c["kind"] == "moved")
    g = connectivity(doc)
    pins = {p["pin"] for p in moved["pins"]}
    at = [n for n in g["nodes"] if n["interface"] == "PLSB-J4" and n["board_pin"]["pin"] in pins]
    assert [(n["id"], n["board_net"]) for n in at] == [("PLSB-4.1", "GND"), ("PLSB-4.2", "5V")]
    nets = by_id(g["nets"], "name")
    wires = [w for n in at for w in nets[n["net"]]["wires"]]
    assert wires == ["K28-1", "K28-2"] == moved["wires"]
    assert {n["net"].split("#")[0] for n in at} == {"GND", "5V"}               # separate nets named so elsewhere too
    assert by_id(g["devices"])["PLSB"]["connectors"] == ["PLSB-4"]


# ---- the layout of the system view is not connectivity ------------------------------------------

def test_where_the_system_view_puts_things_changes_nothing_derived():
    for doc in (harness()["document"], three_boards_on_a_splice(), move_iiia()):
        laid = copy.deepcopy(doc)
        laid["system_view"] = {"devices": {d["id"]: [40 * i, 60] for i, d in enumerate(doc.get("devices") or [])},
                               "connectors": {c["id"]: [10, 20 * i] for i, c in enumerate(doc["connectors"])}}
        moved = copy.deepcopy(laid)
        moved["system_view"]["connectors"][doc["connectors"][0]["id"]] = [999, -5]
        reports = [json.dumps(Design(d).report(), sort_keys=True) for d in (doc, laid, moved)]
        assert reports[0] == reports[1] == reports[2]
        assert not [i for i in Design(laid).issues if i.code == "unknown-key"]


def test_a_split_keeps_with_each_project_the_places_of_its_own_connectors():
    doc = move_iiia()
    doc["system_view"] = {"connectors": {c["id"]: [i, 0] for i, c in enumerate(doc["connectors"])}}
    parts = split_networks(doc)
    for p in parts:
        assert set(p["system_view"]["connectors"]) == {c["id"] for c in p["connectors"]}
    assert sum(len(p["system_view"]["connectors"]) for p in parts) == 99


def test_the_editors_engine_loads_every_module_the_engine_imports():
    """A module the worker does not write into Pyodide's file system fails only in the browser."""
    worker = (ROOT / "web" / "src" / "engine.worker.ts").read_text(encoding="utf-8")
    loaded = set(re.findall(r"src/kabelschau/(\w+)\.py\?raw", worker))
    assert "system" in loaded
    for name in loaded:
        text = (ROOT / "src" / "kabelschau" / (name + ".py")).read_text(encoding="utf-8")
        named = [x.strip() for line in re.findall(r"^\s*from \. import ([\w, ]+)", text, re.M) for x in line.split(",")]
        for dep in re.findall(r"^\s*from \.(\w+) import", text, re.M) + [x for x in named if (ROOT / "src" / "kabelschau" / (x + ".py")).exists()]:
            assert dep in loaded, "%s imports %s, which the worker does not load" % (name, dep)
