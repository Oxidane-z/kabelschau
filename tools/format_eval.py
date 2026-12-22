"""Three ways to write a Kabelschau design, measured on the same samples (docs/format-evaluation.md).

    python tools/format_eval.py        prints the tables, in Markdown

The formats: YAML as Kabelschau writes it now (format 2, or 3 with boards), JSON, and a prototype of
a native S-expression format, ``(kabelschau ...)``, read with the tokenizer that reads KiCad files
(src/kabelschau/sexpr.py). The prototype exists only to be measured: nothing reads or writes it.

The samples: the handoff's WireViz example as imported, the harness between the two KiCad test
boards (format 3), and MOVE-IIIa. For each format: whether a design read back is the design written,
types included; its size; and how many lines a diff shows when one wire's colour changes and when a
wire is added. YAML is measured as the command line writes it (kabelschau.writer.dump, the editor's
layout with PyYAML's quoting) and, when Node and the editor's packages are installed, as the editor
writes it (web/src/store.ts toYaml, mirrored below with the same js-yaml calls).
"""
from __future__ import annotations

import copy
import difflib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from kabelschau import reader, sexpr, writer  # noqa: E402
from kabelschau.kicad import board_harness, read_board  # noqa: E402
from kabelschau.wireviz import import_wireviz  # noqa: E402


# --- the S-expression prototype -------------------------------------------------------------------
#
#   (kabelschau (kabelschau 3) (name "fc J1 to sensor J1")
#     (connector (id "fc-J1") (style "jst-sh-04"))
#     (topology
#       (segment (id "S1") (between "fc-J1" "sensor-J1") (length_mm 250)))
#     (wire (id "W1") (from "fc-J1.1") (to "sensor-J1.1") (signal "+3V3")) ...)
#
# Text is always quoted and numbers never are, so "001" and 1 stay apart; yes, no and null are bare.
# A list of objects is the object's name repeated; an empty one is written as the list's name alone.
# What S-expressions cannot say by themselves is which keys hold a list of words: (via "N1") reads as
# a word unless the reader knows that via is a list. LIST_KEYS is that knowledge, as in KiCad's own
# format, taken from the list fields of src/kabelschau/fields.json; any other list is marked, as in
# (pin_at ("1" (list 10 20))), since its key (here a pin number) cannot be known in advance.

LISTS = {(): {"styles": "style", "connectors": "connector", "splices": "splice", "cables": "cable",
              "wires": "wire", "labels": "label", "parts": "part", "devices": "device", "bindings": "binding"},
         ("topology",): {"nodes": "node", "segments": "segment"},
         ("device",): {"interfaces": "interface"},
         ("interface",): {"pins": "pin"}}
LIST_KEYS = frozenset("between via networks mechanical nets colors notes signals shield_pins terminals point".split())
_WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")
_NUMBER = re.compile(r"-?\d+(\.\d+)?([eE][-+]?\d+)?\Z")


def _atom(v) -> str:
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, str):
        return '"%s"' % v.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n").replace("\r", "\\r")
    raise ValueError("no S-expression for %r" % (v,))


def _key(k: str) -> str:
    return k if _WORD.match(k) else _atom(k)


def _any(v) -> str:
    """A value the reader is not told the shape of: (list ...) and (obj (field ...) ...) say it."""
    if isinstance(v, dict):
        return "(obj%s)" % "".join(" " + _entry(str(a), b, ("obj",)) for a, b in v.items())
    if isinstance(v, list):
        return "(list%s)" % "".join(" " + _any(x) for x in v)
    return _atom(v)


