"""The editor's types of what the engine says are those tools/engine_types.py makes of the engine's own description:
report.schema.json and the table of operations in bridge.py. So a key renamed there without the types being made
anew, or an operation that only one side has, is found here."""
import copy
import json
import re
import sys
from pathlib import Path

import pytest

from kabelschau import bridge

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import engine_types  # noqa: E402

SCHEMA = json.loads(engine_types.SCHEMA.read_text(encoding="utf-8"))
REPORT, OPERATIONS = (engine_types.MODEL / name for name in ("report.generated.ts", "operations.generated.ts"))


@pytest.mark.parametrize("path", [REPORT, OPERATIONS], ids=lambda p: p.name)
def test_the_types_in_git_are_those_of_the_engine(path):
    assert path.read_text(encoding="utf-8") == engine_types.made()[path], "run python tools/engine_types.py"


def test_a_key_or_an_operation_of_one_side_only_makes_another_file():
    """The control: what the test above compares does change with either."""
    schema = copy.deepcopy(SCHEMA)
    keys = schema["$defs"]["CutRow"]["properties"]
    keys["cut_length"] = keys.pop("cut_mm")
    was, now = REPORT.read_text(encoding="utf-8"), engine_types.report_types(schema)
    assert " cut_mm" in was and "cut_length" not in was and "cut_length?: number | null" in now
    fewer = {op: it for op, it in bridge.OPERATIONS.items() if op != "split"}
    was, now = OPERATIONS.read_text(encoding="utf-8"), engine_types.operation_types(SCHEMA, operations=fewer)
    assert "\n  split: { payload: Doc; result: Doc[] }\n" in was and "\n  split:" not in now


def test_every_operation_and_every_type_is_written():
    text = OPERATIONS.read_text(encoding="utf-8")
    table = text[text.index("export type Operations"):]
    assert re.findall(r"^  '?([\w-]+)'?:", table, re.M) == list(bridge.OPERATIONS)
    assert re.findall(r"payload: \{ action: '([\w-]+)'", table) == [a for it in bridge.OPERATIONS.values() for a in it.get("actions", ())]
    assert re.findall(r"^export type (\w+) = ", REPORT.read_text(encoding="utf-8"), re.M) == list(SCHEMA["$defs"])


@pytest.mark.parametrize("schema, says", [
    ({"type": "integer"}, "number"), ({"type": ["string", "null"]}, "string | null"), ({}, "unknown"),
    ({"type": "string", "enum": ["a", "b-c"]}, "'a' | 'b-c'"), ({"$ref": "#/$defs/Net"}, "Net"),
    ({"type": "array", "items": {"type": "string"}}, "string[]"), ({"type": "array"}, "unknown[]"),
    ({"type": "array", "items": {"type": ["number", "null"]}}, "(number | null)[]"),
    ({"type": "array", "items": {"$ref": "#/$defs/Place"}, "minItems": 2, "maxItems": 2}, "[Place, Place]"),
    ({"type": "object", "additionalProperties": {"type": ["array", "null"], "items": {"type": "string"}}}, "Record<string, string[] | null>"),
    ({"type": ["object", "null"], "additionalProperties": True}, "Record<string, unknown> | null"),
    ({"anyOf": [{"$ref": "#/$defs/Parent"}, {"type": "null"}]}, "Parent | null"),
    ({"type": "object", "required": ["a"], "properties": {"a": {"type": "string"}, "b-c": {"type": "boolean", "description": "why"}}},
     '{ a: string; /** why */ "b-c"?: boolean }')])
def test_what_a_schema_is_in_typescript(schema, says):
    assert engine_types.kind(schema) == says
