"""Draft, checked, reviewed, released, and the next revision: what a review is of, what voids it and what
does not, and what a revision changed against the release it was made from."""
import copy
import json
import re
import shutil
from pathlib import Path

import pytest

from kabelschau import reader
from kabelschau.assembly import split_networks
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.writer import dump
from test_kicad_add import fc_and_sensor_a, with_sensor_b
from test_release import confirmed, crossed, save

FIXTURE = Path(__file__).parent / "fixtures" / "editor" / "release.yaml"
PRINT = "d36204e732efe3eb"            # of the fixture, here and in the editor (web/e2e/release.e2e.ts)
SUMS = {"source_sha256": "5" * 64, "package_sha256": "9" * 64}


def cable() -> dict:
    return reader.load(FIXTURE.read_text(encoding="utf-8"))


def standing(doc) -> dict:
    return Design(doc).release()


def reviewed(doc, by="R. Viewer", why="Compared with the pinout of both boards.") -> dict:
    from kabelschau.revision import review
    r = review(doc, by, why, date="2026-12-23")
    assert r["document"] is not None, r["issues"]
    return r["document"]


def codes(doc) -> list:
    return [i.code for i in Design(doc).warnings]


def edited(doc, change) -> dict:
    out = copy.deepcopy(doc)
    change(out)
    return out


def pin(doc, n) -> dict:
    return doc["devices"][0]["interfaces"][0]["pins"][n]


# ---- where a design stands --------------------------------------------------------------------------

def supply() -> dict:
    """The fixture with a supply and its ground on the two wires."""
    doc = cable()
    for n, net in enumerate(("+3V3", "GND")):
        pin(doc, n).update(net=net)
        doc["wires"][n].update(signal=net)
    return doc


def test_a_blocking_finding_keeps_a_design_a_draft_that_cannot_be_reviewed_or_released():
    from kabelschau.revision import review
    short = lambda d: d["wires"][1].update(to="B.1")             # noqa: E731  (the supply to its ground, at B.1)
    assert standing(supply())["state"] == "checked"
    doc = edited(supply(), short)
    r = standing(doc)
    assert (r["formal"], r["state"], r["next"]) == (False, "draft", "checked")
    assert {i["rule"] for i in r["blocking"]} == {"power-conflict"} and r["needs"] == [r["message"]]
    refused = review(doc, "R. Viewer", "Looks right.")
    assert refused["document"] is None and [i["code"] for i in refused["issues"]] == ["not-ready"]
    # a review made before the short does not carry it over, nor does one written into the file for it
    assert standing(edited(reviewed(supply()), short))["state"] == "draft"
    forged = dict(doc, review={"by": "R. Viewer", "why": "right", "fingerprint": r["fingerprint"], "rules": r["rules"]})
    assert standing(forged)["state"] == "draft"


def test_checked_then_reviewed_then_nothing_stands_in_the_way():
    doc = cable()
    r = standing(doc)
    assert (r["state"], r["next"], r["needs"]) == ("checked", "reviewed", ["A person has to review it: who, and why it is right."])
    done = reviewed(doc)
    assert "review" not in doc and done["review"] == {
        "by": "R. Viewer", "why": "Compared with the pinout of both boards.", "date": "2026-12-23",
        "fingerprint": r["fingerprint"], "rules": r["rules"]}
    r = standing(done)
    assert (r["state"], r["next"], r["needs"], r["reviewed"]["state"]) == ("reviewed", "released", [], "holds")
    assert codes(done) == codes(doc)


def test_a_review_says_who_and_why_and_is_of_one_revision():
    from kabelschau.revision import review
    for by, why in (("", "right"), ("R. Viewer", " ")):
        assert [i["code"] for i in review(cable(), by, why)["issues"]] == ["bad-review"]
    bare = edited(cable(), lambda d: d["meta"].pop("revision"))
    assert "revision" in standing(bare)["needs"][0]
    assert [i["code"] for i in review(bare, "R. Viewer", "right")["issues"]] == ["no-revision"]


