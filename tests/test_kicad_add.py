"""A board added to a harness that has some already (kicad.add_board).

A harness made between two boards gets a third: FC with Sensor A and Sensor B, the two sensors read
from one board file and plugged in by the same J1. Each sensor is a board of its own, with its own
connector, wires and tests, so a change to one leaves the other as it was.
"""
import copy
import json

import pytest

from kabelschau.design import Design
from kabelschau.kicad import add_board, apply_update, board_harness, compare
from kabelschau.system import connectivity
from test_kicad import BAD_LOOKS, LIBRARY, board, complete, ungiven

I2C = [["1", "1"], ["2", "3"], ["3", "2"], ["4", "4"]]      # FC J1 pin, sensor J1 pin: SDA and SCL cross


def fc_and_sensor_a():
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    return board_harness({"boards": [fc, s], "ends": [{"board": 0, "ref": "J1", "housing": "jst-sh-04"},
                                                      {"board": 1, "ref": "J1", "housing": "jst-sh-04", "device": "sensor-a"}],
                          "pairs": I2C, "length_mm": 250}, LIBRARY)["document"]


def sent(doc, spec):
    """As the editor's worker gets it: JSON, nothing shared with the design it was made from."""
    return add_board(json.loads(json.dumps(doc)), json.loads(json.dumps(spec)), LIBRARY)


def with_sensor_b(doc=None, **over):
    spec = dict({"boards": [board("sensor.kicad_pcb")], "end": {"board": 0, "ref": "J1", "housing": "jst-sh-04",
                                                                 "device": "sensor-b", "name": "Sensor B"},
                 "to": "fc-J1", "length_mm": 180, "pairs": [[a, b] for a, b in I2C]}, **over)
    return sent(doc or fc_and_sensor_a(), spec)


def rows_of(doc, wires, pins):
    """What a harness maker gets for these wires and pins: cut rows, end rows and continuity tests. An
    end on a pin of FC that a wire to the other sensor shares is that pin's (FC's), not this sensor's:
    which wires share it is left out here and checked on its own."""
    rep = Design(doc).report()
    return ([r for r in rep["cut_list"] if r["wire"] in wires],
            [r if r["at"] in pins else dict(r, shared=None) for r in rep["ends"] if r["wire"] in wires],
            [r for r in rep["test_table"] if r["from"] in pins or r["to"] in pins])


def shared_at_fc(doc, wires):
    return {r["wire"]: r["shared"] for r in Design(doc).report()["ends"] if r["wire"] in wires and r["at"].startswith("fc-")}


def graph_of(doc, device):
    g = connectivity(doc)
    nodes = [n for n in g["nodes"] if n["device"] == device]
    wires = sorted({w for n in nodes for w in n["wires"]})
    return nodes, [e for e in g["edges"] if e["id"] in wires], [l for l in g["links"] if {"device": device} in l["between"]]


