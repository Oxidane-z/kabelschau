"""A cable bought ready-made (``finished_cables: [{id, ends, maker, part, length_mm}]``) is one item, by its part
number and its length: not two connectors, and nothing of it is cut or crimped here. A length that is not
that of its run is reported, never chosen in silence. And each wire is one of three things, said in one
place (``Design.wire_classes``): loose, a core of a cable cut here, or inside something bought."""
import copy
from pathlib import Path

import pytest

from kabelschau.assembly import split_networks
from kabelschau.changes import difference
from kabelschau.design import Design, format_version
from kabelschau.drawing import draw
from kabelschau.reader import load
from kabelschau.rules import RULES, confirm
from kabelschau.writer import dump

MOVE = Path(__file__).resolve().parents[1] / "examples" / "move-iiia" / "harness.yaml"
ARC = {"maker": "Samtec", "part": "ARC6-08-12.0-LU-LU-3-1", "length_mm": 305}


def two(first=None, second=None, runs=(300, 300), **extra):
    """Two cables between plain connectors, A1-A2 and B1-B2, two wires each, declared as bought where
    ``first`` and ``second`` say so; and W5, made here, from A2 to B1."""
    listed = [dict({"id": i, "ends": ends}, **f) for i, ends, f in (("F1", ["A1", "A2"], first), ("F2", ["B1", "B2"], second)) if f is not None]
    doc = {"kabelschau": 5 if listed else 2, "name": "bought",
           "styles": [{"id": "h", "model": "Header", "maker": "Acme", "part": "H-4", "pincount": 4, "terminal": "T-1", "plug": "PL-1"}],
           "connectors": [{"id": c, "style": "h"} for c in ("A1", "A2", "B1", "B2")],
           "topology": {"segments": [dict({"id": s, "between": ends}, **({} if mm is None else {"length_mm": mm})) for s, ends, mm in (
               ("S1", ["A1", "A2"], runs[0]), ("S2", ["B1", "B2"], runs[1]), ("S3", ["A2", "B1"], 50))]},
           "wires": [{"id": "W%d" % n, "from": a, "to": b, "awg": 28, "color": "BK"} for n, (a, b) in enumerate(
               (("A1.1", "A2.1"), ("A1.2", "A2.2"), ("B1.1", "B2.1"), ("B1.2", "B2.2"), ("A2.4", "B1.4")), 1)]}
    if listed:
        doc["finished_cables"] = listed
    return dict(doc, **extra)


def rows(doc, *kinds):
    return [(r["kind"], r["item"], r["part"], r["qty"], r["length_mm"], r["refs"]) for r in Design(doc).bom() if r["kind"] in kinds]


def codes(doc, *only):
    return [(i.level, i.code, i.where) for i in Design(doc).issues if not only or i.code in only]


# ---- one thing to buy ------------------------------------------------------------------------------

def test_a_finished_cable_is_one_item_and_not_two_connectors():
    control = Design(two())
    assert [(r["kind"], r["qty"]) for r in control.bom()] == [("connector", 4), ("cavity plug", 6), ("terminal", 10), ("wire", 1250)]
    doc = two(ARC, runs=(305, 300))
    d = Design(doc)
    assert codes(doc) == []
    assert rows(doc, "connector") == [("connector", "finished cable, Header", ARC["part"], 1, 305, ["A1", "A2"]), ("connector", "Header", "H-4", 2, None, ["B1", "B2"])]
    first = d.bom()[0]
    assert (first["maker"], first["finished"], first["missing"], first["note"]) == ("Samtec", True, [], "pre-built cable assembly; A1 to A2, 305 mm")
    # its housings, terminals, plugs and wires come with it: only B1, B2 and W3 to W5 are made here
    assert {k: v for k, v in ((r["kind"], r["qty"]) for r in d.bom()) if k != "connector"} == {"cavity plug": 3, "terminal": 5, "wire": 650}
    assert d.prebuilt_wires() == ["W1", "W2"] and [t["wires"] for t in d.cut_summary()] == [3]
    assert {e["wire"] for e in d.ends()} == {"W3", "W4", "W5"} and not any(p["at"].startswith("A") for p in d.plugs())


def test_two_of_one_variant_are_two_and_two_lengths_are_two_lines():
    same = two(ARC, ARC, runs=(305, 305))
    assert rows(same, "connector") == [("connector", "finished cable, Header", ARC["part"], 2, 305, ["A1", "A2", "B1", "B2"])]
    # by its part number, and by its length alone where that is all that tells them apart
    for other in ({"maker": "Samtec", "part": "ARC6-08-07.5-LU-LU-3-1", "length_mm": 190.5}, dict(ARC, length_mm=190.5)):
        found = rows(two(ARC, other, runs=(305, 190)), "connector")
        assert [(r[2], r[3], r[4]) for r in found] == [(ARC["part"], 1, 305), (other["part"], 1, 190.5)]


