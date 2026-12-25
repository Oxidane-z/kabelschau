"""What is to be made again when a list of connections or a board changes: every row of the two tables in section 7 of
docs/harnesses-from-a-list.md, and how a wire is known again (section 6). The system is the made-up one of relisted.py.
What the editor then does to the design is tested in web/tests/commands/connectionsAgain.test.ts."""
import copy
import time
from pathlib import Path

import pytest

from kabelschau.design import Design, format_version
from kabelschau.making import recognise
from kabelschau.taking import change, compare, take
from listed import EMPTY, GH4, HEAD, ZH2, kicad
from relisted import FILES, LIST, LIST_2, SETTLED, TIES
from test_connections import board, STYLES

FIXTURES = Path(__file__).parent / "fixtures" / "connections-again"
BOARDS = [board(FILES[n], n) for n in ("main.kicad_pcb", "sensor.kicad_pcb", "payload.kicad_pcb")]


def swapped(doc: dict) -> dict:
    """SDA and SCL of the sensor the other way round."""
    a, b = pins(doc, "sensor-A-J1")[2:]
    a["net"], b["net"] = b["net"], a["net"]
    return doc


def first(**cells) -> dict:
    """The ten cables made, and those that the editor finishes: a twist, a coax, and one that is bought."""
    got = take(EMPTY, {"name": "cables.csv", "ties": TIES, "settle": SETTLED, "make": True}, BOARDS, STYLES, lines(**cells).encode())
    assert got["issues"] == [] and len(got["made"]) == 10
    doc = got["document"]
    for w in wires(doc, "K05"):
        w["twist"] = "T1"
    doc["cables"] = [{"id": "C1", "kind": "coax", "type": "RG178"}]
    wires(doc, "K06")[0]["cable"] = "C1"
    if cells:
        doc["finished_cables"] = [{"id": "FC1", "ends": ["main-J7", "payload-J4"], "part": "EX-7", "length_mm": 180}]
    for r in doc["connections"]["rows"]:                # and a colour for every wire, as the list says none
        for w in r["made"]["wires"] if r["kind"] != "finished" else ():
            w["color"] = wire(doc, w["id"])["color"] = "YE"
    assert not Design(doc).faults
    return dict(doc, kabelschau=format_version(doc))


def row(doc: dict, rid: str) -> dict:
    return next(r for r in doc["connections"]["rows"] if r["id"] == rid)


def wire(doc: dict, wid: str) -> dict:
    return next(w for w in doc["wires"] if w["id"] == wid)


def wires(doc: dict, rid: str) -> list:
    return [wire(doc, w["id"]) for w in row(doc, rid)["made"]["wires"]]


def run(doc: dict, rid: str) -> dict:
    return next(s for s in doc["topology"]["segments"] if s["id"] == row(doc, rid)["made"]["runs"][0])


def pins(doc: dict, interface: str) -> list:
    return next(i for d in doc["devices"] for i in d["interfaces"] if i["id"] == interface)["pins"]


def lines(**cells) -> str:
    """The first list with other text in a line: ``K01="K01;main;J1;…"``, or None for a line that is gone."""
    all_ = [t for t in LIST.splitlines()[1:] if cells.get(t[:3], t) is not None]
    return "\n".join([HEAD.strip(), *(cells.get(t[:3], t) for t in all_), *(t for k, t in cells.items() if t and k not in LIST)]) + "\n"


BOUGHT = "K07;main;J7;payload;J4;finished;;180;;EX-7;;"


def cell(rid: str, n: int, text: str) -> str:
    cells = next(t for t in LIST.splitlines() if t.startswith(rid)).split(";")
    return ";".join([*cells[:n], text, *cells[n + 1:]])


KIND, GAUGE, LENGTH, OD, TYPE, PINS = range(5, 11)


def look(doc: dict, text=None, boards=(), **spec) -> dict:
    before = copy.deepcopy(doc)
    got = compare(doc, spec, boards, STYLES, text.encode() if text else None)
    assert doc == before and got["document"] is None and not [i for i in got["issues"] if i["level"] == "error"], got["issues"]
    return got


def found(doc: dict, text=None, boards=(), **spec) -> dict:
    """``{id: (state, made, design, list)}``."""
    return {c["id"]: (c["state"], c["made"], c["design"], c["list"]) for c in look(doc, text, boards, **spec)["changes"]}


def done(doc: dict, text=None, choose=True, boards=(), **spec) -> dict:
    return change(doc, dict(spec, choose=choose, token=look(doc, text, boards, **{k: v for k, v in spec.items() if k != "make"})["token"]), boards, STYLES, text.encode() if text else None)


def refusal(got: dict) -> str:
    assert got["document"] is None and got["edits"] == [] and got["make"] == []
    return next(i["code"] for i in got["issues"] if i["level"] == "error")


def test_the_fixtures_are_the_boards_and_the_lists_made_here():
    assert {p.name for p in FIXTURES.iterdir()} == set(FILES)
    for name, text in FILES.items():
        assert (FIXTURES / name).read_text(encoding="utf-8") == text, name
    assert FILES["sensor-2.kicad_pcb"] != FILES["sensor.kicad_pcb"]


# ---- the rule for every value ------------------------------------------------------------------------------------

def test_where_nothing_changed_nothing_is_shown():
    doc = first()
    assert found(doc) == found(doc, LIST) == {}
    got = done(doc, LIST)
    assert got["edits"] == [] and got["make"] == [] and got["document"]["connections"]["rows"] == doc["connections"]["rows"]


