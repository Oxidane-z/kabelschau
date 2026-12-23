"""A board revised after a harness was made from it: what changed, and only what is chosen applied.

tests/fixtures/kicad/fc-rev-c.kicad_pcb is fc with J1 renamed J7 and its +3V3 and GND pins swapped;
sensor-rev-b.kicad_pcb is the sensor with a 3-pin header where J1 was (the same symbol, so the same
uuid) and J2 placed again (a new uuid). Smaller cases are made by changing a board as read.
"""
import copy
import json
from pathlib import Path

import pytest
import yaml

from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.kicad import apply_update, board_harness, compare
from test_kicad import LIBRARY, board, harness, part

ROOT = Path(__file__).resolve().parents[1]


def changes(doc, *boards, **kw):
    c = compare(doc, list(boards), styles=LIBRARY, **kw)
    return c, {ch["id"]: ch for ch in c["changes"]}


def same_json(a, b):
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def test_the_same_board_again_is_no_change():
    doc = harness()["document"]
    c, found = changes(doc, board("fc.kicad_pcb"), board("sensor.kicad_pcb"))
    assert c["ready"] and found == {}
    assert [(i["interface"], i["status"], i["basis"]) for i in c["interfaces"]] == [
        ("fc-J1", "same", "the same KiCad path"), ("sensor-J1", "same", "the same KiCad path")]
    r = apply_update(doc, [board("fc.kicad_pcb"), board("sensor.kicad_pcb")])
    assert r["applied"] == [] and same_json(r["document"], doc)


def test_a_renamed_connector_with_two_pins_swapped():
    doc = harness()["document"]
    before = copy.deepcopy(doc)
    c, found = changes(doc, board("fc-rev-c.kicad_pcb"))
    assert set(found) == {"fc-J1:ref", "fc-J1:moved"}
    ref, moved = found["fc-J1:ref"], found["fc-J1:moved"]
    assert (ref["old"], ref["new"], ref["default"], ref["wires"]) == ("J1", "J7", "accept", [])
    assert moved["default"] == "keep" and moved["options"] == ["keep", "accept", "follow"]
    assert moved["wires"] == ["W1", "W4"]                         # the two wires, and only those
    assert [(p["pin"], p["was"], p["now"]) for p in moved["pins"]] == [("1", "+3V3", "GND"), ("4", "GND", "+3V3")]
    assert {(t["from"], t["to"]) for t in moved["tests"]} == {("fc-J1.1", "sensor-J1.1"), ("fc-J1.4", "sensor-J1.4")}
    assert "+3V3 from pin 1 to 4, GND from pin 4 to 1" in moved["message"]

    kept = apply_update(doc, [board("fc-rev-c.kicad_pcb")])        # the defaults: the rename only
    assert kept["applied"] == ["fc-J1:ref"] and kept["kept"] == ["fc-J1:moved"]
    itf = kept["document"]["devices"][0]["interfaces"][0]
    assert itf["ref"] == "J7" and itf["pins"][0]["net"] == "+3V3"  # the confirmed nets stay what it is checked against
    assert kept["document"]["wires"] == doc["wires"]
    assert kept["document"]["devices"][0]["source"] == doc["devices"][0]["source"]    # not all of it taken
    assert same_json(doc, before)                                  # the design given is left as it was

    taken = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "accept"})
    assert [w["from"] for w in taken["document"]["wires"]] == ["fc-J1.1", "fc-J1.2", "fc-J1.3", "fc-J1.4"]
    assert taken["document"]["devices"][0]["interfaces"][0]["pins"][0]["net"] == "GND"
    assert taken["document"]["devices"][0]["source"]["file"] == "fc-rev-c"

    followed = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})
    d = followed["document"]
    assert [(w["id"], w["from"], w["to"], w.get("signal")) for w in d["wires"]] == [
        ("W1", "fc-J1.4", "sensor-J1.1", "+3V3"), ("W2", "fc-J1.2", "sensor-J1.3", "I2C_SDA"),
        ("W3", "fc-J1.3", "sensor-J1.2", "I2C_SCL"), ("W4", "fc-J1.1", "sensor-J1.4", "GND")]
    assert Design(d).errors == []
    assert compare(d, [board("fc-rev-c.kicad_pcb")])["changes"] == []          # now it is the board


