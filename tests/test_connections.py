"""A list of connections: how it is read, which of its lines are certain and why the others wait, and the record in the
design. The boards are made up (listed.py): ten cables between four boards, one of them with no file."""
import copy
import time
from pathlib import Path

import pytest

from kabelschau import cells, connections, lines, reader, standing
from kabelschau.connections import COLUMNS, KINDS, pairs, read, reasons
from kabelschau.design import Design
from kabelschau.kicad import apply_update, compare, read_board
from kabelschau.taking import read as look, take
from kabelschau.writer import dump
from listed import CAN, EMPTY, FC, FILES, GH4, HEAD, kicad, LIST, PLUGS, SENSOR, SH4, TIES, ZH2, ZH3
from test_kicad import harness, LIBRARY
from test_kicad_add import fc_and_sensor_a, with_sensor_b

STYLES = LIBRARY + PLUGS
FIXTURES = Path(__file__).parent / "fixtures" / "connections"


def board(text: str, name: str) -> dict:
    return read_board(text, name)["board"]


BOARDS = [board(text, name) for name, text in FILES.items()]


def taken(text=LIST, doc=EMPTY, boards=BOARDS, styles=STYLES, **spec) -> dict:
    return take(doc, dict({"name": "cables.csv", "ties": TIES}, **spec), boards, styles, text.encode() if isinstance(text, str) else text)


def lines_of(got: dict) -> dict:
    return {x["id"]: x for x in got["lines"]}


def codes(line: dict) -> list:
    return [r["code"] for r in line["reasons"]]


def one(row: str, **more) -> dict:
    """The one line a list with this row gives; the boards it does not name are left out of the ties."""
    ties = {k: v for k, v in TIES.items() if ";%s;" % k in row}
    got = taken(HEAD + row + "\n", ties=ties, **more)
    assert got["document"] is not None, got["issues"]
    return got["lines"][0]


def cell(role: str, text: str, unit: str = "") -> tuple:
    return connections._cell(role, text, unit)


# ---- the system of four boards and ten cables ----------------------------------------------------------------

def test_the_fixtures_are_the_boards_and_the_list_made_here():
    for name, text in dict(FILES, **{"cables.csv": LIST}).items():
        assert (FIXTURES / name).read_text(encoding="utf-8") == text, name


def test_ten_cables_over_four_boards_meet_every_reason_and_three_are_certain():
    got = taken()
    all_ = lines_of(got)
    assert got["issues"] == [] and len(got["lines"]) == 10 and len(got["boards"]) == 4
    assert {i: codes(x) for i, x in all_.items()} == {
        "K01": [], "K02": [], "K03": [],
        "K04": ["several-housings", "several-housings"],
        "K05": ["not-fitted"],
        "K06": ["several-housings", "several-housings", "kind-differs", "kind-differs"],
        "K07": ["no-board", "no-housing"],
        "K08": ["names-open", "insulation-missing", "insulation-missing"],
        "K09": ["no-connector", "no-terminal"],
        "K10": ["bad-line", "bad-line", "names-open", "pin-taken", "no-housing"]}
    assert {c for x in got["lines"] for c in codes(x)} == set(lines.CODES)
    assert [i for i, x in all_.items() if x["state"] == "certain"] == ["K01", "K02", "K03"]
    assert all((x["state"] == "waits") == bool(x["reasons"]) for x in got["lines"])


def test_a_certain_line_says_which_pins_housings_and_nets():
    line = lines_of(taken())["K01"]
    assert [(w["from"], w["to"], w["net"]) for w in line["wires"]] == [("1", "1", "+5V"), ("2", "2", "CANH"), ("3", "3", "CANL"), ("4", "4", "GND")]
    assert line["ends"]["from"] == {"board": "fc", "connector": "J1", "device": "fc", "interface": "fc-J1", "plug": "", "housing": "jst-gh-04",
                                    "pins": [{"pin": str(i), "net": n, "state": "net"} for i, n in enumerate(CAN, 1)],
                                    "housings": [{"style": "jst-gh-04", "model": line["ends"]["from"]["housings"][0]["model"]}]}
    assert line["left"] == {"from": [], "to": []} and line["not_given"] == [] and line["line"] == 2 and line["change"] == "new"


def test_nothing_is_made_of_the_list():
    doc = taken()["document"]
    assert (doc["connectors"], doc["wires"], doc["styles"], doc["topology"]) == ([], [], [], {"nodes": [], "segments": []})
    assert "bindings" not in doc and "cables" not in doc and all("made" not in r for r in doc["connections"]["rows"])


def test_every_connector_of_a_board_is_recorded_with_its_pins_used_or_not():
    got = taken()
    devices = {d["id"]: d for d in got["document"]["devices"]}
    assert [i["ref"] for i in devices["fc"]["interfaces"]] == ["J%d" % n for n in range(1, 10)]           # J9 is in no line; no resistor
    assert devices["fc"]["source"]["file"] == "fc.kicad_pcb" and all(i["pins"] for i in devices["fc"]["interfaces"])
    assert devices["sensor-A"]["source"] == devices["sensor-B"]["source"]                               # one file, two boards
    assert {i["id"] for i in devices["sensor-A"]["interfaces"]}.isdisjoint(i["id"] for i in devices["sensor-B"]["interfaces"])
    assert devices["receiver"] == {"id": "receiver", "interfaces": [{"id": "receiver-J1", "ref": "J1"}]}   # no file: a name, and no pins
    assert [(b["name"], b["state"], b["proposed"], b["connectors"]) for b in got["boards"]] == [
        ("fc", "new", "fc.kicad_pcb", 9), ("receiver", "no-file", "", 1), ("sensor-A", "new", "", 6), ("sensor-B", "new", "", 6)]