def test_the_fingerprint_is_the_one_the_editor_finds():
    assert Design(cable()).fingerprint == PRINT


# ---- what voids a review ------------------------------------------------------------------------------

VOIDS = {
    "a wire's end": lambda d: (d["wires"][0].update(to="B.2"), d["wires"][1].update(to="B.1")),
    "a wire's size": lambda d: d["wires"][0].update(awg=30),
    "a terminal": lambda d: d["styles"][0]["terminals"][0].update(part="SSH-003GA-P0.2"),
    "a wire's own terminal": lambda d: d["wires"][0].update(from_terminal="SSH-003GA-P0.2"),
    "the board's source": lambda d: d["devices"][0]["source"].update(file="fc-rev2.kicad_pcb"),
    "a net the board gave": lambda d: pin(d, 0).update(net="/SDA"),
    "a length": lambda d: d["topology"]["segments"][0].update(length_mm=260),
    "a mate": lambda d: d.update(mates=[{"from": "A", "to": "B", "direction": "both"}]),
    "a label": lambda d: d["labels"][0].update(text="HN-100"),
    "the title block": lambda d: d["meta"].update(revision="B"),
    "a field not known here": lambda d: d["wires"][0].update(x_strip_order="last"),
}


@pytest.mark.parametrize("what", VOIDS)
def test_a_change_to_what_is_made_voids_the_check_and_the_review(what):
    before = reviewed(cable())
    assert standing(before)["state"] == "reviewed"
    after = edited(before, VOIDS[what])
    r = standing(after)
    assert r["fingerprint"] != standing(before)["fingerprint"]
    assert r["state"] != "reviewed" and r["reviewed"]["state"] == "void"
    assert "design has changed" in r["reviewed"]["reason"] and codes(after).count("review-void") == 1
    if r["state"] == "checked":
        assert "R. Viewer no longer holds" in r["needs"][-1]


LEAVES = {
    "a connector moved": lambda d: d["connectors"][1].update(pos=[700, 90], exit="up", rot=90),
    "a branch point moved": lambda d: d["topology"]["nodes"][0].update(pos=[9, 9]),
    "a fold": lambda d: d["topology"]["segments"][0].update(fold=[10, 20]),
    "the System view": lambda d: d.update(system_view={"devices": {"fc": [40, 40]}}),
    "a picture": lambda d: d["styles"][0].update(image="sh2.png", pin_at=[[1, 2], [3, 4]]),
    "a model no connector uses": lambda d: d["styles"].append({"id": "spare", "model": "Spare", "pincount": 3}),
    "the format's number": lambda d: d.update(kabelschau=4),
    "250.0 written as 250": lambda d: d["topology"]["segments"][0].update(length_mm=250),
    "an empty field": lambda d: d["wires"][0].update(label="", via=[]),
}


@pytest.mark.parametrize("what", LEAVES)
def test_where_things_are_drawn_voids_nothing(what):
    start = edited(cable(), lambda d: d["topology"]["nodes"].append({"id": "N1", "pos": [1, 1]}))
    before = reviewed(start)
    after = edited(before, LEAVES[what])
    assert json.dumps(after) != json.dumps(before)
    r = standing(after)
    assert (r["state"], r["fingerprint"]) == ("reviewed", standing(before)["fingerprint"])
    assert "review-void" not in codes(after)


def test_a_file_read_back_is_what_was_reviewed():
    done = reviewed(cable())
    again = reader.load(dump(done))
    assert again == done and standing(again)["state"] == "reviewed"
    assert standing(json.loads(json.dumps(again)))["state"] == "reviewed"