def test_a_pin_gone_and_a_different_part():
    doc = harness()["document"]
    c, found = changes(doc, board("sensor-rev-b.kicad_pcb"))
    assert set(found) == {"sensor-J1:part", "sensor-J1:gone:4"}
    p = found["sensor-J1:part"]
    assert p["new"]["part"] == "BM03B-SRSS-TB(LF)(SN)" and p["housings"][0]["style"] == "jst-sh-03"
    assert "Check that the harness connector sensor-J1" in p["message"]
    gone = found["sensor-J1:gone:4"]
    assert gone["wires"] == ["W4"] and gone["default"] == "keep"

    r = apply_update(doc, [board("sensor-rev-b.kicad_pcb")], decisions={"sensor-J1:gone:4": "accept", "sensor-J1:part": "accept"})
    d = r["document"]
    assert [w["id"] for w in d["wires"]] == ["W1", "W2", "W3", "W4"]           # no wire is removed
    assert d["bindings"][1]["pins"] == {"1": 1, "2": 2, "3": 3}
    assert d["connectors"][1]["style"] == "jst-sh-04"                         # the housing is the person's to change
    issues = Design(d).issues
    assert any(i.code == "unbound-pin" and i.where == "W4" for i in issues)   # the wire on the lost pin is marked
    assert Design(d).errors == []

    unchanged = apply_update(doc, [board("sensor-rev-b.kicad_pcb")], decisions={"sensor-J1:gone:4": "keep", "sensor-J1:part": "keep"})
    assert unchanged["applied"] == [] and same_json(unchanged["document"], doc)


def test_a_connector_placed_again_is_matched_by_what_it_shares():
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    doc = board_harness({"ends": [{"board": fc, "ref": "J2"}, {"board": s, "ref": "J2"}], "pairs": [["3", "2"]]},
                        LIBRARY)["document"]
    c, found = changes(doc, board("sensor-rev-b.kicad_pcb"))
    assert c["devices"][1]["basis"] == "found by its title, Sensor board"         # its one connector's uuid is new
    row = next(i for i in c["interfaces"] if i["interface"] == "sensor-J2")
    assert row["ref"] == "J2" and row["basis"] == "the same reference, footprint and pins (its KiCad path changed)"
    assert list(found) == ["sensor-J2:details"] and "KiCad path" in found["sensor-J2:details"]["message"]
    d = apply_update(doc, [board("sensor-rev-b.kicad_pcb")])["document"]
    assert compare(d, [board("sensor-rev-b.kicad_pcb")])["interfaces"][0]["basis"] == "the same KiCad path"


def test_two_connectors_that_could_be_it_are_the_persons_choice():
    doc = harness()["document"]
    fc = board("fc.kicad_pcb")
    j1 = part(fc, "J1")
    j1["uuid"] = "/a-new-uuid"
    fc["parts"].append(dict(copy.deepcopy(j1), ref="J9", uuid="/another"))
    c, found = changes(doc, fc)
    row = c["interfaces"][0]
    assert not c["ready"] and row["status"] == "choose" and [x["ref"] for x in row["candidates"]] == ["J1", "J9"]
    assert row["candidates"][1]["same"] == ["footprint", "pins"]
    assert apply_update(doc, [fc])["document"] is None                       # nothing until it is chosen
    c, found = changes(doc, fc, links={"interfaces": {"fc-J1": "J9"}})
    assert c["ready"] and c["interfaces"][0]["ref"] == "J9" and set(found) == {"fc-J1:ref", "fc-J1:details"}
    c, found = changes(doc, fc, links={"interfaces": {"fc-J1": ""}})       # not on the board, as chosen
    assert c["ready"] and list(found) == ["fc-J1:gone"] and found["fc-J1:gone"]["wires"] == ["W1", "W2", "W3", "W4"]


