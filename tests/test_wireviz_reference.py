"""The WireViz import against WireViz itself, on WireViz's own examples and tutorial.

Runs only where both are at hand, so that no WireViz file (GPL) is kept in this repository:

    pip install wireviz==0.4.1
    git clone --branch v0.4.1 --depth 1 https://github.com/wireviz/WireViz <dir>
    WIREVIZ_SRC=<dir> pytest tests/test_wireviz_reference.py

For every file, Kabelschau either imports exactly the connections WireViz reads (each wire: its
cable and core, and the connector and pin at each end; each wire or shield connected at one end only:
its cable and core, and the connector and pin of that end; each mate, pin to pin or as a whole, and its
direction) or refuses the file for a reason listed below (none of them is, now).

The other way, every design Kabelschau writes as WireViz (each of those it imports, and its own
examples) is read by WireViz with exactly the design's connections and mates. And each file read and
written again is read by WireViz with every record of the file (`records`) the same, but for what
CHANGED lists, which the import names in a warning: so each of the 24 is either written back
the same, or opened with what it leaves out said (a preview of it, not a copy).
"""
import contextlib
import io
import os
from collections import Counter
from pathlib import Path

import pytest

from kabelschau.design import Design
from kabelschau.file_format import detect
from kabelschau.wireviz import export_wireviz, import_wireviz

SRC = os.environ.get("WIREVIZ_SRC")
wireviz = pytest.importorskip("wireviz.wireviz", reason="needs wireviz==0.4.1") if SRC else None
pytestmark = pytest.mark.skipif(not SRC, reason="set WIREVIZ_SRC to a WireViz 0.4.1 checkout")

REFUSED: dict = {}      # file name: the code of the error that says why
# the files with wires connected at one end only: ex08 (three wires to nowhere, beside a shield on one
# pin), ex11 (a cable from nowhere to ferrules mated with a screw terminal), ex12 (two bundles to and
# from mated connectors, each with its other end loose)
LOOSE = {"ex08.yml": 3, "ex11.yml": 4, "ex12.yml": 8}
FILES = sorted(Path(SRC).glob("examples/*.yml")) + sorted(Path(SRC).glob("tutorial/*.yml")) if SRC else []


def harness(text: str, folder: Path):
    with contextlib.redirect_stdout(io.StringIO()):
        return wireviz.parse(text, return_types="harness", image_paths=[folder])


def reference(path: Path) -> set:
    h = harness(path.read_text(encoding="utf-8"), path.parent)
    return {(cid, str(k.via_port), k.from_name, str(k.from_pin), k.to_name, str(k.to_pin))
            for cid, c in h.cables.items() for k in c.connections if k.from_name and k.to_name}


def one_ended(h) -> set:
    """The connections WireViz reads with one end only: ``(cable, core, connector, pin)``."""
    return {(cid, str(k.via_port), k.from_name or k.to_name, str(k.from_pin if k.from_name else k.to_pin))
            for cid, c in h.cables.items() for k in c.connections if not (k.from_name and k.to_name)}


def shield_ends(doc: dict) -> set:
    """The ends of shields a design lists as terminated, in the same terms."""
    return {(c["id"], "s", e["to"].rsplit(".", 1)[0], e["to"].rsplit(".", 1)[1])
            for c in doc.get("cables") or [] for e in c.get("shield_ends") or [] if e.get("to")}


def loose_ended(doc: dict) -> set:
    """The wires of a design with a loose end, by the end that is joined, in the same terms. A wire with
    two is not in any of the files."""
    loose = {e["id"] for e in doc.get("loose_ends") or []}
    out = set()
    for w in doc["wires"]:
        ends = [w[k] for k in ("from", "to") if w[k] not in loose]
        if len(ends) == 1:
            out.add((w["cable"], str(w["core"])) + tuple(ends[0].rsplit(".", 1)))
    return out


def _way(shape: str) -> str:
    return {(True, True): "both", (False, True): "forward", (True, False): "back",
            (False, False): "none"}[(shape.startswith("<"), shape.endswith(">"))]


