"""Which board, and which connector on it: board instances and hierarchical sheets.

A sheet used twice in a KiCad schematic puts the same symbol on the board twice: both footprints
carry the symbol's uuid, under different sheet instances (``/<sheet A>/<symbol>``,
``/<sheet B>/<symbol>``). A connector is the one at its whole path, never another that only ends
the same way; a reference is only ever a candidate. And one board at both ends of a harness is one
board because the harness says so, by its source and its instance, not because Python happens to
hold one dictionary for both ends: the editor's request reaches the engine as JSON.
"""
import copy
import json

import pytest

from kabelschau.kicad import apply_update, board_harness, combine, compare
from test_kicad import LIBRARY, board, part

SHEET_A, SHEET_B = "/a0000000-0000-4000-8000-00000000000a", "/b0000000-0000-4000-8000-00000000000b"
SYMBOL = "c0000000-0000-4000-8000-0000000000c1"


def twin(**netlist):
    """fc with its J1 on a sheet used twice: J1 under sheet A and J2, its copy, under sheet B, with
    that sheet's nets. Both carry the one symbol uuid, as KiCad writes a repeated sheet."""
    b = board("fc.net" if netlist else "fc.kicad_pcb")
    j1 = part(b, "J1")
    j2 = copy.deepcopy(j1)
    j2["ref"] = "J2"
    for p in j2["pins"]:
        if p.get("net"):
            p["net"] = "/B" + p["net"]
    j1["uuid"], j2["uuid"] = SHEET_A + "/" + SYMBOL, SHEET_B + "/" + SYMBOL
    b["parts"] = [j2 if p["ref"] == "J2" else p for p in b["parts"]]
    return b


def loop(b):
    """A harness from J1 to J2 of one board: both ends on one instance of it."""
    return board_harness({"ends": [{"board": b, "device": "fc", "ref": "J1"}, {"board": b, "device": "fc", "ref": "J2"}],
                          "pairs": [["1", "1"], ["4", "4"]], "length_mm": 120}, LIBRARY)


def interfaces(doc):
    return {i["id"]: i for d in doc["devices"] for i in d["interfaces"]}


# ---- two connectors whose paths end the same way ---------------------------------------------------

def test_a_repeated_sheet_compared_again_is_no_change_in_any_order():
    b = twin()
    doc = loop(b)["document"]
    assert {k: i["uuid"] for k, i in interfaces(doc).items()} == {"fc-J1": SHEET_A + "/" + SYMBOL, "fc-J2": SHEET_B + "/" + SYMBOL}
    for parts in (b["parts"], b["parts"][::-1]):
        c = compare(doc, [dict(b, parts=parts)], styles=LIBRARY)
        assert c["ready"] and c["changes"] == [] and c["issues"] == []
        assert [(i["interface"], i["ref"], i["basis"]) for i in c["interfaces"]] == [
            ("fc-J1", "J1", "the same KiCad path"), ("fc-J2", "J2", "the same KiCad path")]


def test_a_change_on_the_second_sheet_is_a_change_of_its_connector_only():
    b = twin()
    doc = loop(b)["document"]
    revised = copy.deepcopy(b)
    next(p for p in part(revised, "J2")["pins"] if p["pin"] == "1")["net"] = "/B/+5V"
    c = compare(doc, [revised], styles=LIBRARY)
    assert {(ch["interface"], ch["kind"]) for ch in c["changes"]} == {("fc-J2", "net")}
    assert [ch["wires"] for ch in c["changes"]] == [["W1"]]


def test_a_path_recorded_without_its_sheet_is_the_persons_choice_where_two_connectors_end_so():
    b = twin()
    doc = loop(b)["document"]
    for itf in interfaces(doc).values():
        itf["uuid"] = "/" + SYMBOL                                 # an older record: the symbol's uuid alone
    c = compare(doc, [b], styles=LIBRARY)
    assert not c["ready"] and c["changes"] == []
    rows = {i["interface"]: i for i in c["interfaces"]}
    assert {k: r["status"] for k, r in rows.items()} == {"fc-J1": "choose", "fc-J2": "choose"}
    listed = {x["ref"]: x for x in rows["fc-J1"]["candidates"]}
    assert set(listed) == {"J1", "J2"}                              # both, each with where it is
    assert {x["path"] for x in listed.values()} == {SHEET_A + "/" + SYMBOL, SHEET_B + "/" + SYMBOL}
    assert "KiCad uuid" in listed["J1"]["same"] and "KiCad uuid" in listed["J2"]["same"]
    refused = apply_update(doc, [b], styles=LIBRARY)
    assert refused["document"] is None and refused["issues"][-1]["code"] == "not-ready"

    chosen = apply_update(doc, [b], {"interfaces": {"fc-J1": "J1", "fc-J2": "J2"}}, styles=LIBRARY)
    assert {k: i["uuid"] for k, i in interfaces(chosen["document"]).items()} == {   # the whole paths, taken as details
        "fc-J1": SHEET_A + "/" + SYMBOL, "fc-J2": SHEET_B + "/" + SYMBOL}


