"""Which format a file is, decided from its content before anything reads it as a design.

``detect(text)``, or ``detect_bytes(data)`` for a file that may not be text, answers with plain data::

    {"format": "kabelschau-5" | "kabelschau-4" | "kabelschau-3" | "kabelschau-2" | "kabelschau-1" | "wireviz" | "kicad-pcb"
               | "kicad-netlist" | "kicad-sch" | "altium-pcb" | "altium-sch" | "altium-wiring" | "altium-library"
               | "altium-text" | None,
     "status": "supported" | "unsupported" | "refused",
     "label":  "a Kabelschau design (format 2)",
     "issues": [{"level", "code", "where", "message"}],
     "data":   <the parsed YAML>}            # only when status is "supported"

``supported`` files open as they always have; boards and netlists go to kicad.read_board_bytes,
which reads their connectors (they carry no ``data``). ``unsupported`` ones are recognised, and refused
with a message saying so, rather than read as an empty design. ``refused`` covers empty, broken,
unrecognised and ambiguous files. The file name is never consulted.

web/src/fileFormat.ts is the same check of a text for the editor, which asks the engine about other files; tests/fixtures/formats holds the files
both are tested on. Keep the two in step, messages included.
"""
from __future__ import annotations

import json
import re

from . import altium, reader
from .formats import NATIVE, VERSIONS, issue as _issue, result as _result

_NAMES = {"kabelschau-5": "Kabelschau format 5", "kabelschau-4": "Kabelschau format 4", "kabelschau-3": "Kabelschau format 3", "kabelschau-2": "Kabelschau format 2",
          "kabelschau-1": "Kabelschau format 1", "wireviz": "WireViz"}
_ROOTS = {"kicad_pcb": "kicad-pcb", "kicad_sch": "kicad-sch"}
_ALTIUM_TEXT = re.compile(r"\|(?:RECORD=Board\||HEADER=(?:Protel for Windows|Altium Designer) - )", re.I)
_TOKEN = re.compile(r'"(?:[^"\\]|\\[\s\S])*"|[()]|[^\s()"]+|"')


def detect_bytes(data: bytes) -> dict:
    """The format of a file as it is on disk: a text (:func:`detect`), or an Altium document."""
    return altium.detect(data) if data[:8] == altium.SIGNATURE else detect(data.decode("utf-8"))


def detect(text: str) -> dict:
    """The format of a file's text (decoded already; a leading byte order mark is ignored)."""
    if text.startswith("\ufeff"):
        text = text[1:]
    if _ALTIUM_TEXT.match(text):
        return _result("altium-text", [])
    if re.match(r"\s*\(", text):
        return _detect_sexpr(text)
    import yaml                 # not at the top: see reader._loader
    try:
        raw = reader.parse(text)
    except yaml.YAMLError as e:
        return _result(None, [_issue("parse-error", "Not valid YAML: %s" % _yaml_reason(e))])
    found = detect_data(reader.typed(raw, "design"))
    if found["status"] == "supported" and found["format"] not in NATIVE:
        found["data"] = reader.typed(raw, "cables-v1" if found["format"] == "kabelschau-1" else "any")
    return found


def _spoken(numbers) -> str:
    """2, 3, 4 and 5."""
    words = [str(n) for n in numbers]
    return " and ".join(words) if len(words) < 3 else "%s and %s" % (", ".join(words[:-1]), words[-1])


def _yaml_reason(e) -> str:
    mark = getattr(e, "problem_mark", None)
    problem = getattr(e, "problem", None) or str(e).splitlines()[0]
    return "%s (line %d, column %d)" % (problem, mark.line + 1, mark.column + 1) if mark else problem


def _line(text: str, at: int) -> int:
    return text.count("\n", 0, at) + 1