def wireviz_mates(h) -> set:
    """The mates WireViz reads: ``(from, pin, to, pin, direction)``, the pins None for connectors
    mated as a whole."""
    return {(m.from_name, str(m.from_pin) if hasattr(m, "from_pin") else None, m.to_name,
             str(m.to_pin) if hasattr(m, "to_pin") else None, _way(m.shape)) for m in h.mates}


def mates(doc: dict) -> set:
    """The mates a design lists, in the same terms."""
    out = set()
    for m in doc.get("mates") or []:
        way = m.get("direction") or "none"
        if m.get("pins"):
            out |= {(m["from"], str(a), m["to"], str(b), way) for a, b in m["pins"].items()}
        else:
            out.add((m["from"], None, m["to"], None, way))
    return out


_LENGTH_MM = {"m": 1000, "cm": 10, "mm": 1, "in": 25.4, "ft": 304.8}


def records(h) -> dict:
    """What a WireViz harness says that a copy of it must say again, record by record: each
    connection (cable, core, and the connector and pin at each end or its one end), each mate, each
    connector's pins and what it is (type and subtype, maker, part), each cable's wire count, bundle or
    not, shield, gauge, length (in mm), colours and what it is, and the other materials of WireViz's
    own bill of materials (additional components and items, with their quantities)."""
    from wireviz.wv_bom import generate_bom
    cables = h.cables.items()
    return {
        "connections": sorted((cid, str(k.via_port), str(k.from_name), str(k.from_pin), str(k.to_name), str(k.to_pin))
                              for cid, c in cables for k in c.connections),
        "mates": sorted(wireviz_mates(h), key=str),
        "connectors": sorted((cid, c.pincount, tuple(str(p) for p in c.pins), ", ".join(x for x in (c.type, c.subtype) if x),
                              str(c.manufacturer or ""), str(c.mpn or "")) for cid, c in h.connectors.items()),
        "cables": sorted((cid, c.wirecount, c.category or "", bool(c.shield)) for cid, c in cables),
        "gauge": sorted((cid, None if c.gauge in (None, "") else float(c.gauge), c.gauge_unit) for cid, c in cables),
        "length": sorted((cid, round(float(c.length or 0) * _LENGTH_MM.get(c.length_unit or "m", 1000), 3)) for cid, c in cables),
        "colors": sorted((cid, tuple(c.colors)) for cid, c in cables),
        "cable-parts": sorted((cid, str(c.type or ""), str(c.manufacturer or ""), str(c.mpn or "")) for cid, c in cables),
        "materials": sorted((e["description"], e.get("qty"), e.get("unit"), str(e.get("mpn") or ""), str(e.get("manufacturer") or ""))
                            for e in generate_bom(h) if not e["description"].startswith(("Connector", "Cable", "Wire"))),
    }


# What a file read and written again does not say again, by record, with the code of the import
# warning that names it. Every other file is read by WireViz from its copy with every record the same.
CHANGED = {
    "ex05.yml": {"cable-parts": "not-kept"},        # the type (I2C) of the wires of bundles W1 and W2
    "ex09.yml": {"connectors": "pins"},             # X1 lists 13 of its 25 pins, out of order: written as 1 to 25
    "tutorial08.yml": {"cable-parts": "not-kept"},  # the maker and part of each wire of bundle W2
}


def outcome(path: Path) -> tuple:
    """``(refused | same | preview, the records that differ, the import's and the copy's issues)``."""
    text = path.read_text(encoding="utf-8")
    r = import_wireviz(text, path.stem)
    if r["document"] is None:
        return "refused", set(), r["issues"]
    copy = export_wireviz(r["document"])
    before, after = records(harness(text, path.parent)), records(harness(copy["text"], path.parent))
    changed = {k for k in before if before[k] != after[k]}
    return "preview" if changed else "same", changed, r["issues"] + copy["issues"]


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_a_copy_says_again_what_the_file_says_or_the_import_names_what_it_leaves_out(path):
    kind, changed, issues = outcome(path)
    if path.name in REFUSED:
        assert kind == "refused"
        return
    assert changed == set(CHANGED.get(path.name, {}))
    assert set(CHANGED.get(path.name, {}).values()) <= {i["code"] for i in issues}