def test_a_connector_gone_from_the_board():
    doc = harness()["document"]
    fc = board("fc.kicad_pcb")
    fc["parts"] = [p for p in fc["parts"] if p["ref"] != "J1"]
    c, found = changes(doc, fc)
    assert list(found) == ["fc-J1:gone"] and found["fc-J1:gone"]["default"] == "keep"
    d = apply_update(doc, [fc], decisions={"fc-J1:gone": "accept"})["document"]
    assert [x["id"] for x in d["devices"]] == ["sensor"] and [b["interface"] for b in d["bindings"]] == ["sensor-J1"]
    assert len(d["wires"]) == 4 and [c["id"] for c in d["connectors"]] == ["fc-J1", "sensor-J1"]
    both = apply_update(d, [board("sensor.kicad_pcb", "(kicad_pcb (version 20260206) (generator \"pcbnew\"))")],
                        links={"devices": {"sensor": 0}}, decisions={"sensor-J1:gone": "accept"})["document"]
    assert both["kabelschau"] == 2 and "devices" not in both and "bindings" not in both and Design(both).errors == []


def test_a_net_renamed_and_a_pin_added():
    doc = harness()["document"]
    fc = board("fc.kicad_pcb")
    j1 = part(fc, "J1")
    j1["pins"][1]["net"] = "/SDA"
    j1["pins"].append({"pin": "5", "state": "net", "net": "GND"})
    c, found = changes(doc, fc)
    assert set(found) == {"fc-J1:pin:2", "fc-J1:new:5"}
    assert found["fc-J1:pin:2"]["message"] == "Pin 2 of J1: /SDA, was /I2C_SDA." and found["fc-J1:pin:2"]["wires"] == ["W2"]
    assert found["fc-J1:pin:2"]["options"] == ["keep", "accept"]
    d = apply_update(doc, [fc], decisions={"fc-J1:new:5": "accept", "fc-J1:pin:2": "accept"})["document"]
    assert [p["pin"] for p in d["devices"][0]["interfaces"][0]["pins"]] == ["1", "2", "3", "4", "5"]
    assert d["bindings"][0]["pins"] == {"1": 1, "2": 2, "3": 3, "4": 4}       # a 4-pin housing has no pin 5


def test_a_net_moved_onto_a_wired_pin_cannot_be_followed():
    doc = harness()["document"]
    fc = board("fc.kicad_pcb")
    j1 = part(fc, "J1")
    j1["pins"][0].update(state="none", net=None)
    j1["pins"][1]["net"] = "+3V3"
    c, found = changes(doc, fc)
    moved = found["fc-J1:moved"]
    assert moved["options"] == ["keep", "accept"] and moved["cannot_follow"] == "pin 2 already has W2"
    r = apply_update(doc, [fc], decisions={"fc-J1:moved": "follow"})
    assert r["document"] is None and r["issues"][-1]["code"] == "bad-decision"


def test_a_board_twice_and_two_boards_with_one_reference_are_kept_apart():
    fc = board("fc.kicad_pcb")
    doc = board_harness({"ends": [{"board": fc, "ref": "J1"}, {"board": fc, "ref": "J1"}],
                         "pairs": [[str(n), str(n)] for n in range(1, 5)]}, LIBRARY)["document"]
    c, found = changes(doc, board("fc-rev-c.kicad_pcb"))
    assert [(x["device"], x["board"]) for x in c["devices"]] == [("fc", 0), ("fc-2", 0)]
    assert set(found) == {"fc-J1:ref", "fc-J1:moved", "fc-2-J1:ref", "fc-2-J1:moved"}
    d = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert [(w["from"], w["to"]) for w in d["wires"]][0] == ("fc-J1.4", "fc-2-J1.1")     # only this board's end moved
    assert d["devices"][1]["interfaces"][0]["pins"][0]["net"] == "+3V3"
    assert compare(d, [board("fc-rev-c.kicad_pcb")], links={"devices": {"fc-2": None}})["changes"] == []

    two = harness()["document"]                                    # fc and the sensor both have a J1
    c, found = changes(two, board("fc-rev-c.kicad_pcb"))
    assert [x["board"] for x in c["devices"]] == [0, None] and all(ch["device"] == "fc" for ch in found.values())


