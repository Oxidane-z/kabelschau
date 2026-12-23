"""What is cut, bought and made of a design: routes through ``via``, names that name nothing, loose wire
against the cores of cables and finished assemblies, and part numbers as the drawing prints them."""
import copy
import csv
import io
import re
from pathlib import Path

import pytest

from kabelschau.assembly import compare, split_networks, summarize
from kabelschau.cli import main
from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.drawing import draw
from kabelschau.file_format import detect
from kabelschau.reader import load
from kabelschau.wireviz import import_wireviz
from kabelschau.writer import dump

ROOT = Path(__file__).resolve().parent.parent
MOVE = ROOT / "examples" / "move-iiia" / "harness.yaml"


def codes(d, *of):
    return sorted((i.level, i.code, i.where) for i in d.issues if not of or i.code in of)


def said(d, code):
    return " ".join(i.message for i in d.issues if i.code == code)


# ---- routes ------------------------------------------------------------------------------------
def net(runs, wire, connectors=("J1", "J2")):
    """A design of ``runs``, ``{id: (node, node, mm)}``, with one wire from J1 to J2."""
    nodes = {n for a, b, _mm in runs.values() for n in (a, b)} - set(connectors)
    return Design({"kabelschau": 2, "connectors": [{"id": c, "pincount": 2} for c in connectors],
                   "topology": {"nodes": [{"id": n} for n in sorted(nodes)],
                                "segments": [{"id": i, "between": [a, b], "length_mm": mm} for i, (a, b, mm) in runs.items()]},
                   "wires": [dict({"id": "W", "from": "J1.1", "to": "J2.1", "awg": 24, "color": "RD"}, **wire)]})


def way(d):
    return " ".join(s["id"] for s in d.route(d.wires[0])), d.wire_length(d.wires[0])


SQUARE = {"A": ("J1", "X", 101), "B": ("J1", "Y", 100), "XY": ("X", "Y", 50), "C": ("Y", "J2", 100)}


def test_a_segment_in_via_is_run_along_once():
    assert way(net(SQUARE, {})) == ("B C", 200)
    assert way(net(SQUARE, {"via": ["XY"]})) == ("A XY C", 251)            # not B XY XY C, 300 mm
    # the far end is the nearer one from J1, and going on from there costs more than it saved
    assert way(net(dict(SQUARE, A=("J1", "X", 500)), {"via": ["XY"]})) == ("A XY C", 650)


def test_several_places_in_order():
    ladder = {"a": ("J1", "P", 10), "b": ("P", "Q", 10), "c": ("Q", "J2", 10), "d": ("J1", "R", 30), "e": ("R", "S", 30),
              "f": ("S", "J2", 30), "p": ("P", "R", 5), "q": ("Q", "S", 5)}
    assert way(net(ladder, {"via": ["p", "q"]})) == ("a p e q c", 60)
    assert way(net(ladder, {"via": ["q", "p"]})) == ("a b q e p b c", 80)     # b twice, but no run asked for
    assert way(net(ladder, {"via": ["R", "b", "S"]})) == ("a p p b q q c", 50)    # nodes may be turned round at
    assert way(net(ladder, {"via": ["S", "J2"]})) == ("a b q q c", 40)
    route, mm = way(net(ladder, {"via": ["b", "b"]}))                          # asked for twice: run along twice
    assert (route.split().count("b"), mm) == (2, 80)


def test_a_there_and_back_that_cannot_be_avoided():
    stub = {"a": ("J1", "N", 100), "b": ("N", "J2", 50), "c": ("N", "T", 30), "t": ("T", "U", 5)}
    assert way(net(stub, {"via": ["c"]})) == ("a c c b", 210)
    assert way(net(stub, {"via": ["T"]})) == ("a c c b", 210)
    assert way(net(stub, {"via": ["t", "b"]})) == ("a c t t c b", 220)
    # with another way out it is taken, however long, only for the stub that has one
    round_ = dict(stub, d=("T", "J2", 900))
    assert way(net(round_, {"via": ["c"]})) == ("a c d", 1030)
    assert way(net(round_, {"via": ["t", "c"]})) == ("a c t t c b", 220)
    # both ends on one connector, out to a branch and back
    assert way(net(stub, {"to": "J1.2", "via": ["N"]})) == ("a a", 200)
    assert way(net(stub, {"via": ["J1"]})) == ("a b", 150)
    assert net(dict(stub, z=("Y", "Z", 1)), {"via": ["z"]}).route({"id": "W", "_from": {"node": "J1"}, "_to": {"node": "J2"},
                                                                  "_via": ["z"]}) is None


