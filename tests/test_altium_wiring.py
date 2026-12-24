"""Harness wiring diagrams from Altium: a .WirDoc read as a design, and what is said of the rest.

The diagrams are made here (altium_diagram.py), record by record. No file of anyone's is kept in the
repository; what was checked against real diagrams, and what was not, is in docs/compatibility.md.
"""
import json
import struct

import pytest

import altium_diagram as ad
from altium_board import OBC, compound, pcbdoc
from altium_diagram import Diagram
from kabelschau import altium
from kabelschau.altium_wiring import import_wiring
from kabelschau.design import Design
from kabelschau.file_format import detect_bytes
from kabelschau.kicad import read_board_bytes
from test_kicad import FIXTURES


def read(d, name="loom"):
    r = import_wiring(d.bytes() if isinstance(d, Diagram) else d, name)
    assert r["document"] is not None, r["issues"]
    return r


def codes(r):
    return [i["code"] for i in r["issues"]]


def said(r, code):
    return next(i for i in r["issues"] if i["code"] == code)


def wires(r):
    return {w["id"]: w for w in r["document"]["wires"]}


def pair(**kw):
    """Two connectors of two pins facing each other, and nothing between them."""
    d = Diagram(**kw)
    d.connector("J1", (100, 500), ["1", "2"])
    d.connector("J2", (400, 500), ["1", "2"], side="left")
    return d


def ends(r):
    return {w["id"]: (w["from"], w["to"]) for w in r["document"]["wires"]}


def errors(r):
    return [(i.code, i.where) for i in Design(r["document"]).errors]


# ---- what a diagram gives -------------------------------------------------------------------------

def test_a_diagram():
    r = read(ad.loom())
    doc = r["document"]
    assert (r["format"], r["version"], r["summary"]) == ("altium-wiring", "11", {"connectors": 4, "cables": 1, "wires": 7, "splices": 1})
    assert (doc["kabelschau"], doc["name"], doc["meta"]) == (4, "Pump loom", {"revision": "B"})     # "*" is no author
    assert ends(r) == {"W1": ("J1.2", "J2.1"), "W2": ("J1.3", "J2.2"), "W3": ("J1.1", "SP1"), "W4": ("SP1", "J3.1"),
                       "W5": ("SP1", "J4.A"), "W6": ("J1.4", "J4.B"), "W7": ("J1.5", "NC1")}
    w = wires(r)
    assert [w[i].get("color") for i in w] == ["YE", "GN", "RD", "RD", "RD", "#1A1A1A", "GY"]
    assert [(w[i].get("awg"), w[i].get("mm2")) for i in w] == [(24, None), (24, None), (18, None), (18, None), (None, 0.5), (None, None), (22, None)]
    assert doc["styles"][0] == {"id": "PL-6", "model": "PL-6", "pincount": 6, "maker": "Acme", "part": "PL-6-R",
                                "signals": ["VBUS", "CAN_H", "CAN_L", "GND"]}
    assert doc["styles"][3]["pins"] == ["A", "B"]                                           # pins that are not numbers keep their names
    assert doc["cables"] == [{"id": "C1", "type": "CAN cable", "part": "CC-2", "maker": "Acme", "shield": True, "twisted": True}]
    assert [i for i in w if w[i].get("cable")] == ["W1", "W2"]
    assert [e["id"] for e in doc["loose_ends"]] == ["NC1"] and "finish" not in doc["loose_ends"][0]      # not known, so not said
    assert codes(r) == ["not-wired", "open-end", "nc-pins", "no-gauge", "no-length", "no-part", "drawing"]
    assert said(r, "not-wired")["refs"] == ["J1.4 to J3.2 (Main(GND)/Valve(GND))"]          # CAN_H is wired, and is not said
    assert said(r, "nc-pins")["refs"] == ["J1.6", "J2.3"]
    assert json.loads(json.dumps(r)) == r


def test_the_diagrams_the_browser_tests_open_are_these():
    """tests/fixtures/altium is written by ``python tests/altium_diagram.py``."""
    for name, data in ad.files().items():
        assert (FIXTURES.parent / "altium" / name).read_bytes() == data, name