def test_a_file_is_proposed_only_for_a_name_that_is_the_same():
    """And a proposal is not taken: the line waits until somebody says so."""
    row = "K1;%s;J1;x;J1;loose;28;1;;;;"
    for name, proposed in (("fc", "fc.kicad_pcb"), ("FC", "fc.kicad_pcb"), ("Flight Computer", "fc.kicad_pcb"), ("fc2", ""), ("sensor-A", "")):
        got = taken(HEAD + row % name, ties={})
        assert got["boards"][-1 if name != "sensor-A" else 0]["proposed"] == proposed or got["boards"][0]["proposed"] == proposed, name
        assert "no-board" in codes(got["lines"][0]) and all(b["state"] == "no-file" for b in got["boards"])
    two = [board(FC, "a/fc.kicad_pcb"), board(kicad("Another", [("J1", ZH2, ["A", "B"])]), "b/fc.kicad_pcb")]
    assert all(not b["proposed"] for b in taken(HEAD + row % "fc", boards=two, ties={})["boards"])         # two of one name: nobody can say


# ---- reading ----------------------------------------------------------------------------------------------------

GERMAN = """\
Kabelliste Musteranlage;;;;;;;;
Kabel-Nr;von Platine;von Stecker;nach Platine;nach Stecker;Art;Querschnitt;Länge in cm;Isolation (mm);Belegung;Bemerkung;Preis
K01;fc;J1;sensor-A;J1;verdrillt;0,08;35;0,95;gerade;"erste Zeile
zweite; Zeile";12
"""


def test_german_headings_a_quoted_cell_with_a_line_break_and_a_column_nobody_knows():
    got = read(GERMAN.encode("cp1252"))
    assert got["encoding"] == "windows-1252" and got["delimiter"] == ";" and got["heading"] == 2
    assert [c["role"] for c in got["columns"]] == ["id", "from_board", "from_connector", "to_board", "to_connector", "kind", "gauge", "length",
                                                   "insulation", "pins", "note", ""]
    assert got["rows"] == [{"line": 3, "row": {"id": "K01", "from": "fc.J1", "to": "sensor-A.J1", "kind": "twisted", "mm2": 0.08, "length_mm": 350,
                                               "od_mm": 0.95, "pins": "straight", "note": "erste Zeile zweite; Zeile"}}]
    assert [(i["code"], i["level"]) for i in got["issues"]] == [("encoding", "warning"), ("column-not-read", "warning"), ("above-heading", "warning")]
    assert "Preis" in got["issues"][1]["message"]


@pytest.mark.parametrize("delimiter", [";", ",", "\t"])
def test_a_file_a_paste_and_a_byte_order_mark_are_one_list(delimiter):
    """What a spreadsheet puts on the clipboard is separated by tabs."""
    want = read(LIST.encode())["rows"]
    text = LIST.replace("1-1, 2-2", '"1-1, 2-2"').replace(";", delimiter)
    for data in (text, text.encode(), b"\xef\xbb\xbf" + text.encode(), text.encode("utf-16"), text.replace("\n", "\r\n")):
        got = read(data)
        assert got["rows"] == want and got["delimiter"] == delimiter and got["issues"] == []
    assert read(LIST.replace("K01", "K0X"))["rows"] != want                                              # control


def test_a_cell_is_text():
    got = read(HEAD + '=A1;fc;J1;b;J1;;;;;"=HYPERLINK(""http://example.com"")";;+1\n')["rows"][0]["row"]
    assert (got["id"], got["type"], got["note"]) == ("=A1", '=HYPERLINK("http://example.com")', "+1")


def test_headings_of_two_ends_said_alike_and_ends_in_one_cell():
    alike = read("Cable,Board,Connector,Board,Connector\nK1,fc,J1,b,J2\n")
    assert [c["role"] for c in alike["columns"]] == ["id", "from_board", "from_connector", "to_board", "to_connector"]
    assert read("Cable,From,Connector,To,Connector\nK1,fc,J1,b,J2\n")["rows"] == alike["rows"]             # From is the board where the connector has a column
    for end in ("fc.J1", "fc:J1", "fc/J1", "fc J1", "fc . J1"):
        assert read("Cable,From,To\nK1,%s,b.J2\n" % end)["rows"] == alike["rows"], end
    for end, why in (("fc-J1", "not a board and a connector"), ("fc", "not a board and a connector"), ("fc main J1", "could be"), ("fc.1.J1", "could be")):
        row = read("Cable,From,To\nK1,%s,b.J2\n" % end)["rows"][0]["row"]
        assert "from" not in row and row["unread"] == {"from": end} and why in reasons(row)[0], end


@pytest.mark.parametrize("role, text, unit, want", [
    ("length", "35 cm", "", {"length_mm": 350}), ("length", "0,35 m", "mm", {"length_mm": 350}), ("length", "350", "mm", {"length_mm": 350}),
    ("length", "1.25", "m", {"length_mm": 1250}), ("insulation", "Ø 1,025", "mm", {"od_mm": 1.025}), ("gauge", "AWG 28", "", {"awg": 28}),
    ("gauge", "0,5 mm²", "awg", {"mm2": 0.5}), ("kind", "Koax", "", {"kind": "coax"}), ("kind", "Twisted pair", "", {"kind": "twisted"}),
    ("kind", "konfektioniert", "", {"kind": "finished"}), ("pins", "1 - 4; 2 → 3", "", {"pins": "1-4, 2-3"}), ("pins", "1:4,2:3", "", {"pins": "1-4, 2-3"}),
    ("pins", "gerade", "", {"pins": "straight"})])