def designs():
    """Every design in the repository, and what its WireViz files and cable lists become: ``{file: document}``."""
    out = {}
    for path in sorted([*(ROOT / "tests" / "fixtures").rglob("*.y*ml"), *(ROOT / "examples").rglob("*.yaml")]):
        text = path.read_text(encoding="utf-8")
        found, doc = detect(text), None                          # one kept to be refused has no data
        if found.get("data") and found["format"] in ("kabelschau-2", "kabelschau-3", "kabelschau-4", "kabelschau-5"):
            doc = found["data"]
        elif found.get("data") and found["format"] == "wireviz":
            doc = import_wireviz(text, "t")["document"]
        elif found.get("data") and found["format"] == "kabelschau-1":
            doc = v1_to_v2(load(text, "cables-v1"))
        if doc:
            out[path.relative_to(ROOT).as_posix()] = doc
    return out


DESIGNS = designs()
# all their wires together as routed, in mm, by the router there was before a via counted once (4ba0248)
ROUTED = {
    "examples/branch-demo/harness.yaml": 1330,
    "examples/move-iiia/cables.yaml": 25182.8,
    "examples/move-iiia/harness.yaml": 25352.8,
    "examples/picolock-demo/harness.yaml": 2720,
    "tests/fixtures/confirmed.yaml": 480,
    "tests/fixtures/editor/board-review.yaml": 500,
    "tests/fixtures/editor/erc-declared.yaml": 1160,
    "tests/fixtures/editor/erc-through.yaml": 500,
    "tests/fixtures/editor/finished-cable.yaml": 1310,
    "tests/fixtures/editor/joints-edited.yaml": 1200,
    "tests/fixtures/editor/joints.yaml": 1200,
    "tests/fixtures/editor/kept-sections.yaml": 240,
    "tests/fixtures/editor/malformed-saved.yaml": 200,
    "tests/fixtures/editor/malformed.yaml": 200,
    "tests/fixtures/editor/mate-finding.yaml": 900,
    "tests/fixtures/editor/package-fc.yaml": 1000,
    "tests/fixtures/editor/release.yaml": 500,
    "tests/fixtures/editor/rewire-forward.yaml": 940,
    "tests/fixtures/editor/rewire-reversed.yaml": 940,
    "tests/fixtures/editor/rewire-shield.yaml": 400,
    "tests/fixtures/editor/shield-follow.yaml": 1000,
    "tests/fixtures/formats/v1.yaml": 200,
    "tests/fixtures/formats/v2.yaml": 240,
    "tests/fixtures/formats/v3-boards.yaml": 300,
    "tests/fixtures/formats/v4.yaml": 600,
    "tests/fixtures/formats/v5.yaml": 710,
    "tests/fixtures/formats/wireviz.yml": 1200,
    "tests/fixtures/release-0.2.0/demo.yaml": 3325,         # as in the cut list 0.2.0 wrote beside it
    "tests/fixtures/wireviz/fan-out.yml": 6000,
    "tests/fixtures/wireviz/lettered-pins.yml": 600,
    "tests/fixtures/wireviz/mate.yml": 1600,
    "tests/fixtures/wireviz/shield-one-end.yml": 600,
}


@pytest.mark.parametrize("name", sorted(DESIGNS))
def test_every_design_here_keeps_its_routes(name):
    """A via of runs that follow on from each other is the route itself; without one the way is the shortest."""
    d = Design(copy.deepcopy(DESIGNS[name]))
    for w in d.wires:
        route = [s["id"] for s in d.route(w) or []]
        assert len(set(route)) == len(route), w["id"]              # no design here has a there-and-back
        if w["_via"] and all(v in {s["id"] for s in d.segments} for v in w["_via"]):
            assert route == w["_via"], w["id"]
    assert sum(d.wire_length(w) or 0 for w in d.wires) == pytest.approx(ROUTED.get(name, 0))


def test_the_designs_are_really_all_read():
    assert set(ROUTED) <= set(DESIGNS)