def test_the_board_is_found_by_its_file_name_or_chosen():
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    named = lambda b, file: dict(b, source=dict(b["source"], file=file))      # noqa: E731
    doc = board_harness({"ends": [{"board": named(fc, "fc.kicad_pcb"), "ref": "J1"}, {"board": named(s, "sensor.kicad_pcb"), "ref": "J1"}],
                         "pairs": [["1", "1"]]}, LIBRARY)["document"]
    rev = named(board("fc-rev-c.kicad_pcb"), "fc.kicad_pcb")       # the next revision, saved over the file
    c = compare(doc, [board("sensor-rev-b.kicad_pcb"), rev])
    assert [(x["device"], x["board"], x["basis"]) for x in c["devices"]] == [
        ("fc", 1, "found by its file name"), ("sensor", 0, "found by its connectors' KiCad paths (1 of 1)")]
    c = compare(doc, [rev], links={"devices": {"fc": None}})
    assert c["devices"][0]["basis"] == "not compared, as chosen" and c["changes"] == []


def test_a_design_without_boards_has_nothing_to_compare():
    doc = yaml.safe_load((ROOT / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))
    c = compare(doc, [board("fc.kicad_pcb")])
    assert c["changes"] == [] and c["issues"][0]["code"] == "no-boards"


def move_iiia_with_a_board():
    """MOVE-IIIa, with the board that K28 plugs into recorded as a test assumption: the nets on its
    pins are taken from the harness's own signals, not from any board file."""
    doc = yaml.safe_load((ROOT / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))
    signals = {w["from"].split(".")[1]: w["signal"] for w in doc["wires"] if w["from"].startswith("PLSB-4.")}
    assert signals == {"1": "GND", "2": "5V", "3": "SCK", "4": "BCK", "5": "DIN", "6": "LRCK"}
    doc["kabelschau"] = 3
    doc["devices"] = [{"id": "PLSB", "name": "Payload SB", "interfaces": [         # fitted, as a board read now records it
        {"id": "PLSB-J4", "ref": "J4", "uuid": "/0000-plsb-j4", "dnp": {"kicad-pcb": False},
         "pins": [{"pin": p, "net": n} for p, n in signals.items()]}]}]
    doc["bindings"] = [{"interface": "PLSB-J4", "connector": "PLSB-4", "pins": {p: int(p) for p in signals}}]
    new = {"name": "plsb", "title": "Payload SB", "source": {"file": "plsb.kicad_pcb", "format": "kicad-pcb"}, "parts": [
        {"ref": "J4", "value": "", "footprint": "", "part": "", "maker": "", "uuid": "/0000-plsb-j4", "connector": True,
         "why": [], "mechanical": [], "dnp": False,
         "pins": [{"pin": p, "state": "net", "net": {"GND": "5V", "5V": "GND"}.get(n, n)} for p, n in signals.items()]}]}
    return doc, new


def test_5v_and_gnd_swapped_on_the_board_k28_plugs_into():
    doc, new = move_iiia_with_a_board()
    c, found = changes(doc, new)
    assert list(found) == ["PLSB-J4:moved"]
    moved = found["PLSB-J4:moved"]
    assert moved["wires"] == ["K28-1", "K28-2"]                    # the two wires, nothing else of the 241
    assert {t["net"].split("#")[0] for t in moved["tests"]} == {"GND", "5V"}     # GND#2: the second net named GND
    assert [a["wire"] for a in moved["affected"]] == ["K28-1", "K28-2"]
    assert {t["net"].split("#")[0] for a in moved["affected"] for t in a["tests"]} == {"GND", "5V"}
    assert [a["as_wired"]["rule"] for a in moved["affected"]] == ["power-conflict", "power-conflict"]
    assert risky(doc) == []

    kept = apply_update(doc, [new])["document"]                    # by default the confirmed record stays
    assert same_json(kept, doc)
    d = Design(kept)
    assert (len(d.connectors), len(d.segments), len(d.wires), len(split_networks(kept))) == (99, 54, 241, 7)

    taken = apply_update(doc, [new], decisions={"PLSB-J4:moved": "accept"})["document"]
    assert risky(taken) == [("power-conflict", "K28-1"), ("power-conflict", "K28-2")]   # and only those

    followed = apply_update(doc, [new], decisions={"PLSB-J4:moved": "follow"})["document"]
    wires = {w["id"]: w for w in followed["wires"]}
    assert (wires["K28-1"]["from"], wires["K28-2"]["from"]) == ("PLSB-4.2", "PLSB-4.1")
    assert sum(a != b for a, b in zip(doc["wires"], followed["wires"])) == 2
    others = [(a, b) for a, b in zip(doc["wires"], followed["wires"]) if a["id"] not in ("K28-1", "K28-2")]
    assert len(others) == 239 and all(same_json(a, b) for a, b in others)       # field by field
    for a, b in zip(doc["wires"], followed["wires"]):
        if a["id"] in ("K28-1", "K28-2"):
            assert {k for k in a.keys() | b.keys() if a.get(k) != b.get(k)} == {"from"}
    assert Design(followed).errors == [] and risky(followed) == []
    d = Design(followed)
    assert (len(d.connectors), len(d.segments), len(d.wires), len(split_networks(followed))) == (99, 54, 241, 7)