# a value: the line, its column and what the list says then, how a person sets it in the design, and the words for it as
# it was made, as the list has it, and as a person made it a third thing
VALUES = {
    "length": ("K01", LENGTH, "400", lambda d, v: run(d, "K01").update(length_mm=v), (400, 380), ("350 mm", "400 mm", "380 mm")),
    "gauge": ("K03", GAUGE, "28", lambda d, v: [w.update(awg=v) for w in wires(d, "K03")], (28, 27), ("26 AWG", "28 AWG", "27 AWG")),
    "type": ("K06", TYPE, "RG316", lambda d, v: d["cables"][0].update(type=v), ("RG 316", "RG174"), ("RG178", "RG316", "RG174")),
}


@pytest.mark.parametrize("what", VALUES)
def test_a_value_only_the_list_changed_is_offered(what):
    rid, column, text, _set, _values, (made, wanted, _other) = VALUES[what]
    assert found(first(), lines(**{rid: cell(rid, column, text)})) == {"%s:%s" % (rid, what): ("offered", made, made, wanted)}


@pytest.mark.parametrize("what", VALUES)
def test_a_value_only_the_design_changed_stays_and_is_said(what):
    rid, _column, _text, set_, (_same, other), (made, _wanted, third) = VALUES[what]
    doc = first()
    set_(doc, other)
    assert found(doc, LIST) == {"%s:%s" % (rid, what): ("differs", made, third, made)}
    assert done(doc, LIST)["edits"] == []


@pytest.mark.parametrize("what", VALUES)
def test_a_value_both_changed_alike_only_brings_the_record_up_to_date(what):
    rid, column, text, set_, (same, _other), _words = VALUES[what]
    doc, changed = first(), lines(**{rid: cell(rid, column, text)})
    set_(doc, same)
    assert found(doc, changed) == {}
    got = done(doc, changed)
    assert got["edits"] == [] and row(got["document"], rid) != row(doc, rid)
    assert found(got["document"], changed) == found(got["document"]) == {}


@pytest.mark.parametrize("what", VALUES)
def test_a_value_both_changed_to_different_ones_is_asked_and_the_answer_is_kept(what):
    rid, column, text, set_, (_same, other), words = VALUES[what]
    doc, changed, cid = first(), lines(**{rid: cell(rid, column, text)}), "%s:%s" % (rid, what)
    set_(doc, other)
    assert found(doc, changed) == {cid: ("asked", words[0], words[2], words[1])}
    open_ = done(doc, changed)                          # all that is offered does not answer a question
    assert open_["edits"] == [] and found(open_["document"], changed)[cid][0] == "asked"
    kept = done(doc, changed, {cid: "keep"})
    assert kept["edits"] == [] and found(kept["document"], changed) == {cid: ("differs", words[1], words[2], words[1])}
    assert len(done(doc, changed, {cid: "take"})["edits"]) == 1


def test_an_empty_cell_is_no_word():
    bare = lines(K01="K01;main;J1;sensor-A;J1;;;;;;;")
    doc = first()
    run(doc, "K01")["length_mm"], wires(doc, "K01")[0]["awg"] = 380, 30
    assert found(first(), bare) == found(doc, bare) == {}


def test_the_example_of_the_plan():
    """K01 was made 350 mm long in 28 AWG. A person made W3 green and the run 380 mm, then the list and the board changed."""
    doc = first()
    wire(doc, "W3")["color"], run(doc, "K01")["length_mm"] = "GN", 380
    swapped(doc)
    text = lines(K01="K01;main;J1;sensor-A;J1;loose;26;400;1.0;;;")
    assert found(doc, text) == {
        "K01:length": ("asked", "350 mm", "380 mm", "400 mm"), "K01:gauge": ("offered", "28 AWG, 0.95 mm", "28 AWG, 0.95 mm", "26 AWG, 1 mm"),
        "K01:moved:W3": ("offered", "3-3 SDA", "3-3 SDA", "3-4 SDA"), "K01:moved:W4": ("offered", "4-4 SCL", "4-4 SCL", "4-3 SCL")}
    got = done(doc, text)
    assert got["edits"] == [
        {"do": "wire", "wires": ["W1", "W2", "W3", "W4"], "set": {"awg": 26, "od_mm": 1.0}},
        {"do": "pins", "wire": "W3", "from": "main-J1.3", "to": "sensor-A-J1.4"}, {"do": "pins", "wire": "W4", "from": "main-J1.4", "to": "sensor-A-J1.3"}]
    assert [w["to"] for w in row(got["document"], "K01")["made"]["wires"]] == ["sensor-A-J1.%d" % n for n in (1, 2, 4, 3)]
    assert row(got["document"], "K01")["awg"] == 26 and row(got["document"], "K01")["length_mm"] == 350          # what was not answered is asked again


# ---- what a wire is ----------------------------------------------------------------------------------------------

def test_the_size_goes_with_its_insulation_and_waits_where_no_terminal_takes_it():
    doc = first()
    got = look(doc, lines(K01="K01;main;J1;sensor-A;J1;loose;16;350;;;;"))
    assert [(c["id"], c["state"], c["options"]) for c in got["changes"]] == [("K01:gauge", "waits", [])] and "takes 16 AWG" in got["changes"][0]["message"]
    got = look(doc, lines(K01="K01;main;J1;sensor-A;J1;loose;26;350;;;;"))
    assert got["changes"][0]["state"] == "waits" and {"size": "26 AWG", "od_mm": None} in got["sizes"]           # asked for, as for a new line
    assert found(doc, lines(K01="K01;main;J1;sensor-A;J1;loose;26;350;;;;"), insulation={"26 AWG": 1.0})["K01:gauge"] == ("offered", "28 AWG, 0.95 mm", "28 AWG, 0.95 mm", "26 AWG, 1 mm")
    assert refusal(done(doc, lines(K01="K01;main;J1;sensor-A;J1;loose;16;350;;;;"), {"K01:gauge": "take"})) == "line-waits"