def test_a_path_recorded_without_its_sheet_is_found_where_only_one_connector_ends_so():
    doc = board_harness({"ends": [{"board": board("fc.kicad_pcb"), "ref": "J1"}, {"board": board("sensor.kicad_pcb"), "ref": "J1"}],
                         "pairs": [["1", "1"]]}, LIBRARY)["document"]
    moved = board("fc.kicad_pcb")                                   # J1's symbol now on a sheet of its own
    j1 = part(moved, "J1")
    symbol = j1["uuid"].rsplit("/", 1)[-1]
    j1["uuid"] = SHEET_A + "/" + symbol
    c = compare(doc, [moved], styles=LIBRARY)
    row = next(i for i in c["interfaces"] if i["interface"] == "fc-J1")
    assert c["ready"] and row["ref"] == "J1" and row["basis"].startswith("its KiCad uuid, now on a sheet")
    assert [ch["kind"] for ch in c["changes"] if ch["interface"] == "fc-J1"] == ["details"]   # the path, to be recorded

    other = copy.deepcopy(moved)                                    # …but not a different connector that ends so
    part(other, "J1")["footprint"] = "Connector_JST:JST_PH_B4B-PH-K_1x04_P2.00mm_Vertical"
    part(other, "J1")["ref"] = "J9"
    c = compare(doc, [other], styles=LIBRARY)
    assert not c["ready"] and next(i for i in c["interfaces"] if i["interface"] == "fc-J1")["status"] == "choose"


def test_an_old_record_beside_a_whole_one_takes_only_the_connector_left():
    b = twin()
    doc = loop(b)["document"]
    interfaces(doc)["fc-J2"]["uuid"] = "/" + SYMBOL               # J2 recorded the old way, J1 with its sheet
    c = compare(doc, [b], styles=LIBRARY)
    assert c["ready"] and [(i["interface"], i["ref"]) for i in c["interfaces"]] == [("fc-J1", "J1"), ("fc-J2", "J2")]
    assert next(i for i in c["interfaces"] if i["interface"] == "fc-J2")["basis"].startswith("its KiCad uuid, now on a sheet")


def test_two_parts_at_one_path_are_the_persons_choice_by_reference_or_path():
    b = twin()
    doc = loop(b)["document"]
    broken = copy.deepcopy(b)
    part(broken, "J2")["uuid"] = SHEET_A + "/" + SYMBOL           # two footprints at one path: a board to fix
    c = compare(doc, [broken], styles=LIBRARY)
    row = next(i for i in c["interfaces"] if i["interface"] == "fc-J1")
    assert not c["ready"] and row["status"] == "choose" and row["basis"].startswith("2 connectors on the board have its KiCad path")
    assert [(x["ref"], x["same"][0]) for x in row["candidates"]] == [("J1", "KiCad path"), ("J2", "KiCad path")]
    c = compare(doc, [b], {"interfaces": {"fc-J2": SHEET_B.upper() + "/" + SYMBOL + "/"}}, styles=LIBRARY)
    assert next(i for i in c["interfaces"] if i["interface"] == "fc-J2")["ref"] == "J2"    # chosen by its path


def test_a_board_and_its_netlist_pair_by_whole_paths():
    pcb, net = twin(), twin(netlist=True)
    net["parts"] = net["parts"][::-1]                               # the netlist lists them the other way round
    got = combine([pcb, net])
    assert [(i["code"], i["where"]) for i in got["issues"]] == [("only-on-board", "H1")]     # a mounting hole, no symbol
    (one,) = got["boards"]
    assert {p["ref"]: p["uuid"] for p in one["parts"] if p["ref"] in ("J1", "J2")} == {
        "J1": SHEET_A + "/" + SYMBOL, "J2": SHEET_B + "/" + SYMBOL}
    assert [p.get("state") for p in part(one, "J2")["pins"]] == ["net"] * 4    # no pin of J1 taken for J2's


# ---- one board, or two boards of one design ---------------------------------------------------------

