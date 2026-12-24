"""What an export still lacks (``report()["readiness"]``): whether the design may be made, the nets that could not be judged,
the rows of the bill of materials that cannot be ordered yet, and the review. Four answers beside each other. Each is
judged elsewhere, and the last three hold nothing back."""
import copy
from pathlib import Path

import pytest

from kabelschau import readiness
from kabelschau.design import Design
from kabelschau.reader import load
from kabelschau.rules import confirm
from test_erc_through import PASS, hub
from test_finished_cables import two
from test_manufacture import DESIGNS
from test_part_numbers import WIRE, lead
from test_revision import reviewed

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
DEMO, MOVE = (load((EXAMPLES / n / "harness.yaml").read_text(encoding="utf-8")) for n in ("picolock-demo", "move-iiia"))
OUT = {"role": "supply-out", "domain": "5V", "volts": [4.9, 5.1]}
IN = {"role": "supply-in", "domain": "5V", "volts": [4.5, 5.5]}


def ready(doc) -> dict:
    return Design(doc).report()["readiness"]


def lacking(doc) -> list:
    """The rows that cannot be ordered, each as its kind, its item and what it lacks."""
    return [(r["kind"], r["item"], [x["what"] for x in r["lacks"]]) for r in ready(doc)["to_order"]["lacking"]]


def needs(row) -> list:
    return [" ".join((n["kind"], n["id"], n["field"])) for x in row["lacks"] for n in x["needs"]]


def give(doc, wanted, tag="") -> dict:
    """The design with each of these needs given, in the place of its file that the need names. One place for each kind of
    row there is: a need of another kind fails."""
    doc = copy.deepcopy(doc)
    doc["wires"] = [dict({"id": "W%d" % n}, **w) for n, w in enumerate((w for w in doc["wires"] if isinstance(w, dict)), 1)]      # their names where they have none
    at = {"wire": doc.get("wires"), "cable": doc.get("cables"), "segment": doc["topology"].get("segments"), "style": doc.get("styles"),
          "finished_cable": doc.get("finished_cables"), "connector": doc["connectors"]}
    for n in wanted:
        kind, iid, field = n["kind"], n["id"], n["field"]
        value = 123 if field == "length_mm" else "PN-" + (tag or iid)
        if kind == "part":
            doc["parts"][int(iid[len("parts["):-1])][field] = value
            continue
        it = next(x for x in at[kind] if str(x.get("id")) == iid)
        if (kind, field) == ("connector", "style"):                     # a model that has a number
            if not any(x.get("id") == "given" for x in doc.setdefault("styles", [])):
                doc["styles"].append({"id": "given", "model": "Given", "pincount": it.get("pincount", 1), "part": value})
            it["style"] = "given"
        elif (kind, field) == ("connector", "finished_cable"):          # said to be bought ready-made, with all there is to say
            row = next(r for r in Design(doc).assemblies() if iid in r["ends"])
            doc.setdefault("finished_cables", []).append({"id": "F-" + iid, "ends": row["ends"], "part": value, "length_mm": 123})
            doc["kabelschau"] = 5
        else:
            it[field] = value
    return doc


# ---- the demo, and the design that may not be made -------------------------------------------------------------

def test_the_demo_may_be_made_and_11_of_the_18_rows_to_order_have_no_part_number():
    got = ready(DEMO)
    assert (got["may_be_made"], got["in_the_way"], got["review"]) == (True, 0, "none")
    assert (got["to_order"]["rows"], len(got["to_order"]["lacking"])) == (18, 11)
    assert {x["what"] for r in got["to_order"]["lacking"] for x in r["lacks"]} == {"part number"}
    assert [(r["find"], r["kind"]) for r in got["to_order"]["lacking"]] == [(7, "cable"), (8, "cable")] + [(n, "wire") for n in range(9, 15)] + [(15, "covering"), (16, "covering"), (18, "part")]
    assert needs(got["to_order"]["lacking"][-1]) == ["part parts[0] part"]
    assert got["nets"] == {"total": len(Design(DEMO).nets()), "checked": False, "undecided": []}      # no board and nothing declared: no rule was made