def test_ids_left_out_are_those_the_editor_gives():
    """The editor writes an id where a file has none (by position, web/src/doc.ts normalize): the same design."""
    doc = edited(cable(), lambda d: d.update(loads=[{"supply": ["A.1", "B.1"], "return": ["B.2", "A.2"], "amps": 0.1}]))
    given = edited(doc, lambda d: (d["loads"][0].update(id="LD1"), d["labels"][0].update(id="L1")))
    bare = edited(doc, lambda d: [x.pop("id") for x in d["wires"] + d["topology"]["segments"]])
    assert Design(given).fingerprint == Design(doc).fingerprint == Design(bare).fingerprint
    other = edited(given, lambda d: d["loads"][0].update(id="LD2"))
    assert Design(other).fingerprint != Design(given).fingerprint


def test_the_exceptions_confirmed_are_part_of_the_review():
    done = reviewed(confirmed(crossed_a(), "W2", "W3"))
    seen = done["review"]["exceptions"]
    assert [(e["rule"], e["wires"], e["by"]) for e in seen] == [("net-mismatch", ["W2"], "A. Tester"), ("net-mismatch", ["W3"], "A. Tester")]
    assert standing(done)["state"] == "reviewed"
    # the same wiring with another reason for an exception is not what was reviewed
    other = edited(done, lambda d: d["confirmations"][0].update(why="The label is wrong."))
    r = standing(other)
    assert r["formal"] and r["state"] == "checked" and "confirmed now are not those" in r["reviewed"]["reason"]
    # and one withdrawn makes it a draft again
    assert standing(edited(done, lambda d: d["confirmations"].pop()))["state"] == "draft"


def crossed_a() -> dict:
    return edited(crossed(), lambda d: d.setdefault("meta", {}).update(revision="A"))


def test_a_review_that_does_not_say_of_what_is_ignored_and_said():
    for bad in ("yes", {"by": "R. Viewer", "why": "right"}, {"why": "right", "fingerprint": PRINT, "rules": "0"}):
        doc = dict(cable(), review=bad)
        r = standing(doc)
        assert r["state"] == "checked" and r["reviewed"]["state"] == "bad" and "bad-review" in codes(doc)
        assert Design(doc).errors == []


# ---- the rule set ---------------------------------------------------------------------------------------

@pytest.fixture
def engine(tmp_path):
    """A copy of the engine's own files, to change a rule in."""
    here = Path(reader.__file__).parent
    for f in list(here.glob("*.py")) + list(here.glob("*.json")):
        shutil.copy(f, tmp_path / f.name)
    return tmp_path


def swap(path, old, new):
    text = path.read_text(encoding="utf-8")
    assert old in text
    path.write_text(text.replace(old, new, 1), encoding="utf-8")


def test_the_rule_set_is_known_by_the_code_that_judges(engine):
    from kabelschau.revision import rule_set
    was = rule_set(engine)
    assert was == rule_set() and re.fullmatch("[0-9a-f]{16}", was)
    text = (engine / "checks.py").read_text(encoding="utf-8")
    seen = {was}
    for name, old, new in (("checks.py", "\ndef check(", "\nLIMIT = 7\n\n\ndef check("),              # added
                           ("erc.py", "from __future__ import annotations", "from __future__ import annotations\nfrom . import extra"),
                           ("fields.json", '"rule": "text"', '"rule": "word"')):                    # what a field may be
        if name == "erc.py":
            (engine / "extra.py").write_text("def rule(design):\n    return []\n", encoding="utf-8")
            assert rule_set(engine) in seen                      # a module nothing uses judges nothing
        swap(engine / name, old, new)
        assert rule_set(engine) not in seen, name
        seen.add(rule_set(engine))
    swap(engine / "extra.py", "return []", "return [1]")         # and the rule in it changed
    assert rule_set(engine) not in seen
    (engine / "checks.py").write_text(text, encoding="utf-8")
    seen.add(rule_set(engine))


def test_every_rule_is_in_the_rule_set(engine):
    """Whatever judges, a change to it is another rule set: every module with an issue or a rule in it."""
    from kabelschau.revision import rule_set
    was = rule_set(engine)
    for name in ("design.py", "report.py", "checks.py", "erc.py", "calc.py", "bought.py", "loose.py", "terminals.py", "mating.py", "findings.py",
                 "graph.py", "boards.py", "values.py", "reader.py", "standing.py"):
        with (engine / name).open("a", encoding="utf-8") as f:
            f.write("\nADDED = 1\n")
        now = rule_set(engine)
        assert now != was, name
        was = now


