"""The WireViz import against WireViz itself, on WireViz's own examples and tutorial.

Runs only where both are at hand, so that no WireViz file (GPL) is kept in this repository:

    pip install wireviz==0.4.1
    git clone --branch v0.4.1 --depth 1 https://github.com/wireviz/WireViz <dir>
    WIREVIZ_SRC=<dir> pytest tests/test_wireviz_reference.py

For every file, Kabelschau either imports exactly the connections WireViz reads (each wire: its
cable and core, and the connector and pin at each end; each shield connected at one end only: its
cable, and the connector and pin of that end) or refuses the file for a reason listed below.

The other way, every design Kabelschau writes as WireViz (each of those it imports, and its own
examples) is read by WireViz with exactly the design's connections.
"""
import contextlib
import io
import os
from pathlib import Path

import pytest

from kabelschau.design import Design
from kabelschau.file_format import detect
from kabelschau.wireviz import export_wireviz, import_wireviz

SRC = os.environ.get("WIREVIZ_SRC")
wireviz = pytest.importorskip("wireviz.wireviz", reason="needs wireviz==0.4.1") if SRC else None
pytestmark = pytest.mark.skipif(not SRC, reason="set WIREVIZ_SRC to a WireViz 0.4.1 checkout")

# wires with a loose end: ex08 (three wires to nowhere), ex11 (a cable from nowhere to ferrules mated
# with a screw terminal), ex12 (two cables to and from mated connectors, each with a loose end)
REFUSED = {"ex08.yml": "open-end", "ex11.yml": "open-end", "ex12.yml": "open-end"}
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
    got = set()
    for w in r["document"]["wires"]:
        (a, pa), (b, pb) = w["from"].rsplit(".", 1), w["to"].rsplit(".", 1)
        got.add((w["cable"], str(w.get("core", "s")), a, pa, b, pb))
    assert got == reference(path)
    h = harness(path.read_text(encoding="utf-8"), path.parent)
    assert shield_ends(r["document"]) == one_ended(h)
    assert mates(r["document"]) == wireviz_mates(h)


EXAMPLES = sorted(Path(__file__).resolve().parents[1].glob("examples/*/harness.yaml"))


def joined(doc: dict) -> list:
    d = Design(doc)
    end = lambda e: (e["connector"], e["pin"]) if e["connector"] else (e["key"], "1")   # noqa: E731
    return sorted(tuple(sorted((end(w["_from"]), end(w["_to"])))) for w in d.wires)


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
    assert one_ended(h) == shield_ends(doc)
    assert wireviz_mates(h) == mates(doc)
