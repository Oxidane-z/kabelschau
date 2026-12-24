"""How far building is: the `status` of a segment. It is shown and counted, kept as written, and carried
through converting, splitting and the summary; it is no part of what is made, so no review and no
judgement of the design depends on it."""
import copy
import json
from collections import Counter
from pathlib import Path

import pytest

from kabelschau import reader
from kabelschau.assembly import split_networks, summarize
from kabelschau.changes import changes, difference
from kabelschau.cli import main
from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.revision import fingerprint
from kabelschau.writer import dump
from test_assembly import _two_networks
from test_revision import cable, reviewed

ROOT = Path(__file__).resolve().parents[1]
MOVE = ROOT / "examples" / "move-iiia"
VALUES = ["not-started", "arrived", "to-crimp", "crimped-1side", "crimped", "installed"]


def built(doc, *values) -> dict:
    """The design with these statuses on its segments, in order; None leaves one without."""
    out = copy.deepcopy(doc)
    for s, v in zip(out["topology"]["segments"], values):
        if v is not None:
            s["status"] = v
    return out


def test_the_statuses_are_those_of_the_cable_list_in_the_order_of_building():
    from kabelschau.progress import STATUSES
    said = (MOVE / "cables.yaml").read_text(encoding="utf-8")
    assert "(%s)" % "/".join(STATUSES) in said.replace("\n#", "").replace(" ", "")
    assert list(STATUSES) == VALUES


def test_the_report_gives_each_segment_its_status_and_counts_them_by_network():
    build = Design(built(_two_networks(), "installed", "crimped")).report()["build"]
    assert build["statuses"] == VALUES
    assert build["segments"] == [{"segment": "S1", "network": "N1", "status": "installed", "known": True},
                                 {"segment": "S2", "network": "N2", "status": "crimped", "known": True}]
    assert build["networks"] == [{"network": "N1", "segments": 1, "installed": 1, "not_given": 0, "counts": {"installed": 1}},
                                 {"network": "N2", "segments": 1, "installed": 0, "not_given": 0, "counts": {"crimped": 1}}]
    # a design that says nothing of building is not said to be not started
    blank = Design(built(_two_networks(), None, "")).report()["build"]
    assert [(r["status"], r["known"]) for r in blank["segments"]] == [("", False), ("", False)]
    assert [(n["counts"], n["not_given"]) for n in blank["networks"]] == [({}, 1), ({}, 1)]


def test_a_status_that_is_not_one_of_them_is_kept_and_shown_as_written():
    d = Design(built(_two_networks(), "Installed", "waiting for heat shrink"))
    build = d.report()["build"]
    assert [(r["status"], r["known"]) for r in build["segments"]] == [("Installed", False), ("waiting for heat shrink", False)]
    assert build["networks"][0]["counts"] == {"Installed": 1} and build["networks"][0]["installed"] == 0
    assert [i.code for i in d.issues] == [i.code for i in Design(_two_networks()).issues]
    again = reader.load(dump(built(_two_networks(), "yes", "0012")))         # text, whatever YAML would make of it
    assert [s["status"] for s in again["topology"]["segments"]] == ["yes", "0012"]


@pytest.mark.parametrize("status", VALUES + ["Installed", "", None, 3, True, ["crimped"], {"a": 1}])
def test_no_status_changes_what_may_be_made_or_what_was_reviewed(status):
    doc = reviewed(cable())
    before = Design(doc).release()
    assert before["state"] == "reviewed"
    after = built(doc, *[status] * len(doc["topology"]["segments"]))
    if status is None:
        for s in after["topology"]["segments"]:
            s["status"] = None
    assert Design(after).release() == before
    assert fingerprint(after) == fingerprint(doc)
    json.dumps(Design(after).report())
    # the control: a length is part of what is made
    after["topology"]["segments"][0]["length_mm"] += 1
    assert fingerprint(after) != fingerprint(doc) and Design(after).release()["state"] == "checked"


def test_a_finding_confirmed_stays_confirmed_while_the_harness_is_built():
    whole = reader.load((MOVE / "harness.yaml").read_text(encoding="utf-8"))
    prints = lambda doc: [(i["code"], i["where"], i.get("fingerprint")) for i in Design(doc).report()["issues"]]   # noqa: E731
    before = prints(whole)
    assert [x[:2] for x in before if x[2]] == [
        ("no-length", "K03"), ("no-length", "K46"), ("no-length", "K47"), *(("coax-shield", "K0%d" % n) for n in (6, 7, 8, 9)),
        ("pair-not-twisted", "K27-1"), ("pair-not-twisted", "K27-3")]
    assert prints(built(whole, *["installed"] * len(whole["topology"]["segments"]))) == before


def test_building_on_is_not_a_change_of_the_design():
    doc, on = cable(), built(cable(), "installed")
    assert changes(doc, on)["items"] == [] == difference(doc, on)["items"]
    longer = copy.deepcopy(on)
    longer["topology"]["segments"][0]["bend_radius_mm"] = 40
    assert changes(doc, longer)["items"] != []


def test_a_converted_cable_list_keeps_the_status_of_each_cable():
    v1 = reader.load((MOVE / "cables.yaml").read_text(encoding="utf-8"), "cables-v1")
    doc = v1_to_v2(v1)
    told = {str(c["id"]): c["status"] for c in v1["cables"]}
    assert Counter(told.values()) == {"crimped-1side": 21, "not-started": 16, "to-crimp": 11, "arrived": 6}
    assert {s["id"]: s.get("status") for s in doc["topology"]["segments"]} == told
    bare = v1_to_v2({"cables": [{"id": "K1", "from": {"system": "A"}, "to": {"system": "B"}}]})
    assert "status" not in bare["topology"]["segments"][0]


def test_a_split_and_its_summary_carry_how_far_building_is():
    whole = reader.load((MOVE / "harness.yaml").read_text(encoding="utf-8"))
    total = Counter(s["status"] for s in whole["topology"]["segments"])
    parts = split_networks(whole)
    assert sum((Counter(s["status"] for s in p["topology"]["segments"]) for p in parts), Counter()) == total
    by_network = {n["network"]: n for n in Design(whole).report()["build"]["networks"]}
    rows = summarize(parts)["networks"]
    assert len(rows) == 7 and {r["network"]: r["build"] for r in rows} == {
        name: {k: v for k, v in n.items() if k != "network"} for name, n in by_network.items()}
    assert sum((Counter(r["build"]["counts"]) for r in rows), Counter()) == total


def test_check_and_summary_print_the_progress_when_there_is_any(tmp_path, capsys):
    plain, some = tmp_path / "plain.yaml", tmp_path / "some.yaml"
    plain.write_text(dump(_two_networks()), encoding="utf-8")
    some.write_text(dump(built(_two_networks(), "installed", "on the bench")), encoding="utf-8")
    main(["check", str(plain)])
    assert "built:" not in capsys.readouterr().out
    main(["check", str(some)])
    assert "built: 1 of 2 segment(s) installed (1 installed, 1 on the bench)" in capsys.readouterr().out
    folder = tmp_path / "networks"
    folder.mkdir()
    for p in split_networks(built(_two_networks(), "installed", None)):
        (folder / (p["assembly"]["network"] + ".yaml")).write_text(dump(p), encoding="utf-8")
    assert main(["summary", str(folder)]) == 0
    said = capsys.readouterr().out
    assert "N1: 1 of 1 segment(s) installed (1 installed)" in said and "N2: no status given" in said