def test_words_about_the_code_and_line_ends_are_not_the_rules(engine):
    from kabelschau.revision import rule_set
    was = rule_set(engine)
    path = engine / "checks.py"
    text = path.read_text(encoding="utf-8")
    path.write_bytes(("# a word\n\n" + text.replace('"""', '"""Another word. ', 1)).replace("\n", "\r\n").encode("utf-8"))
    assert rule_set(engine) == was
    # drawing a sheet and reading other formats judge nothing
    with (engine / "drawing.py").open("a", encoding="utf-8") as f:
        f.write("\nADDED = 1\n")
    assert rule_set(engine) == was


def test_another_rule_set_voids_the_review(monkeypatch):
    done = reviewed(cable())
    monkeypatch.setattr("kabelschau.standing._RULE_SET", ["0123456789abcdef"])
    r = standing(done)
    assert r["state"] == "checked" and r["reviewed"]["state"] == "void" and r["rules"] == "0123456789abcdef"
    assert "rules it was checked by have changed" in r["reviewed"]["reason"] and "review-void" in codes(done)
    assert standing(reviewed(done))["state"] == "reviewed"       # reviewed again, by these rules


# ---- a review or a parent stays with the design it was made for ----------------------------------------------

def test_a_part_of_a_split_design_is_neither_reviewed_nor_a_revision_of_the_whole():
    two = cable()
    for c in ("C", "D"):
        two["connectors"].append({"id": c, "style": "sh-2", "pos": [0, 300]})
    two["topology"]["segments"].append({"id": "S2", "between": ["C", "D"], "length_mm": 90, "network": "Spare"})
    two["topology"]["segments"][0]["network"] = "Bus"
    two["wires"].append({"id": "W3", "from": "C.1", "to": "D.1", "signal": "SPARE", "color": "WH", "awg": 28})
    whole = reviewed(dict(two, parent=dict({"name": "Sensor cable", "revision": "0"}, **SUMS)))
    parts = split_networks(whole)
    assert len(parts) == 2
    for p in parts:
        assert "review" not in p and "parent" not in p
        assert standing(p)["reviewed"] is None and standing(p)["parent"] is None
    assert whole["review"] and whole["parent"]                   # the whole keeps its own


def test_a_board_added_to_a_reviewed_design_is_not_what_was_reviewed():
    doc = dict(fc_and_sensor_a(), meta={"revision": "A"})
    for w in doc["wires"]:
        w.update(awg=28, color="BK")                             # or it is not ready to be reviewed
    done = reviewed(doc)
    more = with_sensor_b(done)["document"]
    assert standing(done)["state"] == "reviewed" and standing(more)["reviewed"]["state"] == "void"


# ---- the next revision ------------------------------------------------------------------------------------

def test_revisions_count_on():
    from kabelschau.revision import next_revision
    for was, after in (("A", "B"), ("Z", "AA"), ("AZ", "BA"), ("ZZ", "AAA"), ("a", "b"), ("1", "2"), ("09", "10"), ("Rev C", "Rev D"),
                       ("Rev 9", "Rev 10"), ("1.2", "1.3"), ("pilot", "pilot 2"), ("A1", "A2")):
        assert next_revision(was) == after, was


