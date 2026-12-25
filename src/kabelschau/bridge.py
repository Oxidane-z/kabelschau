"""What the engine does for the editor, or for any other program: each operation by a name, data in, data out.

``ask(op, payload, file)`` is the one way in. The payload and the answer are JSON as text; a file that is not
text (an Altium document, a CSV file) goes beside them as its bytes. The editor's worker
(``web/src/engine.worker.ts``) has this module and no Python of its own, so what pytest checks is what runs in
the browser.

``OPERATIONS`` is the one list of them: what each does, what it takes and what it gives, in the words of JSON
Schema. ``Report`` and what is in it are described in the schema beside this file; what else an operation takes
or gives is in ``TYPES``. ``tools/engine_types.py`` makes the editor's types from both, and tests/test_bridge.py
holds each operation to what its entry says.

An operation that cannot do what it is asked raises, and says why. One that a person can put right answers
instead, with ``issues`` and no ``document``. None changes what it is handed.
"""
from __future__ import annotations

import json

from .connections import KINDS
from .design import Design

# ---- the words of JSON Schema, short ----

TEXT, NUMBER, WHOLE, YES_NO = ({"type": t} for t in ("string", "number", "integer", "boolean"))
ANY: dict = {}


def _is(name: str, says: str = "") -> dict:
    return dict({"$ref": "#/$defs/" + name}, **({"description": says} if says else {}))


def _said(schema: dict, says: str) -> dict:
    return dict(schema, description=says)


def _one_of(*words, says: str = "") -> dict:
    return dict({"type": "string", "enum": list(words)}, **({"description": says} if says else {}))


def _list(item: dict, says: str = "") -> dict:
    return dict({"type": "array", "items": item}, **({"description": says} if says else {}))


def _map(value: dict, says: str) -> dict:
    return {"type": "object", "additionalProperties": value, "description": says}


def _or_null(item: dict, says: str = "") -> dict:
    return dict({"anyOf": [item, {"type": "null"}]}, **({"description": says} if says else {}))


def _record(props: dict, optional=(), says: str = "", more: bool = False) -> dict:
    """An object with these keys and no others; ``more``: others are passed on as they are."""
    return dict({"type": "object", "required": [k for k in props if k not in optional], "additionalProperties": more, "properties": props},
                **({"description": says} if says else {}))


_IDS = _list(TEXT)
_WIRES = _list(TEXT, "the ids of the wires it is about")
_STYLES = _list(_is("Style"), "connector models to look for a mating housing in")
_ISSUES = _list(_is("EngineIssue"), "what a person should know of it. With an error among them nothing was made")
_DOCUMENT = _or_null(_is("Doc"), "the design made, a new one; null where it was refused")
_CHANGE = _one_of("added", "removed", "changed")
_FIELDS = _list(TEXT, "the fields that differ, for one that changed")
_VALUES = _list(_is("Value"), "what each of those was and is")
_BOARDS = _list(_is("Board"), "boards as `read` and `plan` give them")
_COUNTS = {"connectors": WHOLE, "cables": WHOLE, "wires": WHOLE}

_PROBLEM = {
    "level": _one_of("error", "warning"), "code": _said(TEXT, "a stable id of the kind of problem"),
    "where": _said(TEXT, "the id or the place it is about, \"\" for none"), "message": _said(TEXT, "in a sentence for a person")}