# ---- names that name nothing ---------------------------------------------------------------------
def two(**over):
    """Two wires from J1 to J2 through a branch point, one of them in a cable: nothing to report."""
    doc = {"kabelschau": 3, "name": "t", "styles": [{"id": "plug-2", "part": "P-2", "maker": "M", "pincount": 2}],
           "connectors": [{"id": "J1", "style": "plug-2"}, {"id": "J2", "style": "plug-2"}, {"id": "J3", "style": "plug-2"}],
           "topology": {"nodes": [{"id": "N10"}], "segments": [{"id": "S1", "between": ["J1", "N10"], "length_mm": 100},
                                                               {"id": "S2", "between": ["N10", "J2"], "length_mm": 100},
                                                               {"id": "S3", "between": ["N10", "J3"], "length_mm": 100}]},
           "splices": [{"id": "SP1", "at": "N10"}],
           "cables": [{"id": "C1", "type": "UTP", "shield": True, "shield_ends": [{"at": "J1", "insulated": True}]}],
           "devices": [{"id": "PCB", "interfaces": [{"id": "PCB:J7", "ref": "J7", "pins": [{"pin": "1", "net": "A"}, {"pin": "2", "net": "B"}]}]}],
           "bindings": [{"interface": "PCB:J7", "connector": "J1", "pins": {"1": 1, "2": 2}}],
           "wires": [{"id": "W1", "from": "J1.1", "to": "SP1", "awg": 24, "color": "RD", "cable": "C1"},
                     {"id": "W2", "from": "J1.2", "to": "J2.2", "awg": 24, "color": "BK", "via": ["S1", "N10"]},
                     {"id": "W3", "from": "SP1", "to": "J2.1", "awg": 24, "color": "RD"},
                     {"id": "W4", "from": "SP1", "to": "J3.1", "awg": 24, "color": "RD"}],
           "mates": [{"from": "J2", "to": "J3"}],
           "labels": [{"id": "L1", "text": "x", "where": "S1"}]}
    doc.update(over)
    return doc


def test_a_cable_that_does_not_exist_is_an_error_and_a_close_name_is_suggested():
    doc = two()
    good = Design(copy.deepcopy(doc))
    assert good.errors == [] and [r["qty"] for r in good.bom() if r["kind"] == "cable"] == [100]
    doc["wires"][0]["cable"] = "Cl"
    d = Design(doc)
    assert codes(d, "unknown-cable") == [("error", "unknown-cable", "W1")] and "did you mean 'C1'?" in said(d, "unknown-cable")
    assert not d.release()["formal"]
    doc["wires"][0]["cable"] = doc["wires"][1]["cable"] = "Lapp"
    d = Design(doc)                                                # one for the two of them, and nothing close
    assert codes(d, "unknown-cable") == [("error", "unknown-cable", "W1")]
    assert "wires W1, W2 are" in said(d, "unknown-cable") and "did you mean" not in said(d, "unknown-cable")
    doc["wires"][0]["cable"], doc["wires"][1]["cable"] = "S1", ""  # loose wires named after their run, as converted lists have them
    assert codes(Design(doc), "unknown-cable") == []


@pytest.mark.parametrize("code, near, change", [
    ("unknown-style", "plug-2", lambda d: d["connectors"][0].update(style="plug_2")),
    ("unknown-node", "N10", lambda d: d["splices"][0].update(at="N1O")),
    ("unknown-node", "N10", lambda d: d["topology"]["segments"][0].update(between=["J1", "n10"])),
    ("unknown-node", "J1", lambda d: d["cables"][0].update(shield_ends=[{"at": "Jl", "insulated": True}])),
    ("bad-endpoint", "J1", lambda d: d["cables"][0].update(shield_ends=[{"to": "Jl.2"}])),
    ("bad-endpoint", "SP1", lambda d: d["wires"][0].update(to="SPl")),
    ("bad-endpoint", "J1", lambda d: d["wires"][0].update({"from": "Jl.1"})),
    ("bad-via", "S1", lambda d: d["wires"][1].update(via=["s1"])),
    ("bad-label", "S1", lambda d: d["labels"][0].update(where="Sl")),
    ("bad-label", "W1.from", lambda d: d["labels"][0].update(where="Wl.from")),
    ("bad-binding", "PCB:J7", lambda d: d["bindings"][0].update(interface="PCB-J7")),
    ("bad-binding", "J1", lambda d: d["bindings"][0].update(connector="Jl")),
    ("bad-mate", "J2", lambda d: d["mates"][0].update({"from": "j2"})),
])
def test_every_name_that_names_nothing_is_an_error_with_the_close_one(code, near, change):
    doc = two()
    assert Design(copy.deepcopy(doc)).faults == []
    change(doc)
    d = Design(doc)
    assert code in {i.code for i in d.errors} and "did you mean %r?" % near in said(d, code), said(d, code)


