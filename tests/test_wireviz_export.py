"""Writing a design as a WireViz file, and reading it back (tests/test_wireviz_reference.py also has
WireViz itself read what is written)."""
from pathlib import Path

import pytest
import yaml

from kabelschau.design import Design
from kabelschau.file_format import detect
from kabelschau.wireviz import export_wireviz, import_wireviz

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).parent / "fixtures" / "wireviz"
DEMOS = sorted(ROOT.glob("examples/*/harness.yaml"))


def joins(doc: dict) -> list:
    """Each wire as what it joins and how: its two ends (a splice as pin 1), colour, size and length."""
    d = Design(doc)
    end = lambda e: e["key"] if e["connector"] else e["key"] + ".1"       # noqa: E731
    return sorted((tuple(sorted((end(w["_from"]), end(w["_to"])))), str(w.get("color") or "").replace(":", "/"),
                   w.get("awg"), w.get("mm2"), d.wire_length(w) or None, w.get("signal") or None) for w in d.wires)


def design(**parts) -> dict:
    doc = {"kabelschau": 2, "name": "t",
           "connectors": [{"id": "A", "model": "Plug", "pincount": 4}, {"id": "B", "model": "Socket", "pincount": 4}],
           "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 500}]},
           "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "RD"},
                     {"id": "W2", "from": "A.2", "to": "B.2", "awg": 24, "color": "BK"}]}
    doc.update(parts)
    return doc


def written(doc: dict) -> dict:
    r = export_wireviz(doc)
    assert r["text"] is not None, r["issues"]
    assert yaml.safe_load(r["text"]) == r["data"]
    return r


def codes(r: dict) -> set:
    return {i["code"] for i in r["issues"]}


def test_a_file_read_from_wireviz_is_written_back_complete():
    doc = import_wireviz((FIXTURES / "fan-out.yml").read_text(encoding="utf-8"), "x")["document"]
    r = written(doc)
    assert r["complete"] and r["issues"] == []
    assert r["summary"] == {"connectors": 3, "cables": 1, "bundles": 0, "wires": 5}
    cable = r["data"]["cables"]["W1"]
    assert cable["gauge"] == "0.25 mm2" and cable["length"] == 1.2 and cable["shield"] is True
    again = import_wireviz(r["text"], "x")
    assert again["document"] is not None and joins(again["document"]) == joins(doc)


@pytest.mark.parametrize("path", DEMOS, ids=lambda p: p.parent.name)
def test_every_example_keeps_its_wiring_through_wireviz(path):
    doc = detect(path.read_text(encoding="utf-8"))["data"]
    r = written(doc)
    again = import_wireviz(r["text"], "x")["document"]
    assert again is not None
    assert joins(again) == joins(doc)          # a length of 0, which WireViz takes for none, counts as none
    assert not r["complete"]


def test_sizes_colours_labels_and_the_shield():
    doc = design(cables=[{"id": "C1", "type": "LiYCY 3 x 0.5", "shield": True, "part": "123", "maker": "Acme"}],
                 wires=[{"id": "W1", "from": "A.1", "to": "B.1", "mm2": 0.5, "color": "RD/WH", "cable": "C1", "core": 2,
                         "label": "PWR"},
                        {"id": "W2", "from": "A.2", "to": "B.2", "mm2": 0.5, "color": "#ff8000", "cable": "C1"},
                        {"id": "W3", "from": "A.4", "to": "B.4", "cable": "C1", "core": "s"}])
    r = written(doc)
    c = r["data"]["cables"]["C1"]
    assert c == {"type": "LiYCY 3 x 0.5", "manufacturer": "Acme", "mpn": "123", "gauge": "0.5 mm2", "length": 0.5,
                 "wirecount": 2, "colors": ["#ff8000", "RDWH"], "wirelabels": ["", "PWR"], "shield": True}
    assert r["data"]["connections"] == [[{"A": [2, 1, 4]}, {"C1": [1, 2, "s"]}, {"B": [2, 1, 4]}]]
    assert r["complete"]
    back = import_wireviz(r["text"], "x")["document"]
    assert {w["id"]: (w.get("core"), w.get("color"), w.get("label")) for w in back["wires"]} == \
        {"C1-1": (1, "#ff8000", None), "C1-2": (2, "RD/WH", "PWR"), "C1-s": ("s", None, None)}