def test_one_part_number_takes_exactly_one_row_off():
    row = ready(DEMO)["to_order"]["lacking"][0]
    assert needs(row) == ["cable C1 part"]
    after = ready(give(DEMO, row["lacks"][0]["needs"]))
    assert (after["to_order"]["rows"], len(after["to_order"]["lacking"])) == (18, 10)
    assert row["item"] not in [r["item"] for r in after["to_order"]["lacking"]]


def test_a_design_that_may_not_be_made_says_how_much_is_in_the_way():
    got, r = ready(MOVE), Design(MOVE).report()
    assert not got["may_be_made"] and got["in_the_way"] == sum(i["blocks"] for i in r["issues"]) > 0
    assert (got["to_order"]["rows"], len(got["to_order"]["lacking"])) == (40, 25)
    broken = copy.deepcopy(DEMO)
    broken["wires"][0]["from"] = "J9.1"
    assert not ready(broken)["may_be_made"] and ready(broken)["in_the_way"] >= 1
    assert ready(broken)["to_order"]["rows"] == 18                       # the bill of materials is said all the same


# ---- nothing is judged twice, and nothing else changes ----------------------------------------------------------

def test_each_answer_is_the_one_the_report_gives_elsewhere():
    """For every design here: the rows are those of the bill of materials that say they lack something, no more and no less."""
    words = {("part", True): "part number", ("part", False): "part number", ("length", True): "length", ("length", False): "quantity"}
    several = 0
    for name, doc in DESIGNS.items():
        r = Design(doc).report()
        got, rows = r["readiness"], [b for b in r["bom"] if b["missing"]]
        assert got["may_be_made"] == r["release"]["formal"] and got["in_the_way"] == sum(i["blocks"] for i in r["issues"]), name
        assert got["to_order"]["rows"] == len(r["bom"]), name
        assert [(x["find"], x["kind"], x["item"], [k["what"] for k in x["lacks"]]) for x in got["to_order"]["lacking"]] == \
            [(b["find"], b["kind"], b["item"], [words[k, b["finished"]] for k in b["missing"]]) for b in rows], name
        nets = r["system"]["nets"]
        assert got["nets"]["undecided"] == [n["name"] for n in nets if n.get("erc", {}).get("state") == "not-enough-data"], name
        assert got["nets"]["total"] == len(nets) and got["nets"]["checked"] == any("erc" in n for n in nets), name
        assert got["review"] == ((r["release"]["reviewed"] or {}).get("state") or "none"), name
        several += len(rows) > 1
    assert several > 10


def test_a_missing_part_number_is_no_problem_and_a_given_one_changes_none():
    """The release, every finding and its fingerprint are the same with the eleven numbers and without them."""
    def judged(doc):
        r = Design(doc).report()
        return (r["release"]["formal"], r["release"]["state"], r["release"]["summary"], r["release"]["needs"],
                [(i["code"], i["message"], i.get("fingerprint")) for i in r["issues"]])
    numbered = DEMO
    for r in ready(DEMO)["to_order"]["lacking"]:
        numbered = give(numbered, [n for x in r["lacks"] for n in x["needs"]], "R%d" % r["find"])
    assert ready(numbered)["to_order"] == {"rows": 18, "lacking": []}
    assert judged(DEMO) == judged(numbered) and judged(DEMO)[:2] == (True, "checked")
    # with a finding a person confirmed: it still holds
    doc = lead({}, {}, S1={"length_mm": None})
    found = next(r for r in Design(doc).risks if r["rule"] == "no-length")
    doc = confirm(doc, found["fingerprint"], "A. Tester", "cut to fit")["document"]
    for d in (doc, give(doc, [n for r in ready(doc)["to_order"]["lacking"] for x in r["lacks"] if x["what"] == "part number" for n in x["needs"]])):
        assert [c["state"] for c in Design(d).confirmations] == ["confirmed"] and Design(d).release()["formal"]
    assert judged(DEMO) != judged(MOVE)                                 # the control