def test_what_a_cell_says(role, text, unit, want):
    assert cell(role, text, unit) == (want, "")


@pytest.mark.parametrize("role, text, unit, why", [
    ("length", "350", "", "has no unit"), ("length", "1.200 m", "", "could be 1.2 or 1200 m"), ("length", "1,200", "mm", "could be 1.2 or 1200 mm"),
    ("length", "about 300 mm", "", "not one number"), ("length", "0 mm", "", "not above 0"), ("gauge", "28", "", "has no unit"),
    ("gauge", "28.5 AWG", "", "no AWG size"), ("kind", "cable", "", "could be twisted, coax or finished"), ("kind", "Paar", "", "could be loose or twisted"),
    ("kind", "flat", "", "is not known"), ("pins", "1:1", "", "could be pin 1 to pin 1 only"), ("pins", "4. Jan", "", "makes a date"),
    ("pins", "1-2, 1-3", "", "pin 1 of the first connector twice"), ("pins", "1-3, 2-3", "", "pin 3 of the second connector twice")])
def test_what_is_not_taken_and_why(role, text, unit, why):
    fields, said = cell(role, text, unit)
    assert fields == {} and why in said


def test_a_gauge_without_a_unit_waits_and_says_so_with_and_without_the_file():
    text = LIST.replace("Gauge (AWG)", "Gauge")
    got = taken(text)
    row = got["document"]["connections"]["rows"][0]
    assert "awg" not in row and row["unread"] == {"gauge": "28"}
    line = lines_of(got)["K01"]
    assert codes(line)[0] == "bad-line" and "The size 28 has no unit" in line["reasons"][0]["message"]
    assert lines_of(look(got["document"], {}, [], STYLES))["K01"]["reasons"] == line["reasons"]          # worked out again from the record
    assert lines_of(taken())["K01"]["reasons"] == []                                                      # control: the heading gives it


def test_the_unit_of_the_heading_is_kept_with_a_cell_that_is_not_taken():
    row = read("Cable,From,To,Length (m)\nK1,a.J1,b.J1,1.200\n")["rows"][0]["row"]
    assert row["unread"] == {"length": "1.200 m"} and reasons(row) == ["The length 1.200 m could be 1.2 or 1200 m."]


def test_an_id_twice_and_a_row_without_one_are_lines_that_wait():
    text = HEAD + "K1;fc;J1;sensor-A;J1;loose;28;1;0.95;;;\nK1;fc;J2;sensor-A;J3;loose;28;1;0.95;;;\n;fc;J3;sensor-A;J2;loose;28;1;0.95;;;\n"
    got = taken(text, ties={k: TIES[k] for k in ("fc", "sensor-A")})
    first, second, third = got["lines"]
    assert first["reasons"][0]["message"] == second["reasons"][0]["message"] == "The id K1 is in the list 2 times."
    assert third["id"] == "" and "no id" in third["reasons"][0]["message"] and third["line"] == 4
    alone = taken(text.replace("K1;fc;J2", "K2;fc;J2"), ties={k: TIES[k] for k in ("fc", "sensor-A")})
    assert [codes(x)[:1] for x in alone["lines"]] == [[], ["names-open"], ["bad-line"]]                     # control


def test_what_the_list_leaves_out_is_named_and_not_filled_in():
    line = one("K1;fc;J1;sensor-A;J1;;;;;;;")
    assert line["not_given"] == ["kind", "length", "gauge"] and codes(line) == ["no-terminal"]
    assert line["reasons"][0]["missing"] == "gauge" and "not given" in line["reasons"][0]["message"]
    for row, say in (("K1;fc;;sensor-A;J1", "the board fc and no connector"), ("K1;;J1;sensor-A;J1", "the connector J1 and no board"), ("K1;;;sensor-A;J1", "does not say where")):
        got = taken(HEAD + row + ";loose;28;1;0.95;;;\n", ties={})["lines"][0]
        assert any(say in r["message"] for r in got["reasons"] if r["code"] == "bad-line"), row


def test_a_cell_that_cannot_be_used_is_not_said_to_be_empty():
    line = one("K1;fc;J1;sensor-A;J1;cable;28 mm;1.200 m;0.95;;;")
    assert codes(line) == ["bad-line"] * 3 and line["not_given"] == []                 # and not that a size, or a kind, is missing
    assert all(r["message"].endswith((".", "?")) for r in line["reasons"]), line["reasons"]


def test_a_table_that_is_no_list_is_refused_and_nothing_is_taken():
    for text, code in (("Item,Price\nBolt,3\n", "no-columns"), ("ID,From board,From connector\nK1,a,J1\n", "no-columns"), ("", "empty-file"), (HEAD, "empty-file")):
        got = taken(text, ties={})
        assert [i["code"] for i in got["issues"] if i["level"] == "error"] == [code] and got["document"] is None and got["lines"] == []
    assert "where a cable goes to" in taken("ID,From board,From connector\nK1,a,J1\n", ties={})["issues"][0]["message"]


def test_which_column_has_what_can_be_said():
    text = "Ref,A,B\nK1,fc.J1,b.J1\n"
    assert read(text)["issues"][0]["code"] == "no-columns"
    got = read(text, heading=1, columns={"id": 0, "from": 1, "to": 2})
    assert got["issues"] == [] and got["rows"][0]["row"] == {"id": "K1", "from": "fc.J1", "to": "b.J1"}
    for wrong in ({"id": 9}, {"id": 0, "from": 0}, {"nothing": 0}, {"id": True}):
        assert read(text, heading=1, columns=wrong)["issues"][-1]["code"] == "bad-choice"