def sent(spec):
    """The request as the editor's worker gets it: JSON, with no Python object shared between its ends."""
    return board_harness(json.loads(json.dumps(spec)), LIBRARY)


ONE_BOARD = [[{"board": 0, "instance": 0, "ref": "J2"}, {"board": 0, "instance": 0, "ref": "J3"}],
             [{"board": 0, "device": "fc", "ref": "J2"}, {"board": 0, "device": "fc", "ref": "J3"}]]


@pytest.mark.parametrize("ends", ONE_BOARD, ids=["instance", "device"])
def test_one_board_at_both_ends_stays_one_board_after_json(ends):
    doc = sent({"boards": [board("fc.kicad_pcb")], "ends": ends, "pairs": [["3", "2"]]})["document"]
    assert [(d["id"], [i["id"] for i in d["interfaces"]]) for d in doc["devices"]] == [("fc", ["fc-J2", "fc-J3"])]
    assert [(w["from"], w["to"]) for w in doc["wires"]] == [("fc-J2.3", "fc-J3.2")]


def test_one_board_given_inline_at_both_ends_stays_one_board_after_json():
    fc = board("fc.kicad_pcb")                                  # as requests were sent before the list of boards
    doc = sent({"ends": [{"board": fc, "ref": "J2", "device": "fc"}, {"board": fc, "ref": "J3", "device": "fc"}],
                "pairs": [["3", "2"]]})["document"]
    assert [len(d["interfaces"]) for d in doc["devices"]] == [2]


@pytest.mark.parametrize("ends", [
    [{"board": 0, "ref": "J1"}, {"board": 0, "ref": "J1"}],
    [{"board": 0, "instance": 0, "ref": "J1"}, {"board": 0, "instance": 1, "ref": "J1"}],
    [{"board": 0, "ref": "J1"}, {"board": 1, "ref": "J1"}],                                         # a copy of the file
    [{"board": 0, "device": "left", "ref": "J1"}, {"board": 0, "device": "right", "ref": "J1"}],
], ids=["default", "instances", "two-files", "devices"])
def test_two_boards_of_one_design_with_one_reference_stay_two(ends):
    doc = sent({"boards": [board("fc.kicad_pcb"), board("fc.kicad_pcb")], "ends": ends, "pairs": [["1", "1"]]})["document"]
    assert [len(d["interfaces"]) for d in doc["devices"]] == [1, 1] and len({d["id"] for d in doc["devices"]}) == 2
    if "device" not in ends[0]:
        assert [d["id"] for d in doc["devices"]] == ["fc", "fc-2"]


@pytest.mark.parametrize("ends", [
    [{"board": 0, "instance": 0, "ref": "J1"}, {"board": 0, "instance": 0, "ref": "J1"}],     # a connector to itself
    [{"board": 0, "device": "fc", "ref": "J1"}, {"board": 0, "device": "fc", "ref": "J1"}],
    [{"board": 0, "device": "x", "ref": "J1"}, {"board": 1, "device": "x", "ref": "J1"}],       # one device, two boards
    [{"board": 0, "instance": 0, "device": "x", "ref": "J1"}, {"board": 0, "instance": 0, "device": "y", "ref": "J2"}],
    [{"board": 0, "ref": "J1"}, {"board": 2, "ref": "J1"}],                                     # no such board
    [{"board": 0, "ref": "J1"}, {"board": True, "ref": "J1"}],
    [{"board": 0, "ref": "J1"}, {"ref": "J1"}],
])
def test_ends_that_do_not_name_two_connectors(ends):
    r = sent({"boards": [board("fc.kicad_pcb"), board("sensor.kicad_pcb")], "ends": ends, "pairs": []})
    assert r["document"] is None and r["issues"][-1]["code"] == "bad-spec"


def test_two_different_boards_given_under_one_device_are_refused():
    fc, other = board("fc.kicad_pcb"), board("fc.kicad_pcb")
    part(other, "J1")["value"] = "changed"
    r = board_harness({"ends": [{"board": fc, "ref": "J1", "device": "fc"}, {"board": other, "ref": "J2", "device": "fc"}],
                       "pairs": []}, LIBRARY)
    assert r["document"] is None and "two different boards" in r["issues"][-1]["message"]


def test_a_board_of_another_design_with_the_same_name_is_a_device_of_its_own():
    fc, other = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    other["name"] = "fc"
    doc = sent({"boards": [fc, other], "ends": [{"board": 0, "ref": "J1"}, {"board": 1, "ref": "J1"}], "pairs": [["1", "1"]]})["document"]
    assert [d["id"] for d in doc["devices"]] == ["fc", "fc-2"]