def test_it_opens_to_be_completed_and_is_not_made_until_it_is():
    r = read(ad.loom())
    doc = r["document"]
    d = Design(doc)
    assert not d.errors
    assert all("length_mm" not in s for s in doc["topology"]["segments"]) and all(d.cut_length(w) is None for w in d.wires)
    found = {(i.code, i.where) for i in d.issues}
    assert {("no-length", s["id"]) for s in doc["topology"]["segments"]} <= found and ("incomplete-wire", "W6") in found
    assert not d.release()["formal"]
    for s in doc["topology"]["segments"]:                                                   # the control: filled in, both are gone
        s["length_mm"] = 200
    wires(r)["W6"]["awg"] = 22
    assert not {"no-length", "incomplete-wire"} & {i.code for i in Design(doc).issues}


def test_a_wire_takes_its_signal_from_the_pins_where_they_agree():
    d = Diagram()
    d.connector("J1", (100, 500), [("1", "TX"), ("2", "R\\S\\T\\"), ("3", "SDA"), ("4", "4")])
    d.connector("J2", (400, 500), [("1", "RX"), ("2", "R\\S\\T\\"), "3", "4"], side="left")
    for n in "1234":
        d.wire("W" + n, "J1." + n, "J2." + n)
    assert [w.get("signal") for w in read(d)["document"]["wires"]] == [None, "~{RST}", "SDA", None]


def test_names_that_are_not_latin_are_right():
    d = Diagram(Title="Жгут насоса")
    d.connector("插头1", (100, 500), [("1", "Земля")], params={"Comment": "コネクタ"})
    d.connector("J2", (400, 500), ["Ä1"], side="left")
    d.wire("Провод 1", "插头1.1", "J2.Ä1", "Green")
    r = read(d)
    doc = r["document"]
    assert (doc["name"], doc["connectors"][0]["id"], doc["styles"][0]["model"], doc["styles"][0]["signals"]) == (
        "Жгут насоса", "插头1", "コネクタ", ["Земля"])
    assert ends(r) == {"Провод-1": ("插头1.1", "J2.Ä1")} and said(r, "renamed")["refs"] == ["Провод 1 is Провод-1"]
    assert not errors(r)


def test_text_on_the_diagram_becomes_notes():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    d.add(4, TEXT="Seal both ends")
    d.add(28, TEXT="Test at 500 V~1before potting")
    d.add(4, TEXT="=Title")
    r = read(d)
    assert r["document"]["meta"]["notes"] == ["Seal both ends", "Test at 500 V\nbefore potting"] and "text" in codes(r)


# ---- a wire's end is joined only where the file agrees with itself --------------------------------

def _no_id(d, w):
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = None


def _gone(d, w):
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = "NOTTHERE"


def _another_pin(d, w):
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = d.uid["J2.1"]


def _drawn_elsewhere(d, w):
    w["X2"] -= 30


def _by_a_hair(d, w):
    w["X2_FRAC"] = 50000


def _not_listed(d, w):
    next(r for r in d.records if r["UNIQUEID"] == d.uid["J2.2"])["CONNECTEDWIREUNIQUEID1"] = "OTHER"


def _a_shield(d, w):
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = d.records[d.around("shield", ["W1"])]["UNIQUEID"]


def _unknown_kind(d, w):
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = d.records[d.add(126)]["UNIQUEID"]


def _one_id_twice(d, w):
    next(r for r in d.records if r["UNIQUEID"] == d.uid["J1.1"])["UNIQUEID"] = d.uid["J2.2"]


@pytest.mark.parametrize("change, why", [
    (_no_id, "does not say what it is on; it is drawn on J2.2"), (_gone, "on a thing that is not in it; it is drawn on J2.2"),
    (_another_pin, "says it is on J2.1, but it is drawn on J2.2"), (_drawn_elsewhere, "says it is on J2.2, but it is drawn on nothing"),
    (_by_a_hair, "says it is on J2.2, but it is drawn on nothing"), (_not_listed, "drawn on J2.2, which does not list the wire"),
    (_a_shield, "on a shield; it is drawn on J2.2"), (_unknown_kind, "on a record of kind 126, which Kabelschau does not know"),
    (_one_id_twice, "gives one id to J1.1 and J2.2")], ids=lambda v: getattr(v, "__name__", None))