def _detect_sexpr(text: str) -> dict:
    """Read the root and the names of its children, checking that the brackets balance."""
    depth, root, children, head, error = 0, None, set(), False, None
    closed = False
    for m in _TOKEN.finditer(text):
        tok = m.group()
        if closed:
            error = "there is text after the closing parenthesis (line %d)" % _line(text, m.start())
            break
        if tok == "(":
            depth += 1
            head = True
        elif tok == ")":
            depth -= 1
            head = False
            if depth < 0:
                error = "a ')' closes nothing (line %d)" % _line(text, m.start())
                break
            closed = depth == 0
        elif tok == '"':
            error = "a string is never closed (line %d)" % _line(text, m.start())
            break
        else:
            if head and depth == 1 and root is None and not tok.startswith('"'):
                root = tok
            elif head and depth == 2:
                children.add(tok)
            head = False
    if error is None and depth > 0:
        error = "the file ends before its closing parenthesis"
    is_netlist = root == "export" and {"version", "components", "nets"} <= children
    fmt = "kicad-netlist" if is_netlist else _ROOTS.get(root)
    if error:
        return _result(fmt, [_issue("parse-error", "The S-expression is incomplete: %s." % error)])
    if fmt:
        return _result(fmt, [])
    if root == "export":
        message = "An S-expression with root 'export' but without a KiCad netlist's version, components and nets."
    elif root:
        message = "An S-expression with root '%s', which is not a format Kabelschau reads." % root
    else:
        message = "An S-expression without a root name."
    return _result(None, [_issue("unknown-structure", message)])


def _is_endpoint_cable(c) -> bool:
    ends = [c.get(k) for k in ("from", "to")] if isinstance(c, dict) else [1]
    return any(isinstance(e, dict) for e in ends) and all(e is None or isinstance(e, dict) for e in ends)


def detect_data(data) -> dict:
    """The format of a YAML file already read (``reader.load``: the same values in Python and the editor)."""
    if data is None:
        return _result(None, [_issue("empty-file", "The file is empty.")])
    if not isinstance(data, dict):
        kind = "a list" if isinstance(data, list) else "a single value"
        return _result(None, [_issue("unknown-structure", "The top level is %s, not a mapping of sections." % kind)])
    if not data:
        return _result(None, [_issue("empty-file", "The file has no sections.")])

    key = "kabelschau" if "kabelschau" in data else "kabelplot" if "kabelplot" in data else None
    if key is not None:
        v = data[key]
        version = next((n for n in VERSIONS if v == n and not isinstance(v, bool) or v == str(n)), None)
        if version is None:
            return _result(None, [_issue("unknown-version", "'%s: %s' is not a version this Kabelschau reads (it reads %s)."
                                         % (key, json.dumps(v, default=str, ensure_ascii=False).strip('"'),
                                            _spoken(sorted(VERSIONS))), key)])

    matches = []                                     # (format, the sections that say so)
    if key is not None:
        matches.append((VERSIONS[version], [key]))
    elif isinstance(data.get("topology"), dict):
        matches.append(("kabelschau-2", ["topology"]))
    elif isinstance(data.get("connectors"), list) and isinstance(data.get("wires"), list):
        matches.append(("kabelschau-2", ["connectors", "wires"]))
    cables = data.get("cables")
    if isinstance(cables, list) and cables and all(_is_endpoint_cable(c) for c in cables):
        matches.append(("kabelschau-1", ["cables"]))
    partial_wireviz = False
    # a design may keep the list it is made from under this name (docs/harnesses-from-a-list.md): a mapping, where WireViz has a list
    ours = any(f in NATIVE for f, _ in matches) and isinstance(data.get("connections"), (dict, type(None)))
    if "connections" in data and not ours:
        maps = [k for k in ("connectors", "cables") if isinstance(data.get(k), dict)]
        whole = (isinstance(data["connections"], list) and maps
                 and all(k in maps for k in ("connectors", "cables") if k in data))
        matches.append(("wireviz", ["connections"] + (maps if whole else [])))
        partial_wireviz = not whole

    if len(matches) > 1:
        what = ", ".join("%s (%s)" % (_NAMES[f], ", ".join(keys)) for f, keys in matches)
        return _result(None, [_issue("format-conflict", "It matches more than one format: %s." % what,
                                     ", ".join(k for _, keys in matches for k in keys))])
    if partial_wireviz:
        return _result(None, [_issue("unknown-structure", "It has a WireViz 'connections' list, but its "
                                     "'connectors' and 'cables' are not WireViz mappings.", "connections")])
    if not matches:
        found = ", ".join(sorted(str(k) for k in data)[:8])
        return _result(None, [_issue("unknown-structure", "No known format has these sections (%s). Kabelschau opens "
                                     "format 2 designs and format 1 cable lists." % found)])
    fmt = matches[0][0]
    issues = []
    if fmt == "kabelschau-2" and key is None:
        issues.append(_issue("format-version", "No 'kabelschau: 2' line at the top; read as a format 2 design.",
                             level="warning"))
    return _result(fmt, issues, data)