def test_a_bundle_from_wireviz_is_named_after_its_run():
    # a run W1-A is made for the fan-out of W1, so the bundle W1-A runs along W1-A-3 and is grouped by that
    text = """
connectors: {A: {pincount: 1}, B: {pincount: 1}, C: {pincount: 2}, D: {pincount: 1}, E: {pincount: 1}}
cables:
  W1: {category: bundle, wirecount: 2, length: 1, colors: [RD, BK], gauge: 24 AWG}
  W1-A: {category: bundle, wirecount: 1, length: 1, colors: [RD], gauge: 24 AWG}
connections:
  - [{A: 1}, {W1: 1}, {C: 1}]
  - [{B: 1}, {W1: 2}, {C: 2}]
  - [{D: 1}, {W1-A: 1}, {E: 1}]
"""
    doc = import_wireviz(text, "t")["document"]
    assert Design(doc).errors == [] and {w["cable"] for w in doc["wires"]} == {"W1", "W1-A-3"}
    assert [r["kind"] for r in Design(doc).bom() if r["unit"] == "mm"] == ["wire", "wire"]


# ---- loose wire, cables, finished assemblies -----------------------------------------------------
def tables(svg):
    """The drawing's tables as text, ``{title: [row, ...]}``, each row the texts on it from left to right. A
    line 12 px under the last one is that row going on."""
    out, title = {}, None
    for x, y, weight, fill, text in re.findall(r'<text x="([\d.]+)" y="([\d.]+)" [^>]*?font-weight="(\d+)" [^>]*?fill="([^"]+)">([^<]*)', svg):
        if (weight, fill) == ("700", "#fff"):
            title = text
            out[title] = {}
        elif title:
            out[title].setdefault(float(y), []).append((float(x), text))
    joined = {}
    for t, lines in out.items():
        rows, last = [], -99.0
        for y, cells in sorted(lines.items()):
            if y - last < 13:
                rows[-1] += [c for _x, c in sorted(cells)]
            else:
                rows.append([c for _x, c in sorted(cells)])
            last = y
        joined[t] = rows
    return joined


def named(*parts):
    return " ".join(str(x) for x in parts if x) or "wire"


@pytest.mark.parametrize("name", sorted(DESIGNS))
def test_wire_to_cut_is_what_the_bill_of_materials_buys(name):
    d = Design(copy.deepcopy(DESIGNS[name]))
    bought = {r["item"]: (r["qty"], len(r["refs"])) for r in d.bom() if r["kind"] == "wire"}
    assert {named(t["gauge"], t["color"]): (t["total_mm"], t["wires"]) for t in d.cut_summary()} == bought


@pytest.mark.parametrize("name", sorted(DESIGNS))
def test_every_wire_is_loose_or_a_core_or_comes_in_an_assembly(name):
    d = Design(copy.deepcopy(DESIGNS[name]))
    bom, row = d.bom(), {r["wire"]: r for r in d.cut_list()}
    loose, inside = {w["id"]: w for w in d.loose_wires()}, set(d.prebuilt_wires())
    cores = {w["id"] for w in d.wires if str(w.get("cable") or "") in d.cables} - inside
    assert not set(loose) & (cores | inside) and set(loose) | cores | inside == {w["id"] for w in d.wires}
    refs = {}
    for i, w in loose.items():
        refs.setdefault(named(row[i]["gauge"], w.get("color")), []).append(i)
    assert {r["item"]: sorted(r["refs"]) for r in bom if r["kind"] == "wire"} == {k: sorted(v) for k, v in refs.items()}
    # each cable cut is in one cable row, by its length
    cables = {r["cable"]: r["cut_mm"] or 0 for r in d.cut_cables()}
    rows = [r for r in bom if r["kind"] == "cable"]
    assert sorted(x for r in rows for x in r["refs"]) == sorted(cables)
    assert all(r["qty"] == pytest.approx(sum(cables[x] for x in r["refs"])) for r in rows)
    # what has an end to make is not in an assembly, and the drawing prints exactly these
    assert not {e["wire"] for e in d.ends()} & inside
    drawn = tables(draw(d))
    assert [r[0] for r in drawn.get("CABLES", [])[1:]] == list(cables)
    assert [r[0] for r in drawn.get("CUT LIST", [])[1:]] == [w["id"] for w in d.wires if w["id"] not in inside]
    assert len(drawn.get("WIRE TO CUT", [None])) - 1 == len(d.cut_summary())