TYPES = {
    "Doc": _record({}, more=True, says="A design: the data of its file, as docs/format-v2.md describes it. The engine works out how it is "
                                       "to be read from the design itself."),
    "Style": _record({}, more=True, says="A connector model as a design has it in `styles`."),
    "EngineIssue": _record(dict(_PROBLEM, refs=_list(TEXT, "the ids of everything it is about")), says="A problem with what was asked for."),
    "PlainIssue": _record(_PROBLEM, says="The same where nothing says what else it is about."),
    "Value": _record({"field": TEXT, "before": ANY, "after": ANY}, says="One field that is not what it was."),
    "WireChange": _record({
        "wire": _said(TEXT, "its id; a shield end is \"W1.s\""), "network": _said(TEXT, "in a comparison of network projects: which of them it is in"),
        "change": _CHANGE, "fields": _FIELDS, "values": _VALUES, "signal": TEXT, "from": TEXT, "to": TEXT,
        "before_mm": _said({"type": ["number", "null"]}, "the length it was cut to, in mm; null where it was not there or its length not known"),
        "after_mm": _said({"type": ["number", "null"]}, "the length it is cut to now, in mm; null as for `before_mm`")},
        optional=("network",), says="A wire that is not the same in two designs."),
    "BuildCount": _record({
        "segments": WHOLE, "installed": _said(WHOLE, "how many of them are installed"), "not_given": _said(WHOLE, "how many have no status"),
        "counts": _map(WHOLE, "by status: how many segments have it")}, says="How many segments are how far."),
    "NetworkSummary": _record({
        "network": TEXT, "name": _said(TEXT, "the name of its project"), "connectors": WHOLE, "segments": WHOLE, "wires": WHOLE,
        "known_mm": _said(NUMBER, "the wire cut for it, in mm, as far as lengths are known"),
        "unknown": _said(WHOLE, "how many wires have no known length"), "cuts": _list(_is("CutRow"), "its cut list"),
        "prebuilt_wires": _list(TEXT, "the wires inside finished cables, which are not cut"), "build": _is("BuildCount"),
        "release": _record({"formal": YES_NO, "summary": TEXT, "message": TEXT}, says="as Release in the report")}, says="One network's project."),
    "Summary": _record({
        "name": _said(TEXT, "the name of the whole"), "networks": _list(_is("NetworkSummary")),
        "missing": _list(TEXT, "the networks with no project among those given"),
        "formal": _said(YES_NO, "whether every project may be made"), "message": _said(TEXT, "what stands in the way, \"\" for nothing")},
        says="The network projects of one system, added up."),
    "Diff": _record({
        "name": TEXT, "missing": _IDS, "changes": _list(_is("WireChange")),
        "before_mm": _said(NUMBER, "all wire cut before, in mm"), "after_mm": _said(NUMBER, "and now, in mm"),
        "wires_before": WHOLE, "wires_after": WHOLE}, says="What network projects changed against the design they were split from."),
    "TestChange": _record({
        "change": _one_of("added", "removed", "repeat", says="\"repeat\": the row is the same, and what it proves was touched"), "net": TEXT, "from": TEXT, "to": TEXT,
        "expect": TEXT, "probe": TEXT, "wires": _WIRES}, optional=("probe",), says="A row of the test table to do again, or no more."),
    "ItemChange": _record({
        "section": _said(TEXT, "the part of the design it is in, \"connectors\""), "id": TEXT,
        "change": _one_of("added", "removed", "changed", "reordered"), "values": _VALUES, "wires": _WIRES}, says="Anything else that differs."),
    "BomChange": _record({
        "kind": TEXT, "item": TEXT, "maker": TEXT, "part": TEXT, "unit": TEXT, "note": TEXT, "before": NUMBER, "after": NUMBER},
        says="A line of the bill of materials with another quantity, in its unit."),
    "PinChange": _record({"pin": TEXT, "change": _CHANGE, "fields": _FIELDS, "values": _VALUES, "wires": _WIRES}, says="A pin that is not what it was."),
    "Made": _record({"document": _DOCUMENT, "issues": _ISSUES}, says="A new design, or why there is none."),
    "Candidate": _record({
        "connector": TEXT, "label": TEXT, "model": TEXT, "wires": _IDS,
        "says_solder": _said(YES_NO, "its label or model speaks of solder"),
        "blocked": _said(TEXT, "why it cannot be made a soldered end, \"\" where it can")}, says="A connector with one pin that may be a soldered wire end."),
    "Soldered": _record({
        "document": _DOCUMENT, "converted": _list(_record({"connector": TEXT, "loose_ends": _IDS})),
        "issues": _list(_is("PlainIssue"), "why one cannot be converted, or which confirmations would lapse")}),
    "DrawingSheet": _record({
        "sheet": _said(WHOLE, "its number, from 1"), "of": _said(WHOLE, "how many there are"),
        "network": _said(TEXT, "the set it belongs to, \"\" where the design has one only"), "svg": TEXT}, says="A sheet of the drawing."),
    "WireSaid": _record({"signal": TEXT, "color": TEXT, "awg": NUMBER, "mm2": _said(NUMBER, "in mm²")}, optional=("signal", "color", "awg", "mm2"),
                        says="What a row says of a wire, or a wire was given."),
    "PinTablePlan": _record({
        "table": _record({
            "encoding": TEXT, "delimiter": TEXT, "heading": _said(WHOLE, "the line of the heading, 0 for none"),
            "rows": _list(_record({"line": WHOLE, "cells": _IDS})),
            "columns": _list(_record({"heading": TEXT, "role": _said(TEXT, "what it holds, \"\" for a column that is not read"), "unit": _one_of("", "awg", "mm2")})),
            "issues": _ISSUES}, says="the file as read"),
        "plan": _record({
            "columns": _map(WHOLE, "by role: the column it is in, from 0"), "issues": _ISSUES,
            "rows": _list(_record({
                "line": WHOLE, "does": _one_of("add", "change", "same"), "wire": _said(TEXT, "\"\" for a new one"), "from": TEXT, "to": TEXT,
                "set": _is("WireSaid"), "was": _is("WireSaid"), "notes": _IDS})),
            "skipped": _list(_record({"line": WHOLE, "code": TEXT, "reason": TEXT, "cells": _IDS})),
            "edits": _record({
                "add": _list(ANY, "new wires: {from, to} and what WireSaid has"),
                "change": _list(_record({"wire": TEXT, "set": _is("WireSaid"), "drop": _list(_one_of("awg", "mm2"))})),
                "runs": _list(_IDS, "new runs, two ends each, their length not known")}, says="what taking it changes")},
            says="what it says of the design")}),
    "LineTable": _record({
        "encoding": TEXT, "delimiter": TEXT, "heading": _said(WHOLE, "the line of the heading, 0 for none"),
        "columns": _list(_record({"heading": TEXT, "role": _said(TEXT, "what it holds, \"\" for a column that is not read"), "unit": TEXT})),
        "top": _list(_record({"line": WHOLE, "cells": _IDS}), "its first rows")}),
    "LineBoard": _record({
        "name": _said(TEXT, "as the list has it"), "device": _said(TEXT, "the board of the design it is"),
        "file": _said(TEXT, "the file that board was read from, \"\" for none"), "proposed": _said(TEXT, "a file given that has the same name, \"\" for none"),
        "state": _one_of("new", "known", "added", "differs", "no-file"), "connectors": _said(WHOLE, "how many of its connectors the design has then"),
        "message": TEXT}),
    "LineSize": _record({"size": TEXT, "od_mm": {"type": ["number", "null"]}}),
    "LineRenamed": _record({"id": TEXT, "was": TEXT}),
    "Lines": _record({
        "list": _or_null(_is("LineTable"), "how the list was read, null where none was given"),
        "boards": _list(_is("LineBoard"), "the boards the list names"),
        "sizes": _list(_is("LineSize"), "wire sizes whose diameter over the insulation is asked for, or given for all of them"),
        "lines": _list(_is("Line")), "gone": _list(TEXT, "ids of lines the list no longer has"),
        "made": _list(TEXT, "ids of lines that were made into cables now"),
        "format": {"type": ["string", "null"]}, "document": _DOCUMENT, "issues": _ISSUES},
        says="What a list of connections says of a design, and the design with it, with the lines made that were to be."),
    "LineChange": _record({
        "id": _said(TEXT, "what it is chosen by: K01:length, K01:moved:W3"), "line": TEXT,
        "what": _one_of("gauge", "type", "length", "kind", "ends", "moved", "named", "wire-new", "wire-gone", "wire-out", "cable-out", "remade", "gone", "pins", "cells"),
        "state": _one_of("offered", "asked", "differs", "waits", says="only the list changed; both did; only the design did, and stays; it cannot be done yet"),
        "made": _said(TEXT, "the value it was made with, \"\" for none"), "design": _said(TEXT, "the one there is now"), "list": _said(TEXT, "the one the list and the boards want"),
        "wires": _WIRES, "message": TEXT, "options": _list(_one_of("take", "keep"), "what can be chosen")},
        says="Something the list or the boards want otherwise than it was made, or that was changed here since."),
    "LineEdit": {"description": "What is to be done to the design for a change that was taken, in the order given.", "anyOf": [
        _record({"do": _one_of("wire"), "wires": _IDS, "set": _map(ANY, "its fields, null for one that goes")}),
        _record({"do": _one_of("pins"), "wire": TEXT, "from": TEXT, "to": TEXT}),
        _record({"do": _one_of("add"), "line": TEXT, "new": _said(ANY, "the wire")}),
        _record({"do": _one_of("length"), "run": TEXT, "length_mm": NUMBER}),
        _record({"do": _one_of("twist"), "line": TEXT, "wires": _IDS, "on": YES_NO}),
        _record({"do": _one_of("type"), "kind": _one_of("coax", "finished"), "cables": _IDS, "type": TEXT}),
        _record({"do": _one_of("remove"), "wires": _IDS, "runs": _IDS, "nodes": _IDS, "connectors": _IDS}),
        _record({"do": _one_of("replace"), "connector": TEXT, "style": TEXT, "map": _map(TEXT, "by a pin of it, the pin it is then"), "interface": _said(TEXT, "the board connector it is on then"),
                 "pins": _map(TEXT, "by a pin of the board, the pin of it that meets that"),
                 "label": _said(TEXT, "its label then, \"\" for none")}, optional=("label",)),
        _record({"do": _one_of("lead"), "runs": _IDS, "from": _said(TEXT, "the connector they end at"), "to": _said(TEXT, "the one they are to end at")})]},
    "Line": _record({
        "id": TEXT, "from": _said(TEXT, "a board and its connector, \"fc.J3\""), "to": TEXT, "kind": _one_of("", *KINDS),
        "state": _one_of("certain", "waits", "made"), "reasons": _list(_is("LineReason"), "why it waits: all there are"),
        "ends": _record({"from": _is("LineEnd"), "to": _is("LineEnd")}),
        "wires": _list(_record({"from": TEXT, "to": TEXT, "net": TEXT, "other": _said(TEXT, "the name at the other end, where it differs"),
                                "basis": _said(TEXT, "why the two pins are joined")}, optional=("other",)), "the pins a wire would join"),
        "left": _record({"from": _is("LineLeft"), "to": _is("LineLeft")}, says="the nets no wire takes, by end"),
        "not_given": _list(_one_of("kind", "length", "gauge", "type"), "what the list leaves out"), "notes": _IDS,
        "settled": _map(TEXT, "what a person settled of it: pins, which go together, and from and to, the connector model at each end"),
        "change": _said(_one_of("", "new", "changed", "same", "gone", "kept"), "against the list the design had: \"gone\" is no longer in it, \"kept\" was made and "
                                                                               "left as it is, \"\" where no list was read"),
        "line": _said(WHOLE, "the line of the file, 0 for one that is not in it")}, says="A cable of the list: whether all that is needed to make it is certain."),
    "LineEnd": _record({
        "board": TEXT, "connector": TEXT, "device": _said(TEXT, "the board of the design, \"\" where there is none"), "interface": _said(TEXT, "its recorded connector"),
        "plug": _said(TEXT, "the connector of the harness that is on it already, \"\" for none"),
        "housing": _said(TEXT, "the connector model it would take, \"\" where that is open"), "housings": _list(_record({"style": TEXT, "model": TEXT}), "those that mate it"),
        "pins": _list(_record({"pin": TEXT, "net": TEXT, "state": _one_of("net", "unnamed", "nc", "none", "conflict")}), "its pins, as the design has them recorded")}),
    "LineLeft": _list(_record({"net": TEXT, "pins": _IDS})),
    "WirevizImport": _record({
        "format": _one_of("wireviz", "altium-wiring"), "version": TEXT, "document": _DOCUMENT, "issues": _ISSUES,
        "sourceMap": _said(ANY, "of a WireViz file: where each part of the design comes from in it"),
        "summary": _record(dict(_COUNTS, splices=WHOLE), optional=("splices",)),
        "detection": _is("Detection")}, optional=("sourceMap", "detection"), says="A design made of another program's file."),
    "WirevizExport": _record({
        "format": _one_of("wireviz"), "version": TEXT, "data": _said(ANY, "what the file holds, null where it was refused"),
        "text": _said({"type": ["string", "null"]}, "the file"), "complete": _said(YES_NO, "whether it holds all the design does"), "issues": _ISSUES,
        "summary": _record(dict(_COUNTS, bundles=WHOLE)),
        "mixed": _list(_record({"cable": TEXT, "sizes": _list(_record({"gauge": TEXT, "wires": _IDS}))}),
                       "cables whose wires differ in size, which a WireViz cable cannot")}),
    "Detection": _record({
        "format": {"type": ["string", "null"]}, "status": _one_of("supported", "unsupported", "refused"), "label": TEXT,
        "issues": _list(_is("PlainIssue"), "why it cannot be opened")},
        says="What a file is."),
    "Board": _record({
        "name": TEXT, "title": TEXT, "source": _said(ANY, "the file: {file, format, version, tool}"), "sources": _list(ANY, "all of them, where there are several"),
        "parts": _list(_record({"ref": TEXT, "connector": YES_NO, "pins": _list(_record({"pin": TEXT, "state": TEXT}, more=True))}, more=True))},
        optional=("sources",), more=True, says="A board: its parts, each with its pins and their nets (src/kabelschau/kicad.py read_board)."),
    "BoardRead": _record({
        "format": {"type": ["string", "null"]}, "board": _or_null(_is("Board"), "null where the file holds none"), "issues": _ISSUES,
        "summary": _record({"parts": WHOLE, "connectors": WHOLE, "nets": WHOLE}), "detection": _is("Detection")}, optional=("detection",)),
    "Housing": _record({
        "style": _said(TEXT, "the id of the model"), "model": TEXT, "maker": TEXT, "part": TEXT, "pincount": WHOLE,
        "basis": _list(TEXT, "why it is taken to mate"), "score": NUMBER}, says="A housing that mates a board connector."),
    "Plan": _record({
        "boards": _list(_is("Board")), "issues": _ISSUES,
        "parts": _list(_list(_record({"count": _said(WHOLE, "the pins a mating housing needs"), "housings": _list(_is("Housing"), "best first")})),
                       "for each board, for each of its parts")}, says="Boards put together, and what mates their connectors."),
    "Proposal": _record({
        "pairs": _list(_record({"a": TEXT, "b": TEXT, "net": TEXT, "other": _said(TEXT, "the name on b, where it differs"), "basis": TEXT}, optional=("other",))),
        "unclear": _list(ANY, "nets that fit each other in more than one way: {a, b, basis}"),
        "unmatched": _said(ANY, "pins that fit none: {a, b}")}, says="Wires between two board connectors, proposed by the names of their nets."),
    "BoardHarnessMade": _record({"format": {"type": ["string", "null"]}, "document": _DOCUMENT, "issues": _ISSUES}),
    "Added": _record({
        "format": {"type": ["string", "null"]}, "document": _DOCUMENT, "issues": _ISSUES,
        "added": _or_null(_record({"device": TEXT, "interface": TEXT, "connector": TEXT, "segment": TEXT, "wires": _IDS}), "what was made")}),
    "Comparison": _record({
        "boards": _list(_is("Board")), "devices": _list(ANY, "which board each device of the design is"),
        "interfaces": _list(ANY, "which connector of it each recorded one is"),
        "changes": _list(_record({"id": TEXT, "kind": TEXT, "message": TEXT, "wires": _WIRES, "options": _list(_one_of("keep", "accept", "follow")),
                                  "default": _one_of("keep", "accept")}, more=True)),
        "issues": _ISSUES, "ready": _said(YES_NO, "false while a choice is open"), "token": _said(TEXT, "names what was compared; `apply` takes it")},
        says="How boards differ from what a design recorded about them."),
    "Applied": _record({
        "format": {"type": ["string", "null"]}, "document": _DOCUMENT, "issues": _ISSUES,
        "applied": _list(TEXT, "the ids of the changes made"), "kept": _list(TEXT, "and of those left as recorded")}),
}
TYPES["Difference"] = _record({
    "name": TEXT, "before": _record({"revision": TEXT, "fingerprint": TEXT}), "after": _record({"revision": TEXT, "fingerprint": TEXT}),
    "same": _said(YES_NO, "nothing that decides what is made differs"), "wires": _list(_is("WireChange")), "tests": _list(_is("TestChange")),
    "items": _list(_is("ItemChange")), "bom": _list(_is("BomChange")), "before_mm": _said(NUMBER, "all wire cut before, in mm"),
    "after_mm": _said(NUMBER, "and now, in mm"), "issues": _ISSUES}, says="What a design changed against an earlier one.")