def test_a_wire_a_person_gave_another_size_is_asked_by_itself():
    doc = first()
    wire(doc, "W3")["awg"] = 30
    text = lines(K01="K01;main;J1;sensor-A;J1;loose;26;350;0.95;;;")
    got = {c["id"]: (c["state"], c["wires"]) for c in look(doc, text)["changes"]}
    assert got == {"K01:gauge": ("offered", ["W1", "W2", "W4"]), "K01:gauge:W3": ("asked", ["W3"])}
    after = done(doc, text, {"K01:gauge": "take", "K01:gauge:W3": "keep"})
    assert after["edits"] == [{"do": "wire", "wires": ["W1", "W2", "W4"], "set": {"awg": 26, "od_mm": 0.95}}]


def test_loose_and_twisted_change_the_twist_only():
    doc = first()
    text = lines(K01=cell("K01", KIND, "twisted"), K05=cell("K05", KIND, "loose"))
    assert found(doc, text) == {"K01:kind": ("offered", "loose", "loose", "twisted"), "K05:kind": ("offered", "twisted", "twisted", "loose")}
    got = done(doc, text)
    assert got["edits"] == [{"do": "twist", "line": "K01", "wires": ["W1", "W2", "W3", "W4"], "on": True}, {"do": "twist", "line": "K05", "wires": ["W14", "W15", "W16", "W17"], "on": False}]
    assert got["make"] == []
    doc["twists"] = [{"id": "T1", "pitch_mm": 20}]      # a pitch somebody gave is not taken away unasked
    assert found(doc, text)["K05:kind"][0] == "asked"
    del doc["twists"]
    doc["wires"].append({"id": "W99", "from": "main-J9.2", "to": "payload-J5.2", "awg": 28, "twist": wire(doc, "W14")["twist"]})        # nor from a wire somebody twisted with it
    one = next(c for c in look(doc, text)["changes"] if c["line"] == "K05")
    assert (one["state"], one["message"]) == ("asked", "W99 was twisted with it here.")
    assert "the twist with W99" in next(c for c in look(doc, lines(K05=None))["changes"] if c["id"] == "K05:gone")["message"]
    doc["wires"].pop()
    for w in wires(doc, "K05"):
        del w["twist"]
    assert found(doc, LIST) == {"K05:kind": ("differs", "twisted", "loose", "twisted")}


def test_to_a_finished_cable_the_cable_is_made_anew():
    doc, text = first(), lines(K07=BOUGHT)
    got = look(doc, text)
    assert [(c["id"], c["what"], c["state"], c["wires"]) for c in got["changes"]] == [("K07:remade", "remade", "offered", ["W19", "W20"])]
    got = done(doc, text)
    assert got["edits"] == [{"do": "remove", "wires": ["W19", "W20"], "runs": ["S7"], "nodes": [], "connectors": ["main-J7", "payload-J4"]}] and got["make"] == ["K07"]
    assert "made" not in row(got["document"], "K07") and row(got["document"], "K07")["kind"] == "finished"
    wire(doc, "W19")["color"], run(doc, "K07")["covering"] = "RD", "sleeve"        # and what a person did to the old one is said
    one = look(doc, text)["changes"][0]
    assert one["state"] == "asked" and "colour of W19" in one["message"] and "what was written of S7" in one["message"]


def test_a_cable_that_is_bought_has_its_part_and_its_length_from_the_list():
    doc = first(K07=BOUGHT)
    assert found(doc, lines(K07=BOUGHT)) == {}
    text = lines(K07=BOUGHT.replace("EX-7", "EX-8").replace("180", "200"))
    assert found(doc, text) == {"K07:length": ("offered", "180 mm", "180 mm", "200 mm"), "K07:type": ("offered", "EX-7", "EX-7", "EX-8")}
    assert [e["do"] for e in done(doc, text)["edits"]] == ["length", "type"]
    assert [c["id"] for c in look(doc, LIST)["changes"]] == ["K07:remade"] and done(doc, LIST)["make"] == ["K07"]


def test_a_cable_that_cannot_be_made_anew_waits():
    got = look(first(), lines(K07="K07;main;J7;payload;J4;coax;;180;;RG178;;"))
    assert [(c["id"], c["state"], c["options"]) for c in got["changes"]] == [("K07:remade", "waits", [])] and [x["id"] for x in got["open"]] == ["K07"]


# ---- its length --------------------------------------------------------------------------------------------------

def led(doc: dict) -> dict:
    """K02 led over a branch point by hand, in two runs of 300 mm."""
    old = run(doc, "K02")
    doc["topology"]["nodes"] = [{"id": "B1"}]
    doc["topology"]["segments"] = [s for s in doc["topology"]["segments"] if s is not old] + [
        {"id": "S21", "between": ["main-J2", "B1"], "length_mm": 300}, {"id": "S22", "between": ["B1", "sensor-B-J1"], "length_mm": 300}]
    return doc