def test_a_model_whose_number_leaves_the_length_open_is_a_line_for_each_length():
    """As the catalogue lists it, the number of a finished cable has its length as ``xx.x``."""
    def doc(part, runs):
        out = two(runs=runs)
        out["styles"][0].update(prebuilt=True, model="Cable", **({"part": part} if part else {}))
        if not part:
            del out["styles"][0]["part"]
        return out
    lines = lambda d: [(r[3], r[5]) for r in rows(d, "connector")]                # noqa: E731
    assert lines(doc("ARC6-08-xx.x-LU", (170, 300))) == [(1, ["A1", "A2"]), (1, ["B1", "B2"])]
    assert lines(doc("ARC6-08-xx.x-LU", (300, 300))) == [(2, ["A1", "A2", "B1", "B2"])]
    assert lines(doc("", (170, 300))) == [(1, ["A1", "A2"]), (1, ["B1", "B2"])]
    # control: one whole number is one thing, whatever its runs are
    assert lines(doc("ARC6-08-12.0-LU", (170, 300))) == [(2, ["A1", "A2", "B1", "B2"])]
    # and what is open is listed as missing
    missing = lambda d: Design(d).bom()[0]["missing"]                             # noqa: E731
    assert missing(doc("ARC6-08-xx.x-LU", (170, 170))) == ["length"] and missing(doc("", (170, 170))) == ["part", "length"]
    assert missing(doc("ARC6-08-12.0-LU", (170, 170))) == []


def test_a_bought_pigtail_ends_at_a_node_and_its_leads_are_finished_here():
    doc = {"kabelschau": 5, "name": "pigtail", "connectors": [{"id": "P", "pincount": 2}, {"id": "J", "pincount": 1}],
           "topology": {"nodes": [{"id": "N"}], "segments": [{"id": "S1", "between": ["P", "N"], "length_mm": 150},
                                                             {"id": "S2", "between": ["N", "J"], "length_mm": 80}]},
           "splices": [{"id": "X", "at": "N"}], "loose_ends": [{"id": "LE1", "at": "N", "finish": "soldered", "strip_mm": 3, "goes_to": "cell 1 +"}],
           "finished_cables": [{"id": "PT", "ends": ["P", "N"], "maker": "Acme", "part": "PT-150", "length_mm": 150}],
           "wires": [{"id": "W1", "from": "P.1", "to": "LE1"}, {"id": "W2", "from": "P.2", "to": "X"},
                     {"id": "W3", "from": "X", "to": "J.1", "awg": 26, "color": "RD"}]}
    d = Design(doc)
    assert codes(doc) == [] and d.prebuilt_wires() == ["W1", "W2"]
    assert [(r["kind"], r["part"], r["qty"]) for r in d.bom()] == [("connector", "PT-150", 1), ("connector", "", 1), ("wire", "", 80), ("splice", "", 1)]
    # what is done to its leads is done here, so the ends table has them; the crimps in P are not
    assert [(e["wire"], e["at"], e["finish"]) for e in d.ends()] == [("W1", "LE1", "soldered"), ("W2", "X", ""), ("W3", "X", ""), ("W3", "J.1", "")]


# ---- its length and its run ------------------------------------------------------------------------

def test_a_length_that_is_not_its_run_is_an_issue():
    doc = two(ARC, runs=(170, 300))
    assert codes(doc) == [("warning", "finished-length", "F1")]
    item = next(i.item for i in Design(doc).issues)
    assert item["severity"] == "review" == RULES["finished-length"] and item["wires"] == ["W1", "W2"]
    assert "305 mm" in item["message"] and "170 mm" in item["message"] and "135 mm" in item["message"]
    assert not Design(doc).release()["formal"]
    # a person may say where the rest of it goes; the answer holds while both lengths do
    said = confirm(doc, item["fingerprint"], "A. Tester", "folded behind the battery", "2026-12-23")["document"]
    assert Design(said).release()["formal"]
    longer = copy.deepcopy(said)
    longer["finished_cables"][0]["length_mm"] = 400
    assert ("warning", "confirmation-void", "W1") in codes(longer) and not Design(longer).release()["formal"]
    # the length bought is the one given, not the run's
    assert rows(doc, "connector")[0][4] == 305


def test_a_cable_shorter_than_its_run_cannot_be_confirmed():
    doc = two(ARC, runs=(400, 300))
    assert codes(doc) == [("error", "finished-short", "F1")] and RULES["finished-short"] == "block"
    # a length in inches, rounded to a millimetre on either side, is the same length
    for mm in (304, 304.8, 305.9, 306):
        assert codes(two(ARC, runs=(mm, 300))) == [], mm