def test_an_end_in_doubt_is_kept_open_and_never_joined(change, why):
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    n = d.wire("W2", "J1.2", "J2.2")
    assert ends(read(d))["W2"] == ("J1.2", "J2.2") and not errors(read(d))                  # the control
    change(d, d.records[n])
    r = read(d)
    assert ends(r)["W2"] == ("J1.2", "W2-end") and r["issues"][0]["code"] == "unresolved-end"
    assert why in next(i["message"] for i in r["issues"] if (i["code"], i["where"]) == ("unresolved-end", "W2"))
    end = next(e for e in r["document"]["loose_ends"] if e["id"] == "W2-end")
    assert end["finish"] == "unresolved" and ("bad-loose-end", "W2-end") in errors(r)       # visible, and no one can confirm it away
    assert any(n["id"] == end["at"] and n["pos"] for n in r["document"]["topology"]["nodes"])
    assert not Design(r["document"]).release()["formal"]


def test_an_end_in_doubt_is_settled_by_joining_it():
    d = pair()
    w = d.records[d.wire("W2", "J1.2", "J2.2")]
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = None
    doc = read(d)["document"]
    assert Design(doc).errors
    doc["wires"][0]["to"], doc["loose_ends"] = "J2.2", []
    doc["topology"]["segments"].append({"id": "S9", "between": ["J1", "J2"], "length_mm": 300})
    d = Design(doc)
    assert not d.errors and d.wire_length(d.wires[0]) == 300                                # and not by way of where the open end was


def test_what_only_one_side_says_is_said():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    d.splice("SP1", (250, 400))
    d.list_on(d.uid["SP1"], d.uid["W1"])                                                    # a tap, perhaps: the wire does not end on it
    r = read(d)
    assert ends(r) == {"W1": ("J1.1", "J2.1")} and "SP1 lists W1, which is not joined to it" in said(r, "link-conflict")["message"]


def test_two_wires_on_one_no_connect_are_not_joined_to_each_other():
    d = pair()
    d.no_connect("NC1", (250, 450))
    d.wire("W1", "J1.1", "NC1")
    d.wire("W2", "J1.2", "NC1")
    r = read(d)
    assert [i["where"] for i in r["issues"] if i["code"] == "unresolved-end"] == ["W1", "W2"]
    assert {w["to"] for w in r["document"]["wires"]} == {"W1-end", "W2-end"}


# ---- nothing is dropped without a word ------------------------------------------------------------

def test_every_record_of_an_unknown_kind_is_counted():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    before = read(d)
    assert "unknown-record" not in codes(before) and "unknown-field" not in codes(before)
    for text in ("Sleeve 6 mm", "Boot"):
        d.add(131, TEXT=text)
    boot = d.add(140)
    d.parameter(boot, "Seal", "S-9")
    next(r for r in d.records if r["RECORD"] == 107)["HEATSHRINK1"] = "HS-6"
    r = read(d)
    assert [i["message"] for i in r["issues"] if i["code"] == "unknown-record"] == [
        "2 records of a kind Kabelschau does not know (number 131): what they say is not kept. Text in them: Sleeve 6 mm, Boot.",
        "1 record of a kind Kabelschau does not know (number 140): what it says is not kept."]
    assert said(r, "parameters")["message"] == "Other parameters of records of kind 140 are not kept: Seal."
    assert [i["where"] for i in r["issues"] if i["code"] == "unknown-field"] == ["HEATSHRINK#"]
    assert r["document"] == before["document"]