_COMPARED = dict(TYPES["Lines"]["properties"], changes=_list(_is("LineChange")), renamed=_list(_is("LineRenamed"), "lines that may only have another id now"),
                 open=_list(_is("Line"), "lines that are made, with a change that waits until something is settled"),
                 token=_said(TEXT, "names this comparison: `change` takes only what was chosen from it"))
TYPES["LinesCompared"] = _record(_COMPARED, says="What a list says of a design, and what has changed for the lines that are made.")
TYPES["LinesChanged"] = _record(dict(_COMPARED, edits=_list(_is("LineEdit")), make=_list(TEXT, "ids of the lines to make after that"),
                                     ways=_map(_IDS, "by wire, the runs it is to keep to then")), says="That, with the changes that were chosen.")
_NAMED = _record({"name": TEXT, "part_number": TEXT, "revision": TEXT, "fingerprint": TEXT})
TYPES["Changes"] = _record(dict(TYPES["Difference"]["properties"], before=_NAMED, after=_NAMED, pins=_list(_is("PinChange"))),
                           says="What a design changed, by its pins too.")


# ---- what is done ----
#
# Each operation imports what it alone needs, when it is first asked for. In the browser nothing is kept compiled, and
# the first report would otherwise wait for the drawings, the board readers and the rest: more code than its own.

