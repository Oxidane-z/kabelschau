"""What is cut, bought and made of a design: routes through ``via``, names that name nothing, loose wire
against the cores of cables and finished assemblies, and part numbers as the drawing prints them."""
import copy
from pathlib import Path

import pytest

from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.file_format import detect
from kabelschau.reader import load
from kabelschau.wireviz import import_wireviz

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
        if found.get("data") and found["format"] in ("kabelschau-2", "kabelschau-3", "kabelschau-4"):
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
    "tests/fixtures/editor/board-review.yaml": 500,
    "tests/fixtures/editor/erc-declared.yaml": 1160,
    "tests/fixtures/editor/kept-sections.yaml": 240,
    "tests/fixtures/editor/rewire-forward.yaml": 940,
    "tests/fixtures/editor/rewire-reversed.yaml": 940,
    "tests/fixtures/editor/rewire-shield.yaml": 400,
    "tests/fixtures/editor/shield-follow.yaml": 1000,
    "tests/fixtures/formats/v1.yaml": 200,
    "tests/fixtures/formats/v2.yaml": 240,
    "tests/fixtures/formats/v3-boards.yaml": 300,
    "tests/fixtures/formats/v4.yaml": 600,
    "tests/fixtures/formats/wireviz.yml": 1200,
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