def test_loose_wires_are_bundles_by_the_way_they_take_and_their_size():
    doc = design(wires=[{"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "RD"},
                        {"id": "W2", "from": "A.2", "to": "B.2", "awg": 24, "color": "BK"},
                        {"id": "W3", "from": "A.3", "to": "B.3", "awg": 20, "color": "YE"}])
    r = written(doc)
    assert r["data"]["cables"] == {
        "S1": {"category": "bundle", "gauge": "24 AWG", "length": 0.5, "wirecount": 2, "colors": ["RD", "BK"]},
        "B1": {"category": "bundle", "gauge": "20 AWG", "length": 0.5, "wirecount": 1, "colors": ["YE"]}}
    assert codes(r) == {"runs"}             # two cables now share run S1


def test_what_yaml_1_1_would_misread_is_quoted():
    doc = design(styles=[{"id": "m", "model": "0123", "part": "0050579404", "pincount": 4, "signals": ["ON", "NO", "1.10", "~"]}],
                 connectors=[{"id": "A", "style": "m"}, {"id": "B", "model": "yes", "pincount": 4}])
    r = written(doc)
    for word in ("'0123'", "'ON'", "'NO'", "'1.10'", "'~'", "'yes'"):         # 0050579404 is text in YAML 1.1 too
        assert word in r["text"]
    a = yaml.safe_load(r["text"])["connectors"]["A"]      # as WireViz reads it: PyYAML, YAML 1.1
    assert a == {"type": "0123", "mpn": "0050579404", "pincount": 4, "pinlabels": ["ON", "NO", "1.10", "~"]}


def test_signals_become_pin_labels():
    doc = design(wires=[{"id": "W1", "from": "A.1", "to": "B.3", "awg": 24, "color": "RD", "signal": "5V"}])
    r = written(doc)
    assert r["data"]["connectors"]["A"]["pinlabels"] == ["5V", "", "", ""]
    assert r["data"]["connectors"]["B"]["pinlabels"] == ["", "", "5V", ""]
    assert import_wireviz(r["text"], "x")["document"]["wires"][0]["signal"] == "5V"


def test_what_has_no_place_in_wireviz_is_listed():
    doc = design(splices=[{"id": "SP1", "at": "N1"}],
                 topology={"nodes": [{"id": "N1"}],
                           "segments": [{"id": "S1", "between": ["A", "N1"], "length_mm": 100, "covering": "braid"},
                                        {"id": "S2", "between": ["N1", "B"], "length_mm": 50}]},
                 wires=[{"id": "W1", "from": "A.1", "to": "SP1", "awg": 24, "color": "RD", "extra_mm": 5},
                        {"id": "W2", "from": "SP1", "to": "B.1", "awg": 24, "color": "RD", "from_terminal": "T1"}],
                 labels=[{"id": "L1", "text": "X1", "where": "S1"}], allowance={"per_end_mm": 10},
                 meta={"revision": "B", "part_number": "P-1"}, **{"x-mine": 1})
    r = written(doc)
    assert not r["complete"]
    where = {(i["code"], i["where"]): i["refs"] for i in r["issues"]}
    assert where[("splice", "splices")] == ["SP1"]
    assert where[("not-written", "wires.extra_mm")] == ["W1"] and where[("not-written", "wires.from_terminal")] == ["W2"]
    assert where[("not-written", "labels")] == ["L1"] and ("not-written", "allowance") in where
    assert where[("not-written", "topology.segments.covering")] == ["S1"]
    assert where[("not-written", "meta.revision")] == ["meta"] and ("not-written", "x-mine") in where
    assert where[("runs", "topology")] == ["N1"]
    assert r["data"]["connectors"]["SP1"] == {"style": "simple", "type": "Splice"}
    assert r["data"]["metadata"] == {"title": "t", "pn": "P-1"}


def test_names_wireviz_would_take_for_something_else():
    doc = design(connectors=[{"id": "A", "model": "Plug", "pincount": 2}, {"id": "C1", "model": "Socket", "pincount": 2}],
                 topology={"segments": [{"id": "S1", "between": ["A", "C1"], "length_mm": 500}]},
                 cables=[{"id": "C1"}],
                 wires=[{"id": "W1", "from": "A.1", "to": "C1.1", "awg": 24, "color": "RD", "cable": "C1"},
                        {"id": "W2", "from": "A.2", "to": "C1.2", "awg": 24, "color": "BK", "cable": "K.1"}])
    r = written(doc)
    assert "options" not in r["data"]                                # K.1 would be template K, instance 1
    assert list(r["data"]["cables"]) == ["C1-2", "K_1"]
    assert [i["refs"] for i in r["issues"] if i["code"] == "renamed"] == [["C1", "K.1"]]
    back = import_wireviz(r["text"], "x")["document"]
    assert sorted((w["from"], w["to"]) for w in back["wires"]) == [("A.1", "C1.1"), ("A.2", "C1.2")]


def test_named_pins_are_written_and_reported():
    doc = design(connectors=[{"id": "A", "model": "Plug"}, {"id": "B", "model": "Socket", "pincount": 2}],
                 wires=[{"id": "W1", "from": "A.GND", "to": "B.1", "awg": 24, "color": "BK"}])
    r = written(doc)
    assert r["data"]["connectors"]["A"]["pins"] == ["GND"] and "pin-name" in codes(r)


def test_lengths_and_sizes_one_cable_cannot_hold():
    doc = design(cables=[{"id": "C1"}],
                 topology={"nodes": [{"id": "N"}], "segments": [
                     {"id": "S1", "between": ["A", "N"], "length_mm": 300}, {"id": "S2", "between": ["N", "B"], "length_mm": 0},
                     {"id": "S3", "between": ["A", "B"]}]},
                 wires=[{"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "RD", "cable": "C1", "via": ["S1"]},
                        {"id": "W2", "from": "A.2", "to": "B.2", "awg": 22, "color": "BK", "cable": "C1", "via": ["S1"]},
                        {"id": "W3", "from": "A.3", "to": "B.3", "awg": 24, "color": "BU", "via": ["S3"]}])
    r = written(doc)
    assert r["data"]["cables"]["C1"]["gauge"] in ("24 AWG", "22 AWG") and r["data"]["cables"]["C1"]["length"] == 0.3
    assert {"gauge", "length"} <= codes(r) and "length" not in r["data"]["cables"]["S3"]


def test_parts_and_their_designators():
    doc = design(parts=[{"item": "Cable tie", "qty": 4, "unit": "pcs", "maker": "HellermannTyton", "part": "T18R",
                         "note": "for A, B"}, {"part": "HS-3", "qty": 0.5, "unit": "m", "note": "shrink first"}])
    r = written(doc)
    assert r["data"]["additional_bom_items"] == [
        {"description": "Cable tie", "qty": 4, "unit": "pcs", "manufacturer": "HellermannTyton", "mpn": "T18R",
         "designators": ["A", "B"]},
        {"description": "HS-3", "qty": 0.5, "unit": "m", "mpn": "HS-3"}]
    assert ("not-written", "parts.note") in {(i["code"], i["where"]) for i in r["issues"]}


def test_a_design_with_errors_is_not_written():
    r = export_wireviz(design(wires=[{"id": "W1", "from": "A.9", "to": "B.1"}]))
    assert r["text"] is None and r["data"] is None and not r["complete"]
    assert [i["code"] for i in r["issues"]] == ["design-errors"] and r["issues"][0]["refs"] == ["W1"]
    assert export_wireviz("not a design")["text"] is None


def test_issue_shape():
    for r in (written(design(labels=[{"id": "L1", "text": "x", "where": "S1"}])), export_wireviz({})):
        for i in r["issues"]:
            assert set(i) == {"level", "code", "where", "message", "refs"} and i["level"] in ("error", "warning")