def _kicad_read(p: dict, file) -> dict:
    """A board file. An Altium document also says what it is: a wiring diagram is a design, and is read as one."""
    if file is None:
        from .kicad import read_board
        return read_board(p["text"], p["name"])
    from . import altium
    found = altium.detect(file)
    if found["format"] == "altium-wiring":
        from .altium_wiring import import_wiring
        return dict(import_wiring(file, p["name"]), detection=found)
    return dict(altium.read_board(file, p["name"]), detection=found)


def _kicad_plan(p: dict, file) -> dict:
    from .kicad import combine, electrical_count, housings
    got = combine(p["boards"])
    got["parts"] = [[{"count": electrical_count(q), "housings": housings(q, p["styles"]) if q["pins"] else []} for q in b["parts"]]
                    for b in got["boards"]]
    return got


def _kicad_propose(p: dict, file) -> dict:
    from .kicad import propose_wires
    return propose_wires(p["a"], p["b"])


def _kicad_harness(p: dict, file) -> dict:
    from .kicad import board_harness
    return board_harness(p["spec"], p["styles"])


def _kicad_add(p: dict, file) -> dict:
    from .kicad import add_board
    return add_board(p["doc"], p["spec"], p["styles"])


def _kicad_compare(p: dict, file) -> dict:
    from .kicad import combine, compare
    got = combine(p["boards"])                      # links are to the boards as put together
    out = compare(p["doc"], got["boards"], p.get("links"), p["styles"])
    out["boards"], out["issues"] = got["boards"], got["issues"] + out["issues"]
    return out