def test_a_length_is_not_taken_where_a_person_led_the_cable_over_branch_points():
    doc, text = led(first()), lines(K02=cell("K02", LENGTH, "650"))
    assert found(doc, LIST) == {}
    one, = look(doc, text)["changes"]
    assert (one["id"], one["state"], one["design"], one["list"], one["options"]) == ("K02:length", "asked", "600 mm", "650 mm", ["keep"]) and "branch points" in one["message"]
    assert refusal(done(doc, text, {"K02:length": "take"})) == "bad-choice"
    assert found(done(doc, text, {"K02:length": "keep"})["document"], text)["K02:length"][0] == "differs"
    alone = done(doc, lines(K02=None), {"K02:gone": "take"})["edits"][0]
    assert (alone["runs"], alone["nodes"]) == (["S21", "S22"], ["B1"])


def test_a_length_says_who_else_goes_through_the_run():
    doc = first()
    doc["connectors"] += [{"id": "X", "pincount": 1}, {"id": "Y", "pincount": 1}]
    doc["topology"]["segments"] += [{"id": "S31", "between": ["X", "main-J1"]}, {"id": "S32", "between": ["sensor-A-J1", "Y"]}]
    doc["wires"].append({"id": "W99", "from": "X.1", "to": "Y.1", "awg": 28})
    one, = look(doc, lines(K01=cell("K01", LENGTH, "400")))["changes"]
    assert one["message"] == "W99 goes through this run too." and done(doc, lines(K01=None), {"K01:gone": "take"})["edits"][0]["runs"] == []


# ---- lines that come and go --------------------------------------------------------------------------------------

def test_a_new_line_is_made_if_it_is_certain():
    text = lines(K11="K11;main;J11;payload;J8;loose;26;210;1.0;;;")
    got = look(first(), text)
    assert got["changes"] == [] and [(x["id"], x["state"], x["change"]) for x in got["lines"] if x["change"] == "new"] == [("K11", "certain", "new")]
    assert done(first(), text, make=True)["make"] == done(first(), text, make=["K11"])["make"] == ["K11"]
    assert refusal(done(first(), lines(K11="K11;main;J1;payload;J8;loose;26;210;1.0;;;"), make=["K11"])) == "line-waits"


def test_a_line_that_is_gone_is_kept_until_somebody_says_otherwise():
    doc, text = first(), lines(K05=None)
    one, = look(doc, text)["changes"]
    assert (one["id"], one["state"], one["options"]) == ("K05:gone", "asked", ["take"]) and one["message"] == "W14, W15, W16, W17, S5, main-J5 and payload-J2 would go."
    assert done(doc, text)["edits"] == [] and [r["id"] for r in done(doc, text)["document"]["connections"]["rows"]][-1] == "K05"
    got = done(doc, text, {"K05:gone": "take"})
    assert got["edits"] == [{"do": "remove", "wires": ["W14", "W15", "W16", "W17"], "runs": ["S5"], "nodes": [], "connectors": ["main-J5", "payload-J2"]}]
    assert len(got["document"]["connections"]["rows"]) == 9


def test_a_housing_stays_with_a_line_that_goes_if_something_else_uses_it():
    doc = first()
    doc["connectors"].append({"id": "X", "pincount": 1})
    doc["topology"]["segments"].append({"id": "S31", "between": ["X", "main-J5"]})
    doc["wires"].append({"id": "W99", "from": "X.1", "to": "main-J5.4", "awg": 28})
    assert done(doc, lines(K05=None), {"K05:gone": "take"})["edits"][0]["connectors"] == ["payload-J2"]


def test_another_id_with_the_same_ends_may_be_the_same_line():
    text = lines(K09=None, K19="K19;main;J9;payload;J5;loose;28;320;0.95;;;")
    got = look(first(), text)
    assert got["renamed"] == [{"id": "K19", "was": "K09"}] and [c["id"] for c in got["changes"]] == ["K09:gone"]
    got = look(first(), text, renamed={"K19": "K09"})
    assert got["renamed"] == got["changes"] == got["gone"] == []
    got = done(first(), text, renamed={"K19": "K09"})
    assert got["edits"] == [] and [w["id"] for w in row(got["document"], "K19")["made"]["wires"]] == ["W25", "W26"]
    for bad in ({"K19": "K01"}, {"K77": "K09"}, {"K01": "K09"}, ["K09"]):
        assert refusal(change(first(), {"renamed": bad}, [], STYLES, text.encode())) == "bad-choice"
    two = lines(K09=None, K19="K19;main;J9;payload;J5;loose;28;320;0.95;;;", K29="K29;main;J9;payload;J5;loose;28;320;0.95;;;")
    assert look(first(), two)["renamed"] == []          # nobody can say which


def test_a_line_twice_in_the_list_or_with_a_cell_nobody_can_read_waits():
    got = look(first(), LIST + cell("K01", LENGTH, "400") + "\n")
    assert [(c["id"], c["state"]) for c in got["changes"]] == [("K01:cells", "waits")] and "2 times" in got["changes"][0]["message"]
    assert [(c["id"], c["state"]) for c in look(first(), lines(K01=cell("K01", LENGTH, "long")))["changes"]] == [("K01:cells", "waits")]


# ---- wires that come and go --------------------------------------------------------------------------------------

def without(doc: dict, *ids: str) -> dict:
    doc["wires"] = [w for w in doc["wires"] if w["id"] not in ids]
    return doc


