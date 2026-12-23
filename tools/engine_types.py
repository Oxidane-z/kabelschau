"""The editor's types of what the engine says, made from the engine's own description of it.

    python tools/engine_types.py        writes both files anew

``web/src/model/report.generated.ts`` is made from ``src/kabelschau/report.schema.json`` (the report of a design) and
``web/src/model/operations.generated.ts`` from the table in ``src/kabelschau/bridge.py`` (what the engine's worker can
be asked, what each takes and what it gives). They are in git, so that the editor is built without Python;
tests/test_engine_types.py fails while they are not what this makes of the two.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from kabelschau import bridge  # noqa: E402

MODEL = ROOT / "web" / "src" / "model"
SCHEMA = ROOT / "src" / "kabelschau" / "report.schema.json"
WIDTH = 170             # several short keys share a line, as in the rest of the editor
BY_HAND = ("Doc", "Style")      # what a file holds, which the editor describes itself: model/types.ts
_TS = {"string": "string", "number": "number", "integer": "number", "boolean": "boolean", "null": "null"}


def _key(name: str) -> str:
    return name if re.fullmatch(r"[A-Za-z_$][\w$]*", name) else json.dumps(name)


def _doc(schema: dict) -> str:
    says = schema.get("description", "")
    return "/** %s */ " % says.replace("*/", "* /") if says else ""


def kind(schema: dict) -> str:
    """The type of a value the schema describes."""
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[1]
    if "anyOf" in schema:
        return " | ".join(kind(s) for s in schema["anyOf"])
    if "enum" in schema:
        return " | ".join("null" if v is None else "'%s'" % v for v in schema["enum"])
    kinds = schema.get("type", [])
    return " | ".join(_one(schema, k) for k in ([kinds] if isinstance(kinds, str) else kinds)) or "unknown"


def _one(schema: dict, name: str) -> str:
    if name == "array":
        item, n = kind(schema.get("items", {})), schema.get("minItems")
        if n and n == schema.get("maxItems"):
            return "[%s]" % ", ".join([item] * n)
        return ("(%s)[]" if " | " in item else "%s[]") % item
    if name == "object":
        if "properties" in schema and schema["properties"]:
            more = "; [k: string]: unknown" if schema.get("additionalProperties") is True else ""
            return "{ %s%s }" % ("; ".join(_keys(schema)), more)
        more = schema.get("additionalProperties", True)
        return "Record<string, %s>" % (kind(more) if isinstance(more, dict) else "unknown")
    return _TS[name]


def _keys(schema: dict) -> list:
    must = schema.get("required", [])
    return ["%s%s%s: %s" % (_doc(s), _key(k), "" if k in must else "?", kind(s)) for k, s in schema["properties"].items()]


def named(name: str, schema: dict) -> list:
    """The lines that declare a type of the schema."""
    head = [_doc(schema).strip()] if schema.get("description") else []
    if not schema.get("properties"):
        return head + ["export type %s = %s" % (name, kind(schema))]
    lines, line = [], ""
    for k in _keys(schema) + (["[k: string]: unknown"] if schema.get("additionalProperties") is True else []):
        if line and len(line) + len(k) > WIDTH:
            lines, line = lines + [line], ""
        line = "%s; %s" % (line, k) if line else "  " + k
    return head + ["export type %s = {" % name] + lines + [line, "}"]        # no interface: that is not taken for a row of any table


def _used(lines: list, names) -> list:
    code = re.sub(r"/\*\*.*?\*/|'[^']*'", "", "\n".join(lines))
    return [n for n in names if re.search(r"\b%s\b" % n, code)]


def _asked(it: dict, action: str = "") -> str:
    takes = it["payload"]
    if action:
        takes = dict(takes, required=["action", *takes["required"]], properties=dict({"action": {"type": "string", "enum": [action]}}, **takes["properties"]))
    file = {"needed": "; file: Uint8Array", "taken": "; file?: Uint8Array"}.get(it["file"], "")
    return "{ payload: %s%s; result: %s }" % (kind(takes), file, kind(it["result"]))


def report_types(schema: dict) -> str:
    out = ["// Made by tools/engine_types.py from src/kabelschau/report.schema.json: change that, and run it again.",
           "// What the engine works out from a design, `Design.report()`."]
    for name, one in schema["$defs"].items():
        out += named(name, one)
    return "\n".join(out) + "\n"


def operation_types(schema: dict, types: dict = bridge.TYPES, operations: dict = bridge.OPERATIONS) -> str:
    body = []
    for name, one in types.items():
        if name not in BY_HAND:
            body += named(name, one)
    body += ["/** What the engine can be asked, by the name it is asked by: what goes there, as JSON, and what comes back. */", "export type Operations = {"]
    for op, it in operations.items():
        body.append("  /** %s */" % it["does"])
        if "actions" not in it:
            body.append("  %s: %s" % (_key(op) if _key(op) == op else "'%s'" % op, _asked(it)))
            continue
        body.append("  %s:" % op)
        body += ["    | /** %s */ %s" % (one["does"], _asked(one, action)) for action, one in it["actions"].items()]
    body += ["}", "export type Operation = keyof Operations"]
    head = ["// Made by tools/engine_types.py from the table in src/kabelschau/bridge.py: change that, and run it again.",
            "// What the engine can be asked besides checking the open design (engine.ts `task`), and what it answers.",
            "import type { %s } from './types'" % ", ".join(_used(body, BY_HAND)),
            "import type { %s } from './report.generated'" % ", ".join(_used(body, schema["$defs"]))]
    return "\n".join(head + body) + "\n"


def made() -> dict:
    """What each file has to hold."""
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    return {MODEL / "report.generated.ts": report_types(schema), MODEL / "operations.generated.ts": operation_types(schema)}


if __name__ == "__main__":
    for path, text in made().items():
        path.write_bytes(text.encode("utf-8"))
        print("%s: %d lines" % (path.relative_to(ROOT).as_posix(), text.count("\n")))