def test_a_new_revision_names_its_parent_and_is_not_reviewed():
    from kabelschau.revision import new_revision
    a = reviewed(cable())
    text = dump(a)
    r = new_revision(a, SUMS)
    b = r["document"]
    assert dump(a) == text                                       # the release is as it was
    assert "review" not in b and b["meta"] == dict(a["meta"], revision="B") and b["wires"] == a["wires"]
    assert b["parent"] == dict({"name": "Sensor cable", "revision": "A"}, **SUMS)
    assert standing(b)["state"] == "checked" and reader.load(dump(b)) == b
    assert new_revision(a, SUMS, ["b", "C"])["document"]["meta"]["revision"] == "D"
    assert [i["code"] for i in new_revision(a, {})["issues"]] == ["bad-parent"]
    assert [i["code"] for i in new_revision(dict(a, meta={}), SUMS)["issues"]] == ["no-revision"]
    # under the revision of its parent it is not another release
    same = edited(b, lambda d: d["meta"].update(revision="a"))
    assert "revision of its own" in standing(same)["needs"][0]


def test_confirmed_findings_stay_confirmed_in_a_new_revision():
    from kabelschau.revision import new_revision
    b = new_revision(reviewed(confirmed(crossed_a(), "W2", "W3")), SUMS)["document"]
    r = standing(b)
    assert r["formal"] and len(r["confirmed"]) == 2 and r["reviewed"] is None


def test_a_parent_that_names_no_release_is_said():
    for bad in ("A", {"revision": "A"}, {"package_sha256": "9" * 64}):
        doc = dict(cable(), parent=bad)
        assert standing(doc)["parent"] is None and "bad-parent" in codes(doc) and Design(doc).errors == []


# ---- what a revision changed --------------------------------------------------------------------------------

def swapped() -> tuple:
    """Revision A as released, and B with the two pins at B swapped."""
    from kabelschau.revision import new_revision
    a = reviewed(cable())
    b = new_revision(a, SUMS)["document"]
    b["wires"][0]["to"], b["wires"][1]["to"] = "B.2", "B.1"
    return a, b


def test_two_pins_swapped_list_the_wires_and_the_tests_to_do_again():
    from kabelschau.changes import difference
    a, b = swapped()
    d = difference(a, b)
    assert json.loads(json.dumps(d)) == d and not d["same"] and d["issues"] == []
    assert (d["before"]["revision"], d["after"]["revision"]) == ("A", "B")
    assert [(w["wire"], w["change"], w["values"]) for w in d["wires"]] == [
        ("W1", "changed", [{"field": "to", "before": "B.1", "after": "B.2"}]),
        ("W2", "changed", [{"field": "to", "before": "B.2", "after": "B.1"}])]
    assert {(t["change"], t["from"], t["to"], tuple(t["wires"])) for t in d["tests"]} >= {
        ("added", "A.1", "B.2", ("W1",)), ("added", "A.2", "B.1", ("W2",)),
        ("removed", "A.1", "B.1", ("W1",)), ("removed", "A.2", "B.2", ("W2",))}
    assert d["items"] == [{"section": "meta", "id": "", "change": "changed", "wires": [],
                           "values": [{"field": "revision", "before": "A", "after": "B"}]}]
    assert d["bom"] == [] and d["before_mm"] == d["after_mm"]


def test_nothing_changed_is_said_and_a_part_moved_is_nothing():
    from kabelschau.changes import difference
    a = reviewed(cable())
    moved = edited(a, LEAVES["a connector moved"])
    d = difference(a, moved)
    assert d["same"] and (d["wires"], d["tests"], d["items"], d["bom"]) == ([], [], [], [])


def test_what_is_not_a_wire_lists_the_wires_and_tests_it_touches():
    from kabelschau.changes import difference
    a = cable()
    for change, section, key, field in (
            (VOIDS["a terminal"], "styles", "sh-2", "terminals.SSH-003T-P0.2.part"),
            (VOIDS["a length"], "segments", "S1", "length_mm"),
            (VOIDS["a net the board gave"], "devices", "fc", "interfaces.fc-J1.pins.1.net")):
        d = difference(a, edited(a, change))
        row = next(i for i in d["items"] if i["section"] == section)
        assert row["id"] == key and d["wires"] and d["tests"], section
        assert {t["change"] for t in d["tests"]} == {"repeat"}, section
    # the terminal: both ends of both wires, and the bill of materials
    d = difference(a, edited(a, VOIDS["a terminal"]))
    assert [w["fields"] for w in d["wires"]] == [["from_terminal", "to_terminal"]] * 2
    assert {(b["item"], b["before"], b["after"]) for b in d["bom"]} == {("SSH-003T-P0.2", 4, 0), ("SSH-003GA-P0.2", 0, 4)}
    # the board's net: the wire that meets it, by name
    d = difference(a, edited(a, VOIDS["a net the board gave"]))
    assert [(w["wire"], w["values"]) for w in d["wires"]] == [("W1", [
        {"field": "from_board", "before": "J1 pin 1 of fc, /I2C_SDA", "after": "J1 pin 1 of fc, /SDA"}])]