def test_parameters_that_are_not_kept_are_named():
    d = pair()
    d.wire("W1", "J1.1", "J2.1", params={"Thickness": "1.7", "Description": "Silicone", "Include Cut": "No"})
    d.records[d.wire("W2", "J1.2", "J2.2")]["LIBREFERENCE"] = "UL1007-22"
    d.parameter(None, "CheckedBy", "QA")
    d.parameter(d.splice("SP1", (0, 0)), "Splice Part", "BS-22")
    r = read(d)
    lines = [i["message"] for i in r["issues"] if i["code"] == "parameters"]
    assert lines == ["These wires are parts of a library. Which part is not kept.", "Other parameters of the diagram are not kept: CheckedBy.",
                     "Other parameters of splices are not kept: Splice Part.", "Other parameters of wires are not kept: Description, Thickness."]
    assert [i["refs"] for i in r["issues"] if i["code"] == "parameters"] == [["W2: UL1007-22"], [], [], ["W1"]]
    assert said(r, "include-cut")["refs"] == ["W1"]


@pytest.mark.parametrize("gauge, field, code", [
    ("22 AWG", ("awg", 22), None), ("AWG 8", ("awg", 8), None), ("0.35 mm²", ("mm2", 0.35), None), ("1,5 mm2", ("mm2", 1.5), None),
    ("0", None, "no-gauge"), ("", None, "no-gauge"), ("*", None, "no-gauge"), ("22", None, "gauge"), ("thick", None, "gauge"), ("70 AWG", None, "gauge")])
def test_a_gauge_is_taken_only_with_its_unit(gauge, field, code):
    d = pair()
    d.wire("W1", "J1.1", "J2.1", gauge=gauge)
    r = read(d)
    w = wires(r)["W1"]
    assert {k: w[k] for k in ("awg", "mm2") if k in w} == (dict([field]) if field else {})
    assert [c for c in codes(r) if c in ("gauge", "no-gauge")] == ([code] if code else [])


@pytest.mark.parametrize("colour, kept, code", [
    ("Purple", "VT", None), ("grey", "GY", None), ("Red/White", "RD/WH", None), ("#cc0000", "#cc0000", None),
    ("Magenta", "Magenta", "colour"), ("*", None, "no-colour")])
def test_a_colour_is_the_one_written_not_the_one_drawn(colour, kept, code):
    d = pair()
    d.wire("W1", "J1.1", "J2.1", colour, COLOR=255)                                         # drawn red
    r = read(d)
    assert wires(r)["W1"].get("color") == kept
    assert [c for c in codes(r) if c in ("colour", "no-colour")] == ([code] if code else [])


def test_a_second_colour_that_is_only_drawn_is_said():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    next(r for r in d.records if r["RECORD"] == 107)["SECONDARYCOLOR"] = 255 * 65536        # blue, green, red from the top
    assert said(read(d), "colour")["refs"] == ["W1: #0000FF"]


def test_no_connects_on_pins():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    d.no_connect("NC", "J1.2")
    d.no_connect("NC", "J2.1")
    d.no_connect("NC", (10, 10))
    r = read(d)
    assert (said(r, "nc-pins")["refs"], said(r, "nc-wired")["refs"], said(r, "nc-nowhere")["refs"]) == (["J1.2"], ["J2.1"], ["NC"])
    assert "loose_ends" not in r["document"]


# ---- names and pins --------------------------------------------------------------------------------

def test_two_connectors_with_one_designator_are_kept_apart():
    d = Diagram()
    d.connector("J 1.A", (100, 500), ["1"], key="a")
    d.connector("J1", (400, 500), ["1"], side="left", key="b")
    d.connector("J1", (400, 300), ["1"], side="left", key="c")
    d.wire("W1", "a.1", "b.1")
    d.wire("W1", "a.1", "c.1", key="w")
    r = read(d)
    assert ends(r) == {"W1": ("J-1-A.1", "J1.1"), "W1-2": ("J-1-A.1", "J1-2.1")}
    assert r["document"]["connectors"][0]["label"] == "J 1.A" and said(r, "renamed")["refs"] == ["J 1.A is J-1-A"]
    assert sorted(x for i in r["issues"] if i["code"] == "duplicate-ref" for x in i["refs"]) == ["J1 is also J1-2", "W1 is also W1-2"]
    assert not errors(r)