def _entry(k: str, v, ctx: tuple) -> str:
    """One field on one line: (k v), (k a b c), (k (field ...) ...), or (k (list ...))."""
    if k in ("list", "obj"):
        raise ValueError("%s is a word the prototype keeps for itself" % k)
    if isinstance(v, dict):
        return "(%s%s)" % (_key(k), "".join(" " + _entry(str(a), b, (k,)) for a, b in v.items()))
    if isinstance(v, list):
        if k in LIST_KEYS and not any(isinstance(x, (dict, list)) for x in v):
            return "(%s%s)" % (_key(k), "".join(" " + _atom(x) for x in v))
        return "(%s %s)" % (_key(k), _any(v))
    return "(%s %s)" % (_key(k), _atom(v))


def _node(head: str, obj: dict, ctx: tuple, indent: int) -> list:
    """An object: its fields on its own line, then each of its lists of objects one item a line."""
    lists = LISTS.get(ctx, {})
    simple = [_entry(str(k), v, ctx) for k, v in obj.items() if not (k in lists and isinstance(v, list))]
    lines = ["  " * indent + "(" + " ".join([head] + simple)]
    for k, v in obj.items():
        if k in lists and isinstance(v, list):
            if not v:
                lines.append("  " * (indent + 1) + "(%s)" % k)
            for item in v:
                lines += _node(lists[k], item, (lists[k],), indent + 1)
    if len(lines) > 1:
        lines.append("  " * indent + ")")                         # as KiCad: a closing line of its own
    else:
        lines[-1] += ")"
    return lines


def write_sexpr(doc: dict) -> str:
    out = ["(kabelschau"]
    lists = LISTS[()]
    for k, v in doc.items():
        if k in lists and isinstance(v, list):
            if not v:
                out.append("  (%s)" % k)
            for item in v:
                out += _node(lists[k], item, (lists[k],), 1)
        elif k == "topology" and isinstance(v, dict):
            out += _node("topology", v, ("topology",), 1)
        else:
            out.append("  " + _entry(k, v, ()))
    out.append(")")
    return "\n".join(out) + "\n"


def _tokens(text: str):
    """The KiCad tokenizer's tokens, each an atom with whether it was quoted, or a parenthesis."""
    for m in sexpr._TOKEN.finditer(text):
        t = m.group()
        if t in "()":
            yield t
        elif t.startswith('"'):
            if len(t) < 2 or not t.endswith('"'):
                raise sexpr.SexprError("unterminated string")
            yield ("q", sexpr._unquote(t))
        else:
            yield ("w", t)


def _tree(text: str):
    stack, top = [[]], None
    for t in _tokens(text):
        if t == "(":
            stack.append([])
        elif t == ")":
            done = stack.pop()
            stack[-1].append(done)
        else:
            stack[-1].append(t)
    top = stack[0]
    if len(stack) != 1 or len(top) != 1:
        raise sexpr.SexprError("not one complete expression")
    return top[0]


def _read_any(x):
    if isinstance(x, list) and x[:1] == [("w", "list")]:
        return [_read_any(i) for i in x[1:]]
    if isinstance(x, list) and x[:1] == [("w", "obj")]:
        return _read_fields(x[1:], ("obj",))
    return _value(x)


def _value(atom):
    if isinstance(atom, list):
        raise ValueError("a list where a value was expected")
    kind, t = atom
    if kind == "q":
        return t
    if t in ("yes", "no"):
        return t == "yes"
    if t == "null":
        return None
    if _NUMBER.match(t):
        return float(t) if any(c in t for c in ".eE") else int(t)
    raise ValueError("a bare word %r: text is quoted" % t)