def test_nothing_is_worked_out_twice(monkeypatch):
    d, ran = Design(MOVE), []
    made = d.report()
    for name in ("bom", "nets", "cut_list", "cut_cables", "release"):
        monkeypatch.setattr(Design, name, lambda self, name=name: ran.append(name))
    assert readiness.readiness(d, made) == made["readiness"] and ran == []


# ---- every row can be completed ---------------------------------------------------------------------------------

def test_every_row_of_every_design_goes_once_what_it_needs_is_given():
    """Each row says where what it lacks is given. Given there, the row is off the list; another one goes with it only
    where it needed nothing else either, as two that wait for the length of one run."""
    seen, stays = set(), {}
    # two kinds of place that no example has: a finished cable that is declared, and a covered run without a length
    more = {"a finished cable": two({}), "a covering": lead(dict(WIRE), S1={"length_mm": None, "covering": "braid"})}
    for name, doc in dict(DESIGNS, **more).items():
        rows = ready(doc)["to_order"]["lacking"]
        for r in rows:
            mine = [n for x in r["lacks"] for n in x["needs"]]
            if not all(x["needs"] for x in r["lacks"]):
                stays.setdefault((r["kind"], tuple(x["what"] for x in r["lacks"] if not x["needs"])), set()).add(name)
                continue
            left = [o for o in rows if not all(n in mine for x in o["lacks"] for n in x["needs"])]
            assert len(ready(give(doc, mine, "ONE"))["to_order"]["lacking"]) == len(left), (name, r)
            seen |= {(r["kind"], n["kind"], n["field"]) for n in mine}
    assert seen == {("connector", "style", "part"), ("connector", "connector", "style"), ("connector", "connector", "finished_cable"),
                    ("connector", "finished_cable", "part"), ("connector", "finished_cable", "length_mm"),
                    ("cable", "cable", "part"), ("cable", "segment", "length_mm"), ("wire", "wire", "part"), ("wire", "segment", "length_mm"),
                    ("covering", "segment", "covering_part"), ("covering", "segment", "length_mm"), ("part", "part", "part")}
    assert stays == {}, "nothing says where these are given"


def test_a_row_of_several_wires_goes_only_once_each_has_the_number():
    doc = lead({}, {}, {}, dict(WIRE))
    row = next(r for r in ready(doc)["to_order"]["lacking"] if r["kind"] == "wire")
    assert needs(row) == ["wire W1 part", "wire W2 part", "wire W3 part"]
    before = len(ready(doc)["to_order"]["lacking"])
    assert len(ready(give(doc, row["lacks"][0]["needs"], "ONE"))["to_order"]["lacking"]) == before - 1
    assert len(ready(give(doc, row["lacks"][0]["needs"][:1]))["to_order"]["lacking"]) == before      # one of them alone is another row


def test_one_length_of_a_run_is_given_once_for_all_the_rows_that_wait_for_it():
    doc = lead(dict(WIRE), dict(WIRE, part="M-2", color="BK"), S1={"length_mm": None, "covering": "braid", "covering_part": "BR-6"})
    assert lacking(doc) == [("connector", "9-pin connector", ["part number"]), ("wire", "AWG 26 RD", ["quantity"]), ("wire", "AWG 26 BK", ["quantity"]), ("covering", "braid", ["quantity"])]
    assert [needs(r) for r in ready(doc)["to_order"]["lacking"][1:]] == [["segment S1 length_mm"]] * 3
    assert [r[0] for r in lacking(give(doc, [{"kind": "segment", "id": "S1", "field": "length_mm"}]))] == ["connector"]


def test_a_wire_with_no_way_waits_for_no_length():
    """Its two ends are not joined by any run: that is an error with a place of its own, and no length would mend it."""
    doc = lead({}, {"from": "A.2", "to": "C.2"})
    doc["topology"]["segments"].pop()
    rows = [r for r in ready(doc)["to_order"]["lacking"] if r["kind"] == "wire"]
    assert [(x["what"], [n["id"] for n in x["needs"]]) for r in rows for x in r["lacks"]] == [("part number", ["W1", "W2"]), ("quantity", [])]
    assert "no-route" in {i.code for i in Design(doc).issues}