# ---- what a revision does to the wires, end by end -------------------------------------------------

def risky(doc) -> list:
    return [(i.code, i.where) for i in Design(doc).issues if i.code in ("power-conflict", "net-mismatch")]


def coloured() -> dict:
    """The FC to sensor harness with what a shop needs of each wire: a colour, a gauge, and a label."""
    doc = harness()["document"]
    for w, colour in zip(doc["wires"], ("RD", "BU", "YE", "BK")):
        w.update(color=colour, awg=28)
    doc["labels"] = [{"id": "L1", "text": "{wire} {signal}", "where": "W1.from"}, {"id": "L4", "text": "{wire}", "where": "W4.to"}]
    return doc


def test_each_wire_a_change_meets_is_listed_end_by_end():
    c, found = changes(harness()["document"], board("fc-rev-c.kicad_pcb"))
    moved = found["fc-J1:moved"]
    w1, w4 = moved["affected"]
    assert (w1["wire"], w1["signal"], w4["wire"]) == ("W1", "+3V3", "W4")
    assert w1["ends"] == [
        {"end": "from", "at": "fc-J1.1", "device": "fc", "ref": "J7", "pin": "1", "was": "+3V3", "now": "GND",
         "follow": {"at": "fc-J1.4", "pin": "4", "net": "+3V3"}},
        {"end": "to", "at": "sensor-J1.1", "device": "sensor", "ref": "J1", "pin": "1", "was": "+3V3", "now": "+3V3"}]
    assert [(t["from"], t["to"]) for t in w1["tests"]] == [("fc-J1.1", "sensor-J1.1")]
    assert (w1["as_wired"]["rule"], w1["as_wired"]["severity"]) == ("power-conflict", "block")    # kept or taken: W1 as wired
    assert "GND (fc J7 pin 1)" in w1["as_wired"]["message"]
    assert w1["followed"] is None                                  # re-pinned, both ends are on +3V3
    assert w4["ends"][0]["now"] == "+3V3" and w4["as_wired"]["rule"] == "power-conflict"
    assert found["fc-J1:ref"]["affected"] == []                    # a new name meets no wire


def test_keep_keeps_what_was_confirmed_and_the_revision_still_shows():
    doc = harness()["document"]
    kept = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:ref": "accept", "fc-J1:moved": "keep"})["document"]
    itf = kept["devices"][0]["interfaces"][0]
    assert itf["ref"] == "J7"                                      # the name may be taken on its own
    assert [p.get("net") for p in itf["pins"]] == ["+3V3", "/I2C_SDA", "/I2C_SCL", "GND"] and kept["wires"] == doc["wires"]
    assert kept["devices"][0]["source"] == doc["devices"][0]["source"]   # it does not say it is the revised board
    assert risky(kept) == []                                       # it holds, for the board it records
    again, found = changes(kept, board("fc-rev-c.kicad_pcb"))
    assert list(found) == ["fc-J1:moved"]                          # the revision still shows, wire by wire
    assert [(a["wire"], a["as_wired"]["rule"]) for a in found["fc-J1:moved"]["affected"]] == [
        ("W1", "power-conflict"), ("W4", "power-conflict")]