def _read_fields(items: list, ctx: tuple) -> dict:
    lists = LISTS.get(ctx, {})
    singular = {v: k for k, v in lists.items()}
    out: dict = {}
    for node in items:
        head = node[0][1]
        rest = node[1:]
        if head in singular:                                     # one item of a list of objects
            out.setdefault(singular[head], []).append(_read_fields(rest, (head,)))
        elif head in lists and not rest:                         # an empty list of objects
            out[head] = []
        elif head == "topology" and ctx == ():
            out[head] = _read_fields(rest, ("topology",))
        elif len(rest) == 1 and isinstance(rest[0], list) and rest[0][:1] in ([("w", "list")], [("w", "obj")]):
            out[head] = _read_any(rest[0])                                 # a value the reader is not told the shape of
        elif rest and all(isinstance(x, list) for x in rest):    # an object
            out[head] = _read_fields(rest, (head,))
        elif head in LIST_KEYS:
            out[head] = [_value(x) for x in rest]
        elif len(rest) == 1 and not isinstance(rest[0], list):
            out[head] = _value(rest[0])
        elif not rest:
            out[head] = {}
        else:
            raise ValueError("%s has several values but is not a known list" % head)
    return out


def read_sexpr(text: str) -> dict:
    tree = _tree(text)
    if not (isinstance(tree, list) and tree and tree[0] == ("w", "kabelschau")):
        raise ValueError("not a (kabelschau ...) file")
    return _read_fields(tree[1:], ())


# --- the other formats ----------------------------------------------------------------------------

def write_yaml(doc: dict) -> str:
    return writer.dump(doc)


def write_json(doc: dict) -> str:
    return json.dumps(doc, indent=2, ensure_ascii=False) + "\n"


EDITOR_ORDER = [("name", -1), ("meta", 2), ("assembly", 2), ("styles", 2), ("connectors", 2), ("topology", 3),
                ("splices", 2), ("cables", 2), ("allowance", 2), ("parts", 2), ("wires", 2), ("labels", 2),
                ("devices", 6), ("bindings", 2), ("system_view", 3), ("confirmations", 2)]
_EDITOR_JS = """
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const yaml = (await import(pathToFileURL(process.argv[1]).href)).default
const { doc, order } = JSON.parse(readFileSync(0, 'utf8'))
const part = ([key, flowLevel]) => (key in doc ? yaml.dump({ [key]: doc[key] }, { flowLevel, lineWidth: 160, noRefs: true }) : '')
const known = new Set(['kabelschau', ...order.map(o => o[0])])
const extra = Object.fromEntries(Object.entries(doc).filter(([k]) => !known.has(k)))
process.stdout.write(yaml.dump({ kabelschau: doc.kabelschau }) + order.map(part).join('')
  + (Object.keys(extra).length ? yaml.dump(extra, { flowLevel: 3, lineWidth: 160, noRefs: true }) : ''))
"""


def editor_writer():
    """The editor's YAML layout, or None where Node or the editor's packages are missing."""
    node, jsyaml = shutil.which("node"), ROOT / "web" / "node_modules" / "js-yaml" / "dist" / "js-yaml.mjs"
    if not node or not jsyaml.exists():
        return None

    def write(doc: dict) -> str:
        got = subprocess.run([node, "--input-type=module", "-e", _EDITOR_JS, str(jsyaml)], check=True, capture_output=True,
                             input=json.dumps({"doc": doc, "order": EDITOR_ORDER}).encode("utf-8"))
        return got.stdout.decode("utf-8")
    return write


def read_yaml(text: str) -> dict:
    return reader.load(text)


# --- samples and measurements ---------------------------------------------------------------------

def samples() -> dict:
    fixtures = ROOT / "tests" / "fixtures"
    wv = import_wireviz((fixtures / "formats" / "wireviz.yml").read_text(encoding="utf-8"), "wireviz")["document"]
    boards = [read_board((fixtures / "kicad" / n).read_text(encoding="utf-8"), n)["board"] for n in ("fc.kicad_pcb", "sensor.kicad_pcb")]
    library = json.loads((ROOT / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))
    two = board_harness({"ends": [{"board": boards[0], "ref": "J1", "housing": "jst-sh-04"},
                                  {"board": boards[1], "ref": "J1", "housing": "jst-sh-04"}],
                         "pairs": [["1", "1"], ["2", "3"], ["3", "2"], ["4", "4"]], "length_mm": 250}, library)["document"]
    move = reader.load((ROOT / "examples" / "move-iiia" / "harness.yaml").read_text(encoding="utf-8"))
    return {"WireViz example": read_yaml(write_yaml(wv)), "Two boards (format 3)": read_yaml(write_yaml(two)),
            "MOVE-IIIa": move}