def test_a_wire_a_person_took_out_stays_out_and_is_offered_again():
    doc, text = without(first(), "W11"), lines(K04="K04;main;J4;payload;J1;loose;26;300;1.0;;;")
    got = look(doc, text)["changes"]
    assert [(c["id"], c["state"], c["options"], c["made"], c["list"]) for c in got] == [
        ("K04:gauge", "offered", ["take"], "28 AWG, 0.95 mm", "26 AWG, 1 mm"), ("K04:wire-out:W11", "differs", ["take"], "1-1 FAULT", "1-1 FAULT")]
    got = done(doc, text)
    assert [e["do"] for e in got["edits"]] == ["wire"] and found(got["document"], text)["K04:wire-out:W11"][0] == "differs"
    back = done(doc, text, {"K04:gauge": "take", "K04:wire-out:W11": "take"}, last={"W": 40})
    assert back["edits"][1] == {"do": "add", "line": "K04", "new": {"id": "W41", "from": "main-J4.1", "to": "payload-J1.1", "signal": "FAULT", "awg": 26, "od_mm": 1.0}}
    assert [w["id"] for w in row(back["document"], "K04")["made"]["wires"]] == ["W41", "W12", "W13"]             # no id is used twice


def test_a_cable_a_person_took_out_stays_out_and_can_be_made_again():
    doc = without(first(), "W9", "W10")
    one, = look(doc, LIST)["changes"]
    assert (one["id"], one["state"], one["options"]) == ("K03:cable-out", "differs", ["take"]) and done(doc, LIST)["make"] == []
    got = done(doc, LIST, {"K03:cable-out": "take"})
    assert got["make"] == ["K03"] and got["edits"] == [{"do": "remove", "wires": [], "runs": ["S3"], "nodes": [], "connectors": []}]


def second_pin(doc: dict) -> dict:
    """Pin 2 of both boards of K09 has a net now."""
    for i in ("main-J9", "payload-J5"):
        next(p for p in pins(doc, i) if p["pin"] == "2").update(net="ALERT2")
        next(p for p in pins(doc, i) if p["pin"] == "2").pop("nc", None)
    return doc


def test_a_wire_that_is_possible_now_is_offered():
    doc = second_pin(first())
    assert found(doc) == {"K09:wire-new:2-2": ("offered", "", "", "2-2 ALERT2")}
    got = done(doc)
    assert got["edits"] == [{"do": "add", "line": "K09", "new": {"id": "W29", "from": "main-J9.2", "to": "payload-J5.2", "signal": "ALERT2", "awg": 28, "od_mm": 0.95}}]


def test_a_wire_a_person_added_is_not_touched_and_what_wants_its_pin_waits():
    doc = first()
    doc["connectors"].append({"id": "X", "pincount": 1})
    doc["topology"]["segments"].append({"id": "S31", "between": ["X", "main-J9"]})
    doc["wires"].append({"id": "W99", "from": "X.1", "to": "main-J9.2", "awg": 28})
    assert found(doc, LIST) == {}
    one, = look(second_pin(doc))["changes"]
    assert (one["state"], one["options"], one["message"]) == ("waits", [], "Pin main-J9.2 would have W99 on it too.")
    gone = done(doc, lines(K09=None), {"K09:gone": "take"})["edits"][0]
    assert "W99" not in gone["wires"] and gone["connectors"] == ["payload-J5"]


def test_a_wire_a_person_put_where_the_list_wants_one_is_that_one():
    doc = second_pin(first())
    doc["wires"].append({"id": "W99", "from": "payload-J5.2", "to": "main-J9.2", "awg": 28, "od_mm": 0.95, "color": "RD"})
    assert found(doc) == {}
    got = done(doc)["document"]
    assert row(got, "K09")["made"]["wires"][-1] == {"id": "W99", "from": "main-J9.2", "to": "payload-J5.2", "nets": ["ALERT2", "ALERT2"], "awg": 28, "color": "RD"}
    assert found(got) == {}


def test_a_wire_nobody_wants_any_more_goes_unless_a_person_changed_it():
    doc = first()
    for i in ("main-J4", "payload-J1"):
        pins(doc, i)[0].pop("net")
    assert found(doc)["K04:wire-gone:W11"] == ("offered", "1-1 FAULT", "1-1 FAULT", "")
    assert done(doc)["edits"] == [{"do": "remove", "wires": ["W11"], "runs": [], "nodes": [], "connectors": []}]
    doc["labels"] = [{"id": "L1", "text": "{wire}", "where": "W11.from"}]
    one, = look(doc)["changes"]
    assert one["state"] == "asked" and one["message"] == "Changed here: what was written of it."
    kept = done(doc, choose={"K04:wire-gone:W11": "keep"})
    assert kept["edits"] == [] and found(kept["document"]) == {}                     # it is a wire a person has now


def test_a_net_with_another_name_is_the_same_wire():
    doc = first()
    for i in ("main-J4", "payload-J1"):
        pins(doc, i)[0]["net"] = "ALARM"
    assert found(doc) == {"K04:named:W11": ("offered", "FAULT", "FAULT", "ALARM")}
    assert done(doc)["edits"] == [{"do": "wire", "wires": ["W11"], "set": {"signal": "ALARM"}}]
    wire(doc, "W11")["signal"] = "TRIP"
    assert found(doc) == {"K04:named:W11": ("asked", "FAULT", "TRIP", "ALARM")}


def test_a_net_that_goes_with_none_at_the_other_end_waits_and_takes_nothing_away():
    doc = first()
    pins(doc, "payload-J1")[0]["net"] = "ALARM"
    got = look(doc)
    assert [(c["id"], c["state"], c["options"]) for c in got["changes"]] == [("K04:pins", "waits", [])] and [x["id"] for x in got["open"]] == ["K04"]
    settle = {"K04": {"pins": "1-1, 2-2, 3-3"}}
    assert found(doc, settle=settle) == {}
    after = done(doc, settle=settle)["document"]
    assert row(after, "K04")["settled"] == settle["K04"] and found(after) == {}      # and it is kept with the line
    assert take(doc, {"settle": settle}, [], STYLES)["issues"][0]["code"] == "line-made"


