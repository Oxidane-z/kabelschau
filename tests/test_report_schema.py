"""The report of the engine is what src/kabelschau/report.schema.json says it is, key by key.

The schema is the one description of ``Design.report()``: the editor's types are made from it
(tools/engine_types.py), and a program or an AI reads it to know what a report says. So both ways are held here,
over every example and every fixture that opens as a design: a report has no key the schema does not describe,
and the schema describes no key that no report has.
"""
import copy
import json
import re
from pathlib import Path

import pytest

from kabelschau import calc, revision, rules
from kabelschau.altium_wiring import import_wiring
from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.file_format import detect_bytes
from kabelschau.wireviz import import_wireviz
from listed import LIST
from test_calc import LOAD, bent, tee
from test_connections import taken
from test_design import _bom_doc
from test_erc_through import IN3, OUT5, PASS, hub
from test_finished_cables import two as finished
from test_names import two as named
from test_revision import SUMS, cable, reviewed
from test_terminal_fit import lead
from test_twist import fork, twisted

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / "src" / "kabelschau" / "report.schema.json").read_text(encoding="utf-8"))

# What the schema describes and no design here brings out, each with the reason. One that a report has after all is
# no fault, so these may stand here before the engine gives them and after.
_LIBRARY = "a report has no library of connector models to look housings up in: the operation `connections` gives it"
RARE: dict = {"LineReason.%s" % k: _LIBRARY for k in ("size", "missing", "code=no-housing", "code=several-housings", "code=no-terminal", "code=insulation-missing")}


# ---- as much of JSON Schema as the schema uses ---------------------------------------------------------------