def test_fc_sensor_a_and_sensor_b_from_one_board_file_and_one_j1():
    before = fc_and_sensor_a()
    r = with_sensor_b(before)
    assert [i["code"] for i in r["issues"]] == [] and r["added"] == {
        "device": "sensor-b", "interface": "sensor-b-J1", "connector": "sensor-b-J1", "segment": "S2",
        "wires": ["W5", "W6", "W7", "W8"]}
    doc = r["document"]
    assert [(d["id"], d["name"], [i["id"] for i in d["interfaces"]]) for d in doc["devices"]] == [
        ("fc", "Flight computer", ["fc-J1"]), ("sensor-a", "Sensor board", ["sensor-a-J1"]), ("sensor-b", "Sensor B", ["sensor-b-J1"])]
    a, b = doc["devices"][1], doc["devices"][2]
    assert a["source"] == b["source"] and a["interfaces"][0]["uuid"] == b["interfaces"][0]["uuid"]   # one file, one J1
    assert doc["bindings"][-1] == {"interface": "sensor-b-J1", "connector": "sensor-b-J1", "pins": {"1": 1, "2": 2, "3": 3, "4": 4}}
    assert doc["topology"]["segments"][-1] == {"id": "S2", "between": ["fc-J1", "sensor-b-J1"], "length_mm": 180}
    assert [(w["id"], w["from"], w["to"], w.get("signal")) for w in doc["wires"][4:]] == [
        ("W5", "fc-J1.1", "sensor-b-J1.1", "+3V3"), ("W6", "fc-J1.2", "sensor-b-J1.3", "I2C_SDA"),
        ("W7", "fc-J1.3", "sensor-b-J1.2", "I2C_SCL"), ("W8", "fc-J1.4", "sensor-b-J1.4", "GND")]
    assert doc["connectors"][-1] == {"id": "sensor-b-J1", "style": "jst-sh-04"} and doc["kabelschau"] == 3
    assert Design(doc).errors == []
    assert json.dumps(before, sort_keys=True) == json.dumps(fc_and_sensor_a(), sort_keys=True)     # given, not changed

    g = connectivity(doc)
    assert [(d["id"], d["instances"]) for d in g["devices"]] == [
        ("fc", ["fc"]), ("sensor-a", ["sensor-a", "sensor-b"]), ("sensor-b", ["sensor-a", "sensor-b"])]
    assert {l["id"]: l["wires"] for l in g["links"]} == {"device:fc|device:sensor-a": ["W1", "W2", "W3", "W4"],
                                                       "device:fc|device:sensor-b": ["W5", "W6", "W7", "W8"]}
    # Sensor A's rows are what they were before Sensor B came; at FC, each pin now holds a wire to each
    assert rows_of(doc, {"W1", "W2", "W3", "W4"}, {"sensor-a-J1.%d" % n for n in range(1, 5)}) == rows_of(
        before, {"W1", "W2", "W3", "W4"}, {"sensor-a-J1.%d" % n for n in range(1, 5)})
    assert shared_at_fc(before, {"W1", "W2", "W3", "W4"}) == {"W1": "", "W2": "", "W3": "", "W4": ""}
    assert shared_at_fc(doc, {"W1", "W2", "W3", "W4"}) == {"W1": "W5", "W2": "W6", "W3": "W7", "W4": "W8"}


A_WIRES, A_PINS = {"W1", "W2", "W3", "W4"}, {"sensor-a-J1.%d" % n for n in range(1, 5)}


def test_changing_only_sensor_b_leaves_sensor_a_as_it_was():
    doc = with_sensor_b()["document"]
    a_rows, a_graph = rows_of(doc, A_WIRES, A_PINS), graph_of(doc, "sensor-a")

    # Sensor B's board revised: J1 becomes a 3-pin header. Compared with B alone, every change taken.
    rev = board("sensor-rev-b.kicad_pcb")
    links = {"devices": {"fc": None, "sensor-a": None, "sensor-b": 0}}
    c = compare(doc, [rev], links=links, styles=LIBRARY)
    assert {ch["device"] for ch in c["changes"]} == {"sensor-b"} and c["changes"]
    updated = apply_update(doc, [rev], links=links, styles=LIBRARY, token=c["token"],
                           decisions={ch["id"]: "accept" for ch in c["changes"]})["document"]
    assert updated["bindings"][-1]["pins"] == {"1": 1, "2": 2, "3": 3}                  # B changed
    # B's run made longer, and one of its wires taken out
    updated["topology"]["segments"][1]["length_mm"] = 400
    updated["wires"] = [w for w in updated["wires"] if w["id"] != "W7"]

    assert rows_of(updated, A_WIRES, A_PINS) == a_rows
    assert graph_of(updated, "sensor-a") == a_graph
    assert shared_at_fc(updated, A_WIRES) == {"W1": "W5", "W2": "W6", "W3": "", "W4": "W8"}       # W7 gone from FC's pin 3
    b_cut = rows_of(updated, {"W5"}, set())[0]
    assert b_cut[0]["length_mm"] == 400 and rows_of(doc, {"W5"}, set())[0][0]["length_mm"] == 180