def test_cells_without_headings_are_read_as_they_are_said_to_be():
    pasted = "K01\tfc\tJ1\tsensor-A\tJ1\t28 AWG\n\nK02\tfc\tJ2\tsensor-B\tJ1\t28\n"
    columns = {"id": 0, "from_board": 1, "from_connector": 2, "to_board": 3, "to_connector": 4, "gauge": 5}
    got = read(pasted)
    assert [i["code"] for i in got["issues"]] == ["no-columns"] and got["rows"] == [] and got["heading"] == 0
    assert got["top"] == [{"line": 1, "cells": ["K01", "fc", "J1", "sensor-A", "J1", "28 AWG"]}, {"line": 3, "cells": ["K02", "fc", "J2", "sensor-B", "J1", "28"]}]
    got = read(pasted, columns=columns)
    assert got["issues"] == [] and [r["line"] for r in got["rows"]] == [1, 3]
    assert got["rows"][0]["row"] == {"id": "K01", "from": "fc.J1", "to": "sensor-A.J1", "awg": 28}
    assert got["rows"][1]["row"]["unread"] == {"gauge": "28"}                                               # no heading, no unit
    assert read(pasted, columns={"id": 0, "from_board": 1})["issues"][0]["code"] == "no-columns"               # control: still not enough


def test_a_row_with_more_cells_than_headings_is_not_taken_apart():
    row = read("ID,From,To\nK1,a.J1,b.J1,oops\n")["rows"][0]["row"]
    assert row == {"id": "K1", "unread": {"row": "comma"}} and "more cells than the heading" in reasons(row)[0]


def test_the_table_of_headings_can_be_read_by_its_own_rules():
    """The one table to change when a real list says something else: each word stands for one thing, as it is compared."""
    words = [w for said in COLUMNS.values() for w in said.split()]
    assert len(words) == len(set(words)) and all(w == cells.key(w) for w in words)
    assert set(connections._KINDS.values()) == set(KINDS) and not set(connections._KINDS) & set(connections._TWO_KINDS)
    for role, heading in (("gauge", "Wire size (AWG)"), ("length", "Kabellänge [m]"), ("from_board", "From-Board"), ("to_connector", "nach Stecker")):
        assert connections._role(heading) == role


# ---- what a line needs ------------------------------------------------------------------------------------------

def test_pins_in_the_list_say_it_all():
    line = one("K1;fc;J8;sensor-A;J4;loose;28;300;0.8;;1-2, 3-3;")
    assert line["state"] == "certain" and [(w["from"], w["to"]) for w in line["wires"]] == [("1", "2"), ("3", "3")]
    assert line["left"] == {"from": [{"net": "FAN", "pins": ["2"]}], "to": [{"net": "VALVE", "pins": ["1"]}]}
    assert codes(one("K1;fc;J8;sensor-A;J4;loose;28;300;0.8;;;")) == ["names-open"]                         # control
    gone = one("K1;fc;J8;sensor-A;J4;loose;28;300;0.8;;1-7;")
    assert codes(gone) == ["bad-line"] and "J4 of sensor-A has no pin 7" in gone["reasons"][0]["message"]


def test_a_net_left_over_on_one_side_only_is_named_and_stops_nothing():
    more = [board(kicad("More", [("J1", GH4, ["+5V", "CANH", "CANL", "GND"])]), "more.kicad_pcb"),
            board(kicad("Less", [("J1", GH4, ["+5V", None, None, "GND"])]), "less.kicad_pcb")]
    got = take(EMPTY, {"ties": {"more": "more.kicad_pcb", "less": "less.kicad_pcb"}}, more, STYLES, (HEAD + "K1;more;J1;less;J1;loose;28;1;0.95;;;\n").encode())
    line = got["lines"][0]
    assert line["state"] == "certain" and line["left"] == {"from": [{"net": "CANH", "pins": ["2"]}, {"net": "CANL", "pins": ["3"]}], "to": []}


def test_twisted_needs_two_wires_and_coax_needs_plugs_for_it():
    assert codes(one("K1;fc;J1;sensor-A;J1;twisted;28;300;0.95;;1-1;")) == ["kind-differs"]
    assert codes(one("K1;fc;J1;sensor-A;J1;twisted;28;300;0.95;;1-1, 4-4;")) == []                          # control
    coax = one("K1;fc;J6;sensor-A;J5;coax;;300;;RG178;;")
    assert coax["state"] == "certain" and coax["ends"]["from"]["housing"] == "ufl-178"                      # of two that mate, the one made for it
    assert codes(one("K1;fc;J6;sensor-A;J5;coax;;300;;;;")) == ["several-housings", "several-housings"]
    plug = one("K1;fc;J6;sensor-A;J5;coax;;300;;RG316;;", styles=LIBRARY + PLUGS[1:])
    assert codes(plug) == ["no-terminal", "no-terminal"] and "not made for RG316" in plug["reasons"][0]["message"]
    assert codes(one("K1;fc;J1;sensor-A;J1;coax;;300;;RG178;;")) == ["kind-differs", "kind-differs"]


def test_a_finished_cable_needs_no_gauge_and_no_terminal():
    assert one("K1;fc;J1;sensor-A;J1;finished;;300;;CA-300;;")["state"] == "certain"
    assert codes(one("K1;fc;J1;sensor-A;J1;loose;;300;;CA-300;;")) == ["no-terminal"]                       # control