_IS = {"string": lambda v: isinstance(v, str), "boolean": lambda v: isinstance(v, bool), "null": lambda v: v is None,
       "integer": lambda v: isinstance(v, int) and not isinstance(v, bool), "array": lambda v: isinstance(v, list),
       "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool), "object": lambda v: isinstance(v, dict)}
KNOWN = {"$ref", "type", "enum", "anyOf", "items", "minItems", "maxItems", "properties", "required", "additionalProperties", "description"}


def _shown(v) -> str:
    text = json.dumps(v, ensure_ascii=False, default=str)
    return text if len(text) < 80 else text[:80] + "..."


def problems(schema: dict, value, defs: dict, met: set = None, where: str = "", at: str = "") -> list:
    """What of ``value`` is not as ``schema`` says, a line each. ``met`` collects each described key found, as
    ``Issue.rule``, and each of the words one may be, as ``Issue.level=error``: by its type in ``defs``, not by
    its place in the value (``where``)."""
    met = met if met is not None else set()
    if "$ref" in schema:
        name = schema["$ref"].rsplit("/", 1)[1]
        return problems(defs[name], value, defs, met, where, name)
    if "anyOf" in schema:
        tried = []
        for one in schema["anyOf"]:
            seen = set()
            wrong = problems(one, value, defs, seen, where, at)
            if not wrong:
                met |= seen
                return []
            tried.append(wrong[0])
        return ["%s is none of what it may be: %s" % (where or "it", "; or ".join(tried))]
    kinds = schema.get("type", [])
    kinds = [kinds] if isinstance(kinds, str) else kinds
    if kinds and not any(_IS[k](value) for k in kinds):
        return ["%s has to be %s, and is %s" % (where or "it", " or ".join(kinds), _shown(value))]
    if "enum" in schema and value not in schema["enum"]:
        return ["%s has to be one of %s, and is %s" % (where, schema["enum"], _shown(value))]
    met |= {"%s=%s" % (at, value)} if "enum" in schema else set()
    out = []
    if isinstance(value, list):
        if not schema.get("minItems", 0) <= len(value) <= schema.get("maxItems", len(value)):
            out.append("%s has %d items" % (where, len(value)))
        for i, x in enumerate(value):
            out += problems(schema.get("items", {}), x, defs, met, "%s[%d]" % (where, i), at)
    if isinstance(value, dict):
        own, more = schema.get("properties", {}), schema.get("additionalProperties", True)
        out += ["%s has no %s" % (where or "it", k) for k in schema.get("required", []) if k not in value]
        for k, x in value.items():
            path = "%s.%s" % (where, k) if where else k
            if k in own:
                met.add("%s.%s" % (at, k))
                out += problems(own[k], x, defs, met, path, "%s.%s" % (at, k))
            elif more is False:
                out.append("%s is not described" % path)
            elif isinstance(more, dict):
                out += problems(more, x, defs, met, path, at)
    return out


def parts(schema: dict, at: str = ""):
    """Every schema in a schema, itself included, each with the described key it is of."""
    yield at, schema
    for k in ("items", "additionalProperties"):
        if isinstance(schema.get(k), dict):
            yield from parts(schema[k], at)
    for one in schema.get("anyOf", []):
        yield from parts(one, at)
    for k, one in schema.get("properties", {}).items():
        yield from parts(one, "%s.%s" % (at, k))


def every_part():
    for name, one in SCHEMA["$defs"].items():
        yield from parts(one, name)


# ---- the designs ---------------------------------------------------------------------------------------------

def opened(path: Path):
    """The design a file holds, whatever format it is in, or None for one that holds none."""
    try:
        got = detect_bytes(path.read_bytes())
    except UnicodeDecodeError:
        return None
    if got["status"] != "supported":
        return None
    if got["format"] == "wireviz":
        return import_wireviz(path.read_text(encoding="utf-8"), path.stem)["document"]
    if got["format"] == "altium-wiring":
        return import_wiring(path.read_bytes(), path.name)["document"]
    if got["format"] == "kabelschau-1":
        return v1_to_v2(got["data"], name=path.stem)
    return got["data"] if got["format"].startswith("kabelschau-") else None


FILES = {p.relative_to(ROOT).as_posix(): p for folder in ("examples", "tests/fixtures") for p in sorted((ROOT / folder).rglob("*"))
         if p.is_file() and p.suffix != ".png"}
DESIGNS = {name: doc for name, doc in ((name, opened(p)) for name, p in FILES.items()) if doc is not None}


def _next_revision() -> dict:
    """A design made from a release, reviewed again and then changed: with another wire, and a confirmation of
    something the checks do not find."""
    doc = reviewed(revision.new_revision(cable(), dict(SUMS, name="cable", revision="A"), "B")["document"])
    doc["confirmations"] = [{"rule": "no-length", "wires": ["W1"], "fingerprint": "0" * 16, "by": "A. Tester", "why": "cut to fit"}]
    doc["wires"][0]["awg"] = 30
    return doc


def _sealed_and_labelled() -> dict:
    """What a bill of materials may list and no example does, and a run with no wire in it."""
    doc = _bom_doc()
    doc["styles"][0]["seal"] = "SE-1"
    doc["labels"] = [{"id": "L1", "text": "{name}", "where": "S1", "part": "LB-1"}]
    doc["connectors"].append({"id": "D", "pincount": 2})
    doc["topology"]["segments"].append({"id": "S4", "between": ["N", "D"], "length_mm": 10})
    return doc


def _confirmed() -> dict:
    """A net whose one finding a person has confirmed."""
    doc = hub({"role": "supply-out", "domain": "3V3"}, {"role": "supply-in", "domain": "5V"}, PASS, PASS)
    risk = next(r for r in Design(doc).risks if r["rule"] == "domain-mismatch")
    return rules.confirm(doc, risk["fingerprint"], "A. Tester", "one rail on both boards")["document"]


def _coax_and_twist() -> dict:
    """A coaxial cable beside two loose wires twisted together."""
    doc = cable()
    doc["cables"] = [{"id": "K1", "kind": "coax", "type": "RG316", "impedance_ohm": 50}]
    doc["wires"][0].update(cable="K1")
    for w in doc["wires"][1:3]:
        w["twist"] = "T1"
    return dict(doc, kabelschau=5, twists=[{"id": "T1", "pitch_mm": 20, "pair": True}])


def _coax_in_the_wrong_places() -> dict:
    """What the rules find of coax: a short, a connector that is not made for it, and one with no type and no figures."""
    end = lambda n: {"id": "J%d" % n, "style": "SMA"}                                      # noqa: E731
    return {"kabelschau": 5, "name": "t", "styles": [{"id": "SMA", "category": "RF coaxial", "pincount": 1, "cables": ["RG316"], "impedance_ohm": 50}],
            "connectors": [end(n) for n in range(1, 7)],
            "topology": {"segments": [{"id": "S%d" % n, "between": ["J%d" % (2 * n - 1), "J%d" % (2 * n)], "length_mm": 90} for n in (1, 2, 3)]},
            "cables": [{"id": "K1", "kind": "coax", "type": "RG178", "impedance_ohm": 75}, {"id": "K2", "kind": "coax"}],
            "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "cable": "K1"}, {"id": "W2", "from": "J1.1", "to": "J2.1", "cable": "K1", "core": "s"},
                      {"id": "W3", "from": "J3.1", "to": "J4.1", "cable": "K2"}, {"id": "W4", "from": "J5.1", "to": "J6.1", "awg": 24, "color": "RD"}]}


