"""A pin table read against a design: which wire each row is, and every row that is not taken, with why."""
import copy
import json

import pytest

from kabelschau.design import Design
from kabelschau.pintable import color, gauge, pin_table, read_table

HEAD = "Pin,Signal,Colour,Gauge (AWG),Goes to\n"


def bench(**more) -> dict:
    """J1 and J2 joined by S1 with W1 between their pins 1; J3 has no run yet; J4's model names its pins."""
    return {"kabelschau": 4, "name": "bench", "styles": [{"id": "jack", "pincount": 3, "pins": ["T", "R", "S"]}],
            "connectors": [{"id": "J1", "label": "Main power", "pincount": 4}, {"id": "J2", "pincount": 4}, {"id": "J3", "pincount": 4},
                           {"id": "J4", "style": "jack"}],
            "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 100}]},
            "splices": [], "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "signal": "5V", "color": "RD", "awg": 26}], **more}


def read(text, doc=None, connector="J1", **choices) -> dict:
    data = text if isinstance(text, bytes) else text.encode("utf-8")
    out = pin_table(doc or bench(), data, dict(choices, connector=connector))
    json.dumps(out)
    return out


def taken(got) -> list:
    return [(r["line"], r["does"], r["from"], r["to"], r["set"]) for r in got["plan"]["rows"]]


def skipped(got) -> list:
    return [(r["line"], r["code"]) for r in got["plan"]["skipped"]]


# ---- the file ------------------------------------------------------------------------------------------------

def test_the_columns_are_known_by_their_headings_and_the_rows_become_wires():
    doc = bench()
    was = copy.deepcopy(doc)
    got = read(HEAD + "1,VBAT,red,26,J2.1\n2,GND,black,26,J2.2\n", doc)
    assert got["table"]["heading"] == 1 and got["plan"]["columns"] == {"pin": 0, "signal": 1, "color": 2, "gauge": 3, "to": 4}
    assert taken(got) == [(2, "change", "J1.1", "J2.1", {"signal": "VBAT"}),
                          (3, "add", "J1.2", "J2.2", {"signal": "GND", "color": "BK", "awg": 26})]
    assert got["plan"]["rows"][0]["was"] == {"signal": "5V"} and got["plan"]["rows"][0]["wire"] == "W1"
    assert got["plan"]["edits"] == {"add": [{"from": "J1.2", "to": "J2.2", "signal": "GND", "color": "BK", "awg": 26}],
                                    "change": [{"wire": "W1", "set": {"signal": "VBAT"}, "drop": []}], "runs": []}
    assert skipped(got) == [] and doc == was


@pytest.mark.parametrize("data, encoding, delimiter", [
    ("Pin,Signal,Farbe,Querschnitt [mm²],Ziel\n2,Rückleiter,grün,\"0,5\",J2.2\n".encode("utf-8"), "utf-8", ","),
    ("\ufeffPin;Signal;Farbe;Querschnitt [mm²];Ziel\r\n2;Rückleiter;grün;0,5;J2.2\r\n".encode("utf-8"), "utf-8", ";"),
    ("Pin;Signal;Farbe;Querschnitt [mm²];Ziel\r\n2;Rückleiter;grün;0,5;J2.2\r\n".encode("cp1252"), "windows-1252", ";"),
    ("\ufeffPin\tSignal\tFarbe\tQuerschnitt [mm²]\tZiel\r\n2\tRückleiter\tgrün\t0,5\tJ2.2\r\n".encode("utf-16-le"), "utf-16", "\t"),
    ("sep=;\r\nPin;Signal;Farbe;Querschnitt [mm²];Ziel\r\n2;Rückleiter;grün;0,5;J2.2\r\n".encode("utf-8"), "utf-8", ";"),
])
def test_excel_s_ways_of_writing_one_table_read_the_same(data, encoding, delimiter):
    got = read(data)
    assert (got["table"]["encoding"], got["table"]["delimiter"]) == (encoding, delimiter)
    assert [r[1:] for r in taken(got)] == [("add", "J1.2", "J2.2", {"signal": "Rückleiter", "color": "GN", "mm2": 0.5})]
    assert [i["code"] for i in got["table"]["issues"]] == (["encoding"] if encoding == "windows-1252" else [])


def test_a_quoted_cell_keeps_its_delimiter_and_its_quotes_and_the_lines_are_counted_as_in_the_file():
    got = read(HEAD + '\n2,"SENSE, ""A""\nshield",,,J2.2\n3,B,,,J2.3\n')
    assert [(r[0], r[4]) for r in taken(got)] == [(3, {"signal": 'SENSE, "A" shield'}), (5, {"signal": "B"})]


def test_a_comma_in_a_cell_without_quotes_is_not_read_as_another_column():
    got = read("Pin,Querschnitt,Ziel\n2,0,5,J2.2\n3,0.5,J2.3\n")
    assert skipped(got) == [(2, "too-many-cells")] and [r[4] for r in taken(got)] == [{"mm2": 0.5}]


@pytest.mark.parametrize("data, code", [
    (b"PK\x03\x04rest", "not-text"), (b"Pin\0Signal", "not-text"), (b"\xff\xfeP", "not-text"), (b"", "empty-file"), (b"\n  \n", "empty-file"),
    (b'Pin,Signal\n1,"never closed\n2,B\n', "bad-csv"), (b'Pin,Signal\n1,"A"B\n', "bad-csv"), (b"Pin,Signal\n" + b"1,A\n" * 5100, "too-long")])
def test_what_is_no_table_is_said_and_takes_nothing(data, code):
    got = read(data)
    assert [i["code"] for i in got["table"]["issues"]] == [code]
    assert got["plan"]["rows"] == [] and got["plan"]["edits"] == {"add": [], "change": [], "runs": []}


def test_a_bad_quote_is_said_with_its_line():
    assert "line 3" in read(b'Pin,Signal\n1,A\n2,"B"C\n')["table"]["issues"][0]["message"]


def test_the_heading_may_be_further_down_and_what_is_above_it_is_listed():
    got = read("Harness 7,,\nRev B,,\nPin No.,Signal name,To\n2,GND,J2.2\n")
    assert got["table"]["heading"] == 3 and skipped(got) == [(1, "above-heading"), (2, "above-heading")]
    assert [r[4] for r in taken(got)] == [{"signal": "GND"}]


def test_a_person_may_say_the_columns_the_heading_and_the_delimiter():
    text = "a|b|c\n2|J2.2|GND\n"
    assert read(text)["plan"]["issues"][0]["code"] == "no-pin-column"
    got = read(text, delimiter="|", heading=1, columns={"pin": 0, "to": 1, "signal": 2})
    assert taken(got) == [(2, "add", "J1.2", "J2.2", {"signal": "GND"})]
    bare = read("2,GND,J2.2\n", heading=0, columns={"pin": 0, "signal": 1, "to": 2})
    assert taken(bare) == [(1, "add", "J1.2", "J2.2", {"signal": "GND"})]
    for bad in ({"pin": 9}, {"pin": 0, "signal": 0}, {"colour": 1}, {"pin": True}):
        assert [i["code"] for i in read(HEAD + "2,GND,,,J2.2\n", columns=bad)["plan"]["issues"]] == ["bad-choice"]


@pytest.mark.parametrize("heading, columns", [
    ("From,To,Net", {"pin": 0, "to": 1, "signal": 2}),
    ("From,From pin,To,To pin", {"connector": 0, "pin": 1, "to_connector": 2, "to": 3}),
    ("Connector,Pin,Connector,Pin", {"connector": 0, "pin": 1, "to_connector": 2, "to": 3}),
    ("Stecker;Kontakt;Netzname;Aderfarbe;Querschnitt;Zielstecker;Zielpin",
     {"connector": 0, "pin": 1, "signal": 2, "color": 3, "gauge": 4, "to_connector": 5, "to": 6}),
    ("Pin #,Length,Signal,Remarks", {"pin": 0, "signal": 2}),
])
def test_headings(heading, columns):
    assert read(heading + "\n", connector="")["plan"]["columns"] == columns


def test_a_table_that_names_no_connector_waits_for_a_person_to_say_which():
    text = "Pin,Signal,To\n1,A,J2.1\n2,B,J2.2\n"
    got = read(text, connector="")
    assert [i["code"] for i in got["plan"]["issues"]] == ["no-connector"] and got["plan"]["rows"] == got["plan"]["skipped"] == []
    assert [i["code"] for i in read(text, connector="J9")["plan"]["issues"]] == ["unknown-connector"]
    assert len(taken(read(text, connector="J1"))) == 2


# ---- the rows against the design -------------------------------------------------------------------------------

def test_every_row_not_taken_is_listed_with_its_reason():
    rows = ["9,A,,,J2.2", "2,A,,,J2.9", "2,A,,,J7.1", "2,A,,,J2", ",A,,,J2.2", "2,A,,,J1.2", "2,A,bl,,J2.2", "2,A,mauve,,J2.2",
            "2,A,,0.5 mm,J2.2", "2,A,,,", "1,A,,,J2.3", "3,A,,,J2.3", "3,B,,,J2-3"]
    got = read(HEAD + "\n".join(rows) + "\n")
    assert skipped(got) == [(2, "unknown-pin"), (3, "unknown-end"), (4, "unknown-end"), (5, "unknown-end"), (6, "no-pin"), (7, "same-end"),
                            (8, "bad-color"), (9, "bad-color"), (10, "bad-gauge"), (11, "no-wire"), (12, "already-wired"), (14, "repeated")]
    why = {r["line"]: r["reason"] for r in got["plan"]["skipped"]}
    assert why[2] == "J1 has no pin 9 (it has pins 1 to 4)" and why[8] == "the colour bl could be blue or black"
    assert why[12] == "J1.1 has wire W1, to J2.1, which the table does not list" and why[14] == "line 13 is the same wire"
    assert [r[0] for r in taken(got)] == [13] and len(taken(got)) + len(why) == len(rows)


def test_without_goes_to_a_row_says_more_of_the_wire_on_the_pin():
    got = read("Pin,Signal,Farbe\n1,VBAT,rt/ws\n2,GND,sw\n")
    assert taken(got) == [(2, "change", "J1.1", "J2.1", {"signal": "VBAT", "color": "RD/WH"})] and skipped(got) == [(3, "no-wire")]
    two = bench()
    two["wires"].append({"id": "W2", "from": "J1.1", "to": "J2.2"})
    assert skipped(read("Pin,Signal\n1,VBAT\n", two)) == [(2, "several-wires")]


def test_what_the_wire_says_already_is_no_change_and_a_blank_cell_takes_nothing_away():
    got = read(HEAD + "1,5V,red,26.0,J2.1\n")
    assert taken(got) == [(2, "same", "J1.1", "J2.1", {})] and got["plan"]["edits"]["change"] == []
    assert taken(read(HEAD + "1,,,,J2.1\n")) == [(2, "same", "J1.1", "J2.1", {})]


def test_a_size_in_the_other_unit_takes_the_place_of_the_one_there():
    got = read("Pin,mm²,To\n1,\"0,14\",J2.1\n")
    assert got["plan"]["edits"]["change"] == [{"wire": "W1", "set": {"mm2": 0.14}, "drop": ["awg"]}]
    assert got["plan"]["rows"][0]["was"] == {"awg": 26}


def test_a_size_without_a_unit_waits_for_a_person_to_say_it():
    text = "Pin,Size,To\n2,26,J2.2\n3,0.5 mm²,J2.3\n"
    got = read(text)
    assert skipped(got) == [(2, "bad-gauge")] and [r[4] for r in taken(got)] == [{"mm2": 0.5}]
    assert [r[4] for r in taken(read(text, unit="awg"))] == [{"awg": 26}, {"mm2": 0.5}]


def test_a_pin_the_model_names_is_that_cavity_by_name_or_number_and_no_other():
    got = read("Pin,To\n1,J2.2\nR,J2.3\nX,J2.4\n", connector="J4")
    assert [r[2] for r in taken(got)] == ["J4.T", "J4.R"] and skipped(got) == [(4, "unknown-pin")]
    assert got["plan"]["skipped"][0]["reason"] == "J4 has no pin X (it has pins T, R, S)"


def test_excel_s_decimals_are_no_other_pin():
    assert [r[2] for r in taken(read("Pin;To\n2,0;J2.2\n03;J2.3\nPin 4;J2.4\n"))] == ["J1.2", "J1.3", "J1.4"]


def test_a_table_of_several_connectors_names_each_and_lists_a_wire_from_both_ends_once():
    text = "Connector,Pin,To connector,To pin\nJ1,2,J2,2\nmain power,3,J2,3\nJ2,2,J1,2\nJ9,1,J2,4\n"
    got = read(text, connector="")
    assert [r[2:4] for r in taken(got)] == [("J1.2", "J2.2"), ("J1.3", "J2.3")]
    assert skipped(got) == [(4, "repeated"), (5, "unknown-connector")]
    assert skipped(read(text, connector="J2")) == [(2, "other-connector"), (3, "other-connector"), (5, "unknown-connector")]
    assert [r[2:4] for r in taken(read("From,To\nJ1.2,J2:2\nJ1/3,J2 pin 3\n", connector=""))] == [("J1.2", "J2.2"), ("J1.3", "J2.3")]


def test_an_id_with_a_dash_is_not_taken_for_a_pin():
    doc = bench()
    doc["connectors"] += [{"id": "CDH", "pincount": 4}, {"id": "CDH-1", "pincount": 4}]
    got = read("Pin,To\n2,CDH-1\n3,CDH-1-2\n4,CDH-3\n", doc)
    assert [r[3] for r in taken(got)] == ["CDH-1.2", "CDH.3"] and skipped(got) == [(2, "unknown-end")]
    assert got["plan"]["skipped"][0]["reason"] == "CDH-1 is a connector, and no pin of it is given"


def test_a_wire_on_the_far_pin_is_said_and_a_bus_in_the_table_is_taken():
    got = read("Pin,To\n2,J2.1\n")
    assert got["plan"]["rows"][0]["notes"] == ["J2.1 has wire W1 too"]
    bus = read("Pin,To\n1,J2.1\n1,J2.2\n")                      # both listed: the table means both
    assert [(r[1], r[3]) for r in taken(bus)] == [("same", "J2.1"), ("add", "J2.2")]


def test_a_loose_end_takes_one_wire():
    got = read("Pin,To\n2,LE1\n3,LE1\n4,LE2\n", bench(loose_ends=[{"id": "LE1", "at": "J2"}, {"id": "LE2", "at": "J2"}]))
    assert [r[2:4] for r in taken(got)] == [("J1.2", "LE1"), ("J1.4", "LE2")] and skipped(got) == [(3, "already-wired")]


def test_a_connector_without_a_run_gets_one_and_two_that_have_theirs_do_not():
    doc = bench()
    got = read("Pin,To\n2,J3.1\n3,J3.2\n", doc)
    assert got["plan"]["edits"]["runs"] == [["J1", "J3"]]
    assert [r["notes"] for r in got["plan"]["rows"]] == [["a run from J1 to J3 is added; measure it"], []]
    doc["connectors"].append({"id": "J5", "pincount": 4})
    doc["topology"]["segments"].append({"id": "S2", "between": ["J3", "J5"]})
    apart = read("Pin,To\n2,J3.1\n", doc)
    assert apart["plan"]["edits"]["runs"] == [] and apart["plan"]["rows"][0]["notes"] == ["no run joins J1 and J3: draw one"]


def test_a_formula_is_the_text_it_is():
    got = read(HEAD + "2,\"=HYPERLINK(\"\"http://example.invalid\"\")\",,,J2.2\n3,=1+1,,=26,J2.3\n")
    assert taken(got)[0][4] == {"signal": '=HYPERLINK("http://example.invalid")'} and skipped(got) == [(3, "bad-gauge")]


def test_what_is_added_passes_the_checks_of_the_design():
    doc = bench()
    edits = read(HEAD + "2,GND,sw,26,J2.2\n3,A,gnge,28,J3.1\n", doc)["plan"]["edits"]
    doc["wires"] += [dict(w, id="W%d" % i) for i, w in enumerate(edits["add"], 2)]
    doc["topology"]["segments"] += [{"id": "S%d" % i, "between": r} for i, r in enumerate(edits["runs"], 2)]
    d = Design(doc)
    assert d.errors == [] and not [i for i in d.issues if i.code in ("unknown-color", "bad-awg")] and len(d.wires) == 3


# ---- a cell ----------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("text, code", [
    ("RD", "RD"), ("rd/wh", "RD/WH"), ("Red-White", "RD/WH"), ("light blue", "LB"), ("hellblau", "LB"), ("grün/gelb", "GN/YE"),
    ("GNGE", "GN/YE"), ("grüngelb", "GN/YE"), ("weiß", "WH"), ("#ff8800", "#ff8800"), ("green yellow", "GN/YE"),
    ("bl", ""), ("GR", ""), ("rd/bl", ""), ("#zz", ""), ("natural", ""), ("/", "")])