def test_a_wire_a_person_moved_stays_and_two_on_one_pin_are_refused():
    doc = first()
    wire(doc, "W1")["to"], wire(doc, "W2")["to"] = "sensor-A-J1.2", "sensor-A-J1.1"         # by hand
    assert found(doc)["K01:moved:W1"] == ("differs", "1-1 +5V", "1-2 +5V", "1-1 +5V")
    assert refusal(done(doc, choose={"K01:moved:W1": "take"})) == "pin-taken"
    assert [e["wire"] for e in done(doc, choose={"K01:moved:W1": "take", "K01:moved:W2": "take"})["edits"]] == ["W1", "W2"]
    assert [e["wire"] for e in done(swapped(doc))["edits"]] == ["W3", "W4"]
    wire(doc, "W3")["to"], wire(doc, "W1")["to"] = "sensor-A-J1.2", "sensor-A-J1.3"         # W4 has nowhere to go now, so W3 neither
    assert found(doc)["K01:moved:W3"] == ("waits", "3-3 SDA", "3-2 SDA", "3-4 SDA") and done(doc)["edits"] == []


def test_a_wire_the_list_crosses_is_a_new_one():
    doc, text = first(), lines(K01="K01;main;J1;sensor-A;J1;loose;28;350;0.95;;1-1, 2-2, 3-4, 4-3;")
    assert {k: v[0] for k, v in found(doc, text).items()} == dict.fromkeys(("K01:wire-gone:W3", "K01:wire-gone:W4", "K01:wire-new:3-4", "K01:wire-new:4-3"), "offered")
    wire(doc, "W3")["color"] = "GN"                     # but not if that would lose what a person did
    assert found(doc, text)["K01:wire-gone:W3"][0] == "asked"


def test_a_wire_is_known_by_its_nets_first_and_then_by_its_pins():
    at = lambda *all_: [((a, b), (n, n)) for a, b, n in all_]                      # noqa: E731
    made = at(("1", "1", "V"), ("2", "2", "SDA"), ("3", "3", "SCL"), ("4", "4", "GND"), ("5", "5", "GND"))
    assert recognise(made, made) == {i: i for i in range(5)}
    assert recognise(made, at(("1", "1", "V"), ("2", "3", "SDA"), ("3", "2", "SCL"))) == {0: 0, 1: 1, 2: 2}
    assert recognise(made, at(("1", "1", "VCC"))) == {0: 0}                                            # another name on its pins
    assert recognise(made, at(("6", "6", "GND"), ("5", "5", "GND"), ("7", "7", "GND"))) == {4: 1, 3: 0}  # those that stay first, then by the pin
    assert recognise(made, at(("9", "9", "NEW"))) == {}
    assert recognise(at(("1", "1", "/a/SDA")), at(("4", "4", "/b/SDA"))) == {0: 0}
    assert recognise(at(("1", "1", "A")), at(("1", "1", "B")), (False, False)) == {}                  # at other connectors a pin says nothing


# ---- another connector -------------------------------------------------------------------------------------------

ELSEWHERE = lines(K08="K08;main;J8;sensor-B;J4;loose;28;220;0.95;;;")


def test_a_cable_to_another_connector_takes_its_plug_and_its_wires_along_by_nets():
    doc = first()
    assert found(doc, ELSEWHERE) == {"K08:ends": ("offered", "main.J8 to sensor-B.J3", "main.J8 to sensor-B.J3", "main.J8 to sensor-B.J4")}
    got = done(doc, ELSEWHERE)
    replace, *moved = got["edits"]
    assert replace == {"do": "replace", "connector": "sensor-B-J3", "style": "jst-gh-04", "map": {"1": "3", "2": "4", "3": "1", "4": "2"}, "interface": "sensor-B-J4",
                       "pins": {str(n): str(n) for n in range(1, 5)}, "label": "for sensor-B.J4"}
    assert [(e["wire"], e["to"]) for e in moved] == [("W21", "sensor-B-J3.3"), ("W22", "sensor-B-J3.4"), ("W23", "sensor-B-J3.1"), ("W24", "sensor-B-J3.2")]
    assert row(got["document"], "K08")["to"] == "sensor-B.J4" and got["make"] == [] and set(got["ways"]) == {w["id"] for w in doc["wires"]}


def test_what_has_no_place_at_another_connector_is_asked():
    doc = first()
    for p, net in zip(pins(doc, "sensor-B-J4"), ("GND", "+3V3", "TX", None)):
        p.pop("net", None) if net is None else p.update(net=net)
    one = next(c for c in look(doc, ELSEWHERE)["changes"])
    assert one["state"] == "asked" and one["message"] == "No place there, and gone then: W22 RX. " + KEEPS


KEEPS = 'Its plug keeps its name sensor-B-J3, and gets the label "for sensor-B.J4".'