def test_the_same_sensor_board_with_another_connector_is_one_board():
    doc = fc_and_sensor_a()
    r = sent(doc, {"boards": [board("sensor.kicad_pcb")], "end": {"board": 0, "ref": "J2", "device": "sensor-a"},
                   "to": "fc-J1", "pairs": [["4", "2"]], "length_mm": 90})
    assert [(d["id"], [i["id"] for i in d["interfaces"]]) for d in r["document"]["devices"]] == [
        ("fc", ["fc-J1"]), ("sensor-a", ["sensor-a-J1", "sensor-a-J2"])]
    assert [i["code"] for i in r["issues"]] == ["no-housing"]
    assert r["document"]["wires"][-1] == {"id": "W5", "from": "fc-J1.4", "to": "sensor-a-J2.2", "signal": "GND"}


def test_a_new_board_is_named_after_its_design_unless_named():
    doc = fc_and_sensor_a()
    r = sent(doc, {"boards": [board("sensor.kicad_pcb")], "end": {"board": 0, "ref": "J1"}, "to": "fc-J1", "pairs": []})
    assert r["added"]["device"] == "sensor" and r["document"]["devices"][-1]["name"] == "Sensor board"
    again = sent(r["document"], {"boards": [board("sensor.kicad_pcb")], "end": {"board": 0, "ref": "J1"}, "to": "fc-J1", "pairs": []})
    assert (again["added"]["device"], again["added"]["connector"]) == ("sensor-2", "sensor-2-J1")
    assert [i["code"] for i in again["issues"]] == ["no-housing", "no-length"]


def test_the_run_starts_at_a_branch_node():
    doc = fc_and_sensor_a()
    doc["topology"] = {"nodes": [{"id": "B1"}], "segments": [{"id": "S1", "between": ["fc-J1", "B1"], "length_mm": 200},
                                                            {"id": "S2", "between": ["B1", "sensor-a-J1"], "length_mm": 50}]}
    r = with_sensor_b(doc, at="B1")
    assert r["added"]["segment"] == "S3" and r["document"]["topology"]["segments"][-1]["between"] == ["B1", "sensor-b-J1"]
    assert Design(r["document"]).report()["routes"]["W5"] == ["S1", "S3"]


@pytest.mark.parametrize("change, words", [
    ({"to": "nowhere"}, "not a connector of the design"),
    ({"at": "nowhere"}, "not a connector or a branch node"),
    ({"end": {"board": 0, "ref": "J9"}}, "not a part of the board"),
    ({"end": {"board": 3, "ref": "J1"}}, "not in the list of boards"),
    ({"end": {"board": 0, "ref": "J1", "device": "sensor-a"}}, "in the harness already, as sensor-a-J1"),
    ({"end": {"board": 0, "ref": "J1", "device": "fc"}}, "it is another board"),
    ({"pairs": [["5", "1"]]}, "fc-J1 has no pin 5"),
    ({"pairs": [["1", "9"]]}, "J1 has no pin 9"),
    ({"pairs": [["1", "1"], ["2", "1"]]}, "in two pairs"),
    ({"end": {"board": 0, "ref": "J1", "housing": "no-such"}}, "not in the library"),
])
def test_what_cannot_be_added(change, words):
    r = with_sensor_b(**change)
    assert r["document"] is None and r["added"] is None and words in r["issues"][-1]["message"]


def test_the_new_wires_take_the_gauge_the_insulation_and_colours_given():
    before = complete(fc_and_sensor_a())
    r = with_sensor_b(before, pairs=[p + [{"awg": 28, "od_mm": 0.6, "color": c}] for p, c in zip(I2C, ("RD", "BU", "YE", "BK"))])
    assert r["issues"] == [] and ungiven(r["document"]) == [] and Design(r["document"]).errors == []
    assert r["document"]["wires"][:4] == before["wires"]
    assert [(w["awg"], w["od_mm"], w["color"]) for w in r["document"]["wires"][4:]] == [(28, 0.6, "RD"), (28, 0.6, "BU"), (28, 0.6, "YE"), (28, 0.6, "BK")]
    unknown = lambda doc: [i.item["wires"] for i in Design(doc).issues if i.code == "terminal-diameter-unknown"]          # noqa: E731
    assert unknown(r["document"]) == [["W1", "W2", "W3", "W4"]]          # those the harness had, of which nothing was said
    without = with_sensor_b(before, pairs=[p + [{"awg": 28}] for p in I2C])["document"]
    assert unknown(without) == [["W1", "W5", "W2", "W6", "W3", "W7", "W4", "W8"]]


