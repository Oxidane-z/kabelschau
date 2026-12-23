"""Wire ends that go to no pin (``loose_ends: [{id, at, finish, strip_mm, goes_to}]``): a deliberate
loose end, named by its id as a splice is, held at a node so that its run has a length. It takes no
terminal, housing or seal, the bill of materials counts nothing for it, and what is not said of it is
shown as not given. An end that is missing or misspelt stays an error."""
import copy
import json
from pathlib import Path

import pytest

from kabelschau.assembly import split_networks
from kabelschau.design import Design, format_version
from kabelschau.reader import load
from kabelschau.wireviz import export_wireviz, import_wireviz
from kabelschau.writer import dump


def lead(*loose, wires=(), **extra):
    """J1.1 -> LE1 and J1.2 -> J2.1; the loose end hangs at the node E, 200 mm from J1."""
    doc = {"kabelschau": 2, "name": "lead",
           "styles": [{"id": "h2", "pincount": 2, "terminal": "T-1", "seal": "SE-1", "plug": "PL-1", "strip_mm": 3}],
           "connectors": [{"id": "J1", "style": "h2"}, {"id": "J2", "style": "h2"}],
           "topology": {"nodes": [{"id": "E"}],
                        "segments": [{"id": "S1", "between": ["J1", "E"], "length_mm": 200},
                                     {"id": "S2", "between": ["J1", "J2"], "length_mm": 500}]},
           "loose_ends": list(loose) or [{"id": "LE1", "at": "E", "finish": "tinned", "strip_mm": 5}],
           "wires": [{"id": "W1", "from": "J1.1", "to": "LE1", "awg": 24, "color": "RD", "signal": "BAT"},
                     {"id": "W2", "from": "J1.2", "to": "J2.1", "awg": 24, "color": "BK"}] + list(wires)}
    doc.update(extra)
    return doc


def codes(d):
    return [(i.code, i.where) for i in d.issues]


def test_a_loose_end_is_an_end_with_no_pin_and_takes_no_terminal():
    d = Design(lead())
    assert codes(d) == []
    assert d.wire_length(d.wires[0]) == 200 and d.segment_load()["S1"] == ["W1"]
    row = next(r for r in d.ends() if r["at"] == "LE1")
    assert row == {"wire": "W1", "end": "to", "at": "LE1", "signal": "BAT", "color": "RD", "awg": 24, "mm2": None,
                   "gauge": "AWG 24", "terminal": "", "seal": "", "strip_mm": 5, "shared": "",
                   "kind": "loose", "finish": "tinned", "goes_to": ""}
    assert sorted(d.pin_terminals()) == ["J1.1", "J1.2", "J2.1"] and d.double_crimps() == {}
    assert d.populated() == {"J1": ["1", "2"], "J2": ["1"]}
    # control: the bill of materials is that of the same harness with nothing said of the end, and no
    # row of it names the loose end or its node
    bom = {b["item"]: b["qty"] for b in d.bom()}
    assert bom["T-1"] == bom["SE-1"] == 3 and bom["PL-1"] == 1 and bom["AWG 24 RD"] == 200
    assert not {"LE1", "E"} & {r for b in d.bom() for r in b["refs"]} and "splice" not in {b["kind"] for b in d.bom()}
    # the ends at pins say so
    assert {(r["at"], r["kind"], r["finish"]) for r in d.ends() if r["at"] != "LE1"} == {
        ("J1.1", "pin", ""), ("J1.2", "pin", ""), ("J2.1", "pin", "")}


def test_an_allowance_is_added_at_a_loose_end_as_at_any_other_and_its_strip_length_is_not():
    d = Design(lead(allowance={"per_end_mm": 10}))
    assert [r["cut_mm"] for r in d.cut_list()] == [220, 520]