def test_one_connector_drawn_in_parts_is_one():
    d = Diagram()
    shared = {"LIBREFERENCE": "SYM", "PARTCOUNT": 3}
    a = d.connector("J1", (100, 500), ["1", "2"], key="a", **shared)
    b = d.connector("J1", (100, 300), ["3", "4"], key="b", CURRENTPARTID=2, **shared)
    for r in d.records:
        if r["RECORD"] == 113 and r["OWNERINDEX"] == b:
            r["OWNERPARTID"] = 2
    d.connector("J2", (400, 500), ["1", "2"], side="left")
    d.wire("W1", "a.1", "J2.1")
    d.wire("W2", "b.4", "J2.2")
    r = read(d)
    assert ends(r) == {"W1": ("J1.1", "J2.1"), "W2": ("J1.4", "J2.2")} and r["summary"]["connectors"] == 2
    assert said(r, "multi-part")["refs"] == ["J1 (2 of 2 parts)"]
    d.records[a]["CURRENTPARTID"] = 2                                                       # the control: one part twice is two connectors
    for q in d.records:
        if q["RECORD"] == 113 and q["OWNERINDEX"] == a:
            q["OWNERPARTID"] = 2
    assert read(d)["summary"]["connectors"] == 3


@pytest.mark.parametrize("pins, cavities, code", [
    (["1", "2", "3"], None, None), (["1", "2", "5"], 5, "pin-gap"), (["1", "2", "SH"], ["1", "2", "SH"], None),
    (["T", "R", "S"], ["R", "S", "T"], None), (["1", "SH", "SH"], ["1", "SH", "SH-2"], "pin-names"),
    (["1", "01"], ["1", "01-2"], "pin-names"), (["0", "1"], ["1", "P0"], "pin-names"), (["A.1", "B 2"], ["A-1", "B-2"], "pin-names")])
def test_pins_keep_their_names(pins, cavities, code):
    d = Diagram()
    d.connector("J1", (100, 500), pins)
    r = read(d)
    style = r["document"]["styles"][0]
    if isinstance(cavities, list):
        assert (style["pins"], style["pincount"]) == (cavities, len(cavities))
    else:
        assert "pins" not in style and style["pincount"] == (cavities or 3)
    assert [c for c in codes(r) if c.startswith("pin-")] == ([code] if code else []) and not errors(r)


# ---- cables, shields, twists, runs ----------------------------------------------------------------

def test_a_shield_around_part_of_a_cable_is_said():
    d = Diagram()
    d.connector("J1", (100, 500), ["1", "2", "3"])
    d.connector("J2", (400, 500), ["1", "2", "3"], side="left")
    for n in "123":
        d.wire("W" + n, "J1." + n, "J2." + n)
    d.around("cable", ["W1", "W2", "W3"], "C1")
    d.around("shield", ["W1", "W2"])
    r = read(d)
    assert r["document"]["cables"] == [{"id": "C1"}] and said(r, "shield")["refs"] == ["W1, W2"]


def test_a_shield_around_a_run_of_loose_wires_covers_it():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    d.wire("W2", "J1.2", "J2.2")
    d.around("shield", ["W1", "W2"])
    d.around("twist", ["W1", "W2"])
    r = read(d)
    assert [s.get("covering") for s in r["document"]["topology"]["segments"]] == ["shield"]
    assert [w["twist"] for w in r["document"]["wires"]] == ["T1", "T1"]
    # the editor shows a twist, so there is nothing to say of it; a Kabelschau that does not know it refuses the file
    assert "twist" not in codes(r) and r["document"]["kabelschau"] == 5
    assert [(t["twist"], t["wires"], t["pair"]) for t in Design(r["document"]).report()["twists"]] == [("T1", ["W1", "W2"], False)]


def _four(cables=()):
    d = Diagram()
    d.connector("J1", (100, 500), ["1", "2", "3", "4"])
    d.connector("J2", (400, 500), ["1", "2", "3", "4"], side="left")
    for n in "1234":
        d.wire("W" + n, "J1." + n, "J2." + n)
    for ref, inside in cables:
        d.around("cable", inside, ref)
    return d


