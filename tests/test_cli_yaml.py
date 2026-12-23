"""The command line saves a design as the editor does (kabelschau.writer.dump, toYaml in
web/src/store.ts): one item a line, so a diff looks the same whichever program saved the file.

tests/test_format_eval.py measures the same layout against the editor's own js-yaml calls where Node
and the editor's packages are installed.
"""
import copy
import difflib
import json
from pathlib import Path

import pytest
import yaml

from kabelschau import reader
from kabelschau.assembly import split_networks
from kabelschau.cli import main
from kabelschau.convert import v1_to_v2
from kabelschau.file_format import detect
from kabelschau.writer import dump

ROOT = Path(__file__).resolve().parents[1]
MOVE = ROOT / "examples" / "move-iiia"
FIXTURES = ROOT / "tests" / "fixtures" / "formats"
DESIGNS = [MOVE / "harness.yaml"] + [p for p in sorted(FIXTURES.iterdir()) if p.suffix in (".yaml", ".yml", ".txt")
                                     and detect(p.read_text(encoding="utf-8"))["format"] in ("kabelschau-2", "kabelschau-3")]


def _same(a, b) -> bool:
    """Equal, kinds included: "001" is not 1, 1.0 is not 1, True is not 1."""
    if type(a) is not type(b):
        return False
    if isinstance(a, dict):
        return set(a) == set(b) and all(_same(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    return a == b


def _changed(a: str, b: str) -> int:
    """Changed lines as git diff counts them: a changed line is one removed and one added."""
    return sum(1 for line in difflib.unified_diff(a.splitlines(), b.splitlines(), n=0, lineterm="")
               if line[:1] in "+-" and not line.startswith(("+++", "---")))


def _section(text: str, key: str) -> list:
    """The lines of a top-level section, its key's line first."""
    lines = text.splitlines()
    start = lines.index(key + ":")
    end = next((i for i in range(start + 1, len(lines)) if not lines[i].startswith(" ")), len(lines))
    return lines[start:end]


def test_the_design_fixtures_are_all_here():
    assert {p.name for p in DESIGNS} >= {"harness.yaml", "v2.yaml", "v2-bom.yaml", "v2-kabelplot.yaml", "v3-boards.yaml"}


@pytest.mark.parametrize("path", DESIGNS, ids=lambda p: p.name)
def test_a_design_reads_back_as_it_was(path):
    doc = reader.load(path.read_text(encoding="utf-8"))
    text = dump(doc)
    assert _same(reader.load(text), doc)
    assert dump(reader.load(text)) == text                         # saving it again changes nothing


def test_one_wire_added_is_one_line():
    doc = reader.load((MOVE / "harness.yaml").read_text(encoding="utf-8"))
    text = dump(doc)
    assert text.count("\n") == 547                                 # as the editor writes it
    assert len(_section(text, "wires")) == len(doc["wires"]) + 1
    more = copy.deepcopy(doc)
    more["wires"].append(dict(doc["wires"][-1], id="W-new"))
    assert _changed(text, dump(more)) == 1
    recoloured = copy.deepcopy(doc)
    wire = recoloured["wires"][len(doc["wires"]) // 2]
    wire["color"] = "VT" if wire.get("color") == "BU" else "BU"
    assert _changed(text, dump(recoloured)) == 2


def test_the_layout_is_the_editors():
    """Sections in the editor's order, each inline from its depth; keys it doesn't know come last.
    This is the text js-yaml writes for it through toYaml."""
    doc = {
        "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "via": ["S1"], "color": "RD"},
                  {"id": "W2", "from": "J1.2", "to": "J2.2"}],
        "x_review": {"by": "QA", "open": [{"id": 1, "notes": ["a", "b"]}], "flags": {"draft": True}},
        "name": "fc J1 to sensor J1",
        "kabelschau": 3,
        "meta": {"revision": "B", "notes": ["first", "second"]},
        "connectors": [{"id": "J1", "pincount": 2, "pos": [10, 20]}, {"id": "J2", "pincount": 2}],
        "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 250}]},
        "splices": [],
        "devices": [{"id": "fc", "name": "Flight computer", "source": {"kind": "kicad-pcb", "file": "fc.kicad_pcb"},
                     "interfaces": [{"id": "J1", "ref": "J1", "mechanical": ["MP1", "MP2"],
                                     "pins": [{"pin": "1", "net": "GND"}, {"pin": "2", "nets": ["+3V3", "VBUS"]}]}]}],
        "bindings": [{"interface": "fc/J1", "connector": "J1", "pins": {"1": 1, "2": 2}}],
    }
    assert dump(doc) == """\
kabelschau: 3
name: fc J1 to sensor J1
meta:
  revision: B
  notes: [first, second]
connectors:
  - {id: J1, pincount: 2, pos: [10, 20]}
  - {id: J2, pincount: 2}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 250}
splices: []
wires:
  - {id: W1, from: J1.1, to: J2.1, via: [S1], color: RD}
  - {id: W2, from: J1.2, to: J2.2}
devices:
  - id: fc
    name: Flight computer
    source:
      kind: kicad-pcb
      file: fc.kicad_pcb
    interfaces:
      - id: J1
        ref: J1
        mechanical:
          - MP1
          - MP2
        pins:
          - {pin: '1', net: GND}
          - {pin: '2', nets: [+3V3, VBUS]}
bindings:
  - {interface: fc/J1, connector: J1, pins: {'1': 1, '2': 2}}
x_review:
  by: QA
  open:
    - {id: 1, notes: [a, b]}
  flags:
    draft: true
"""


LATER_SECTIONS = """\
kabelschau: 4
wires:
  - {id: W1, from: J1.1, to: J2.1}
mates:
  - {from: J2, to: J3, direction: forward, pins: {'1': 2, '2': 1}}
  - {from: J4, to: J5, direction: both}
loads:
  - {id: LD1, supply: [J1.1, J2.1], return: [J2.2, J1.2], amps: 2}
bindings:
  - {interface: fc/J1, connector: J1, pins: {'1': 1}}
system_view:
  devices:
    fc: [40, 40]
    sensor: [540, 160]
  connectors:
    X9: [640, 40]
confirmations:
  - {rule: net-mismatch, wires: [W1], fingerprint: 0123abcd0123abcd, by: A. Tester, why: names differ only, date: '2026-12-22'}
review:
  by: R. Viewer
  why: checked against both boards
  date: '2026-12-23'
  fingerprint: 4567abcd4567abcd
  rules: 89abcdef89abcdef
  exceptions:
    - {rule: net-mismatch, wires: [W1], fingerprint: 0123abcd0123abcd, by: A. Tester, why: names differ only, date: '2026-12-22'}
parent:
  name: Sensor cable
  revision: A
  source_sha256: a1b2
  package_sha256: c3d4
"""


def test_the_system_view_and_confirmations_follow_the_bindings_as_in_the_editor():
    """One line per box of the System view, one per confirmation, after the bindings, then the review and
    the release a revision was made from; one per mate after the wires and before the bindings; web/tests/layout.test.ts holds the editor to the same text."""
    exception = {"rule": "net-mismatch", "wires": ["W1"], "fingerprint": "0123abcd0123abcd",
                 "by": "A. Tester", "why": "names differ only", "date": "2026-12-22"}
    doc = {"parent": {"name": "Sensor cable", "revision": "A", "source_sha256": "a1b2", "package_sha256": "c3d4"},
           "review": {"by": "R. Viewer", "why": "checked against both boards", "date": "2026-12-23",
                      "fingerprint": "4567abcd4567abcd", "rules": "89abcdef89abcdef", "exceptions": [exception]},
           "confirmations": [dict(exception)],
           "system_view": {"devices": {"fc": [40, 40], "sensor": [540, 160]}, "connectors": {"X9": [640, 40]}},
           "bindings": [{"interface": "fc/J1", "connector": "J1", "pins": {"1": 1}}],
           "mates": [{"from": "J2", "to": "J3", "direction": "forward", "pins": {"1": 2, "2": 1}},
                     {"from": "J4", "to": "J5", "direction": "both"}],
           "loads": [{"id": "LD1", "supply": ["J1.1", "J2.1"], "return": ["J2.2", "J1.2"], "amps": 2}],
           "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1"}], "kabelschau": 4}
    assert dump(doc) == LATER_SECTIONS
    assert dump(reader.load(LATER_SECTIONS)) == LATER_SECTIONS       # read and saved again: a pin number stays a number