def test_what_a_finished_cable_does_not_say_is_asked_for():
    for given, lacks in (({"part": "FC-1"}, "length"), ({"length_mm": 300}, "part number"), ({"part": "FC-xx.x", "length_mm": 300}, None)):
        doc = two(given)                # the number of its housings (H-4) is not its own
        found = [i for i in Design(doc).issues]
        assert [i.code for i in found] == (["incomplete-finished"] if lacks else []), given
        assert not lacks or lacks in found[0].message
    # a run nobody measured is not needed to order a cable whose length is given: it is only mentioned
    doc = two(ARC, runs=(None, 300))
    assert codes(doc) == [("warning", "no-length", "S1")] and Design(doc).release()["formal"]
    assert [i.item for i in Design(two(runs=(None, 300))).issues if i.code == "no-length"][0]["severity"] == "review"      # control


@pytest.mark.parametrize("wrong, code, why", [
    ({"ends": ["A1", "Z9"]}, "unknown-node", "Z9"), ({"ends": ["A1"]}, "bad-finished-cable", "two"), ({"ends": "A1"}, "bad-finished-cable", "two"),
    ({"ends": ["A1", "A1"]}, "bad-finished-cable", "two"), ({"length_mm": "long"}, "bad-length", "'long'"), ({"length_mm": 0}, "bad-length", "above 0"),
    ({"id": ""}, "missing-id", "finished"),
])
def test_what_a_finished_cable_cannot_be(wrong, code, why):
    doc = two(ARC, runs=(305, 300))
    doc["finished_cables"][0].update(wrong)
    found = [i for i in Design(doc).issues if i.code == code]
    assert found and found[0].level == "error" and why in found[0].message


def test_a_connector_comes_on_one_finished_cable():
    doc = two(ARC, dict(ARC, ends=["A2", "B2"]), runs=(305, 300))
    assert ("error", "bad-finished-cable", "F2") in codes(doc) and Design(doc).bom()
    twice = two(ARC, dict(ARC, id="F1"), runs=(305, 305))
    assert ("error", "duplicate-id", "F1") in codes(twice)
    idle = two(ARC, runs=(305, 300))
    idle["finished_cables"][0]["ends"] = ["A1", "B2"]
    assert ("warning", "idle-finished-cable", "F1") in codes(idle)


# ---- the file --------------------------------------------------------------------------------------

def test_a_design_with_one_is_format_5_and_reads_back():
    doc = two(ARC, runs=(305, 300))
    assert format_version(doc) == 5 and format_version(two()) == 2 and format_version(dict(two(), finished_cables=[])) == 2
    assert load(dump(doc)) == doc
    assert "finished_cables:\n  - {id: F1, ends: [A1, A2], maker: Samtec, part: ARC6-08-12.0-LU-LU-3-1, length_mm: 305}\n" in dump(doc)
    old = Design(dict(doc, kabelschau=4)).issues
    assert [i.code for i in old] == ["format-version"] and "kabelschau: 5" in old[0].message
    # a field misspelt is said, as in every section
    doc["finished_cables"][0]["lenght_mm"] = 1
    assert ("warning", "unknown-key", "F1") in codes(doc)


def test_a_wireviz_file_is_said_to_lose_it():
    from kabelschau.wireviz import export_wireviz
    doc = two(ARC, runs=(305, 300))
    doc["wires"][4].update(maker="Acme", part="M22759/33-28")
    said = {i["where"]: i["refs"] for i in export_wireviz(doc)["issues"] if i["code"] == "not-written"}
    assert said["finished_cables"] == ["F1"] and said["wires.part"] == ["W5"]


def test_a_finished_cable_goes_with_its_connectors_into_their_network():
    doc = two(ARC, ARC, runs=(305, 305))
    doc["topology"]["segments"] = [dict(s, network=n) for s, n in zip(doc["topology"]["segments"][:2], ("N1", "N2"))]
    doc["wires"] = doc["wires"][:4]
    parts = split_networks(doc)
    assert [[f["id"] for f in p["finished_cables"]] for p in parts] == [["F1"], ["F2"]]
    assert [p["kabelschau"] for p in parts] == [5, 5]
    only = split_networks(dict(doc, finished_cables=doc["finished_cables"][:1]))
    assert "finished_cables" not in only[1] and only[1]["kabelschau"] == 2
    across = copy.deepcopy(doc)
    across["finished_cables"] = [dict(ARC, id="F1", ends=["A1", "B1"])]
    with pytest.raises(ValueError, match="Finished cable F1"):
        split_networks(across)