def test_two_twists_in_a_cable_are_two_pairs_of_it():
    d = _four([("C1", ["W1", "W2", "W3", "W4"])])
    d.around("twist", ["W1", "W2"])
    d.around("twist", ["W3", "W4"])
    d.around("twist", ["W3", "W4"])                         # drawn a second time along the cable: still one
    r = read(d)
    assert [w["twist"] for w in r["document"]["wires"]] == ["T1", "T1", "T2", "T2"] and "twist" not in codes(r)
    assert r["document"]["cables"] == [{"id": "C1"}] and not errors(r)


def test_a_twist_round_all_of_a_cable_stays_the_cables():
    d = _four([("C1", ["W1", "W2", "W3", "W4"])])
    d.around("twist", ["W1", "W2", "W3", "W4"])
    r = read(d)
    assert r["document"]["cables"] == [{"id": "C1", "twisted": True}] and r["document"]["kabelschau"] == 2
    assert not [w for w in r["document"]["wires"] if "twist" in w] and "twist" not in codes(r)


@pytest.mark.parametrize("cables, twists, says, refs", [
    ([("C1", ["W1", "W2"]), ("C2", ["W3", "W4"])], [["W1", "W2", "W3", "W4"]], "not all in one cable", ["W1, W2, W3, W4"]),
    ([("C1", ["W1", "W2"])], [["W1", "W3"]], "not all in one cable", ["W1, W3"]),
    ([], [["W1"]], "fewer than two wires", ["W1"]),
    ([], [["W1", "W2"], ["W1", "W2", "W3"]], "in another twist already", ["W1, W2, W3"]),
])
def test_a_twist_a_design_cannot_hold_is_said_and_left_out(cables, twists, says, refs):
    d = _four(cables)
    for t in twists:
        d.around("twist", t)
    r = read(d)                                             # it opens: a twist is no reason to refuse a diagram
    assert says in said(r, "twist")["message"] and said(r, "twist")["refs"] == refs and not errors(r)
    kept = [w["id"] for w in r["document"]["wires"] if w.get("twist")]
    assert kept == (["W1", "W2"] if len(twists) > 1 else [])


def test_no_cable_is_taken_for_a_coax_by_its_name():
    """Nothing known of these files says what kind of cable one is, so none is guessed from what it is called."""
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    d.around("cable", ["W1"], "C1", Comment="RG316 coax")
    d.around("shield", ["W1"])
    r = read(d)
    assert r["document"]["cables"] == [{"id": "C1", "type": "RG316 coax", "shield": True}] and r["document"]["kabelschau"] == 2


def test_a_cable_drawn_twice_is_one_and_its_wires_are_those_both_sides_name():
    d = pair()
    d.wire("W1", "J1.1", "J2.1")
    d.wire("W2", "J1.2", "J2.2")
    d.around("cable", ["W1"], "C1", Comment="2-core")
    n = d.around("cable", ["W1"], "C1")
    d.list_on(d.records[n]["UNIQUEID"], d.uid["W2"])                                        # the cable says so, the wire does not
    r = read(d)
    assert r["document"]["cables"] == [{"id": "C1", "type": "2-core"}] and [w.get("cable") for w in r["document"]["wires"]] == ["C1", None]
    assert "W2 is part of cable C1 in one place and not in another" in said(r, "link-conflict")["message"]


def test_a_wire_back_to_its_own_connector_asks_for_its_length():
    d = pair()
    d.wire("W1", "J1.1", "J1.2")
    r = read(d)
    design = Design(r["document"])
    assert not design.errors and design.cut_length(design.wires[0]) is None and said(r, "loopback")["refs"] == ["W1"]
    r["document"]["topology"]["segments"][0]["length_mm"] = 40
    design = Design(r["document"])
    assert design.wire_length(design.wires[0]) == 80


# ---- where things are drawn -----------------------------------------------------------------------

def test_the_layout_is_the_diagrams():
    doc = read(ad.loom())["document"]
    at = {c["id"]: c["pos"] for c in doc["connectors"]}
    assert [c.get("exit") for c in doc["connectors"]] == ["right", "left", "left", "up"]
    assert at["J1"][0] < at["J4"][0] < at["J2"][0] == at["J3"][0] and at["J2"][1] < at["J3"][1] < at["J4"][1]        # y down
    node = {n["id"]: n["pos"] for n in doc["topology"]["nodes"]}
    assert at["J1"][0] < node["B2"][0] < node["B1"][0] < at["J2"][0] and at["J2"][1] < node["B2"][1] < node["B1"][1] < at["J4"][1]
    assert all(isinstance(v, int) for x in doc["connectors"] + doc["topology"]["nodes"] for v in x["pos"])
    assert min(x["pos"][0] for x in doc["connectors"] + doc["topology"]["nodes"]) == 0