def test_the_insulation_given_for_a_size_goes_for_every_wire_of_it_and_a_cell_goes_before_it():
    text = HEAD + "K1;fc;J1;sensor-A;J1;loose;28;1;;;;\nK2;fc;J2;sensor-B;J1;loose;28;1;0.4;;;\n"
    asked = taken(text)
    assert [codes(x) for x in asked["lines"]] == [["insulation-missing"] * 2, ["no-terminal"] * 2]
    assert asked["sizes"] == [{"size": "28 AWG", "od_mm": None}]
    given = taken(text, insulation={"28 AWG": 0.95})
    assert [codes(x) for x in given["lines"]] == [[], ["no-terminal"] * 2] and given["sizes"] == [{"size": "28 AWG", "od_mm": 0.95}]
    assert given["document"]["connections"]["insulation"] == {"28 AWG": 0.95}
    back = take(given["document"], {"insulation": {"AWG 28": None}}, [], STYLES)
    assert "insulation" not in back["document"]["connections"] and [codes(x) for x in back["lines"]] == [codes(x) for x in asked["lines"]]
    assert taken(text, insulation={"28": 0.95})["issues"][-1]["code"] == "bad-choice"


def test_two_lines_on_one_connector_share_its_housing_and_the_later_waits_for_a_pin_that_is_taken():
    text = HEAD + "K1;fc;J1;sensor-A;J1;loose;28;1;0.95;;1-1, 4-4;\nK2;fc;J1;sensor-B;J1;loose;28;1;0.95;;%s;\n"
    both = taken(text % "2-2, 3-3")
    assert [x["state"] for x in both["lines"]] == ["certain", "certain"]
    clash = taken(text % "2-2, 4-4")["lines"]
    assert clash[0]["state"] == "certain" and codes(clash[1]) == ["pin-taken"] and "Pin 4 of J1 of fc already has a wire: the line K1." == clash[1]["reasons"][0]["message"]


def test_a_wire_of_the_harness_takes_a_pin_too_and_its_housing_is_shared():
    doc = harness()["document"]                                 # fc-J1 to sensor-J1 with four wires, the housing chosen
    fc = next(d for d in doc["devices"] if "fc" in d["id"])
    text = HEAD + "K1;%s;J1;x;J1;loose;28;1;0.6;;1-1;\n" % fc["id"]
    x = board(kicad("X", [("J1", SH4, ["GND", "+3V3", "SDA", "SCL"])]), "x.kicad_pcb")
    line = take(doc, {"ties": {"x": "x.kicad_pcb"}}, [x], STYLES, text.encode())["lines"][0]
    assert codes(line) == ["pin-taken", "several-housings"] and line["reasons"][1]["end"] == "to"
    assert line["ends"]["from"]["housing"] == next(c for c in doc["connectors"] if c["id"] == "fc-J1")["style"]


def test_a_board_whose_files_disagree_about_fitting_waits():
    doc = taken()["document"]
    j1 = next(i for d in doc["devices"] if d["id"] == "fc" for i in d["interfaces"] if i["ref"] == "J1")
    j1["dnp"] = {"kicad-pcb": False, "kicad-netlist": True}
    assert codes(lines_of(look(doc, {}, [], STYLES))["K01"]) == ["not-fitted"]
    j1["dnp"] = False
    assert codes(lines_of(look(doc, {}, [], STYLES))["K01"]) == []                                          # control


# ---- the record in the design ------------------------------------------------------------------------------------

def test_the_record_goes_through_a_file():
    doc = taken(LIST.replace("K03;", "0012;"))["document"]
    back = reader.load(dump(doc))
    assert back == doc and back["connections"]["rows"][2]["id"] == "0012"
    assert dump(back) == dump(doc) and "\n  rows:\n    - {id: K01, from: fc.J1, to: sensor-A.J1, kind: twisted, awg: 28, length_mm: 350, od_mm: 0.95}\n" in dump(doc)


def test_the_format_is_what_it_would_be_without_the_list():
    doc = taken()["document"]
    without = {k: v for k, v in doc.items() if k != "connections"}
    from kabelschau.formats import format_version
    assert doc["kabelschau"] == 3 == format_version(without) == format_version(doc)
    assert format_version(dict(EMPTY, connections=doc["connections"])) == 2


def test_a_record_that_is_not_as_it_should_be_is_said_and_stops_nothing():
    good = {"id": "K1", "from": "a.J1", "to": "b.J1", "made": {"runs": ["S1"], "ends": [{"connector": "X", "style": "s"}], "wires": [{"id": "W1"}]}}
    said = lambda c: [(i.level, i.where) for i in Design(dict(EMPTY, connections=c)).issues if i.code == "bad-connections"]     # noqa: E731
    assert said({"rows": [good]}) == [] == said({"rows": [dict(good, made=None)]}) == said(None)
    for bad, where in (([], "connections"), ({"rows": {}}, "connections"), ({"boards": []}, "connections"), ({"rows": ["K1"]}, "connections.rows[0]"),
                       ({"rows": [dict(good, made=["W1"])]}, "K1"), ({"rows": [dict(good, made={"wires": ["W1"]})]}, "K1"),
                       ({"rows": [dict(good, made={"wires": [{}]})]}, "K1"), ({"insulation": {"28 AWG": "thin"}}, "connections")):
        assert said(bad) == [("warning", where)], bad
        assert Design(dict(EMPTY, connections=bad)).release()["formal"] == Design(EMPTY).release()["formal"]
        Design(dict(EMPTY, connections=bad)).report()


