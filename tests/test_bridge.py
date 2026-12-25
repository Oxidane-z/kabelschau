"""The operations of the engine as the editor asks for them (src/kabelschau/bridge.py): each takes and gives what
its entry in the table says, both ways, as JSON and nothing else. That the editor's types are those of the table is
in tests/test_engine_types.py."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from kabelschau import bridge, revision, rules
from kabelschau.design import Design
from test_connections import BOARDS, STYLES, taken
from listed import EMPTY, LIST, TIES
from test_kicad import LIBRARY, board, harness, part, text
from test_kicad_add import I2C, fc_and_sensor_a
from test_network_parts import two_networks
from test_pintable import HEAD, bench
from test_remaking import rounds
from test_report_schema import DESIGNS, KNOWN, SCHEMA, parts, problems
from test_revision import SUMS, cable, edited, reviewed
from test_soldered import lead as soldered_lead

FIXTURES = Path(__file__).parent / "fixtures"
DEFS = dict(SCHEMA["$defs"], **bridge.TYPES)
V1 = {"harness": {"name": "old"}, "connectors": [{"id": "J1", "style": "S"}, {"id": "J2", "style": "S"}], "styles": [{"id": "S", "pincount": 2}],
      "wires": [{"from": "J1.1", "to": "J2.1"}]}


class Array:
    """A file as Pyodide hands it over: an object with its bytes in it."""
    def __init__(self, data):
        self.data = data

    def to_bytes(self):
        return self.data


def ask(op, payload, file=None):
    return json.loads(bridge.ask(op, json.dumps(payload), None if file is None else Array(file)))


def _spec(**more) -> dict:
    return dict({"boards": [board("sensor.kicad_pcb")], "end": {"board": 0, "ref": "J1", "housing": "jst-sh-04", "device": "sensor-b"},
                 "to": "fc-J1", "length_mm": 180, "pairs": I2C}, **more)


def _settled() -> dict:
    """A soldered lead with a wire of no colour, which a person has confirmed: that is of the pin it ends on."""
    doc = soldered_lead()
    del doc["wires"][0]["color"]
    return rules.confirm(doc, Design(doc).risks[0]["fingerprint"], "A. Tester", "any colour will do")["document"]


def _cases():
    """``(operation, payload, file)``: every operation, and every action of one, at least once."""
    demo, was = DESIGNS["examples/branch-demo/harness.yaml"], cable()
    now = edited(was, lambda d: (d["wires"][0].update(awg=30), d["meta"].update(revision="B"), d["labels"][0].update(text="HN-100"),
                                 d["wires"][1].update(to="B.4"), d["wires"].append({"id": "W9", "from": "A.4", "to": "B.2", "awg": 28, "color": "BU"})))
    more = edited(now, lambda d: (d["connectors"].append({"id": "T", "pincount": 1}), d["wires"].reverse(), d.update(parts=[{"item": "tie", "qty": 2}])))
    turned = edited(was, lambda d: d["wires"].reverse())
    sizes = edited(bench(), lambda d: (d["wires"].append({"id": "W2", "from": "J1.2", "to": "J2.2", "color": "BK", "awg": 20}),
                                       [w.update(cable="C1") for w in d["wires"]], d.update(cables=[{"id": "C1", "type": "Control"}])))
    metric = edited(bench(), lambda d: d["wires"].append({"id": "W2", "from": "J1.2", "to": "J2.2", "color": "BK", "mm2": 0.5}))
    drawing = {"doc": demo, "date": "2026-12-23", "paper": "A4", "releases": []}
    whole = two_networks()
    split = ask("split", whole)
    split[0]["wires"][0]["awg"] = 20
    fc, new, sensor = board("fc.kicad_pcb"), board("fc-rev-c.kicad_pcb"), board("sensor.kicad_pcb")
    recorded = harness()["document"]
    revised = {"doc": recorded, "boards": [new], "styles": LIBRARY}
    alt = FIXTURES / "altium"
    listed = {"doc": EMPTY, "boards": BOARDS, "styles": STYLES, "list": {"name": "cables.csv", "ties": TIES}}
    record = taken()["document"]                                      # with one line made, and one whose nets have two names
    record["connections"]["rows"][0]["made"] = {"wires": [{"id": "W1"}]}
    next(i for i in record["devices"][0]["interfaces"] if i["ref"] == "J4")["pins"][1]["net"] = "3V3_AUX"
    odd = next(i for i in record["devices"][0]["interfaces"] if i["ref"] == "J8")["pins"]               # and one of whose pins little is known
    odd[0].update(nc=True), odd[1].update(nets=["FAN", "PUMP"]), odd[2].update(auto=True), odd.append({"pin": "4"})
    first = recorded["devices"][0]["id"]
    again = []
    for doc, text_, spec, choose in rounds():                         # what is to be made again, and doing it
        asked = {"doc": doc, "boards": [], "styles": STYLES, "list": {k: v for k, v in spec.items() if k != "make"}}, text_ and text_.encode()
        token = ask("connections", dict(asked[0], action="compare"), asked[1])["token"]
        again += [("connections", dict(asked[0], action="compare"), asked[1]), ("connections", dict(asked[0], action="change", list=dict(spec, choose=choose, token=token)), asked[1])]
    changed = ask(*again[-3])                                         # the one of a connector that others use
    again.append(("connections", {"action": "take", "doc": changed["document"], "boards": [], "styles": STYLES, "list": {"make": changed["make"], "ways": changed["ways"]}}, None))
    return again + [
        ("report", demo, None), ("draw", drawing, None), ("sheets", drawing, None),
        ("convert", {"source": V1, "name": "old"}, None),
        ("import-wireviz", {"text": (FIXTURES / "wireviz" / "fan-out.yml").read_text(encoding="utf-8"), "name": "fan-out"}, None),
        ("import-wireviz", {"text": "connectors: 7", "name": "no design"}, None),
        ("export-wireviz", {"doc": demo}, None), ("export-wireviz", {"doc": sizes}, None),
        ("export-wireviz", {"doc": sizes, "gauges": {"CX": "20 AWG"}, "accept_loss": True}, None),
        ("split", whole, None), ("summary", split, None), ("summary", split[:1], None), ("compare", {"original": whole, "members": split}, None),
        ("difference", {"parent": was, "doc": now}, None), ("changes", {"before": was, "after": now}, None), ("changes", {"before": now, "after": more}, None),
        ("changes", {"before": more, "after": was}, None), ("difference", {"parent": was, "doc": turned}, None),
        ("review", {"doc": was, "by": "R. Viewer", "why": "Compared with the pinout.", "date": "2026-12-23"}, None),
        ("review", {"doc": was, "by": "", "why": ""}, None),
        ("new-revision", {"doc": reviewed(was), "parent": SUMS, "taken": ["B"]}, None), ("new-revision", {"doc": was, "parent": {}}, None),
        ("pin-table", {"doc": bench(), "choices": {"connector": "J1"}}, (HEAD + "1,12V,,20,J2.1\n2,GND,BK,24,J2.2\n3,X,RD,24,J3.1\n9,X,RD,24,J3.1\n").encode()),
        ("pin-table", {"doc": metric, "choices": {"connector": "J1", "unit": "mm2"}}, b"Pin;Signal;Size (mm2)\n1;5V;0,25\n2;;0.5\n"),
        ("pin-table", {"doc": metric, "choices": {"connector": "J1"}}, b"Pin,Gauge (AWG)\n2,20\n"),
        ("connections", dict(listed, action="read"), LIST.encode()), ("connections", dict(listed, action="take"), LIST.encode()),
        ("connections", dict(listed, action="take", list=dict(listed["list"], make=True, settle={"K08": {"pins": "1-2, 3-3"}}, last={"W": 3})), LIST.encode()),
        ("connections", {"action": "read", "doc": record, "boards": [], "styles": STYLES, "list": {
            "delimiter": ",", "heading": 1, "columns": {"id": 0, "from": 1, "to": 2}, "remove": ["K05"], "insulation": {"28 AWG": 0.95, "30 AWG": None}}},
         b"Ref,A,B\nK01,fc.J2,sensor-A.J1\nK99,fc.J9,new.J1\n"),
        ("connections", {"action": "take", "doc": record, "boards": [dict(BOARDS[0], parts=BOARDS[0]["parts"][1:])], "styles": STYLES,
                         "list": {"ties": {"fc": "fc.kicad_pcb", "receiver": {"device": "sensor-A"}}}}, None),
        ("connections", {"action": "take", "doc": record, "boards": [], "styles": STYLES, "list": {}},
         (LIST.replace("0.6 m", "0.7 m") + "K11;fc;J9;sensor-A;J4;coax;;1;;;;\nK12;fc;J9;sensor-A;J4;finished;;1;;;;\n").encode()),
        ("connections", {"action": "take", "doc": demo, "boards": [], "styles": [], "list": {}}, None),
        ("connections", {"action": "take", "doc": recorded, "boards": [fc], "styles": STYLES, "list": {"ties": {first: "fc"}}},
         ("ID,From,To,Type\nK1,%s.J1,%s.J2,RG178\n" % (first, first)).encode()),
        ("soldered", {"action": "list", "doc": soldered_lead()}, None),
        ("soldered", {"action": "convert", "doc": soldered_lead(), "connectors": ["CELL"], "at": {"CELL": [1, 2]}, "accept_loss": False}, None),
        ("soldered", {"action": "convert", "doc": soldered_lead(), "connectors": ["J"]}, None),
        ("soldered", {"action": "convert", "doc": _settled(), "connectors": ["CELL"]}, None),
        ("kicad", {"action": "read", "name": "fc.kicad_pcb", "text": text("fc.kicad_pcb")}, None),
        ("kicad", {"action": "read", "name": "fc.txt", "text": "no board"}, None),
        ("kicad", {"action": "read", "name": "obc.PcbDoc"}, (alt / "obc.PcbDoc").read_bytes()),
        ("kicad", {"action": "read", "name": "loom.WirDoc"}, (alt / "loom.WirDoc").read_bytes()),
        ("kicad", {"action": "read", "name": "obc.SchDoc"}, (alt / "obc.SchDoc").read_bytes()),
        ("kicad", {"action": "read", "name": "cut.PcbDoc"}, (alt / "obc.PcbDoc").read_bytes()[:700]),
        ("kicad", {"action": "plan", "boards": [fc, board("fc.net")], "styles": LIBRARY}, None),
        ("kicad", {"action": "propose", "a": part(fc, "J1"), "b": part(sensor, "J1")}, None),
        ("kicad", {"action": "propose", "a": {"pins": [{"pin": "1", "state": "net", "net": "+3V3"}, {"pin": "2", "state": "net", "net": "TX"}]},
                   "b": {"pins": [{"pin": "1", "state": "net", "net": "3V3_AUX"}, {"pin": "2", "state": "net", "net": "UART1_RX"}]}}, None),
        ("kicad", {"action": "harness", "styles": LIBRARY, "spec": {"boards": [fc, sensor], "ends": [{"board": 0, "ref": "J1"}, {"board": 1, "ref": "J1"}],
                                                                    "pairs": I2C, "length_mm": 250}}, None),
        ("kicad", {"action": "add", "doc": fc_and_sensor_a(), "spec": _spec(), "styles": LIBRARY}, None),
        ("kicad", {"action": "add", "doc": fc_and_sensor_a(), "spec": _spec(to="nowhere"), "styles": LIBRARY}, None),
        ("kicad", dict(revised, action="compare"), None),
        ("kicad", dict(revised, action="compare", links={"devices": {}, "interfaces": {}}), None),
        ("kicad", dict(revised, action="apply", decisions={"fc-J1:moved": "follow"}, links=None, token=None), None),
        ("kicad", dict(revised, action="apply", token="of another comparison"), None),
    ]


@pytest.fixture(scope="module")
def cases():
    return _cases()


def entries():
    """``(name, payload, result, entry)`` of each operation and each action, the payload with its action."""
    for op, it in bridge.OPERATIONS.items():
        for action, one in it.get("actions", {"": it}).items():
            took = one["payload"]
            if action:
                took = dict(took, required=["action", *took["required"]], properties=dict({"action": {"type": "string", "enum": [action]}}, **took["properties"]))
            yield (op, action), took, one["result"], one


def _named(op, payload) -> tuple:
    return op, payload["action"] if "actions" in bridge.OPERATIONS.get(op, {}) else ""


def described() -> set:
    """Every key and every word that the types of the table describe."""
    out = set()
    for name, schema in bridge.TYPES.items():
        for at, one in parts(schema, name):
            out |= {"%s.%s" % (at, k) for k in one.get("properties", {})} | {"%s=%s" % (at, v) for v in one.get("enum", [])}
    return out


def test_each_operation_takes_and_gives_what_the_table_says(cases):
    table, met = {name: (took, gave, one) for name, took, gave, one in entries()}, set()
    assert {_named(op, p) for op, p, _ in cases} == set(table)                              # each is asked here
    for op, payload, file in cases:
        name = _named(op, payload)
        took, gave, one = table[name]
        assert problems(took, payload, DEFS, met) == [], (name, "takes")
        assert (file is None and one["file"] != "needed") or (file is not None and one["file"]), (name, "a file")
        before = json.dumps(payload)
        assert problems(gave, ask(op, payload, file), DEFS, met) == [], (name, "gives")
        assert json.dumps(payload) == before
    assert described() - met == set()                                                       # and nothing is described that none has


def test_what_is_asked_has_to_be_in_the_table():
    with pytest.raises(ValueError, match="no operation 'sumary'. It has report, draw, "):
        ask("sumary", [])
    with pytest.raises(ValueError, match="kicad has no action 'reed'. It has read, plan, "):
        ask("kicad", {"action": "reed"})
    with pytest.raises(ValueError, match="soldered has no action None. It has list, convert."):
        ask("soldered", {"doc": {}})


def test_what_the_table_names_is_there():
    assert not set(bridge.TYPES) & set(SCHEMA["$defs"])
    named, used = [one for _name, took, gave, _one in entries() for one in (took, gave)] + list(bridge.TYPES.values()), set()
    for schema in named:
        for at, one in parts(schema):
            assert set(one) <= KNOWN, at
            used |= {one["$ref"].rsplit("/", 1)[1]} if "$ref" in one else set()
    assert used <= set(DEFS) and set(bridge.TYPES) <= used
    assert all(it["does"] for it in bridge.OPERATIONS.values()) and all(one["does"] for *_, one in entries())


def test_an_operation_says_which_packages_it_needs(cases, tmp_path):
    """The editor loads PyYAML the first time an operation says it needs it: every other one has to do without."""
    assert json.loads(bridge.packages("import-wireviz")) == json.loads(bridge.packages("export-wireviz")) == ["pyyaml"]
    assert {op for op in bridge.OPERATIONS if json.loads(bridge.packages(op))} == {"import-wireviz", "export-wireviz"}
    assert bridge.packages("nothing") == "[]"
    without = [(op, json.dumps(p), None if file is None else file.hex()) for op, p, file in cases if bridge.packages(op) == "[]"]
    (tmp_path / "cases.json").write_text(json.dumps(without), encoding="utf-8")
    code = ("import json, sys\nsys.modules['yaml'] = None\nfrom kabelschau import bridge\n"
            "for op, payload, file in json.load(open(sys.argv[1], encoding='utf-8')):\n"
            "    bridge.ask(op, payload, None if file is None else bytes.fromhex(file))\n")
    r = subprocess.run([sys.executable, "-c", code, str(tmp_path / "cases.json")], capture_output=True, text=True,
                       env=dict(os.environ, PYTHONPATH=str(Path(bridge.__file__).parents[1])))
    assert r.returncode == 0, r.stderr


def test_neither_the_table_nor_the_schema_is_a_rule_a_design_is_judged_by(tmp_path):
    """A review is asked for again when the engine's rules change (revision.rule_set). What describes the engine,
    or asks it, judges nothing."""
    here = Path(bridge.__file__).parent
    for f in [*here.glob("*.py"), *here.glob("*.json")]:
        shutil.copy(f, tmp_path / f.name)
    was = revision.rule_set(tmp_path)
    assert was == revision.rule_set()
    for name in ("bridge.py", "report.schema.json"):
        (tmp_path / name).unlink()
        assert revision.rule_set(tmp_path) == was, name
    (tmp_path / "names.py").unlink()                                                        # the control: a module that does judge
    assert revision.rule_set(tmp_path) != was