def test_a_plug_that_goes_along_is_labelled_with_where_it_goes_as_its_name_says_where_it_was():
    doc = first()
    plug = next(c for c in doc["connectors"] if c["id"] == "sensor-B-J3")
    there = next(c for c in look(doc, ELSEWHERE)["changes"])
    assert (there["state"], there["message"]) == ("offered", KEEPS)
    now = done(doc, ELSEWHERE)["document"]                      # the row and its record: the edits are the editor's
    at = next(b for b in now["bindings"] if b["connector"] == "sensor-B-J3")
    at["interface"] = "sensor-B-J4"
    next(c for c in now["connectors"] if c["id"] == "sensor-B-J3")["label"] = "for sensor-B.J4"
    for w, pin in zip(("W21", "W22", "W23", "W24"), "3412"):
        next(x for x in now["wires"] if x["id"] == w)["to"] = "sensor-B-J3." + pin
    back = done(now, LIST)["edits"][0]                         # where its name says it is, it needs none
    assert (back["interface"], back["label"]) == ("sensor-B-J3", "")
    assert next(c for c in look(now, LIST)["changes"])["message"] == ""
    gone = next(c for c in look(now, lines(K08=None))["changes"] if c["what"] == "gone")
    assert "changed here" not in gone["message"]                # no person wrote it
    plug["label"] = "Radio"                                     # what a person wrote stays
    assert next(c for c in look(doc, ELSEWHERE)["changes"])["message"] == "Its plug keeps its name sensor-B-J3 and its label."
    assert "label" not in done(doc, ELSEWHERE)["edits"][0]


def test_a_plug_that_others_use_stays_and_the_cable_goes_to_a_new_one():
    doc = first()
    doc["connectors"].append({"id": "X", "pincount": 1})
    doc["topology"]["segments"].append({"id": "S31", "between": ["X", "sensor-B-J3"]})
    doc["wires"].append({"id": "W99", "from": "X.1", "to": "sensor-B-J3.4", "awg": 28})
    got = done(doc, ELSEWHERE)
    assert got["edits"][0] == {"do": "lead", "runs": ["S8"], "from": "sensor-B-J3", "to": "sensor-B-J4"} and [e["do"] for e in got["edits"][1:]] == ["pins"] * 4
    assert [c["id"] for c in got["document"]["connectors"]][-1] == "sensor-B-J4" and got["document"]["bindings"][-1]["interface"] == "sensor-B-J4"
    doc["wires"][-1]["from"], doc["wires"][-1]["to"] = "main-J8.4", "sensor-B-J3.4"      # and one that goes the same way keeps the run
    assert [(c["id"], c["state"]) for c in look(doc, ELSEWHERE)["changes"]] == [("K08:ends", "waits")]


def test_a_cable_a_person_put_on_another_connector_stays_there():
    doc = first()
    next(b for b in doc["bindings"] if b["connector"] == "sensor-B-J3").update(interface="sensor-B-J4")
    assert found(doc, LIST)["K08:ends"][0] == "differs"
    third = lines(K08="K08;main;J11;sensor-B;J3;loose;28;220;0.95;;;")        # its nets go with none there
    assert found(doc, third)["K08:ends"][0] == "waits"
    held = next(d for d in doc["devices"] if d["id"] == "sensor-B")["interfaces"]
    held.append(dict(copy.deepcopy(next(i for i in held if i["ref"] == "J4")), id="sensor-B-J5", ref="J5"))
    next(b for b in doc["bindings"] if b["connector"] == "sensor-B-J3").update(interface="sensor-B-J5")
    one = next(c for c in look(doc, ELSEWHERE)["changes"])        # made at J3, put on J5, and the list says J4
    assert (one["id"], one["state"], one["options"], one["design"], one["list"]) == ("K08:ends", "asked", ["take", "keep"], "main.J8 to sensor-B.J5", "main.J8 to sensor-B.J4")
    assert done(doc, ELSEWHERE)["edits"] == []


def test_the_two_ends_the_other_way_round_are_the_same_cable():
    assert found(first(), lines(K04="K04;payload;J1;main;J4;loose;28;300;0.95;;1-1, 2-2, 3-3;")) == {}


def renamed_on_the_board(doc: dict, new=True) -> dict:
    """What was J6 of the payload is J7, and there is a new J6."""
    held = next(d for d in doc["devices"] if d["id"] == "payload")["interfaces"]
    one = next(i for i in held if i["ref"] == "J6")
    if new:
        held.append(dict(copy.deepcopy(one), id="payload-J6-2"))
    one["ref"] = "J7"
    return doc


def test_a_name_that_is_another_connector_now_is_always_asked():
    doc = renamed_on_the_board(first(), new=False)      # only the name is another one, as far as anybody knows: nothing to do
    one, = look(doc, LIST)["changes"]
    assert (one["id"], one["state"], one["options"], one["design"], one["list"]) == ("K10:ends", "differs", [], "main.J10 to payload.J7", "main.J10 to payload.J6")
    assert found(doc, lines(K10="K10;main;J10;payload;J7;loose;28;150;0.95;;;")) == {}
    doc = renamed_on_the_board(first())
    one, = look(doc, LIST)["changes"]
    assert (one["id"], one["state"], one["options"], one["design"], one["list"]) == ("K10:ends", "asked", ["take"], "main.J10 to payload.J7", "main.J10 to payload.J6")
    assert "Which of them is the cable for?" in one["message"]
    assert done(doc, LIST)["edits"] == [] and found(done(doc, LIST)["document"], LIST)["K10:ends"][0] == "asked"
    assert done(doc, LIST, {"K10:ends": "take"})["edits"][0]["interface"] == "payload-J6-2"
    assert found(doc, lines(K10="K10;main;J10;payload;J7;loose;28;150;0.95;;;")) == {}        # the list says which


# ---- one comparison, and the choices made of it ------------------------------------------------------------------