def test_the_report_says_what_is_not_made_and_nothing_else_of_it_changes():
    doc = taken()["document"]
    rep, without = Design(doc).report(), Design({k: v for k, v in doc.items() if k != "connections"}).report()
    block = rep.pop("connections")
    assert rep == without and "connections" not in without
    assert (block["made"], block["not_made"]) == (0, 10)
    assert {x["id"]: (x["state"], sorted({r["code"] for r in x["reasons"]})) for x in block["lines"]} == {
        "K01": ("open", []), "K02": ("open", []), "K03": ("open", []), "K04": ("open", []), "K05": ("waits", ["not-fitted"]), "K06": ("open", []),
        "K07": ("waits", ["no-board"]), "K08": ("waits", ["names-open"]), "K09": ("waits", ["no-connector"]),
        "K10": ("waits", ["bad-line", "names-open", "pin-taken"])}                                          # no library to look housings up in
    row = doc["connections"]["rows"][0]
    row["made"] = {"runs": [], "ends": [], "wires": [{"id": "W1", "from": "a.1", "to": "b.1"}]}
    block = Design(doc).report()["connections"]
    assert (block["made"], block["not_made"], block["lines"][0]["state"]) == (1, 9, "made")


# ---- the list read again -----------------------------------------------------------------------------------------

def test_the_same_list_again_changes_nothing():
    got = taken()
    again = taken(doc=got["document"])
    assert again["document"] == got["document"] and {x["change"] for x in again["lines"]} == {"same"} and again["gone"] == []
    assert {b["state"] for b in again["boards"]} == {"known", "no-file"}


def test_a_changed_line_is_brought_up_to_date_and_one_gone_stays_until_it_is_said():
    doc = taken()["document"]
    text = LIST.replace("twisted;28;350", "twisted;28;400").replace("K05;fc;J5;sensor-B;J2;loose;28;200;0.8;;;\n", "") + "K11;fc;J9;sensor-A;J4;loose;28;1;0.8;;;\n"
    got = taken(text, doc)
    assert {i: x["change"] for i, x in lines_of(got).items() if x["change"] != "same"} == {"K01": "changed", "K05": "gone", "K11": "new"}
    rows = {r["id"]: r for r in got["document"]["connections"]["rows"]}
    assert rows["K01"]["length_mm"] == 400 and "K05" in rows and got["gone"] == ["K05"] and list(rows)[-1] == "K05"
    left = taken(text, doc, remove=["K05"])
    assert "K05" not in lines_of(left) and left["gone"] == []
    assert "K05" not in {r["id"] for r in take(got["document"], {"remove": ["K05"]}, [], STYLES)["document"]["connections"]["rows"]}


def test_a_line_something_was_made_of_is_left_as_it_is_and_said():
    doc = taken()["document"]
    row = doc["connections"]["rows"][0]
    row["made"] = {"runs": [], "ends": [], "wires": [{"id": "W1"}]}
    row["later"] = "a field of a later version"
    text = LIST.replace("twisted;28;350", "twisted;28;400")
    got = taken(text, doc)
    assert got["document"]["connections"]["rows"][0] == row and (got["lines"][0]["state"], got["lines"][0]["change"]) == ("made", "kept")
    gone = taken(text.replace("K01", "K99"), doc, remove=["K01"])
    assert gone["document"]["connections"]["rows"][-1] == row and [i["code"] for i in gone["issues"]] == ["line-made"]
    row["made"] = {}                                                    # nothing was made: up to date, and what is not known stays
    new = taken(text, doc)["document"]["connections"]["rows"][0]
    assert new["length_mm"] == 400 and new["later"] == "a field of a later version"


def test_a_board_that_had_no_file_is_read_when_there_is_one():
    doc = taken()["document"]
    receiver = board(kicad("Receiver", [("J1", ZH3, ["PPS", "ENABLE", "GND"]), ("J2", ZH2, ["A", "GND"])]), "receiver.kicad_pcb")
    got = take(doc, {"ties": {"receiver": "receiver.kicad_pcb"}}, [receiver], STYLES)                       # no list: the one the design has
    line = lines_of(got)["K07"]
    assert codes(line) == ["no-housing"] and len(line["wires"]) == 3 and line["ends"]["to"]["interface"] == "receiver-J1"
    dev = next(d for d in got["document"]["devices"] if d["id"] == "receiver")
    assert list(dev) == ["id", "source", "interfaces"] and [i["id"] for i in dev["interfaces"]] == ["receiver-J1", "receiver-J2"]


def test_a_board_that_is_there_already_is_kept_and_a_difference_only_said():
    doc = taken()["document"]
    was = copy.deepcopy(doc["devices"])
    other = [board(FC.replace('"SPARE_A"', '"SPARE_C"'), "fc.kicad_pcb"), BOARDS[1]]
    got = taken(doc=doc, boards=other)
    said = {b["name"]: b for b in got["boards"]}
    assert said["fc"]["state"] == "differs" and "Update from boards" in said["fc"]["message"] and said["sensor-A"]["state"] == "known"
    assert got["document"]["devices"] == was


def test_a_board_of_the_harness_gets_its_other_connectors_and_keeps_the_one_it_had():
    doc = harness()["document"]
    dev = next(d for d in doc["devices"] if "fc" in d["id"])
    from test_kicad import board as fixture
    got = take(doc, {"ties": {"FC1": {"device": dev["id"]}}}, [], STYLES, (HEAD + "K1;FC1;J1;y;J1;loose;28;1;;;;\n").encode())
    assert got["document"]["connections"]["boards"] == {"FC1": dev["id"]} and got["lines"][0]["ends"]["from"]["interface"] == "fc-J1"
    assert next(b for b in got["boards"] if b["name"] == "FC1")["state"] == "known" and got["document"]["devices"][:2] == doc["devices"]
    file = got["document"]["devices"][0]["source"]["file"]
    more = take(got["document"], {"ties": {"FC1": file}}, [fixture("fc.kicad_pcb")], STYLES)
    now = next(d for d in more["document"]["devices"] if d["id"] == dev["id"])
    assert now["interfaces"][0] == dev["interfaces"][0] and len(now["interfaces"]) == 3
    assert next(b for b in more["boards"] if b["name"] == "FC1") ["message"] == "2 more connectors of it are recorded."