def _kicad_apply(p: dict, file) -> dict:
    from .kicad import apply_update, combine
    return apply_update(p["doc"], combine(p["boards"])["boards"], p.get("links"), p.get("decisions"), p["styles"], p.get("token"))


def _soldered_list(p: dict, file) -> list:
    from .soldered import candidates
    return candidates(p["doc"])


def _soldered_convert(p: dict, file) -> dict:
    from .soldered import convert
    return convert(p["doc"], p["connectors"], p.get("at"), p.get("accept_loss") is True)


def _convert(p: dict, file) -> dict:
    from .convert import v1_to_v2
    return v1_to_v2(p["source"], name=p["name"])


def _import_wireviz(p: dict, file) -> dict:
    from .wireviz import import_wireviz
    return import_wireviz(p["text"], p["name"])


def _export_wireviz(p: dict, file) -> dict:
    from .wireviz import export_wireviz
    return export_wireviz(p["doc"], p.get("gauges"), p.get("accept_loss") is True)


def _pin_table(p: dict, file) -> dict:
    from .pintable import pin_table
    return pin_table(p["doc"], file, p["choices"])


def _connections_read(p: dict, file) -> dict:
    from .taking import read
    return read(p["doc"], p["list"], p["boards"], p["styles"], file)


def _connections_take(p: dict, file) -> dict:
    from .taking import take
    return take(p["doc"], p["list"], p["boards"], p["styles"], file)