def test_what_is_bought_ready_made_lacks_what_it_is_ordered_by():
    assert lacking(two({})) == [("connector", "finished cable, Header", ["part number", "length"]), ("wire", "AWG 28 BK", ["part number"])]
    assert needs(ready(two({}))["to_order"]["lacking"][0]) == ["finished_cable F1 part", "finished_cable F1 length_mm"]
    # one worked out from the models of its connectors has no place of its own yet: it is said on one of them
    doc = two()
    doc["styles"][0].update(prebuilt=True, model="Cable")
    del doc["styles"][0]["part"]
    row = ready(doc)["to_order"]["lacking"][0]
    assert row["kind"] == "connector" and [(x["what"], [n["field"] for n in x["needs"]]) for x in row["lacks"]] == [("part number", ["finished_cable"] * 2), ("length", ["finished_cable"] * 2)]


def test_who_agreed_that_a_cable_is_ordered_with_less_is_said_and_it_stays_a_row():
    doc = two({})
    assert ready(doc)["to_order"]["lacking"][0]["confirmed"] == ""
    found = next(r for r in Design(doc).risks if r["rule"] == "incomplete-finished")
    doc = confirm(doc, found["fingerprint"], "A. Tester", "ordered with the box")["document"]
    got = ready(doc)
    assert got["may_be_made"] and got["to_order"]["lacking"][0]["confirmed"] == "A. Tester: ordered with the box"


def test_two_extra_parts_are_two_rows_each_with_its_own_place():
    doc = dict(lead(dict(WIRE)), parts=[{"qty": 2}, {"item": "tie", "qty": 3}, {"item": "tape", "part": "T-1"}, {"item": "tie", "qty": 1}, {"item": "tie", "unit": "bag"}])
    rows = [r for r in ready(doc)["to_order"]["lacking"] if r["kind"] == "part"]
    assert [(r["item"], needs(r)) for r in rows] == [("tie", ["part parts[1] part", "part parts[3] part"]), ("tie", ["part parts[4] part"])]      # the first is no part


# ---- the nets, an empty design and the review --------------------------------------------------------------------

def test_the_nets_the_rules_could_not_decide_are_named():
    said, silent = ready(hub(OUT, PASS, PASS, IN)), ready(hub(OUT, PASS, PASS, None))
    assert said["nets"] == {"total": 4, "checked": True, "undecided": []}
    assert silent["nets"]["checked"] and silent["nets"]["total"] == 4 and len(silent["nets"]["undecided"]) == 2      # the net of pin 1, on both sides of the hub
    # that holds nothing back, and is not counted with what is in the way
    assert (said["may_be_made"], said["in_the_way"]) == (silent["may_be_made"], silent["in_the_way"]) == (True, 0)


def test_a_design_with_nothing_in_it_has_no_rows_and_lacks_none():
    got = ready({"kabelschau": 2, "name": "empty", "connectors": [], "topology": {"nodes": [], "segments": []}, "wires": []})
    assert got["to_order"] == {"rows": 0, "lacking": []} and got["nets"] == {"total": 0, "checked": False, "undecided": []}


def test_the_review_is_said_as_it_stands():
    doc = lead(dict(WIRE))
    doc["meta"] = {"revision": "A"}
    done = reviewed(doc)
    later = copy.deepcopy(done)
    later["wires"][0]["color"] = "BK"
    assert [ready(d)["review"] for d in (doc, done, later, dict(doc, review={"why": "right"}))] == ["none", "holds", "void", "bad"]


@pytest.mark.parametrize("field", ["part", "unknown field"])
def test_the_tests_would_see_a_need_that_leads_nowhere(field):
    """The control for the two that give what is needed: a wrong field takes nothing off."""
    row = ready(DEMO)["to_order"]["lacking"][0]
    wrong = [dict(n, field=field) for n in row["lacks"][0]["needs"]]
    assert len(ready(give(DEMO, wrong))["to_order"]["lacking"]) == (10 if field == "part" else 11)