def same(a, b) -> bool:
    """Equal, kinds included: "001" is not 1, True is not 1. Numbers are compared by value (1.0 is 1:
    JavaScript, where the editor runs, has one kind of number). The order of an object's fields is not
    compared (the editor writes them in an order of its own); the order of a list is."""
    number = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)       # noqa: E731
    if number(a) and number(b):
        return a == b
    if type(a) is not type(b):
        return False
    if isinstance(a, dict):
        return set(a) == set(b) and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return a == b


def changed_lines(a: str, b: str) -> int:
    return sum(1 for line in difflib.unified_diff(a.splitlines(), b.splitlines(), n=0, lineterm="")
               if line[:1] in "+-" and not line.startswith(("+++", "---")))


def recoloured(doc: dict) -> dict:
    d = copy.deepcopy(doc)
    w = d["wires"][len(d["wires"]) // 2]
    w["color"] = "VT" if w.get("color") == "BU" else "BU"
    return d


def with_a_wire(doc: dict) -> dict:
    d = copy.deepcopy(doc)
    d["wires"].append(dict(d["wires"][-1], id="W-new"))
    return d


def formats() -> dict:
    out = {"YAML, as the command line writes it": (write_yaml, read_yaml), "JSON": (write_json, json.loads),
           "S-expression prototype": (write_sexpr, read_sexpr)}
    editor = editor_writer()
    if editor:
        out = {"YAML, as the editor writes it": (editor, read_yaml), **out}
    return out


def measure() -> list:
    rows = []
    for sample, doc in samples().items():
        for name, (write, read) in formats().items():
            text = write(doc)
            try:
                back, error = read(text), ""
            except Exception as e:                               # a format that cannot hold the design
                back, error = None, str(e)
            rows.append({"sample": sample, "format": name, "lossless": back is not None and same(back, doc), "error": error,
                         "bytes": len(text.encode("utf-8")), "lines": text.count("\n"),
                         "recolour": changed_lines(text, write(recoloured(doc))),
                         "add_wire": changed_lines(text, write(with_a_wire(doc)))})
    return rows


def prototype_lines() -> int:
    text = Path(__file__).read_text(encoding="utf-8")
    start, end = text.index("LISTS = {"), text.index("# --- the other formats")
    return sum(1 for line in text[start:end].splitlines() if line.strip() and not line.lstrip().startswith("#"))


def comments(path: Path) -> int:
    return sum(1 for line in path.read_text(encoding="utf-8").splitlines() if line.lstrip().startswith("#"))


def main() -> None:
    rows = measure()
    print("| Sample | Format | Read back the same | Bytes | Lines | One colour changed | One wire added |")
    print("| - | - | - | -: | -: | -: | -: |")
    for r in rows:
        print("| %s | %s | %s | %d | %d | %d | %d |" % (r["sample"], r["format"], "yes" if r["lossless"] else "no: " + (r["error"] or "differs"),
                                                      r["bytes"], r["lines"], r["recolour"], r["add_wire"]))
    print()
    print("Comment lines in examples/move-iiia/harness.yaml: %d" % comments(ROOT / "examples" / "move-iiia" / "harness.yaml"))
    print("Lines of the KiCad tokenizer (src/kabelschau/sexpr.py): %d" % (ROOT / "src" / "kabelschau" / "sexpr.py").read_text(encoding="utf-8").count("\n"))
    print("Keys the prototype's reader must be told hold lists of words: %d (%s)" % (len(LIST_KEYS), ", ".join(sorted(LIST_KEYS))))
    print("Lines of the prototype's writer and reader: %d" % prototype_lines())


if __name__ == "__main__":
    main()