def _connections_compare(p: dict, file) -> dict:
    from .taking import compare
    return compare(p["doc"], p["list"], p["boards"], p["styles"], file)


def _connections_change(p: dict, file) -> dict:
    from .taking import change
    return change(p["doc"], p["list"], p["boards"], p["styles"], file)


def _split(p: dict, file) -> list:
    from .assembly import split_networks
    return split_networks(p)


def _summary(p: list, file) -> dict:
    from .assembly import summarize
    return summarize(p)


def _compare(p: dict, file) -> dict:
    from .assembly import compare
    return compare(p["original"], p["members"])


def _changes(p: dict, file) -> dict:
    from .changes import changes
    return changes(p["before"], p["after"])


def _difference(p: dict, file) -> dict:
    from .changes import difference
    return difference(p["parent"], p["doc"])


def _draw(p: dict, file) -> str:
    from .drawing import draw
    return draw(Design(p["doc"]), p["date"], p["paper"], p["releases"])


def _sheets(p: dict, file) -> list:
    from .drawing import sheets
    return sheets(Design(p["doc"]), p["date"], p["paper"], p["releases"])


def _report(p: dict, file) -> dict:
    return Design(p).report()


def _review(p: dict, file) -> dict:
    from .revision import review
    return review(**p)


def _new_revision(p: dict, file) -> dict:
    from .revision import new_revision
    return new_revision(**p)


# ---- the table ----

def _op(does: str, run, payload: dict, result: dict, file: str = "", packages=()) -> dict:
    """``file``: whether a file goes with it, "needed", "taken" (or a text instead) or "" for none. ``packages``: what of
    Pyodide's own packages it needs, which the editor loads the first time."""
    return {"does": does, "run": run, "payload": payload, "result": result, "file": file, "packages": list(packages)}


_DRAWING = _record({
    "doc": _is("Doc"), "date": _said(TEXT, "printed in the title block unless the design gives one, \"\" for none"), "paper": _one_of("A3", "A4"),
    "releases": _list(ANY, "those kept beside the design, for its table of revisions")})