@pytest.mark.parametrize("to, why", [
    ("", "missing"), ("LE2", "neither"), ("E", "LE"), ("J1", "CONNECTOR.PIN"),
])
def test_an_end_that_is_missing_or_misspelt_stays_an_error(to, why):
    doc = lead()
    doc["wires"][0]["to"] = to
    d = Design(doc)
    assert ("bad-endpoint", "W1") in codes(d) and not d.release()["formal"]
    assert why in next(i.message for i in d.issues if i.code == "bad-endpoint")


@pytest.mark.parametrize("loose, code, why", [
    ({"id": "LE1", "at": "X"}, "unknown-node", "existing node"),
    ({"id": "J1", "at": "E"}, "duplicate-id", "already used"),
    ({"id": "LE1", "at": "E", "finish": "shiny"}, "bad-loose-end", "'shiny'"),
    ({"id": "LE1", "at": "E", "strip_mm": -1}, "bad-loose-end", "strip_mm"),
    ({"id": "LE1", "at": "E", "finish": "cut", "strip_mm": 4}, "bad-loose-end", "cut"),
    ({"id": "LE1", "at": "E", "finish": "insulated", "strip_mm": 4}, "bad-loose-end", "insulated"),
])
def test_what_a_loose_end_cannot_be(loose, code, why):
    d = Design(lead(loose))
    found = [i for i in d.issues if i.code == code]
    assert found and found[0].level == "error" and why in found[0].message


def test_a_loose_end_is_the_end_of_one_wire():
    two = Design(lead(wires=[{"id": "W3", "from": "J2.2", "to": "LE1", "awg": 24, "color": "BU"}]))
    assert ("bad-loose-end", "LE1") in codes(two)
    assert "W1 and W3" in next(i.message for i in two.issues if i.code == "bad-loose-end")
    none = Design(lead({"id": "LE1", "at": "E"}, {"id": "LE2", "at": "E"}))
    assert codes(none) == [("idle-loose-end", "LE2")] and not none.errors


def test_what_is_not_said_of_a_loose_end_is_shown_as_not_given():
    d = Design(lead({"id": "LE1", "at": "E"}))
    row = next(r for r in d.ends() if r["at"] == "LE1")
    assert (row["finish"], row["strip_mm"], row["terminal"]) == ("not given", None, "")
    # the housing's own strip length is that of its terminals, never of the loose end
    assert next(r for r in d.ends() if r["at"] == "J1.1")["strip_mm"] == 3
    soldered = Design(lead({"id": "LE1", "at": "E", "finish": "soldered", "goes_to": "cell 1 +"}))
    row = next(r for r in soldered.ends() if r["at"] == "LE1")
    assert (row["finish"], row["goes_to"], row["strip_mm"]) == ("soldered", "cell 1 +", None)


def test_the_tester_reaches_a_loose_end_by_hand_and_no_pin_is_invented_for_it():
    d = Design(lead())
    net = d.nets()[0]
    assert (net["pins"], net["splices"], net["loose"]) == (["J1.1"], [], ["LE1"])
    rows = d.test_table()
    assert rows[0] == {"net": "BAT", "from": "J1.1", "to": "LE1", "expect": "continuity",
                       "probe": "LE1 by hand: tinned, 5 mm bare"}
    assert [r["probe"] for r in rows[1:]] == ["", ""] and [r["expect"] for r in rows[1:]] == ["continuity", "open"]

    def probe(**loose):
        return Design(lead(dict({"id": "LE1", "at": "E"}, **loose))).test_table()[0]["probe"]
    assert probe() == "LE1 by hand: finish not given"
    assert probe(finish="cut") == "LE1 by hand: cut, no bare conductor to touch"
    assert probe(finish="soldered", goes_to="cell 1 +") == "LE1 by hand: soldered, goes to cell 1 +"


def test_two_loose_ends_at_one_place_are_two_conductors_and_a_wire_may_have_two():
    d = Design(lead({"id": "LE1", "at": "E"}, {"id": "LE2", "at": "E"}, {"id": "LE3", "at": "J2"},
                    wires=[{"id": "W3", "from": "LE2", "to": "LE3", "awg": 24, "color": "BU"}]))
    assert codes(d) == []
    assert [(n["pins"], n["loose"]) for n in d.nets()] == [(["J1.1"], ["LE1"]), (["J1.2", "J2.1"], []), ([], ["LE2", "LE3"])]
    assert d.wire_length(d.wires[2]) == 700
    assert [(r["from"], r["to"]) for r in d.test_table() if r["expect"] == "continuity"] == [
        ("J1.1", "LE1"), ("J1.2", "J2.1"), ("LE2", "LE3")]