def test_with_no_gauge_or_colour_given_the_new_wires_have_none():
    """Control: the same as before there was anything to give, and the checks ask for it."""
    doc = with_sensor_b(length_mm=None)["document"]
    assert doc["wires"][4:] == [
        {"id": "W5", "from": "fc-J1.1", "to": "sensor-b-J1.1", "signal": "+3V3"}, {"id": "W6", "from": "fc-J1.2", "to": "sensor-b-J1.3", "signal": "I2C_SDA"},
        {"id": "W7", "from": "fc-J1.3", "to": "sensor-b-J1.2", "signal": "I2C_SCL"}, {"id": "W8", "from": "fc-J1.4", "to": "sensor-b-J1.4", "signal": "GND"}]
    assert set(ungiven(doc)) == {"terminal-needs-gauge", "incomplete-wire", "no-length"}
    assert with_sensor_b(length_mm=None, pairs=[p + [{"od_mm": None}] for p in I2C])["document"] == doc


@pytest.mark.parametrize("look, code", BAD_LOOKS)
def test_a_gauge_or_colour_that_is_none_adds_no_board(look, code):
    r = with_sensor_b(pairs=[I2C[0], I2C[1] + [look]])
    assert r["document"] is None and r["added"] is None and [(i["level"], i["code"]) for i in r["issues"]] == [("error", code)]
    assert "report this" not in r["issues"][0]["message"]


def test_a_gauge_is_refused_for_the_connector_it_is_wired_to_as_well():
    """The new end is a plain connector; the harness connector's terminals take AWG 28 to 32."""
    r = with_sensor_b(end={"board": 0, "ref": "J1", "device": "sensor-b"}, pairs=[["1", "1", {"awg": 22}]])
    assert r["document"] is None and r["issues"][-1]["code"] == "no-terminal-for-gauge" and "fc-J1.1" in r["issues"][-1]["message"]
    thick = with_sensor_b(complete(fc_and_sensor_a()), end={"board": 0, "ref": "J1", "device": "sensor-b"}, pairs=[["1", "1", {"awg": 28, "od_mm": 0.9}]])
    assert thick["document"] is None and thick["issues"][-1]["code"] == "no-terminal-for-diameter" and "fc-J1.1" in thick["issues"][-1]["message"]


def test_a_design_with_errors_gets_no_board():
    doc = fc_and_sensor_a()
    doc["wires"].append({"id": "W9", "from": "fc-J1.1", "to": "nowhere.1"})
    r = with_sensor_b(doc)
    assert r["document"] is None and r["issues"][-1]["code"] == "design-errors"


def test_new_ids_never_take_one_used_before():
    doc = fc_and_sensor_a()
    doc["wires"][0]["id"] = "W12"
    doc["topology"]["segments"][0]["id"] = "S7"
    doc["connectors"].append({"id": "sensor-b-J1", "pincount": 2, "pos": [0, 0]})       # a connector of that name already
    doc["topology"]["segments"].append({"id": "S8", "between": ["fc-J1", "sensor-b-J1"], "length_mm": 10})
    r = with_sensor_b(doc, pairs=[["1", "1"]])
    assert (r["added"]["connector"], r["added"]["segment"], r["added"]["wires"]) == ("sensor-b-J1-2", "S9", ["W13"])
    assert r["document"]["connectors"][-2]["pos"] == [0, 0]                            # the rest kept as it was


def test_new_ids_are_not_those_of_items_that_have_gone():
    """A confirmation still names W20, which was deleted, and the editor knows that there was an S9."""
    doc = fc_and_sensor_a()
    kept = with_sensor_b(doc, pairs=[["1", "1"]])["added"]
    doc["confirmations"] = [{"rule": "net-mismatch", "wires": ["W20"], "fingerprint": "0" * 16, "by": "A. Tester", "why": "old"}]
    r = with_sensor_b(doc, pairs=[["1", "1"]], last={"S": 9})
    assert (r["added"]["segment"], r["added"]["wires"]) == ("S10", ["W21"])
    assert (kept["segment"], kept["wires"]) == ("S2", ["W5"])                          # control: with nothing gone, the next ones