def _twists_at_odds() -> dict:
    """Two twisted wires that take different ways, and a pair whose wires are not of one length."""
    doc = fork(twisted("W1", "W2"), "W2")
    for w in doc["wires"][2:]:
        w["twist"] = "T2"
    doc["wires"][3]["extra_mm"] = 5
    return dict(doc, twists=[{"id": "T2", "pair": True}])


def _reviewed_by_nobody() -> dict:
    return dict(cable(), review={"why": "right", "fingerprint": "0" * 16, "rules": "0" * 16})


def _no_board_pin() -> dict:
    """A pin that meets no pin of its board, and one the board's files disagree on."""
    doc = named({"net": None, "nets": ["+5V", "VBUS"]}, "GND", "+5V")
    doc["bindings"][1]["pins"] = {}
    return doc


def _named_by_its_model() -> dict:
    """A supply on a pin that no board, only the connector model says is a ground."""
    doc = named("+5V", "GND", "+5V")
    doc["styles"].append({"id": "G", "pincount": 1, "signals": ["GND"]})
    doc["connectors"][1]["style"] = "G"
    return dict(doc, devices=doc["devices"][:1], bindings=doc["bindings"][:1])


def _listed() -> dict:
    """A list of connections none of whose lines is made but one, over boards of which one has no file."""
    doc = taken(LIST + "K11;fc;J9;sensor-A;J4;twisted;28;1;0.8;;1-1;\n")["document"]
    doc["connections"]["rows"][3]["made"] = {"wires": [{"id": "W1"}]}
    return doc


def _logic() -> dict:
    """An output whose levels an input does not read, through a board that joins two connectors, and a pull-up."""
    return hub(dict(OUT5, voh=2.4, vol=0.4), PASS, PASS, dict(IN3, vih=2.6, vil=0.3, pull_up={"volts": [4.75, 5.25]}))


# What no example and no fixture has, as the tests of each part of the engine build it.
SMALL = {
    "loads": lambda: tee(dict(LOAD, contact_ohm=0.01), {"id": "LD2", "supply": ["J1.1", "J3.1"], "return": ["J3.2", "J1.2"]}),
    "plugs, seals and labels": _sealed_and_labelled,
    "a bend too tight": lambda: bent(20, min_bend_mm=25),
    "a bend that fits": lambda: bent(25, min_bend_mm=25),
    "two terminals to choose from": lambda: lead({"od_mm": 0.85}),
    "a finished cable too short": lambda: finished({"part": "F-1", "length_mm": 100}),
    "a net through a board": _logic,
    "a finding that is confirmed": _confirmed,
    "a pin declared not connected": lambda: hub({"role": "nc"}),
    "a supply on a ground": lambda: named("+5V", "GND", "+5V"),
    "a pin that meets no board pin": _no_board_pin,
    "a pin named by its connector model": _named_by_its_model,
    "a design reviewed": lambda: reviewed(cable()),
    "a revision, reviewed and changed": _next_revision,
    "a review that names nobody": _reviewed_by_nobody,
    "a coax beside a twisted pair": _coax_and_twist,
    "coax in the wrong places": _coax_in_the_wrong_places,
    "twists the rules find something in": _twists_at_odds,
    "a list of connections": _listed,
}


def plain(doc) -> dict:
    """The report as whoever asks for it gets it: through JSON."""
    return json.loads(json.dumps(Design(copy.deepcopy(doc)).report()))


@pytest.fixture(scope="module")
def reports():
    return {name: plain(doc) for name, doc in [*DESIGNS.items(), *((k, make()) for k, make in SMALL.items())]}


def held(reports: dict) -> tuple:
    """What of these reports the schema does not describe, a line each; and what it describes and none has."""
    met, wrong = set(), []
    for name, r in reports.items():
        wrong += ["%s: %s" % (name, w) for w in problems(SCHEMA, r, SCHEMA["$defs"], met)]
    return wrong, sorted(described() - met - set(RARE))


def described() -> set:
    """Every key the schema describes (``Issue.rule``) and every word one may be (``Issue.level=error``)."""
    out = set()
    for at, part in every_part():
        out |= {"%s.%s" % (at, k) for k in part.get("properties", {})} | {"%s=%s" % (at, v) for v in part.get("enum", [])}
    return out


# ---- the report and the schema -------------------------------------------------------------------------------