def test_the_shield_of_a_cable_may_end_loose():
    doc = lead(cables=[{"id": "C1", "type": "2x0.25", "shield": True, "shield_ends": [{"to": "LE2"}]}], kabelschau=4)
    doc["loose_ends"].append({"id": "LE2", "at": "E", "finish": "tinned", "strip_mm": 10})
    doc["wires"][0].update(cable="C1", core=1)
    d = Design(doc)
    assert codes(d) == []
    row = next(r for r in d.ends() if r["wire"] == "C1.s")
    assert (row["at"], row["kind"], row["finish"], row["strip_mm"]) == ("LE2", "loose", "tinned", 10)
    assert "LE2" not in d.pin_terminals()


def test_an_older_reader_refuses_a_wire_on_a_loose_end_so_the_version_is_not_raised():
    """What an older Kabelschau does with the section: it does not know it, so it is not there for its
    wires to end on. That is an error on each wire, and the design is not for manufacture: nothing is
    lost silently, and the format number stays what the rest of the design needs."""
    doc = lead()
    assert format_version(doc) == 2 and codes(Design(doc)) == []
    older = Design({k: v for k, v in doc.items() if k != "loose_ends"})
    assert codes(older)[0] == ("bad-endpoint", "W1") and older.errors and not older.release()["formal"]
    assert not [w for w in older.wires if w["id"] == "W1"]           # left out, not read as something else


def test_it_reads_back_as_written_after_the_splices():
    doc = lead(splices=[])
    text = dump(doc)
    assert load(text) == json.loads(json.dumps(doc))
    assert text.index("splices:") < text.index("loose_ends:") < text.index("wires:")
    assert "  - {id: LE1, at: E, finish: tinned, strip_mm: 5}" in text
    # an id that reads as a number stays text, and a strip length written as text is read as a number
    back = load("loose_ends:\n  - {id: 001, at: E, strip_mm: '5', goes_to: 12}\n")
    assert back["loose_ends"] == [{"id": "001", "at": "E", "strip_mm": 5, "goes_to": "12"}]


def test_a_misspelt_field_of_a_loose_end_is_named():
    d = Design(lead({"id": "LE1", "at": "E", "strip_m": 5}))
    assert codes(d) == [("unknown-key", "LE1")]


def test_the_system_graph_and_the_electrical_rules_take_it_as_an_end_with_no_pin():
    doc = lead(connectors=[{"id": "J1", "style": "h2", "electrical": [{"pin": "1", "role": "supply-out", "volts": [5, 5]}]},
                           {"id": "J2", "style": "h2"}])
    d = Design(doc)
    g = d.system()
    node = next(n for n in g["nodes"] if n["id"] == "LE1")
    assert {k: node[k] for k in ("kind", "connector", "pin", "device", "board_pin", "splice", "at", "wires", "net")} == {
        "kind": "loose", "connector": None, "pin": None, "device": None, "board_pin": None, "splice": None, "at": "E",
        "wires": ["W1"], "net": "BAT"}
    net = g["nets"][0]
    assert (net["nodes"], net["pins"], net["loose"]) == (["J1.1", "LE1"], ["J1.1"], ["LE1"])
    assert g["tests"][0]["to"] == "LE1" and g["tests"][0]["wires"] == ["W1"]
    assert [link["between"] for link in g["links"]] == [[{"connector": "J1"}, {"connector": "J2"}]]
    # one declared pin and an end with no pin: every rule is decided, and nothing is wanted of the end
    assert (net["erc"]["state"], net["erc"]["rules"], net["erc"]["missing"]) == ("verified", [], [])
    assert codes(d) == []