def test_colours(text, code):
    got, why = color(text)
    assert got == code and bool(why) == (not code)


@pytest.mark.parametrize("text, unit, size", [
    ("26", "awg", {"awg": 26}), ("AWG 26", "", {"awg": 26}), ("26AWG", "mm2", {"awg": 26}), ("0,5", "mm2", {"mm2": 0.5}),
    ("0,50 mm²", "", {"mm2": 0.5}), ("1.5mm2", "awg", {"mm2": 1.5}), ("1", "mm2", {"mm2": 1}), ("0.25 qmm", "", {"mm2": 0.25}),
    ("26", "", {}), ("0,5", "awg", {}), ("60", "awg", {}), ("0", "mm2", {}), ("1/0", "awg", {}), ("1.000,5", "mm2", {}), ("AWG 26 mm2", "", {}),
    ("0.5 mm", "mm2", {}), ("nan", "mm2", {}), ("1e3", "mm2", {})])
def test_sizes(text, unit, size):
    got, why = gauge(text, unit)
    assert got == size and bool(why) == (not size)


def test_the_table_alone_says_what_it_was_read_as():
    t = read_table("Pin;Querschnitt\n1;0,5\n")
    assert (t["delimiter"], t["heading"], t["columns"]) == (";", 1, [{"heading": "Pin", "role": "pin", "unit": ""},
                                                                     {"heading": "Querschnitt", "role": "gauge", "unit": "mm2"}])