FINISHED_CABLES = """\
cables:
  - {id: K1, type: 2 x 28 AWG, maker: Lapp, part: '0035800'}
finished_cables:
  - {id: F1, ends: [J1, J2], maker: Samtec, part: ARC6-08-12.0-LU-LU-3-1, length_mm: 304.8}
  - {id: F2, ends: [J3, B1], part: '0123'}
parts:
  - {item: cable tie, qty: 12, network: Power}
wires:
  - {id: W1, from: J1.1, to: J2.1}
  - {id: W2, from: J2.2, to: J3.1, awg: 26, color: RD, maker: Acme, part: M22759/33-26}
"""


def test_finished_cables_follow_the_cables_as_in_the_editor():
    """web/tests/layout.test.ts holds the editor to the same text; a part number keeps its zeros."""
    assert dump(reader.load(FINISHED_CABLES)) == FINISHED_CABLES
    assert reader.load(FINISHED_CABLES)["finished_cables"][1] == {"id": "F2", "ends": ["J3", "B1"], "part": "0123"}


LOOSE_ENDS = """\
splices: []
loose_ends:
  - {id: LE1, at: B1, finish: soldered, strip_mm: 2.5, goes_to: cell 1 +}
  - {id: LE2, at: B1}
cables:
  - {id: K1, shield: true}
wires:
  - {id: W1, from: J1.1, to: LE1, cable: K1, core: 1}
  - {id: W2, from: J1.2, to: LE2, cable: K1, core: 2}
"""