def test_a_split_gives_each_network_its_own_loose_ends():
    doc = lead({"id": "LE1", "at": "E"}, {"id": "LE2", "at": "F"},
               connectors=[{"id": "J1", "style": "h2"}, {"id": "J2", "style": "h2"}],
               topology={"nodes": [{"id": "E"}, {"id": "F"}],
                         "segments": [{"id": "S1", "between": ["J1", "E"], "length_mm": 200, "network": "A"},
                                      {"id": "S2", "between": ["J2", "F"], "length_mm": 300, "network": "B"}]})
    doc["wires"] = [{"id": "W1", "from": "J1.1", "to": "LE1"}, {"id": "W2", "from": "LE2", "to": "J2.1"}]
    a, b = split_networks(doc)
    assert (a["loose_ends"], b["loose_ends"]) == ([{"id": "LE1", "at": "E"}], [{"id": "LE2", "at": "F"}])
    # control: a design with none is given no empty section
    del doc["loose_ends"]
    doc["wires"] = [{"id": "W1", "from": "J1.1", "to": "J1.2", "extra_mm": 20}, {"id": "W2", "from": "J2.2", "to": "J2.1", "extra_mm": 20}]
    assert "loose_ends" not in split_networks(doc)[0]


def test_following_a_revised_board_moves_the_pin_end_and_leaves_the_loose_one_alone():
    from kabelschau.kicad import apply_update
    from test_kicad import board, harness
    doc = harness()["document"]
    doc["topology"]["nodes"] = [{"id": "E"}]
    doc["topology"]["segments"].append({"id": "SE", "between": ["fc-J1", "E"], "length_mm": 80})
    doc["loose_ends"] = [{"id": "LE1", "at": "E", "finish": "tinned"}]
    doc["wires"].append({"id": "W9", "from": "LE1", "to": "fc-J1.4", "signal": "GND"})
    d = apply_update(doc, [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert {k: next(w for w in d["wires"] if w["id"] == "W9")[k] for k in ("from", "to")} == {"from": "LE1", "to": "fc-J1.1"}
    assert d["loose_ends"] == doc["loose_ends"] and not Design(d).faults


def test_a_connector_added_from_a_board_does_not_take_the_id_of_a_loose_end():
    from test_kicad_add import fc_and_sensor_a, with_sensor_b
    doc = fc_and_sensor_a()
    doc["loose_ends"] = [{"id": "sensor-b-J1", "at": "fc-J1"}]
    out = with_sensor_b(doc)["document"]
    assert [c["id"] for c in out["connectors"]][-1] == "sensor-b-J1-2" and not Design(out).faults


def test_the_drawing_shows_the_end_where_it_hangs_and_what_is_known_of_it():
    from kabelschau.drawing import draw
    svg = draw(Design(lead({"id": "LE1", "at": "E", "finish": "soldered", "goes_to": "cell 1 +"})))
    table = svg[svg.index("ENDS IN NO CONNECTOR"):]
    assert table.index("LE1") < table.index("soldered") < table.index("cell 1 +") < table.index("CUT LIST")
    assert 'data-loose="LE1"' in svg
    # its finish is shown even where no terminal is given, and is not given where it is not said
    bare = draw(Design(lead({"id": "LE1", "at": "E"})))
    assert "not given" in bare[bare.index("ENDS IN NO CONNECTOR"):bare.index("CUT LIST")]
    assert "ENDS IN NO CONNECTOR" not in draw(Design(dict(lead(), loose_ends=[], wires=lead()["wires"][1:])))


def soldered(doc):
    """The design with each connector of its style `solder` ("Soldered, no connector", one pin) written
    as what it is: a branch point of the same id, where its runs go, and a soldered end there."""
    pads = {c["id"]: c["label"] for c in doc["connectors"] if c.get("style") == "solder"}
    out = copy.deepcopy(doc)
    out["connectors"] = [c for c in out["connectors"] if c["id"] not in pads]
    out["topology"]["nodes"] = out["topology"].get("nodes", []) + [{"id": p} for p in pads]
    out["loose_ends"] = [{"id": p + "-1", "at": p, "finish": "soldered", "goes_to": label} for p, label in pads.items()]
    for w in out["wires"]:
        for side in ("from", "to"):
            if w[side].partition(".")[0] in pads:
                w[side] = w[side].partition(".")[0] + "-1"
    return out, pads


def test_the_soldered_ends_of_a_real_harness_fit_with_no_other_concept():
    """MOVE-IIIa models a wire on a cell or an antenna as a one-pin connector, which its bill of
    materials then counts. Each fits a loose end: what it is attached to, its finish and its place."""
    doc = load((Path(__file__).resolve().parents[1] / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))
    out, pads = soldered(doc)
    assert sorted(pads) == ["ANT1", "ANT2", "ANT3", "ANT4", "BB2-3", "CELL"]
    was, d = Design(doc), Design(out)
    errors = [(i.code, i.where) for i in was.issues if i.level == "error"]
    assert [(i.code, i.where) for i in d.issues if i.level == "error"] == errors
    # every wire has the run and the length it had
    assert [(r["wire"], r["length_mm"], r["route"]) for r in d.cut_list()] == [(r["wire"], r["length_mm"], r["route"]) for r in was.cut_list()]
    # the bill of materials is the same but for the six connectors that were none
    parts = lambda x: {(b["kind"], b["item"], b["part"]): (b["qty"], b["unit"]) for b in x.bom()}     # noqa: E731
    before, after = parts(was), parts(d)
    gone = {k: v for k, v in before.items() if after.get(k) != v}
    assert gone == {("connector", "Soldered, no connector", ""): (6, "pcs")} and set(before) - set(after) == set(gone)
    row = next(r for r in d.ends() if r["at"] == "CELL-1")
    assert (row["wire"], row["kind"], row["finish"], row["goes_to"], row["terminal"]) == ("K24-1", "loose", "soldered", "Battery cells", "")


def battery(contact_ohm=None, **more):
    """Two wires of 1 m soldered to a cell, plugged into a load of 2 A at J1: 0.02 ohm/m each."""
    given = {} if contact_ohm is None else {"contact_ohm": contact_ohm}
    doc = {"kabelschau": 2, "name": "battery", "connectors": [{"id": "J1", "pincount": 2}],
           "topology": {"nodes": [{"id": "CELL"}], "segments": [{"id": "S1", "between": ["CELL", "J1"], "length_mm": 1000,
                                                                 "network": "Power"}]},
           "loose_ends": [{"id": "CELL-P", "at": "CELL", "finish": "soldered", "goes_to": "cell 1 +"},
                          {"id": "CELL-N", "at": "CELL", "finish": "soldered", "goes_to": "cell 1 -"}],
           "wires": [{"id": "W1", "from": "CELL-P", "to": "J1.1", "awg": 20, "color": "RD", "ohm_per_m": 0.02},
                     {"id": "W2", "from": "J1.2", "to": "CELL-N", "awg": 20, "color": "BK", "ohm_per_m": 0.02}],
           "loads": [dict({"id": "LD1", "supply": ["CELL-P", "J1.1"], "return": ["J1.2", "CELL-N"], "amps": 2}, **given)]}
    return dict(doc, **more)


def test_a_current_may_come_in_at_a_soldered_end_which_is_no_connector_contact():
    row, = Design(battery()).report()["calculations"]["loads"]
    assert (row["state"], row["loop_ohm"], row["drop_v"], row["loss_w"]) == ("known", 0.04, 0.08, 0.16)
    assert [c["at"] for c in row["contacts"]] == ["J1.1", "J1.2"]
    assert any("CELL-P" in a and "CELL-N" in a and "no resistance" in a for a in row["assumes"])
    # a contact's resistance counts at the two pins, and not where the wires are soldered
    assert Design(battery(contact_ohm=0.005)).report()["calculations"]["loads"][0]["loop_ohm"] == 0.05


def test_what_a_loose_end_on_the_way_draws_is_asked_for_and_not_taken_as_nothing():
    doc = battery()
    doc["loose_ends"].append({"id": "TAP", "at": "J1", "finish": "soldered", "goes_to": "a sense resistor"})
    doc["wires"] += [{"id": "W3", "from": "J1.1", "to": "TAP", "awg": 20, "color": "RD", "ohm_per_m": 0.02}]
    row, = Design(doc).report()["calculations"]["loads"]
    assert row["drop_v"] is None and [(n["what"], n["of"]) for n in row["missing"]] == [("amps", ["TAP"])]
    doc["loads"].append({"id": "LD2", "supply": ["CELL-P", "TAP"], "return": ["J1.2", "CELL-N"], "amps": 0})      # and answered
    assert Design(doc).report()["calculations"]["loads"][0]["drop_v"] == 0.08


def test_a_split_keeps_a_load_at_a_loose_end_with_its_network():
    doc = battery()
    doc["connectors"] += [{"id": "J8", "pincount": 1}, {"id": "J9", "pincount": 1}]
    doc["topology"]["segments"].append({"id": "S9", "between": ["J8", "J9"], "length_mm": 100, "network": "Data"})
    doc["wires"].append({"id": "W9", "from": "J8.1", "to": "J9.1", "awg": 28, "color": "BU"})
    data, power = sorted(split_networks(doc), key=lambda d: d["assembly"]["network"])
    assert power["loads"] == battery()["loads"] and not Design(power).errors
    assert "loads" not in data and "loose_ends" not in data


def test_a_changed_finish_voids_a_review_and_is_listed_with_its_wire():
    from kabelschau.changes import difference
    from kabelschau.revision import fingerprint
    old = lead()
    new = lead({"id": "LE1", "at": "E", "finish": "soldered", "strip_mm": 5, "goes_to": "cell 1 +"})
    assert fingerprint(old) != fingerprint(new) and fingerprint(old) == fingerprint(copy.deepcopy(old))
    d = difference(old, new)
    item, = d["items"]
    assert (item["section"], item["id"], item["change"], item["wires"]) == ("loose_ends", "LE1", "changed", ["W1"])
    assert item["values"] == [{"field": "finish", "before": "tinned", "after": "soldered"},
                              {"field": "goes_to", "before": None, "after": "cell 1 +"}]
    # the test that goes through that wire is to be done again, and the other wire's is not
    assert [(t["change"], t["wires"]) for t in d["tests"]] == [("repeat", ["W1"])]


# ---- WireViz: a connection set that names a wire at one end only --------------------------------------

def read(text):
    r = import_wireviz(text, "w")
    assert r["document"] is not None, r["issues"]
    return r["document"], {i["code"]: i for i in r["issues"]}


LEAD = """
connectors:
  A: {pincount: 2, pinlabels: [P, N]}
cables:
  W1: {wirecount: 2, colors: [RD, BK], gauge: 0.5 mm2, length: 0.3}
connections:
  - [{A: [1, 2]}, {W1: [1, 2]}]
"""


def test_a_wire_wireviz_joins_at_one_end_only_is_kept_with_a_loose_end_of_unknown_finish():
    doc, issues = read(LEAD)
    assert doc["loose_ends"] == [{"id": "W1-1-B", "at": "W1-B"}, {"id": "W1-2-B", "at": "W1-B"}]
    assert [(w["from"], w["to"], w["signal"]) for w in doc["wires"]] == [("A.1", "W1-1-B", "P"), ("A.2", "W1-2-B", "N")]
    assert issues["loose-end"]["refs"] == ["W1:1", "W1:2"]
    d = Design(doc)
    assert not d.errors and {d.wire_length(w) for w in d.wires} == {300}
    assert {(r["finish"], r["strip_mm"]) for r in d.ends() if r["kind"] == "loose"} == {("not given", None)}
    copy = export_wireviz(doc, strict=True)
    assert copy["data"]["connections"] == [[{"A": [1, 2]}, {"W1": [1, 2]}]]
    assert read(copy["text"])[0] == dict(doc, name="w")
    # control: with both ends joined there is no loose end, and nothing is said of one
    doc, issues = read(LEAD.replace("{W1: [1, 2]}]", "{W1: [1, 2]}, {B: [1, 2]}]").replace("cables:", "  B: {pincount: 2}\ncables:"))
    assert "loose_ends" not in doc and "loose-end" not in issues


@pytest.mark.parametrize("sets, ends", [
    # from nowhere: the loose end is at the cable's first end
    (["[{W1: [1, 2]}, {A: [1, 2]}]"], [("W1-1-A", "A.1"), ("W1-2-A", "A.2")]),
    # one core goes on to another connector, the other is left at that end of the cable
    (["[{A: 1}, {W1: 1}, {B: 1}]", "[{A: 2}, {W1: 2}]"], [("A.1", "B.1"), ("A.2", "W1-2-B")]),
    # and a core joined at neither end, which WireViz lists too, has two
    (["[{A: 1}, {W1: 1}]", "[{W1: 2}]"], [("A.1", "W1-1-B"), ("W1-2-A", "W1-2-B")]),
])
def test_which_end_of_the_cable_is_loose_is_kept_both_ways(sets, ends):
    text = LEAD.replace("  - [{A: [1, 2]}, {W1: [1, 2]}]", "\n".join("  - " + x for x in sets))
    text = text.replace("cables:", "  B: {pincount: 2}\ncables:")
    doc, _ = read(text)
    assert [(w["from"], w["to"]) for w in doc["wires"]] == ends
    d = Design(doc)
    assert not d.errors and {d.wire_length(w) for w in d.wires} == {300}
    # where a connector is at that end of the cable the loose end is there with it, with no branch point
    assert ("B" in {e["at"] for e in doc["loose_ends"]}) == ("B.1" in dict(ends).values())
    copy = export_wireviz(doc, strict=True)
    back = read(copy["text"])[0]
    assert (back["wires"], back["loose_ends"]) == (doc["wires"], doc["loose_ends"])


def test_what_wireviz_cannot_say_of_a_loose_end_is_named_and_strict_refuses():
    doc = lead(cables=[{"id": "C1", "type": "2x0.25", "shield": True, "shield_ends": [{"to": "LE2"}]}], kabelschau=4)
    doc["loose_ends"] = [{"id": "LE1", "at": "E", "finish": "soldered", "strip_mm": 3, "goes_to": "cell 1 +"},
                         {"id": "LE2", "at": "E"}, {"id": "LE3", "at": "E"}]
    doc["wires"][0].update(cable="C1", core=1)
    r = export_wireviz(doc)
    where = {i["where"]: i["refs"] for i in r["issues"] if i["code"] == "not-written"}
    assert where["loose_ends.finish"] == where["loose_ends.strip_mm"] == where["loose_ends.goes_to"] == ["LE1"]
    assert where["loose_ends"] == ["LE3"] and where["cables.shield_ends"] == ["C1.s"]
    assert [{"J1": [1]}, {"C1": [1]}] in r["data"]["connections"] and "LE2" not in r["text"]
    strict = export_wireviz(doc, strict=True)
    assert strict["text"] is None and "loose_ends.finish" in strict["issues"][-1]["message"]


def test_a_cable_of_which_no_length_is_known_loses_none_in_a_copy():
    doc, _ = read(LEAD.replace(", length: 0.3", ""))
    copy = export_wireviz(doc, strict=True)
    assert copy["complete"] and "length" not in copy["data"]["cables"]["W1"]
    # control: a run with a length before one without is a length the copy does not give
    doc["topology"]["nodes"].append({"id": "M"})
    doc["topology"]["segments"] = [{"id": "W1", "between": ["A", "M"], "length_mm": 200}, {"id": "S2", "between": ["M", "W1-B"]}]
    for w in doc["wires"]:
        w["via"] = ["W1", "S2"]
    assert "length" in {i["code"] for i in export_wireviz(doc)["issues"]}