def test_move_iiia_cuts_22494_mm_of_loose_wire():
    d = Design(load(MOVE.read_text(encoding="utf-8")))
    assert sum(t["total_mm"] for t in d.cut_summary()) == 22494          # 26714.8 with the cables and the assemblies
    assert sum(r["qty"] for r in d.bom() if r["kind"] == "wire") == 22494
    assert not any(t["gauge"] == "" for t in d.cut_summary())
    assert [r["cable"] for r in d.cut_cables()] == ["K01", "K02", "K04", "K06", "K07", "K08", "K09", "K10", "K29"]
    assert len(d.prebuilt_wires()) == 41 and {w.split("-")[0] for w in d.prebuilt_wires()} == {"K03", "K25"}
    ends = {e["wire"] for e in d.ends()}
    assert not ends & set(d.prebuilt_wires()) and len(ends) == len(d.wires) - 41
    drawn = tables(draw(d))
    assert len(drawn["CUT LIST"]) - 1 == len(d.wires) - 41 == 200 and len(drawn["CABLES"]) - 1 == 9


def test_the_cut_lists_written_to_file_leave_out_what_comes_in_an_assembly(tmp_path, capsys):
    path = tmp_path / "d.yaml"
    path.write_text(dump(assemblies()), encoding="utf-8")
    assert main(["cutlist", str(path)]) == 0
    assert [r["wire"] for r in csv.DictReader(io.StringIO(capsys.readouterr().out))] == ["W5", "W6"]


# ---- finished assemblies --------------------------------------------------------------------------
def assemblies(**second):
    """Two finished cables, A1-A2 and B1-B2, and a wire W5 between them. W6 goes on to a plain connector."""
    arc = {"id": "arc", "model": "Finished cable", "maker": "Samtec", "part": "ARC6-08-12.0-LU-LU-3-1", "pincount": 4, "prebuilt": True}
    return {"kabelschau": 2, "name": "t", "styles": [arc, dict(arc, id="other", **second)] if second else [arc],
            "connectors": [{"id": "A1", "style": "arc"}, {"id": "A2", "style": "arc"},
                           {"id": "B1", "style": "other" if second else "arc"}, {"id": "B2", "style": "other" if second else "arc"},
                           {"id": "J", "pincount": 1}],
            "topology": {"segments": [{"id": "S0", "between": ["A2", "B1"], "length_mm": 70}, {"id": "S1", "between": ["A1", "A2"], "length_mm": 300},
                                      {"id": "S2", "between": ["B1", "B2"], "length_mm": 300}, {"id": "S3", "between": ["B2", "J"], "length_mm": 40}]},
            "wires": [{"id": "W5", "from": "A2.4", "to": "B1.4", "awg": 24, "color": "RD"},
                      {"id": "W1", "from": "A1.1", "to": "A2.1"}, {"id": "W2", "from": "A1.2", "to": "A2.2"},
                      {"id": "W3", "from": "B1.1", "to": "B2.1"}, {"id": "W4", "from": "B1.2", "to": "B2.2"},
                      {"id": "W6", "from": "B2.4", "to": "J.1", "awg": 24, "color": "BK"}]}


@pytest.mark.parametrize("second", [{}, {"part": "ARC6-04", "model": "Another"}], ids=["two of one model", "two models"])
def test_a_wire_between_two_finished_assemblies_is_bought_and_cut(second):
    doc = assemblies(**second)
    d = Design(copy.deepcopy(doc))
    assert [(r["item"], r["qty"]) for r in d.bom() if r["kind"] == "wire"] == [("AWG 24 RD", 70), ("AWG 24 BK", 40)]
    assert d.issues == [] and d.prebuilt_wires() == ["W1", "W2", "W3", "W4"]
    assert [(t["color"], t["total_mm"]) for t in d.cut_summary()] == [("BK", 40), ("RD", 70)]
    del doc["wires"][0]["awg"]                                   # and needs what any wire needs
    assert codes(Design(doc)) == [("warning", "incomplete-wire", "W5")]