def test_connectors_drawn_too_close_for_their_pin_tables_are_moved_apart():
    d = Diagram()
    for n in range(4):
        d.connector("J%d" % (n + 1), (100, 500 - 12 * n), ["1"])
    ys = [c["pos"][1] for c in read(d)["document"]["connectors"]]
    assert all(b - a >= 50 for a, b in zip(ys, ys[1:]))                                     # the pin table of one pin


def test_pins_on_both_sides_leave_the_side_to_the_editor():
    d = Diagram()
    d.connector("J1", (100, 500), ["1", ("2", None, "left")])
    assert "exit" not in read(d)["document"]["connectors"][0]


# ---- what is refused ------------------------------------------------------------------------------

def refused(data, code="damaged-file", says=""):
    r = import_wiring(data, "x")
    assert r["document"] is None and [i["code"] for i in r["issues"] if i["level"] == "error"] == [code], r["issues"]
    assert says in r["issues"][0]["message"] and r["summary"]["wires"] == 0


def test_a_file_cut_short_is_refused_wherever_it_is_cut():
    data = ad.loom().bytes()
    for n in range(8, len(data) - 1, 333):
        refused(data[:n])


def test_a_file_whose_sectors_go_in_circles_is_refused():
    data = bytearray(ad.loom().bytes())
    table = 512 * (1 + struct.unpack_from("<I", data, 76)[0])
    struct.pack_into("<I", data, table + 4, 0)                                              # sector 1 leads back to 0
    refused(bytes(data), says="circles")


def test_a_record_that_is_missing_or_broken_off_is_noticed():
    d = ad.loom()
    whole = d.stream()
    refused(compound({"FileHeader": whole[:-9]}), says="in the middle of a record")
    last = len(ad.record({k: v for k, v in d.records[-1].items()}))
    refused(compound({"FileHeader": whole[:-last]}), says="it says it has %d records, and %d can be read" % (len(d.records), len(d.records) - 1))


@pytest.mark.parametrize("data, code", [
    (pcbdoc(OBC), "not-a-diagram"), (Diagram().bytes(), "not-a-diagram"), (b"kabelschau: 2\n", "damaged-file"),
    (compound({"WordDocument": b"x" * 5000}), "not-a-diagram")], ids=["a board", "an empty diagram", "a text", "a Word document"])
def test_another_file_is_refused(data, code):
    refused(data, code)


def test_a_number_that_is_none_does_not_crash_it():
    d = pair()
    d.records[d.wire("W1", "J1.1", "J2.1")]["X1"] = "ten"
    refused(d.bytes(), "not-readable")


def test_a_diagram_with_no_title_is_called_after_its_file():
    assert read(pair(), "Pump.WIRDOC")["document"]["name"] == "Pump"


def test_another_version_is_read_and_said():
    assert "untested-version" not in codes(read(pair(minor=6)))
    assert "minor version 14" in said(read(pair(minor=14)), "untested-version")["message"]


def test_which_document_it_is(tmp_path, capsys):
    from kabelschau.cli import main
    data = ad.loom().bytes()
    found = detect_bytes(data)
    assert (found["format"], found["status"], found["issues"]) == ("altium-wiring", "supported", []) and altium.detect(data) == found
    r = read_board_bytes(data, "x.WirDoc")                                                  # a diagram is no board
    assert r["board"] is None and codes(r) == ["unsupported-format"] and "harness wiring diagram" in r["issues"][0]["message"]
    f = tmp_path / "loom.WirDoc"
    f.write_bytes(data)
    assert main(["check", str(f)]) != 0
    assert "is an Altium harness wiring diagram: open it in the editor" in capsys.readouterr().err
