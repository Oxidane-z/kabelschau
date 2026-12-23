"""Whether the crimp terminal in a pin takes the wire there: by its gauge, by the diameter of its insulation and by
being one the housing takes. One judgement for the terminal chosen from the list and for one named by hand. What does
not fit, is named two ways or is open to choice is a finding a person has to settle before the harness may be made."""
import csv
import io

import pytest

from kabelschau.changes import difference
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.reader import load
from kabelschau.rules import MAKING, RULES, confirm
from kabelschau.writer import dump

COARSE, FINE = "SZH-002T-P0.5", "SZH-003T-P0.5"
ZH = [{"part": COARSE, "awg": [26, 28], "od_mm": [0.8, 1.1]}, {"part": FINE, "awg": [28, 32], "od_mm": [0.5, 0.9]}]
FIT = ("terminal-choice", "terminal-misfit", "terminal-not-listed", "terminal-conflict")


def lead(*wires, terminals=ZH, **style):
    """A lead between two housings of three ways; by default one red AWG 28 wire of 0.6 mm, which only FINE takes."""
    wires = wires or ({},)
    return {"kabelschau": 2, "name": "lead", "styles": [dict({"id": "zh", "pincount": 3, "part": "ZHR-3", "maker": "JST",
                                                             "terminals": terminals}, **style)],
            "connectors": [{"id": "A", "style": "zh"}, {"id": "B", "style": "zh"}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
            "wires": [dict({"id": "W%d" % n, "from": "A.%d" % n, "to": "B.%d" % n, "color": "RD", "awg": 28, "od_mm": 0.6}, **w)
                      for n, w in enumerate(wires, 1)]}


def codes(doc):
    return [(i.code, i.where) for i in Design(doc).issues]


def parts(doc):
    return {pin: t["part"] for pin, t in Design(doc).pin_terminals().items()}


def held(doc, rule, *said):
    """The one finding of this design, which keeps it from being made until a person confirms it."""
    d = Design(doc)
    assert [r["rule"] for r in d.risks] == [rule] and RULES[rule] == "review" and rule in MAKING
    assert d.errors == [] and not d.release()["formal"] and rule in d.release()["message"]
    for words in said:
        assert words in d.risks[0]["message"]
    kept = confirm(doc, d.risks[0]["fingerprint"], "A. Tester", "crimped and pulled")["document"]
    after = Design(kept).release()
    assert after["formal"] and len(after["confirmed"]) == 1
    return kept


def test_a_wire_the_terminal_takes_is_made_without_a_word():
    d = Design(lead())
    assert d.issues == [] and d.release()["formal"] and set(parts(lead()).values()) == {FINE}
    named = lead({"from_terminal": FINE, "to_terminal": " %s " % FINE})
    assert codes(named) == [] and parts(named) == parts(lead())
    assert set(parts(lead({"od_mm": 1.0})).values()) == {COARSE}


# ---- the four cases that were let through ----------------------------------------------------------------

def test_a_terminal_named_by_hand_is_judged_by_gauge_as_one_from_the_list_is():
    thick = {"awg": 22, "od_mm": 1.0}
    assert codes(lead(thick)) == [("no-terminal-for-gauge", "A.1"), ("no-terminal-for-gauge", "B.1")]
    doc = held(lead(dict(thick, from_terminal=COARSE, to_terminal=COARSE)), "terminal-misfit", COARSE, "AWG 26 to 28", "AWG 22", "A.1 and B.1")
    assert parts(doc) == {"A.1": COARSE, "B.1": COARSE}            # it stays the one that was asked for
    doc["wires"][0]["awg"] = 20                                    # another wire is not what was confirmed
    assert not Design(doc).release()["formal"] and "confirmation-void" in [c for c, _ in codes(doc)]


def test_a_terminal_the_housing_does_not_list_has_to_be_confirmed():
    held(lead({"from_terminal": "TYPO-1"}), "terminal-not-listed", "TYPO-1", "A.1", COARSE, FINE)
    held(lead({"from_terminal": "SZH-0O3T-P0.5"}), "terminal-not-listed", "did you mean '%s'" % FINE)
    # a housing that lists none says nothing about the one that is named
    assert codes(lead({"from_terminal": "T-9", "to_terminal": "T-9"}, terminals=None)) == []


def test_the_insulation_decides_between_two_terminals_and_the_order_of_the_list_does_not():
    for listed in (ZH, ZH[::-1]):
        assert set(parts(lead(terminals=listed)).values()) == {FINE} and codes(lead(terminals=listed)) == []
    assert codes(lead({"od_mm": 1.5})) == [("no-terminal-for-diameter", "A.1"), ("no-terminal-for-diameter", "B.1")]
    assert parts(lead({"od_mm": 1.5})) == {"A.1": "", "B.1": ""} and not Design(lead({"od_mm": 1.5})).release()["formal"]
    held(lead({"od_mm": 1.5, "from_terminal": FINE, "to_terminal": FINE}), "terminal-misfit", "0.5 to 0.9 mm", "1.5 mm")


def test_two_wires_in_a_pin_that_name_different_terminals_are_a_conflict():
    pair = [{"from": "A.1", "from_terminal": COARSE, "awg": 30}, {"from": "A.1", "from_terminal": FINE, "awg": 30}]
    wide = [dict(t, awg=[26, 32], od_mm=[0.5, 1.1]) for t in ZH]
    doc = lead(*[dict(w, to_terminal=FINE) for w in pair], terminals=wide)
    held(doc, "terminal-conflict", "A.1", "%s (W1)" % COARSE, "%s (W2)" % FINE)
    assert parts(doc)["A.1"] == COARSE                             # the one the message names
    for w in doc["wires"]:
        w["from_terminal"] = FINE
    assert codes(doc) == [] and parts(doc)["A.1"] == FINE
    del doc["wires"][1]["from_terminal"]                           # one names it for both
    assert codes(doc) == [] and parts(doc)["A.1"] == FINE


@pytest.mark.parametrize("wires", [
    [{"awg": 22, "od_mm": 1.0, "from_terminal": COARSE, "to_terminal": COARSE}],
    [{"from_terminal": "TYPO-1"}],
    [{"od_mm": None}],
    [{"from": "A.1", "from_terminal": COARSE}, {"from": "A.1", "from_terminal": FINE}]], ids=["gauge", "typo", "open", "conflict"])
def test_nothing_to_manufacture_from_is_written_until_it_is_settled(wires, tmp_path, capsys):
    path, out = tmp_path / "d.yaml", tmp_path / "out.csv"
    path.write_text(dump(lead(*wires)), encoding="utf-8")
    for table in ("cutlist", "bom", "ends", "testtable"):
        assert main([table, str(path), "-o", str(out)]) != 0 and not out.exists(), table
        assert "Not for manufacture" in "".join(capsys.readouterr())
    report = Design(lead(*wires)).report()
    assert report["release"]["formal"] is False and report["release"]["state"] == "draft"      # what the package goes by


# ---- more than one takes the wire --------------------------------------------------------------------------

def test_which_of_two_terminals_is_asked_never_taken_in_silence():
    doc = held(lead({"od_mm": None}, {"od_mm": None}), "terminal-choice", COARSE, FINE, "insulation diameter", "od_mm", "A.1, B.1, A.2 and B.2")
    assert set(parts(doc).values()) == {COARSE}                    # the lists have the first, and the message says so
    doc["styles"][0]["terminals"].reverse()                        # confirmed was the first of that list
    assert not Design(doc).release()["formal"]
    # the diameter is known, and both take it: it is for a person to name one
    held(lead({"od_mm": 0.85}), "terminal-choice", "ame the terminal")
    assert "od_mm" not in Design(lead({"od_mm": 0.85})).risks[0]["message"]
    assert codes(lead({"od_mm": 0.85, "from_terminal": FINE, "to_terminal": FINE})) == []
    # PicoBlade's two take the same insulation, so giving it does not help
    same = [dict(t, od_mm=[0.5, 1.0]) for t in ZH]
    assert "od_mm" not in Design(lead({"od_mm": None}, terminals=same)).risks[0]["message"]
    # a list with no figures at all, and one terminal listed twice, for two strip lengths
    assert [c for c, _ in codes(lead(terminals=[{"part": "X"}, {"part": "Y"}]))] == ["terminal-choice"]
    assert codes(lead(terminals=[{"part": "X", "strip_mm": 1}, {"part": "X", "strip_mm": 2}])) == []


def test_a_gauge_only_one_terminal_takes_leaves_no_choice():
    assert set(parts(lead({"awg": 30, "od_mm": None})).values()) == {FINE}
    assert [c for c, _ in codes(lead({"awg": 30, "od_mm": None}))] == ["terminal-diameter-unknown"]


def test_a_diameter_that_is_not_given_is_said_once_for_a_terminal_and_stops_nothing():
    one = [{"part": "503765-0098", "awg": [28, 30], "od_mm": [0.5, 0.7]}]
    d = Design(lead({"od_mm": None}, {"od_mm": None}, {}, terminals=one))
    assert [(i.level, i.code, i.item["wires"]) for i in d.issues] == [("warning", "terminal-diameter-unknown", ["W1", "W2"])]
    said = d.issues[0].message
    assert "503765-0098" in said and "0.5 to 0.7 mm" in said and "W1 and W2" in said
    assert "about 0.9 mm" in said                                   # a usual wire of that gauge does not fit: a hint, no verdict
    assert d.release()["formal"]
    need = [m for m in d.report()["missing_for_quote"] if m["code"] == "terminal-diameter-unknown"]
    assert [(m["need"], m["where"]) for m in need] == [("insulation diameter", ["W1", "W2"])]
    wide = [dict(one[0], od_mm=[0.5, 1.2])]
    assert "about" not in Design(lead({"od_mm": None}, terminals=wide)).issues[0].message
    assert codes(lead({"od_mm": None}, terminals=[{"part": "T", "awg": 28}])) == []       # no range known: nothing to hold it against


def test_an_upper_limit_alone_and_a_range_that_is_none():
    most = [{"part": "G125-0020005", "awg": [28, 32], "od_mm": [0, 0.74]}]
    assert codes(lead(terminals=most)) == []
    assert [c for c, _ in codes(lead({"od_mm": 0.8}, terminals=most))] == ["no-terminal-for-diameter"] * 2
    assert "at most 0.74 mm" in Design(lead({"od_mm": 0.8}, terminals=most)).errors[0].message
    for wrong in (0.8, [0.8], [1.1, 0.8], ["a", 1], [0, 0], [-1, 1], "0.5-0.9", [True, 1]):
        d = Design(lead(terminals=[{"part": "T", "awg": 28, "od_mm": wrong}]))
        assert [i.code for i in d.errors] == ["bad-terminal"] and "od_mm" in d.errors[0].message, wrong


# ---- several wires in a pin, cables, shields ------------------------------------------------------------

def test_the_range_is_read_from_a_file_as_numbers():
    text = dump(lead()).replace("[0.5,", "['0.50',")
    assert "'0.50'" in text and load(text)["styles"][0]["terminals"] == ZH and codes(load(text)) == []


def test_two_wires_in_a_pin_are_each_held_against_the_largest_the_terminal_takes_only():
    one = [{"part": COARSE, "awg": [26, 32], "od_mm": [0.8, 1.1]}]
    both = [{"from": "A.1", "awg": 30, "od_mm": 0.6}, {"from": "A.1", "awg": 30, "od_mm": 0.6}]
    assert [w for c, w in codes(lead(*both, terminals=one))] == ["B.1", "B.2"]     # alone, 0.6 mm is too thin; two of them fill it
    both[0]["od_mm"] = 1.3
    assert [w for c, w in codes(lead(*both, terminals=one))] == ["A.1", "B.1", "B.2"]


def test_a_core_is_held_by_its_own_insulation_not_by_the_jacket_and_a_shield_by_none():
    doc = lead({"cable": "C1"}, {"cable": "C1", "core": "s", "awg": None, "color": None, "od_mm": None, "from_terminal": FINE, "to_terminal": FINE})
    doc["cables"] = [{"id": "C1", "type": "2-core", "od_mm": 4.2, "shield": True}]
    assert codes(doc) == [] and set(parts(doc).values()) == {FINE}
    del doc["wires"][0]["od_mm"]
    assert [c for c, _ in codes(doc)] == ["terminal-choice"]


def test_a_connector_that_comes_on_a_finished_cable_is_not_asked_about():
    assert codes(lead({"od_mm": None}, prebuilt=True)) == [] and Design(lead(prebuilt=True)).pin_terminals() == {}


def test_one_finding_for_all_pins_with_the_same_doubt_in_each_network():
    doc = lead({"od_mm": None}, {"od_mm": None})
    doc["connectors"] += [{"id": "C", "style": "zh"}, {"id": "D", "style": "zh"}]
    doc["topology"]["segments"] = [{"id": "S1", "between": ["A", "B"], "length_mm": 100, "network": "N1"},
                                   {"id": "S2", "between": ["C", "D"], "length_mm": 100, "network": "N2"}]
    doc["wires"].append({"id": "W3", "from": "C.1", "to": "D.1", "color": "RD", "awg": 28})
    assert [(r["rule"], r["where"], r["wires"]) for r in Design(doc).risks] == [("terminal-choice", "A.1", ["W1", "W2"]), ("terminal-choice", "C.1", ["W3"])]


# ---- the bill of materials --------------------------------------------------------------------------------

def test_terminals_seals_and_plugs_have_their_part_number_in_its_own_column(tmp_path, capsys):
    doc = lead({"awg": 30}, {"awg": 30, "from": "A.1"}, plug="PL-1", seal="SE-1")
    rows = {r["kind"]: r for r in Design(doc).bom()}
    assert {k: (rows[k]["item"], rows[k]["part"], rows[k]["qty"], rows[k]["missing"]) for k in ("terminal", "seal", "cavity plug")} == {
        "terminal": (FINE, FINE, 3, []), "seal": ("SE-1", "SE-1", 3, []), "cavity plug": ("PL-1", "PL-1", 3, [])}
    path = tmp_path / "d.yaml"
    path.write_text(dump(doc), encoding="utf-8")
    assert main(["bom", str(path)]) == 0
    table = {r["kind"]: r for r in csv.DictReader(io.StringIO(capsys.readouterr().out))}
    assert table["terminal"]["part"] == FINE and table["terminal"]["qty"] == "3"
    other = dict(doc, styles=[dict(doc["styles"][0], plug="PL-2")])
    assert sorted((b["item"], b["part"], b["before"], b["after"]) for b in difference(doc, other)["bom"]) == [("PL-1", "PL-1", 3, 0), ("PL-2", "PL-2", 0, 3)]