def test_an_assembly_with_two_kinds_of_end_is_one_by_its_part_number():
    doc = assemblies(model="Its other end")
    for c, style in (("A2", "other"), ("B1", "arc")):
        next(x for x in doc["connectors"] if x["id"] == c)["style"] = style
    d = Design(doc)
    assert [r["item"] for r in d.bom() if r["kind"] == "wire"] == ["AWG 24 RD", "AWG 24 BK"]
    assert d.prebuilt_wires() == ["W1", "W2", "W3", "W4"]


def test_two_assemblies_that_cannot_be_told_apart_are_reported():
    doc = assemblies()
    assert codes(Design(copy.deepcopy(doc)), "ambiguous-assembly") == []            # two wires inside each, one between them
    doc["wires"].insert(0, {"id": "W7", "from": "A2.3", "to": "B1.3", "awg": 24, "color": "WH"})
    d = Design(copy.deepcopy(doc))
    assert codes(d, "ambiguous-assembly") == [("warning", "ambiguous-assembly", "A2"), ("warning", "ambiguous-assembly", "B1")]
    assert "has as many wires to A1 as to B1" in said(d, "ambiguous-assembly") and d.prebuilt_wires() == ["W7", "W5"]
    doc["wires"].append(doc["wires"].pop(0))
    doc["wires"].append(doc["wires"].pop(0))                     # W5 and W7 last, as the message says
    assert Design(doc).prebuilt_wires() == ["W1", "W2", "W3", "W4"]


def test_a_joint_between_an_assembly_and_a_wire_is_made_here():
    doc = assemblies()
    doc["splices"] = [{"id": "IN", "at": "A1"}, {"id": "OUT", "at": "A2"}]
    doc["wires"] = [{"id": "W1", "from": "A1.1", "to": "A2.1"}, {"id": "W2", "from": "A1.2", "to": "IN"}, {"id": "W3", "from": "A1.3", "to": "IN"},
                    {"id": "W4", "from": "A2.4", "to": "OUT"}, {"id": "W5", "from": "OUT", "to": "J.1", "awg": 24, "color": "RD"}]
    d = Design(doc)
    assert [r["refs"] for r in d.bom() if r["kind"] == "splice"] == [["OUT"]]
    assert d.prebuilt_wires() == ["W1", "W2", "W3", "W4"]


# ---- the smaller ones -----------------------------------------------------------------------------
def plugs(**style):
    return Design({"kabelschau": 2, "styles": [dict({"id": "s", "model": "Plug", "maker": "Acme", "pincount": 3}, **style)],
                   "connectors": [{"id": "A", "style": "s"}, {"id": "B", "style": "s"}],
                   "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
                   "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "RD"},
                             {"id": "W2", "from": "A.2", "to": "B.2", "awg": 18, "color": "RD", "from_terminal": "T-BIG"}]})


def test_a_seal_is_counted_with_and_without_a_terminal():
    seals = lambda d: [(r["item"], r["maker"], r["qty"], r["refs"]) for r in d.bom() if r["kind"] == "seal"]    # noqa: E731
    pins = ["A.1", "B.1", "A.2", "B.2"]
    assert seals(plugs(seal="SEAL-1")) == [("SEAL-1", "Acme", 4, pins)]
    assert seals(plugs(seal="SEAL-1", terminal="T-1")) == [("SEAL-1", "Acme", 4, pins)]
    assert seals(plugs(terminal="T-1")) == [] == seals(plugs(seal="SEAL-1", prebuilt=True))
    # a terminal that has a seal of its own goes in with that one
    assert seals(plugs(seal="SEAL-1", terminals=[{"part": "T-1", "awg": [22, 26], "seal": "SEAL-2"}, {"part": "T-2", "awg": 18}])) == [
        ("SEAL-2", "Acme", 2, ["A.1", "B.1"]), ("SEAL-1", "Acme", 2, ["A.2", "B.2"])]
    d = plugs(seal="SEAL-1")
    assert {e["seal"] for e in d.ends()} == {"SEAL-1"} and "WIRE ENDS" in draw(d)