def test_a_name_that_was_wrong_leaves_nothing_behind():
    doc = taken(ties=dict(TIES))["document"]
    got = taken(LIST.replace("receiver", "beacon"), doc)
    assert {d["id"] for d in got["document"]["devices"]} == {"fc", "sensor-A", "sensor-B", "beacon"}
    assert [i["code"] for i in got["issues"]] == ["board-forgotten"] and "receiver" in got["issues"][0]["message"]


def test_a_name_that_is_no_id_is_kept_as_the_name_of_the_board():
    got = taken(HEAD + "K1;main board (left);J1;sensor-A;J1;loose;28;1;0.95;;;\n", ties={"main board (left)": "fc.kicad_pcb", "sensor-A": "sensor.kicad_pcb"})
    dev = got["document"]["devices"][0]
    assert (dev["id"], dev["name"]) == ("main_board_left", "main board (left)") and got["document"]["connections"]["boards"] == {"main board (left)": "main_board_left"}
    assert got["lines"][0]["state"] == "certain" and look(got["document"], {}, [], STYLES)["lines"][0]["state"] == "certain"


def test_a_choice_that_cannot_be_read_changes_nothing():
    for spec, say in (({"ties": {"fc": "other.kicad_pcb"}}, "neither a file"), ({"ties": {"nobody": None}}, "names no board nobody"),
                      ({"ties": {"fc": {"device": "x"}}}, "nor a board of the design"), ({"ties": []}, "Give"), ({"remove": "K01"}, "remove is a list")):
        got = taken(**spec) if spec != {"ties": []} else take(EMPTY, [], BOARDS, STYLES, LIST.encode())
        assert got["document"] is None and say in got["issues"][-1]["message"], spec
    same = [board(FC, "x.kicad_pcb"), board(SENSOR, "x.kicad_pcb")]
    assert "give them names of their own" in taken(boards=same, ties={"fc": "x.kicad_pcb"})["issues"][-1]["message"]
    assert take(EMPTY, {}, [], STYLES)["issues"][0]["code"] == "no-list"
    broken = dict(EMPTY, wires=[{"id": "W1", "from": "A.1", "to": "B.1"}])
    assert taken(doc=broken)["issues"][0]["code"] == "design-errors"
    assert taken(doc=dict(EMPTY, connections=[]))["issues"][0]["code"] == "bad-connections"
    assert [i["code"] for i in taken(HEAD + "K1;fc;J1;y;J1;;;;;;;\n", ties={"fc": "fc.kicad_pcb"})["issues"]] == ["board-not-used"]


def test_looking_gives_what_taking_gives_without_the_design():
    was = copy.deepcopy(EMPTY)
    got = look(EMPTY, {"name": "cables.csv", "ties": TIES}, BOARDS, STYLES, LIST.encode())
    assert got == dict(taken(), document=None) and EMPTY == was


# ---- a recorded connector no cable uses ---------------------------------------------------------------------------