def test_how_the_24_files_fare():
    kinds = {p.name: outcome(p)[0] for p in FILES}
    assert Counter(kinds.values()) == {"same": 21, "preview": 3}
    assert sorted(n for n, k in kinds.items() if k == "preview") == sorted(CHANGED)
    assert sorted(n for n, k in kinds.items() if k == "refused") == sorted(REFUSED)
    strict = [p.name for p in FILES if p.name not in REFUSED and export_wireviz(
        import_wireviz(p.read_text(encoding="utf-8"), p.stem)["document"], strict=True)["text"] is None]
    assert strict == ["ex14.yml"]                      # a signal that is not its pin's label


@pytest.mark.parametrize("path", [p for p in FILES if p.name not in REFUSED], ids=lambda p: p.name)
def test_strict_writes_only_a_copy_that_loses_nothing_and_names_what_it_would(path):
    doc = import_wireviz(path.read_text(encoding="utf-8"), path.stem)["document"]
    loose, strict = export_wireviz(doc), export_wireviz(doc, strict=True)
    if loose["issues"]:
        assert strict["text"] is None
        error, = [i for i in strict["issues"] if i["level"] == "error"]
        assert error["code"] == "not-equivalent"
        assert all("%s (" % i["code"] in error["message"] for i in loose["issues"])
    else:
        assert strict["text"] == loose["text"]


def test_the_examples_are_all_there():
    assert len(FILES) == 24


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_imports_what_wireviz_reads_or_says_why_not(path):
    r = import_wireviz(path.read_text(encoding="utf-8"), path.stem)
    errors = {i["code"] for i in r["issues"] if i["level"] == "error"}
    if path.name in REFUSED:
        assert r["document"] is None and REFUSED[path.name] in errors
        return
    assert not errors, r["issues"]
    got, loose = set(), {e["id"] for e in r["document"].get("loose_ends") or []}
    assert len(loose) == LOOSE.get(path.name, 0)
    for w in r["document"]["wires"]:
        if loose & {w["from"], w["to"]}:
            continue
        (a, pa), (b, pb) = w["from"].rsplit(".", 1), w["to"].rsplit(".", 1)
        got.add((w["cable"], str(w.get("core", "s")), a, pa, b, pb))
    assert got == reference(path)
    h = harness(path.read_text(encoding="utf-8"), path.parent)
    assert shield_ends(r["document"]) | loose_ended(r["document"]) == one_ended(h)
    assert all(set(e) == {"id", "at"} for e in r["document"].get("loose_ends") or [])      # and no finish is made up
    assert mates(r["document"]) == wireviz_mates(h)


EXAMPLES = sorted(Path(__file__).resolve().parents[1].glob("examples/*/harness.yaml"))


def joined(doc: dict) -> list:
    d = Design(doc)
    end = lambda e: (e["connector"], e["pin"]) if e["connector"] else (e["key"], "1")   # noqa: E731
    return sorted(tuple(sorted((end(w["_from"]), end(w["_to"])))) for w in d.wires
                  if not (w["_from"].get("loose") or w["_to"].get("loose")))


@pytest.mark.parametrize("path", [p for p in FILES if p.name not in REFUSED] + EXAMPLES,
                         ids=lambda p: p.parent.name if p.name == "harness.yaml" else p.name)
def test_wireviz_reads_what_is_written(path):
    text = path.read_text(encoding="utf-8")
    doc = detect(text)["data"] if path.name == "harness.yaml" else import_wireviz(text, path.stem)["document"]
    r = export_wireviz(doc)
    h = harness(r["text"], path.parent)
    got = sorted(tuple(sorted(((k.from_name, str(k.from_pin)), (k.to_name, str(k.to_pin)))))
                 for c in h.cables.values() for k in c.connections if k.from_name and k.to_name)
    assert got == joined(doc)
    assert one_ended(h) == shield_ends(doc) | loose_ended(doc)
    assert wireviz_mates(h) == mates(doc)