def test_another_length_is_a_change_of_the_wires_in_it():
    before = two(ARC, runs=(305, 300))
    after = copy.deepcopy(before)
    after["finished_cables"][0]["length_mm"] = 306
    diff = difference(before, after)
    assert [(i["section"], i["id"], i["wires"]) for i in diff["items"]] == [("finished_cables", "F1", ["W1", "W2"])]
    assert [(r["before"], r["after"]) for r in diff["bom"]] == [(0, 1), (1, 0)]


# ---- what each wire is -----------------------------------------------------------------------------

def test_each_wire_is_classed_once_and_every_table_goes_by_it():
    doc = two(ARC, runs=(305, 300), cables=[{"id": "K", "type": "2 x 28 AWG"}])
    for w in doc["wires"][2:4]:
        w["cable"] = "K"
    d = Design(doc)
    assert d.wire_classes() == {"W1": "inside", "W2": "inside", "W3": "core", "W4": "core", "W5": "loose"}
    assert {r["wire"]: r["class"] for r in d.cut_list()} == d.wire_classes()
    assert d.prebuilt_wires() == ["W1", "W2"] and [w["id"] for w in d.loose_wires()] == ["W5"]
    assert [(r["cable"], r["wires"]) for r in d.cut_cables()] == [("K", ["W3", "W4"])]
    assert [r["refs"] for r in d.bom() if r["kind"] in ("cable", "wire")] == [["K"], ["W5"]]
    assert ">W5</text>" in draw(d).split("CUT LIST")[1] and ">W1</text>" not in draw(d).split("CUT LIST")[1]


def test_move_iiia_k25_as_the_cable_that_was_ordered():
    """The AcceleRate cable of MOVE-IIIa: 12 inches were ordered for a run of 170 mm."""
    doc = load(MOVE.read_text(encoding="utf-8"))
    before = Design(copy.deepcopy(doc))
    doc.update(kabelschau=5, finished_cables=[dict(ARC, id="K25", ends=["PLSB-1", "DEDRA"])])
    d = Design(doc)
    row = [r for r in d.bom() if r["part"] == ARC["part"]]
    assert [(r["qty"], r["length_mm"], r["refs"], r["missing"]) for r in row] == [(1, 305, ["PLSB-1", "DEDRA"], [])]
    assert [i.code for i in d.issues if i.where == "K25"] == ["finished-length"]
    # everything else is as it was
    rest = lambda x: [(r["kind"], r["item"], r["qty"]) for r in x.bom() if "DEDRA" not in r["refs"]]      # noqa: E731
    assert rest(d) == rest(before) and d.cut_summary() == before.cut_summary() and d.prebuilt_wires() == before.prebuilt_wires()


# ---- what people have confirmed already ------------------------------------------------------------

CONFIRMED = Path(__file__).with_name("fixtures") / "confirmed.yaml"


def test_confirmations_made_before_still_hold():
    """tests/fixtures/confirmed.yaml was confirmed by the checks as they were before this format."""
    d = Design(load(CONFIRMED.read_text(encoding="utf-8")))
    assert [(c["rule"], c["state"]) for c in d.confirmations] == [(rule, "confirmed") for rule in (
        "net-mismatch", "signal-conflict", "dnp-conflict", "pin-type-changed", "unbound-pin", "mating-unverified",
        "no-length", "no-length", "incomplete-wire", "incomplete-wire", "incomplete-wire", "bend-estimate")]
    assert d.release()["formal"] and d.fingerprint == "ba0c0dce0063279b"            # and a review of the design is of this one


@pytest.mark.parametrize("change, lapses", [
    # the run is measured no more to order the cable: that it had no length is not a question now
    (lambda doc: doc.update(finished_cables=[{"id": "F", "ends": ["P1", "P2"], "part": "FC-12.0", "length_mm": 305}]), ["no-length"]),
    # the part number of W3 gives its gauge. It then lacks only a colour, as W4 does, and those are one finding: as
    # when its gauge is given, both are asked about again
    (lambda doc: doc["wires"][2].update(part="M22759/33-26", from_terminal="T-1"), ["incomplete-wire"] * 2),
    (lambda doc: doc["wires"][2].update(awg=26), ["incomplete-wire"] * 2),
    # while a terminal is still to be chosen by its gauge, the number does not do
    (lambda doc: doc["wires"][2].update(part="M22759/33-26"), []),
    # control: a part number for what lacked nothing, and for a covering
    (lambda doc: (doc["wires"][0].update(part="M22759/33-26"), doc["topology"]["segments"][0].update(covering="sleeve", covering_part="SL-6")), []),
])
def test_a_confirmation_lapses_only_where_what_it_was_about_changed(change, lapses):
    doc = load(CONFIRMED.read_text(encoding="utf-8"))
    change(doc)
    assert [c["rule"] for c in Design(doc).confirmations if c["state"] != "confirmed"] == lapses