def test_a_length_or_a_cut_of_0_mm_is_reported():
    def one(mm, wire=(), allowance=None):
        doc = {"kabelschau": 2, "connectors": [{"id": "A", "pincount": 2}, {"id": "B", "pincount": 2}],
               "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": mm}]},
               "wires": [dict({"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "RD"}, **dict(wire))]}
        return codes(Design(dict(doc, allowance=allowance) if allowance else doc), "zero-length", "zero-cut", "bad-length", "tight-segment")
    assert one(100) == []
    assert one(0) == [("error", "zero-cut", "W1"), ("warning", "zero-length", "S1")]
    assert one(-5) == [("error", "bad-length", "S1")]
    assert one(0, {"extra_mm": 30}) == [("warning", "zero-length", "S1")]
    assert one(0, allowance={"per_end_mm": 3}) == [("warning", "zero-length", "S1"), ("warning", "zero-length", "W1")]
    # a jumper from a pin to the next runs along nothing
    jumper = {"to": "A.2"}
    assert one(100, jumper) == [("error", "zero-cut", "W1")]
    assert one(100, dict(jumper, extra_mm=25)) == []
    # inside a finished assembly nothing is cut
    pre = assemblies()
    pre["wires"] += [{"id": "W7", "from": "A1.3", "to": "A1.4"}]
    assert codes(Design(pre), "zero-cut", "zero-length") == []


def test_a_cable_list_keeps_its_shields_and_a_wire_its_own_gauge():
    def cable(**over):
        return dict({"id": "K1", "type": "LiYCY", "from": {"system": "A", "cref": "J1"}, "to": {"system": "B", "cref": "J2"}, "length_mm": 200, "awg": 28,
                     "wires": [{"from_pin": 1, "to_pin": 1, "color": "RD", "awg": 22}, {"from_pin": 2, "to_pin": 2, "color": "BK"}]}, **over)
    doc = v1_to_v2({"cables": [cable(shield=True, twisted=True), cable(id="K2", **{"from": {"system": "A", "cref": "J3"}})]})
    assert [w["awg"] for w in doc["wires"]] == [22, 28, 22, 28]
    assert doc["cables"] == [{"id": "K1", "type": "LiYCY", "shield": True, "twisted": True}]       # K2 stays a run of loose wires
    d = Design(doc)
    assert d.errors == []
    assert [(r["kind"], r["item"], r["qty"], r["note"]) for r in d.bom() if r["unit"] == "mm"] == [
        ("cable", "LiYCY", 200, "2 cores: 22 AWG, 28 AWG, shielded, twisted"), ("wire", "AWG 22 RD", 200, ""), ("wire", "AWG 28 BK", 200, "")]
    assert "cables" not in v1_to_v2({"cables": [cable()]})
    # the gauge as the cable list may also have it
    sizes = lambda **c: [{k: w[k] for k in ("awg", "mm2") if k in w} for w in v1_to_v2({"cables": [cable(**c)]})["wires"]]    # noqa: E731
    pins = {"from_pin": 1, "to_pin": 1}
    assert sizes(awg=None, gauge="AWG 26", wires=[dict(pins, gauge="22 AWG"), {}]) == [{"awg": 22}, {"awg": 26}]
    assert sizes(awg=None, wires=[dict(pins, gauge="0.5 mm2"), {}]) == [{"mm2": 0.5}, {}]
    assert sizes(wires=[dict(pins, gauge="thick")]) == [{"awg": "thick"}]                          # and the checks say so
    assert codes(Design(v1_to_v2({"cables": [cable(wires=[dict(pins, gauge="thick")])]})), "bad-awg") == [("error", "bad-awg", "W1")]


def test_segments_without_ids_keep_route_length_and_labels_through_a_split():
    def seg(a, b, mm, network):
        return {"between": [a, b], "length_mm": mm, "network": network}
    doc = {"kabelschau": 2, "name": "t", "connectors": [{"id": c, "pincount": 1} for c in "ABCD"],
           "topology": {"segments": [seg("A", "B", 50, "N1"), seg("C", "D", 200, "N2"), seg("C", "D", 300, "N2")]},
           "wires": [{"from": "A.1", "to": "B.1", "awg": 24, "color": "RD"},
                     {"from": "C.1", "to": "D.1", "awg": 24, "color": "BK", "via": ["S2"], "cable": "S2"}],
           "labels": [{"text": "{segment}", "where": "S2"}, {"text": "{wire}", "where": "W2.to"}]}
    whole = Design(copy.deepcopy(doc))
    assert whole.faults == [] and whole.wire_length(whole.wires[1]) == 200
    parts = split_networks(doc)
    part = Design(parts[1])
    assert [(r["wire"], r["route"], r["length_mm"]) for r in part.cut_list()] == [("W2", "S2", 200)]      # 300 mm before
    assert [s["id"] for p in parts for s in p["topology"]["segments"]] == ["S1", "S2", "S3"]
    assert [(r["label"], r["text"], r["where"]) for r in part.labels()] == [("L1", "S2", "S2"), ("L2", "W2", "W2.to")]
    assert compare(doc, parts)["changes"] == []
    assert "id" not in doc["topology"]["segments"][0]              # the design given is left as it was


def test_the_totals_of_an_assembly_of_projects_leave_out_what_is_not_cut():
    doc = load(MOVE.read_text(encoding="utf-8"))
    parts = split_networks(doc)
    networks = summarize(parts)["networks"]
    whole = Design(doc)
    cut = sum(r["cut_mm"] or 0 for r in whole.cut_list() if r["wire"] not in whole.prebuilt_wires())
    assert sum(n["known_mm"] for n in networks) == pytest.approx(cut)
    assert sum(n["wires"] for n in networks) == len(whole.wires)
    diff = compare(doc, parts)
    assert diff["before_mm"] == pytest.approx(cut) == diff["after_mm"]


def test_a_pincount_that_is_no_number_is_an_error():
    def with_(count, style=2):
        return Design({"kabelschau": 2, "styles": [{"id": "s", "pincount": style}], "connectors": [{"id": "A", "style": "s", "pincount": count}, {"id": "B", "style": "s"}],
                       "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
                       "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "RD"}]})
    for bad in ("4p", "2x2", 0, -1, 2.5, True, float("inf"), "²"):
        assert codes(with_(bad)) == [("error", "bad-pincount", "A")], bad
        assert "found %r" % bad in said(with_(bad), "bad-pincount")
    assert codes(with_(None, "4p")) == [("error", "bad-pincount", "s")]
    for good, n in ((None, 2), ("", 2), (4, 4), (4.0, 4), ("4", 4)):
        assert codes(with_(good)) == [] and with_(good).pincount("A") == n, good


# ---- the drawing -----------------------------------------------------------------------------------
def texts(svg):
    return [t.replace("&gt;", ">").replace("&amp;", "&") for t in re.findall(r"<text [^>]*>([^<]*)", svg)]


def test_a_part_number_is_never_cut_on_the_drawing():
    svg = draw(Design(assemblies()))
    assert texts(svg).count("ARC6-08-12.0-LU-LU-3-1") == 1                              # the bill of materials, in one piece
    assert sum("Samtec ARC6-08-12.0-LU-LU-3-1  (pre-built)" == t for t in texts(svg)) == 4     # and each end's table


def test_a_part_number_too_long_for_its_column_goes_on_in_the_next_line():
    long_ = {"part": "D38999/26WB35PN-LC-0123456789-ABCDEFGHIJ-KLMNOP-7", "terminal": "M39029/58-360-SPECIAL-PLATING-GOLD-50U-WITH-A-VARIANT-OF-ITS-OWN",
             "seal": "SEALWITHNOPLACETOBREAKITATALLINITSNUMBER0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", "maker": "Amphenol Aerospace Operations",
             "model": "A housing with a rather long name, longer than its column"}
    d = plugs(**long_)
    d.label_defs = Design(dict(assemblies(), labels=[{"text": "a text of some length, " * 5, "where": "S1", "part": "BRADY-THT-59-427-10-LONG-PART-NUMBER"}])).label_defs
    svg = draw(d)
    assert "\u2026" not in svg
    drawn = tables(svg)
    whole = lambda title: "".join(c for r in drawn[title] for c in r).replace(" ", "")          # noqa: E731
    column = lambda title, x: "".join(c for r in drawn[title] for c in r if c in x)             # noqa: E731
    for part in long_.values():
        joined = [t for t in texts(svg)]
        # its pieces follow each other down the column: nothing of it is left out
        found = [i for i, t in enumerate(joined) if part.startswith(t) and len(t) > 3]
        assert found, part
        assert any("".join(joined[i:i + n]).replace(" ", "") == part.replace(" ", "") for i in found for n in range(1, 8)), part
    # and no cell runs into the next: a character is 6 px
    cells = {}
    for x, y, text in re.findall(r'<text x="([\d.]+)" y="([\d.]+)" font-family="ui-monospace[^>]*text-anchor="start"[^>]*>([^<]*)', svg):
        cells.setdefault(y, []).append((float(x), text))
    for row in cells.values():
        row.sort()
        for (x, text), (nxt, _t) in zip(row, row[1:]):
            assert x + 6 * len(text) <= nxt, (text, _t)