def test_loose_ends_are_written_after_the_splices():
    """The same text as web/tests/layout.test.ts holds toYaml to, whatever order they were given in."""
    doc = reader.load("kabelschau: 2\n" + LOOSE_ENDS)
    assert dump(dict(reversed(list(doc.items())))) == "kabelschau: 2\n" + LOOSE_ENDS


def test_text_that_looks_like_something_else_stays_text():
    doc = {"kabelschau": 2, "name": "ON",
           "connectors": [{"id": "NO", "part": "001", "pincount": 2, "family": "1.10", "maker": "yes", "label": ""}],
           "wires": [{"id": "W1", "from": "NO.1", "to": "NO.2", "color": "OFF", "label": "two\nlines"}],
           "x_custom": {"code": "1.10", "count": 5, "ratio": 1.5, "on": True, "none": None, "tilde": "~"}}
    text = dump(doc)
    for quoted in ("name: 'ON'", "id: 'NO'", "part: '001'", "family: '1.10'", "maker: 'yes'", "label: ''",
                   "color: 'OFF'", "code: '1.10'", "tilde: '~'"):
        assert quoted in text, quoted
    assert 'label: "two\\nlines"}' in text and len(_section(text, "wires")) == 2     # still one line
    assert _same(reader.load(text), doc)
    assert yaml.safe_load(text) == doc                               # and for any YAML 1.1 reader


def test_awkward_text_is_written_as_the_editor_writes_it_and_reads_back_in_any_reader():
    """awkward.yaml is what both write for the texts of awkward.json: here PyYAML, a YAML 1.1 reader, takes
    every one for the text it is, and web/tests/yamlWrite.test.ts shows the same of js-yaml, a 1.2 one."""
    folder = ROOT / "tests" / "fixtures" / "yaml"
    texts = json.loads((folder / "awkward.json").read_text(encoding="utf-8"))
    doc = {"x_block": texts, "x_inline": {"deep": {"each": texts, "keys": {t: t for t in texts}}},
           "x_keys": {t: i for i, t in enumerate(texts)}}
    text = (folder / "awkward.yaml").read_text(encoding="utf-8")
    assert dump(doc) == text
    assert _same(yaml.safe_load(text), doc)
    assert _same(reader.load(text), doc)
    # control: what needs no quotes gets none
    assert "\n  - it's\n" in text and "\n  - +3V3\n" in text and "\n  - http://" in text and "\n  - 2026-12-22-A\n" in text


def test_convert_writes_the_editors_layout(tmp_path):
    whole, folder = tmp_path / "whole.yaml", tmp_path / "networks"
    assert main(["convert", str(MOVE / "cables.yaml"), "-o", str(whole), "--split-dir", str(folder)]) == 0
    styles = reader.load((MOVE / "connectors.yaml").read_text(encoding="utf-8"), "library")["styles"]
    v2 = v1_to_v2(reader.load((MOVE / "cables.yaml").read_text(encoding="utf-8"), "cables-v1"), styles, "cables")
    text = whole.read_text(encoding="utf-8")
    assert text == dump(v2) and _same(reader.load(text), v2)
    assert len(_section(text, "wires")) == len(v2["wires"]) + 1
    assert len(_section(text, "connectors")) == len(v2["connectors"]) + 1

    files = sorted(folder.glob("*.yaml"))
    parts = split_networks(v2)
    assert len(files) == len(parts) == 7
    for f, part in zip(files, parts):
        text = f.read_text(encoding="utf-8")
        back = reader.load(text)
        part["assembly"]["id"] = back["assembly"]["id"]            # a new id each time a design is split
        assert text == dump(part) and _same(back, part), f.name
        assert len(_section(text, "wires")) == len(part["wires"]) + 1