def two_boards() -> dict:
    """A harness between two boards that the rules find something in."""
    return harness(pairs=[["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]])["document"]


def with_spares(doc: dict) -> dict:
    """The harness of two boards, each with the connectors its file has beside the one that is used, and a board nobody uses."""
    from test_kicad import board as fixture
    out = copy.deepcopy(doc)
    for d, name in zip(out["devices"], ("fc.kicad_pcb", "sensor.kicad_pcb")):
        row = "K1;%s;J1;idle;J1;loose;28;1;;;;\n" % d["id"]
        out = take(out, {"ties": {d["id"]: d["source"]["file"], "idle": "fc.kicad_pcb"}}, [fixture(name), BOARDS[0]], STYLES, (HEAD + row).encode())["document"]
    del out["connections"]
    return out


def test_a_connector_no_cable_uses_raises_nothing_and_changes_no_fingerprint():
    doc = two_boards()
    full = with_spares(doc)
    assert sum(len(d["interfaces"]) for d in full["devices"]) > 2 + 9 and len(full["devices"]) == 3
    a, b = Design(doc), Design(full)
    assert [i.row() for i in a.issues] == [i.row() for i in b.issues]
    assert [(r["rule"], r["fingerprint"], r["message"]) for r in a.risks] == [(r["rule"], r["fingerprint"], r["message"]) for r in b.risks] and a.risks
    assert a.fingerprint == b.fingerprint and a.release() == b.release()
    ra, rb = a.report(), b.report()
    assert {k for k in ra if ra[k] != rb[k]} == {"system"} and {k for k in ra["system"] if ra["system"][k] != rb["system"][k]} == {"devices"}
    met = copy.deepcopy(full)                                                               # control: a connector the harness meets does count
    next(i for i in met["devices"][0]["interfaces"] if i["id"] == "fc-J1")["pins"][0]["net"] = "OTHER"
    assert Design(met).fingerprint != a.fingerprint


def test_a_board_that_is_only_recorded_lends_no_word_to_the_names():
    """A signal may start with the name of a board the harness meets: FC_GND is a ground of fc."""
    from kabelschau.names import places
    full = Design(with_spares(two_boards()))
    assert "IDLE" not in places(full) and places(full) == places(Design(two_boards())) != set()


def test_update_from_boards_asks_nothing_about_a_connector_no_wire_meets():
    from test_kicad import board as fixture
    full = with_spares(harness()["document"])
    new = fixture("fc-rev-c.kicad_pcb")
    new["name"] = new["source"]["file"] = full["devices"][0]["source"]["file"]
    spares = {i["id"] for i in full["devices"][0]["interfaces"]} - {"fc-J1"}
    for p in new["parts"]:                                                     # every spare one is another now, and one is gone
        if p["ref"] != "J1" and p.get("connector"):
            p.update(uuid="/%s" % p["ref"], footprint="Other:Other", part="OTHER")
    links = {"devices": {full["devices"][0]["id"]: 0, full["devices"][1]["id"]: None, full["devices"][2]["id"]: None}}
    got = compare(full, [new], links, STYLES)
    assert got["ready"] and spares and {i["interface"] for i in got["interfaces"]} == spares | {"fc-J1"}
    assert all(c["default"] == "accept" and not c["wires"] for c in got["changes"] if c["interface"] in spares)
    assert any(c["interface"] in spares for c in got["changes"])
    alone = compare(harness()["document"], [new], {"devices": {d["id"]: links["devices"][d["id"]] for d in harness()["document"]["devices"]}}, STYLES)
    mine = [c for c in got["changes"] if c["interface"] == "fc-J1"]
    assert mine == alone["changes"] and any(c["default"] == "keep" for c in mine)              # control: what wires meet is asked as before
    done = apply_update(full, [new], links, {}, STYLES)
    assert done["document"] is not None and Design(done["document"]).faults == []


def test_adding_a_cable_to_a_recorded_connector_uses_its_record():
    doc, plain = fc_and_sensor_a(), with_sensor_b()
    device = plain["added"]["device"]
    held = copy.deepcopy(doc)                                                   # the board is recorded, and no cable meets it
    held["devices"].append(copy.deepcopy(next(d for d in plain["document"]["devices"] if d["id"] == device)))
    got = with_sensor_b(held, device=device)
    assert got["document"] is not None, got["issues"]
    assert got["added"]["interface"] == plain["added"]["interface"] and got["document"]["devices"] == plain["document"]["devices"]
    assert "is in the harness already" in with_sensor_b(got["document"], device=device)["issues"][-1]["message"]      # control: once


def test_the_list_is_no_part_of_what_a_review_is_of():
    doc = taken()["document"]
    made = standing.made(doc)
    assert "connections" not in made and "devices" not in made and standing.fingerprint(doc) == standing.fingerprint(EMPTY)


# ---- how long --------------------------------------------------------------------------------------------------------

def test_five_hundred_lines_are_read_and_judged_in_a_moment():
    """0.4 s for 500 lines over 501 boards of 12 connectors where this was written, 0.5 s for the report with them."""
    one_ = board(kicad("One", [("J1", GH4, CAN), ("J2", GH4, CAN), *(("J%d" % k, ZH3, ["A%d" % k, "B%d" % k, "GND"]) for k in range(3, 13))]), "one.kicad_pcb")
    text = HEAD + "".join("L%03d;b%d;J1;b%d;J2;loose;28;300;0.95;;;\n" % (i, i, i + 1) for i in range(500))
    ties = {"b%d" % i: "one.kicad_pcb" for i in range(501)}
    start = time.perf_counter()
    got = take(EMPTY, {"ties": ties}, [one_], STYLES, text.encode())
    Design(got["document"]).report()
    assert time.perf_counter() - start < 20 and len(got["lines"]) == 500 and all(x["state"] == "certain" for x in got["lines"])
    late = read(HEAD + "K;a;J1;b;J1;;;;;;;\n" * 5001)
    assert [i["code"] for i in late["issues"]] == ["too-long"] and "a list of connections" in late["issues"][0]["message"]


def test_pairs():
    assert pairs("1-1") == ([["1", "1"]], "") and pairs("A1-B2 A2-B1") == ([["A1", "B2"], ["A2", "B1"]], "")
    assert pairs("straight") == ("straight", "") and pairs("1:2") == ([["1", "2"]], "") and pairs("1:1")[0] is None


def test_boards_of_altium_are_recorded_as_those_of_kicad():
    from kabelschau.altium import read_board as altium
    files = Path(__file__).parent / "fixtures" / "altium"
    obc, sensor = (altium((files / n).read_bytes(), n)["board"] for n in ("obc.PcbDoc", "sensor.PcbDoc"))
    a, b = (next(p["ref"] for p in x["parts"] if p.get("connector") and p["pins"]) for x in (obc, sensor))
    text = HEAD + "K1;obc;%s;sensor;%s;;;;;;;\n" % (a, b)
    got = take(EMPTY, {"ties": {"obc": "obc.PcbDoc", "sensor": "sensor.PcbDoc"}}, [obc, sensor], STYLES, text.encode())
    assert [b_["proposed"] for b_ in got["boards"]] == ["obc.PcbDoc", "sensor.PcbDoc"] and got["document"]["kabelschau"] == 3
    dev = got["document"]["devices"][0]
    assert dev["source"]["format"] == "altium-pcb" and len(dev["interfaces"]) == sum(1 for p in obc["parts"] if p.get("connector") and p["pins"])
    assert not {"no-board", "no-connector"} & set(codes(got["lines"][0]))


def test_nothing_says_that_the_list_changed_what_is_made():
    from kabelschau.changes import changes, difference
    from kabelschau.wireviz import export_wireviz
    doc = harness()["document"]
    listed = take(doc, {}, [], STYLES, (HEAD + "K1;x;J1;y;J1;loose;28;1;;;;\n").encode())["document"]
    assert difference(doc, listed)["same"] and difference(doc, dict(listed, name="other"))["same"] is False
    assert changes(doc, listed)["pins"] == [] == changes(doc, listed)["items"]
    said = lambda d: [i["message"] for i in export_wireviz(d, None, True)["issues"]]                      # noqa: E731
    more = [m for m in said(listed) if m not in said(doc)]
    assert len(more) == 1 and "connections" in more[0]