def test_every_report_is_as_the_schema_says(reports):
    assert {"examples/branch-demo/harness.yaml", "tests/fixtures/editor/erc-through.yaml"} <= set(DESIGNS) and len(DESIGNS) > 40
    assert held(reports)[0] == []


def test_everything_the_schema_describes_is_in_a_report(reports):
    assert held(reports)[1] == []
    assert set(RARE) <= described() and all(RARE.values())


def test_a_key_renamed_in_the_engine_is_found_both_ways(monkeypatch):
    """The control for the two tests above: one key of the cut list under another name."""
    was = Design.cut_list

    def renamed(self):
        return [{("cut_length" if k == "cut_mm" else k): v for k, v in row.items()} for row in was(self)]

    whole = Design.report
    monkeypatch.setattr(Design, "report", lambda self: dict(whole(self), cut_list=renamed(self)))
    wrong, unmet = held({"demo": plain(DESIGNS["examples/branch-demo/harness.yaml"])})
    assert "demo: cut_list[0].cut_length is not described" in wrong and "demo: cut_list[0] has no cut_mm" in wrong
    assert "CutRow.cut_mm" in unmet


def test_a_value_of_another_kind_is_found(reports):
    r = copy.deepcopy(reports["examples/branch-demo/harness.yaml"])
    r["cut_list"][0]["cut_mm"], r["cut_list"][1]["class"], r["routes"]["W1"], r["build"]["counts"] = "12", "bought", [1], {}
    del r["system"]["links"]
    assert problems(SCHEMA, r, SCHEMA["$defs"]) == [
        'routes.W1[0] has to be string, and is 1',
        'cut_list[0].cut_mm has to be number or null, and is "12"',
        "cut_list[1].class has to be one of ['inside', 'core', 'loose'], and is \"bought\"",
        "system has no links",
        "build.counts is not described"]


def test_a_problem_may_say_its_cause_and_what_it_needs(reports):
    """Whether it blocks is always said; the other two only where something is missing."""
    issue = {"level": "warning", "code": "no-size", "where": "W1", "message": "W1 has no size.", "blocks": True}
    more = {"cause": "wire-size:W1", "needs": [{"kind": "wire", "id": "W1", "field": "awg"}]}
    for i in (issue, dict(issue, **more)):
        assert problems({"$ref": "#/$defs/Issue"}, i, SCHEMA["$defs"]) == []
    assert problems({"$ref": "#/$defs/Issue"}, dict(issue, needs=[{"kind": "wire"}]), SCHEMA["$defs"]) == ["needs[0] has no id", "needs[0] has no field"]


# ---- the schema as a text to read ----------------------------------------------------------------------------

def test_the_schema_uses_what_is_checked_here_and_describes_each_part():
    names, used = set(SCHEMA["$defs"]), {"Report"}
    for at, part in every_part():
        assert set(part) <= KNOWN, at
        used |= {part["$ref"].rsplit("/", 1)[1]} if "$ref" in part else set()
        for k, one in part.get("properties", {}).items():
            assert len(one.get("description", "")) > 5, "%s.%s says nothing" % (at, k)
        assert set(part.get("required", [])) <= set(part.get("properties", {})), at
    assert used == names and all(d["description"] for d in SCHEMA["$defs"].values())


UNIT = dict(calc.UNITS, mm="mm", awg="AWG", mm2="mm²", volts="V")


def test_a_number_with_a_unit_names_it():
    """By the end of its name (``cut_mm``, ``min_bend_mm``) or, for a value of the calculations, by its table of units."""
    seen = set()
    for at, part in every_part():
        for k, one in part.get("properties", {}).items():
            unit = UNIT.get(k) or UNIT.get(k.rsplit("_", 1)[-1])
            kinds = one.get("type", [])
            if unit and "number" in ([kinds] if isinstance(kinds, str) else kinds):
                text = one["description"]
                assert re.search(r"\b(in|an) %s(?![\w/²])" % unit, text), "%s.%s does not say %s" % (at, k, unit)
                seen.add(k)
    assert {"cut_mm", "awg", "mm2", "drop_v", "total_g", "ohm_per_m", "volts"} <= seen


def test_every_rule_a_design_is_judged_by_is_named_with_its_severity():
    text = SCHEMA["$defs"]["Issue"]["properties"]["rule"]["description"]
    block, review = text.split("A person may confirm")
    for rule, severity in rules.RULES.items():
        assert re.search(r"(?<![\w-])%s(?![\w-])" % rule, block if severity == "block" else review), rule