@pytest.mark.parametrize("decisions", [{"fc-J1:moved": "accept"}, {"fc-J1:moved": "accept", "fc-J1:ref": "accept"}])
def test_taken_without_moving_a_wire_the_risks_stay_through_save_reopen_and_compare(decisions):
    from kabelschau import reader
    from kabelschau.writer import dump
    d = apply_update(harness()["document"], [board("fc-rev-c.kicad_pcb")], decisions=decisions)["document"]
    assert risky(d) == [("power-conflict", "W1"), ("power-conflict", "W4")]
    reopened = reader.load(dump(d))
    assert compare(reopened, [board("fc-rev-c.kicad_pcb")])["changes"] == []   # the board has nothing new to say…
    assert risky(reopened) == [("power-conflict", "W1"), ("power-conflict", "W4")]   # …and the wiring still does not fit it


def test_follow_or_moving_the_two_wires_by_hand_clears_the_risks_and_nothing_else_changes():
    doc = coloured()
    before = Design(doc)
    followed = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    by_hand = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "accept"})["document"]
    assert risky(by_hand) == [("power-conflict", "W1"), ("power-conflict", "W4")]
    by_hand["wires"][0]["from"], by_hand["wires"][3]["from"] = "fc-J1.4", "fc-J1.1"
    assert same_json(followed, by_hand)
    after = Design(followed)
    assert risky(followed) == [] and after.errors == []
    assert followed["wires"][1:3] == doc["wires"][1:3]                         # W2 and W3 as they were
    assert [{k: v for k, v in w.items() if k != "from"} for w in followed["wires"]] == [
        {k: v for k, v in w.items() if k != "from"} for w in doc["wires"]]   # ids, colours, gauges, signals
    cut = lambda d: [(r["wire"], r["color"], r["awg"], r["cut_mm"], r["to"], r["to_terminal"]) for r in d.cut_list()]  # noqa: E731
    assert cut(after) == cut(before) and all(r["from_terminal"] == "SSH-003T-P0.2-H" for r in after.cut_list())
    assert after.labels() == before.labels()


def test_a_load_follows_its_net_with_the_wires():
    """A load (calc.py) is fed on a net: where the wires follow the net to another pin, so does it."""
    doc = coloured()
    doc["loads"] = [{"id": "LD1", "supply": ["fc-J1.1", "sensor-J1.1"], "return": ["sensor-J1.4", "fc-J1.4"], "amps": 0.5}]
    way = lambda d: [w["wire"] for w in Design(d).report()["calculations"]["loads"][0]["wires"]]    # noqa: E731
    assert way(doc) == ["W1", "W4"]
    followed = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert followed["loads"] == [dict(doc["loads"][0], supply=["fc-J1.4", "sensor-J1.1"], **{"return": ["sensor-J1.4", "fc-J1.1"]})]
    assert way(followed) == ["W1", "W4"]
    kept = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "accept"})["document"]
    assert kept["loads"] == doc["loads"]                                      # the wires stay, and so does the load


def test_a_net_that_could_go_to_two_pins_is_not_followed():
    doc = harness()["document"]
    fc = board("fc.kicad_pcb")
    j1 = part(fc, "J1")
    for p, net in (("1", "GND"), ("2", "+3V3"), ("3", "+3V3")):   # +3V3 could be on 2 or on 3 now
        next(q for q in j1["pins"] if q["pin"] == p)["net"] = net
    c, found = changes(doc, fc)
    assert sorted(found) == ["fc-J1:pin:1", "fc-J1:pin:2", "fc-J1:pin:3"]   # no move, so nothing to follow
    assert all(ch["options"] == ["keep", "accept"] for ch in found.values())
    assert found["fc-J1:pin:1"]["affected"][0]["as_wired"]["rule"] == "power-conflict"
    assert found["fc-J1:pin:2"]["affected"][0]["as_wired"]["rule"] == "net-mismatch"