_SPEC = _record({}, more=True, says="which connectors, housings and wires (src/kabelschau/kicad.py board_harness and add_board)")
_LINKS = _said({"type": ["object", "null"]}, "which board a device is and which connector a recorded one: {devices, interfaces}")

_LISTED = _record({
    "doc": _is("Doc"), "boards": _BOARDS, "styles": _STYLES,
    "list": _record({
        "name": _said(TEXT, "of the file"), "delimiter": TEXT, "heading": _said(WHOLE, "the line that has the headings"),
        "columns": _map(WHOLE, "which column has what, from 0: {id: 0, from_board: 1}"),
        "ties": _map(ANY, "by the name of a board in the list: the name of its file, {device: id} for a board of the design, or null for one without a file"),
        "insulation": _map({"type": ["number", "null"]}, "by size of the wire, such as 28 AWG: the diameter over its insulation in mm, null to forget it"),
        "remove": _list(TEXT, "ids of lines the list no longer has, to take out of the design"),
        "settle": _map(ANY, "by the id of a line that waits, what a person settled of it: {pins: \"1-4, 2-3\", from: a connector model, to: another}, or null for nothing any more"),
        "make": _said({}, "true to make every line that is certain into a cable, or a list of ids"),
        "last": _map(ANY, "by its prefix, the highest number an id had that is no longer in the design: {W: 12}"),
        "renamed": _map(TEXT, "by the new id of a line, the one it was made under"),
        "choose": _said({}, "true for every change that is offered, or by the id of a change take or keep"),
        "token": _said(TEXT, "that of the comparison they were chosen from"),
        "ways": _map(_IDS, "by wire, the runs it is to keep to")},
        optional=("name", "delimiter", "heading", "columns", "ties", "insulation", "remove", "settle", "make", "last", "renamed", "choose", "token", "ways"),
        says="what is known of the list; its file, or the pasted cells, go with it. Without a file the list the design has is looked at again")})