def test_a_choice_is_only_taken_from_the_comparison_it_was_made_of():
    doc, text = first(), lines(K01=cell("K01", LENGTH, "400"))
    token, spec = look(doc, text)["token"], {"choose": True}
    assert look(doc, text)["token"] == token
    other = copy.deepcopy(doc)
    wire(other, "W1")["color"] = "BN"
    for doc_, spec_, text_ in ((other, dict(spec, token=token), text), (doc, dict(spec, token=token), LIST), (doc, dict(spec, token=token, insulation={"28 AWG": 1.0}), text), (doc, spec, text)):
        before = copy.deepcopy(doc_)
        assert refusal(change(doc_, spec_, [], STYLES, text_.encode())) == "stale-comparison" and doc_ == before
    assert change(doc, dict(spec, token=token), [], STYLES, text.encode())["document"]


@pytest.mark.parametrize("at, damaged", [("wires", 7), ("wires", ["W1", None]), ("wires", [{"id": "W1", "nets": 7, "from": 1}]), ("wires", [{"id": {"a": 1}}]), ("ends", "main-J1"), ("ends", [None, 7]), ("ends", []),
                                         ("ends", [{"connector": ["x"]}]), ("runs", 7), ("runs", [None, {"id": "S1"}])])
def test_a_record_somebody_damaged_is_compared_as_far_as_it_can_be_read(at, damaged):
    doc = first()
    row(doc, "K01")["made"][at] = damaged
    assert {c["line"] for c in look(doc, LIST_2)["changes"]} >= {"K02", "K04", "K07", "K08"}
    assert done(doc, LIST_2)["document"]
    row(doc, "K08")["made"][at] = damaged
    assert done(doc, LIST_2)["document"]


def test_a_choice_that_is_none_is_refused():
    doc, text = first(), lines(K01=cell("K01", LENGTH, "400"))
    for choose, code in (({"K01:colour": "take"}, "bad-choice"), ({"K01:length": "keep"}, "bad-choice"), ({"K01:length": "yes"}, "bad-choice"), (["K01:length"], "bad-choice"), (None, "bad-choice")):
        assert refusal(done(doc, text, choose)) == code, choose


def test_a_list_taken_without_a_comparison_changes_nothing_that_is_made():
    doc = first()
    got = take(doc, {}, [], STYLES, LIST_2.encode())
    for r in doc["connections"]["rows"]:
        assert row(got["document"], r["id"]) == r
    assert {k: v for k, v in got["document"].items() if k != "connections"} == {k: v for k, v in doc.items() if k != "connections"}
    assert got["document"]["kabelschau"] == doc["kabelschau"]


def test_everything_at_once():
    got = done(first(), LIST_2, make=True)
    assert [c["id"] for c in look(first(), LIST_2)["changes"]] == ["K01:length", "K01:gauge", "K02:kind", "K02:length", "K04:gauge", "K07:remade", "K08:ends", "K05:gone", "K09:gone"]
    assert got["make"] == ["K11", "K07"] and got["document"]["kabelschau"] == first()["kabelschau"]


def rounds() -> list:
    """``(design, list, spec, choices)``: comparisons in which every kind of change, of answer and of edit comes (tests/test_bridge.py)."""
    out, moved, used, crossed = first(), swapped(first()), first(), second_pin(first())
    without(out, "W9", "W10", "W12")
    run(out, "K01")["length_mm"] = 380
    next(p for p in pins(moved, "payload-J1") if p["pin"] == "1")["net"] = "ALARM"
    used["connectors"].append({"id": "X", "pincount": 1})
    used["topology"]["segments"].append({"id": "S31", "between": ["X", "sensor-B-J3"]})
    used["wires"].append({"id": "W99", "from": "X.1", "to": "sensor-B-J3.4", "awg": 28})
    for i in ("main-J4", "payload-J1"):
        pins(crossed, i)[0]["net"], pins(crossed, i)[1]["net"] = "ALARM", None
        del pins(crossed, i)[1]["net"]
    return [(first(), LIST_2, {}, {}), (first(K07=BOUGHT), lines(K07=BOUGHT.replace("EX-7", "EX-8")), {}, True), (first(), LIST_2, {"make": True, "renamed": {"K19": "K09"}}, dict.fromkeys(("K01:gauge", "K01:length", "K02:kind", "K05:gone", "K07:remade", "K08:ends"), "take")),
            (out, lines(K01=cell("K01", LENGTH, "400"), K06=cell("K06", TYPE, "RG316")), {}, {"K01:length": "keep", "K03:cable-out": "take", "K04:wire-out:W12": "take", "K06:type": "take"}),
            (moved, lines(K02=cell("K02", LENGTH, "long")), {}, True), (used, ELSEWHERE, {}, True), (crossed, None, {}, True)]


def test_a_system_of_250_wires_is_compared_in_a_moment():
    parts = [("J%d" % n, GH4 if n % 2 else ZH2, ["A%d" % n, "B%d" % n, "C%d" % n, "GND"][:4 if n % 2 else 2]) for n in range(1, 85)]
    boards = [board(kicad(name, parts), name + ".kicad_pcb") for name in ("a", "b")]
    text = HEAD + "".join("K%d;a;J%d;b;J%d;loose;28;%%d;0.95;;;\n" % (n, n, n) for n in range(1, 85))
    got = take(EMPTY, {"ties": {"a": "a.kicad_pcb", "b": "b.kicad_pcb"}, "make": True}, boards, STYLES, (text % ((300,) * 84)).encode())
    assert len(got["document"]["wires"]) == 252
    at = time.perf_counter()
    assert len(look(got["document"], text % ((310,) * 84))["changes"]) == 84
    assert time.perf_counter() - at < 5