@pytest.mark.parametrize("decisions, code", [({"fc-J1:nothing": "accept"}, "bad-decision"),
                                             ({"fc-J1:ref": "follow"}, "bad-decision")])
def test_decisions_that_do_not_fit(decisions, code):
    r = apply_update(harness()["document"], [board("fc-rev-c.kicad_pcb")], decisions=decisions)
    assert r["document"] is None and r["issues"][-1]["code"] == code


# ---- a comparison applied only to what it compared ------------------------------------------------

def fc_rev_d():
    """fc as revised again: rev C's swap of pins 1 and 4, and pins 2 and 3 swapped too."""
    b = board("fc-rev-c.kicad_pcb")
    j7 = next(p for p in b["parts"] if p["ref"] == "J7")
    two, three = (next(q for q in j7["pins"] if q["pin"] == n) for n in ("2", "3"))
    two["net"], three["net"] = three["net"], two["net"]
    return b


def test_a_comparison_names_what_it_compared():
    doc = harness()["document"]
    boards = [board("fc-rev-c.kicad_pcb"), fc_rev_d()]
    first = compare(doc, boards, links={"devices": {"fc": 0}}, styles=LIBRARY)
    again = compare(copy.deepcopy(doc), copy.deepcopy(boards), links={"devices": {"fc": 0}}, styles=LIBRARY)
    second = compare(doc, boards, links={"devices": {"fc": 1}}, styles=LIBRARY)
    assert first["token"] == again["token"] and len(first["token"]) == 64
    assert "fc-J1:moved" in {c["id"] for c in first["changes"]} & {c["id"] for c in second["changes"]}   # one id…
    assert first["token"] != second["token"]                                                            # …two changes

    elsewhere = copy.deepcopy(boards)                      # the same differences, from another version of the file
    elsewhere[0]["source"]["version"] = "20260206"
    assert compare(doc, elsewhere, links={"devices": {"fc": 0}}, styles=LIBRARY)["token"] != first["token"]
    rewired = copy.deepcopy(doc)                           # a wire the change touches, moved since
    rewired["wires"][0]["to"] = "sensor-J1.2"
    rewired["wires"][2]["to"] = "sensor-J1.1"
    assert compare(rewired, boards, links={"devices": {"fc": 0}}, styles=LIBRARY)["token"] != first["token"]


def test_a_decision_made_on_an_older_comparison_is_refused():
    doc = harness()["document"]
    boards = [board("fc-rev-c.kicad_pcb"), fc_rev_d()]
    first = compare(doc, boards, links={"devices": {"fc": 0}}, styles=LIBRARY)
    second = compare(doc, boards, links={"devices": {"fc": 1}}, styles=LIBRARY)
    follow = {"fc-J1:moved": "follow"}
    late = apply_update(doc, boards, {"devices": {"fc": 1}}, follow, LIBRARY, token=first["token"])
    assert late["document"] is None and late["applied"] == []
    assert [i["code"] for i in late["issues"]] == ["stale-comparison"]
    r = apply_update(doc, boards, {"devices": {"fc": 1}}, follow, LIBRARY, token=second["token"])
    assert [w["from"] for w in r["document"]["wires"]] == ["fc-J1.4", "fc-J1.3", "fc-J1.2", "fc-J1.1"]
    assert apply_update(doc, boards, {"devices": {"fc": 1}}, follow, LIBRARY)["document"] == r["document"]  # no token: compared now


def test_the_token_is_the_same_in_every_process():
    import os
    import subprocess
    import sys
    code = ("import json; from test_kicad_update import harness, board, compare, LIBRARY, fc_rev_d; "
            "print(compare(harness()['document'], [board('sensor-rev-b.kicad_pcb'), fc_rev_d()], styles=LIBRARY)['token'])")
    env = dict(os.environ, PYTHONPATH=os.pathsep.join([str(ROOT / "src"), str(ROOT / "tests")]))
    tokens = {subprocess.run([sys.executable, "-c", code], env=dict(env, PYTHONHASHSEED=seed), cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout.strip() for seed in ("1", "2", "3")}
    assert len(tokens) == 1