OPERATIONS = {
    "report": _op("Check a design and work out everything that follows from it.", _report, _is("Doc"), _is("Report")),
    "draw": _op("The manufacturing drawing in one SVG, its sheets one below the other.", _draw, _DRAWING, TEXT),
    "sheets": _op("The manufacturing drawing sheet by sheet.", _sheets, _DRAWING, _list(_is("DrawingSheet"))),
    "convert": _op("A design in the file format 1 as one in format 2.", _convert,
                   _record({"source": _record({}, more=True, says="what the file holds"), "name": TEXT}), _is("Doc")),
    "import-wireviz": _op("A WireViz file as a design.", _import_wireviz, _record({"text": _said(TEXT, "the file"), "name": TEXT}),
                          _is("WirevizImport"), packages=("pyyaml",)),
    "export-wireviz": _op("A design as a WireViz file, with what that leaves out.", _export_wireviz, _record({
        "doc": _is("Doc"), "gauges": _map(TEXT, "by cable whose wires differ in size: the one to write it with"),
        "accept_loss": _said(YES_NO, "a person has seen what is lost")}, optional=("gauges", "accept_loss")), _is("WirevizExport"), packages=("pyyaml",)),
    "split": _op("Each network of a design as a project of its own.", _split, _is("Doc"), _list(_is("Doc"))),
    "summary": _op("Network projects of one system, added up.", _summary, _list(_is("Doc"), "the projects, one for each network"), _is("Summary")),
    "compare": _op("What network projects changed against the design they were split from.", _compare,
                   _record({"original": _is("Doc"), "members": _list(_is("Doc"))}), _is("Diff")),
    "difference": _op("What a design changed against the release it was made from.", _difference, _record({"parent": _is("Doc"), "doc": _is("Doc")}),
                      _is("Difference")),
    "changes": _op("The same between any two designs, with what became of each pin.", _changes, _record({"before": _is("Doc"), "after": _is("Doc")}),
                   _is("Changes")),
    "review": _op("Record that a person has reviewed the design as it is. Only for that person: a program must not ask for it by itself.", _review, _record({
        "doc": _is("Doc"), "by": _said(TEXT, "who"), "why": _said(TEXT, "why it is right"), "date": _said(TEXT, "2026-12-23")}, optional=("date",)),
        _is("Made")),
    "new-revision": _op("A release as a new draft with the next revision.", _new_revision, _record({
        "doc": _said(_is("Doc"), "the design of the release"), "parent": _said(_record({"source_sha256": TEXT, "package_sha256": TEXT},
                                                                        optional=("source_sha256", "package_sha256")), "the checksums of its files, one or both"),
        "taken": _list(TEXT, "revisions there are already")}, optional=("taken",)), _is("Made")),
    "pin-table": _op("Read a CSV file with a row for each pin, and say what it changes in the design.", _pin_table, _record({
        "doc": _is("Doc"), "choices": _said({"type": ["object", "null"]}, "what a person says instead of what is found out: {delimiter, heading, columns, connector, unit}")}),
        _is("PinTablePlan"), file="needed"),
    "connections": {"does": "A list of the cables of a system: a row for each, from one board connector to another.", "actions": {
        "read": _op("What the list says, which of its lines are certain, and why the others wait. Nothing is changed.", _connections_read, _LISTED,
                    _is("Lines"), file="taken"),
        "take": _op("The design with the list and the boards it names, and with a cable for each line that `make` asks for.", _connections_take, _LISTED, _is("Lines"), file="taken"),
        "compare": _op("What the list says, and what of it is not as it was made any more.", _connections_compare, _LISTED, _is("LinesCompared"), file="taken"),
        "change": _op("The rows as they are to be with the changes that were chosen, and what is to be done to the design for them.", _connections_change, _LISTED,
                      _is("LinesChanged"), file="taken")}},
    "soldered": {"does": "Connectors with one pin that are soldered wire ends in truth.", "actions": {
        "list": _op("Those that may be.", _soldered_list, _record({"doc": _is("Doc")}), _list(_is("Candidate"))),
        "convert": _op("Those chosen written as soldered ends.", _soldered_convert, _record({
            "doc": _is("Doc"), "connectors": _IDS, "at": _said({"type": ["object", "null"]}, "by connector: the point its end is drawn at, [x, y]"),
            "accept_loss": _said(YES_NO, "confirmations that no longer hold may lapse")}, optional=("at", "accept_loss")), _is("Soldered"))}},
    "kicad": {"does": "Boards read from KiCad or Altium, and harnesses made of them.", "actions": {
        "read": _op("Read a board, as a text or, for an Altium document, as its file. An Altium wiring diagram gives a design.", _kicad_read,
                    _record({"name": _said(TEXT, "of the file"), "text": TEXT}, optional=("text",)),
                    {"anyOf": [_is("BoardRead"), _is("WirevizImport")]}, file="taken"),
        "plan": _op("Put the files of one board together, and find the housings that mate each part.", _kicad_plan,
                    _record({"boards": _BOARDS, "styles": _STYLES}), _is("Plan")),
        "propose": _op("Propose wires between two parts.", _kicad_propose, _record({"a": _said(ANY, "a part of a board"), "b": _said(ANY, "another")}),
                       _is("Proposal")),
        "harness": _op("A harness between two board connectors.", _kicad_harness, _record({"spec": _SPEC, "styles": _STYLES}), _is("BoardHarnessMade")),
        "add": _op("One more board connector in a design.", _kicad_add, _record({"doc": _is("Doc"), "spec": _SPEC, "styles": _STYLES}), _is("Added")),
        "compare": _op("Revised boards against what a design recorded of them. Nothing is changed.", _kicad_compare,
                       _record({"doc": _is("Doc"), "boards": _BOARDS, "links": _LINKS, "styles": _STYLES}, optional=("links",)), _is("Comparison")),
        "apply": _op("The design with the changes chosen.", _kicad_apply, _record({
            "doc": _is("Doc"), "boards": _BOARDS, "links": _LINKS, "decisions": _said({"type": ["object", "null"]}, "by change: keep, accept or follow"),
            "styles": _STYLES, "token": _said({"type": ["string", "null"]}, "of the comparison these were chosen in")},
            optional=("links", "decisions", "token")), _is("Applied"))}},
}


def _entry(op: str, payload) -> dict:
    it = OPERATIONS.get(op)
    if it is None:
        raise ValueError("The engine has no operation %r. It has %s." % (op, ", ".join(OPERATIONS)))
    if "actions" not in it:
        return it
    action = payload.get("action") if isinstance(payload, dict) else None
    if action not in it["actions"]:
        raise ValueError("%s has no action %r. It has %s." % (op, action, ", ".join(it["actions"])))
    return it["actions"][action]


def packages(op: str) -> str:
    """The packages an operation needs, as a JSON list; none for one there is not, as :func:`ask` says so."""
    it = OPERATIONS.get(op) or {}
    return json.dumps(sorted({p for one in [it, *it.get("actions", {}).values()] for p in one.get("packages", ())}))


def ask(op: str, payload: str, file=None) -> str:
    """The answer of an operation to a payload, both JSON. ``file``: bytes, or the array of them that the browser has."""
    data = json.loads(payload)
    if file is not None and not isinstance(file, (bytes, bytearray)):
        file = file.to_bytes()
    return json.dumps(_entry(op, data)["run"](data, file))