@pytest.mark.parametrize("what", VOIDS)
def test_two_designs_that_are_not_the_same_have_a_row_that_says_so(what):
    from kabelschau.changes import difference
    a = cable()
    d = difference(a, edited(a, VOIDS[what]))
    assert not d["same"] and (d["wires"] or d["items"])


def test_a_load_lists_its_wires_and_asks_for_no_test():
    from kabelschau.changes import difference
    a = edited(cable(), lambda d: d.update(loads=[{"id": "LD1", "supply": ["A.1", "B.1"], "return": ["B.2", "A.2"], "amps": 0.1}]))
    d = difference(a, edited(a, lambda d: d["loads"][0].update(amps=0.2)))
    assert d["items"] == [{"section": "loads", "id": "LD1", "change": "changed", "wires": ["W1", "W2"],
                           "values": [{"field": "amps", "before": 0.1, "after": 0.2}]}]
    assert (d["wires"], d["tests"], d["same"]) == ([], [], False)


def test_a_wire_added_and_a_wire_removed():
    from kabelschau.changes import difference
    a = cable()
    d = difference(a, edited(a, lambda d: d["wires"].pop()))
    assert [(w["wire"], w["change"], w["after_mm"]) for w in d["wires"]] == [("W2", "removed", None)]
    assert [(t["change"], t["wires"]) for t in d["tests"] if t["expect"] == "continuity"][-1] == ("removed", ["W2"])
    back = difference(edited(a, lambda d: d["wires"].pop()), a)
    assert [(w["wire"], w["change"], w["before_mm"]) for w in back["wires"]] == [("W2", "added", None)]


def test_a_shield_moved_is_a_row_of_its_own():
    from kabelschau.changes import difference

    def shielded(at):
        d = dict(cable(), kabelschau=4, cables=[{"id": "C1", "type": "2C", "shield": True, "shield_ends": [{"to": at}]}])
        for w in d["wires"]:
            w["cable"] = "C1"
        return d
    a, b = shielded("A.2"), shielded("B.2")
    d = difference(a, b)
    assert d["issues"] == [] and [(w["wire"], [v for v in w["values"] if v["field"] == "from"]) for w in d["wires"]] == [
        ("C1.s", [{"field": "from", "before": "A.2", "after": "B.2"}])]


# ---- the command line ----------------------------------------------------------------------------------------

def test_check_says_where_a_design_stands(tmp_path, capsys):
    assert main(["check", str(FIXTURE)]) == 0
    out = capsys.readouterr().out
    assert "state: checked (design %s, rules " % PRINT in out and "before it is reviewed: A person has to review it" in out
    a, b = swapped()
    assert main(["check", str(save(tmp_path, a))]) == 0
    out = capsys.readouterr().out
    assert "reviewed: by R. Viewer on 2026-12-23: Compared with the pinout of both boards." in out and "state: reviewed" in out
    assert out.rstrip().endswith("Ready for manufacture as far as the checks can tell.")
    b["review"] = a["review"]                                    # pasted from A: of another design
    assert main(["check", str(save(tmp_path, b))]) == 0
    out = capsys.readouterr().out
    assert "made from: revision A of Sensor cable (sha256 %s)" % SUMS["package_sha256"] in out
    assert "no longer holds: the design has changed since" in out and "state: checked" in out
