"""Read a pin table (CSV) against a design: which wire each of its rows is, and what it says of it.

A pin table lists the pins of a connector, or of several, with what is on them: signal, colour, size and
where the wire goes. :func:`pin_table` reads one and says, row by row, what it would add or change and
which rows it does not take and why. It changes nothing: ``edits`` is what the editor then does
(``takePinTable`` in web/src/pinTable.ts), as one step.

A cell is text. Nothing in it is run, looked up or fetched, a formula neither: ``=A1`` is a signal of that
name. Nothing is guessed either: a size without a unit, a colour that could be two and a pin the
connector does not have leave the row out, with the reason.
"""
from __future__ import annotations

import re

from .cells import DASH as _DASH, DELIMITERS, gauge, gauge_unit, issue as _issue, key as _key, read_table as _read_table
from .design import Design
from .values import _NUMBER, COLOR_CODES

ROLES = ("connector", "pin", "signal", "color", "gauge", "to_connector", "to")

# What a heading says, in English or German, without its spaces, marks and unit.
_HEADINGS = {
    "pin": "pin pins pinno pinnr pinnumber pinnummer frompin vonpin cavity contact contactno position pos kontakt kontaktnr kammer klemme",
    "signal": "signal signalname net netname netz netzname function funktion bezeichnung signalbezeichnung",
    "color": "color colour wirecolor wirecolour colorcode colourcode farbe aderfarbe adernfarbe litzenfarbe farbcode",
    "gauge": "gauge wiregauge size wiresize awg mm2 crosssection wirecrosssection querschnitt aderquerschnitt leiterquerschnitt",
    "to": "goesto connectedto farend topin destinationpin targetpin remotepin gehtzu gehtnach zielpin nachpin gegenpin",
    "to_connector": "toconnector destinationconnector targetconnector remoteconnector zielstecker nachstecker",
    "connector": "connector conn plug refdes fromconnector stecker steckverbinder vonstecker",
    "from any": "from fromend von",         # an end: a pin, or the connector where the pins have a column of their own
    "to any": "to toend destination target nach ziel",
}
_HEADINGS = {word: role for role, words in _HEADINGS.items() for word in words.split()}

_COLORS = {
    "BK": "black schwarz sw", "WH": "white weiss ws", "GY": "grey gray grau", "PK": "pink rosa rs", "RD": "red rot rt",
    "OG": "orange or", "YE": "yellow gelb ge", "GN": "green grün gruen", "TQ": "turquoise türkis tuerkis tk", "BU": "blue blau",
    "VT": "violet purple violett lila vi", "BN": "brown braun br", "OL": "olive oliv", "LB": "lightblue hellblau", "BG": "beige",
    "IV": "ivory elfenbein", "SL": "slate schiefer", "CU": "copper kupfer", "SN": "tin zinn", "SR": "silver silber", "GD": "gold",
}
_COLORS = {word: code for code, words in _COLORS.items() for word in words.split()}
_COLORS.update({c.lower(): c for c in COLOR_CODES})
_TWO_COLORS = {"bl": "blue or black", "gr": "grey or green"}


# ---- the columns ----------------------------------------------------------------------------------------

def _role(heading: str) -> str:
    bare = _key(re.sub(r"\(.*?\)|\[.*?\]", " ", heading))
    without = re.sub(r"(in)?(awg|mm2|qmm)$", "", bare)
    return next((_HEADINGS[k] for k in (bare, without, _key(heading)) if k in _HEADINGS), "")


def _roles(cells) -> list:
    """The role of each column by its heading, each role once: a second connector or pin is the far end's."""
    said, out = [_role(c) for c in cells], []
    for r in said:
        if r == "from any":
            r = "connector" if "pin" in said else "pin"
        elif r == "to any":
            r = "to_connector" if "to" in said or said.count("pin") > 1 else "to"
        if r in out:
            r = {"connector": "to_connector", "pin": "to"}.get(r, "")
        out.append("" if r in out else r)
    return out


def read_table(data, delimiter: str = "", heading: int | None = None) -> dict:
    """A CSV file as a table (cells.read_table), its columns by what a pin table has."""
    return _read_table(data, _roles, gauge_unit, lambda known: len(known) > 1 or "pin" in known, "a pin table", delimiter, heading)


# ---- what a cell says --------------------------------------------------------------------------------------

def color(text: str) -> tuple:
    """``(code, reason)``: ``RD``, ``RD/WH`` or a hex colour, or why it is none."""
    if text.startswith("#"):
        return (text, "") if re.fullmatch(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})", text) else ("", "%s is no hex colour" % text)
    codes = []
    for part in re.split(r"\s*[/:+\-–]\s*", text.casefold()):
        for word in [part.replace(" ", "")] if part.replace(" ", "") in _COLORS else part.split() or [""]:
            two = {(_COLORS[word[:i]], _COLORS[word[i:]]) for i in range(2, len(word) - 1)       # RDWH, gnge, grüngelb
                   if word[:i] in _COLORS and word[i:] in _COLORS}
            if word in _COLORS:
                codes.append(_COLORS[word])
            elif word in _TWO_COLORS:
                return "", "the colour %s could be %s" % (text, _TWO_COLORS[word])
            elif len(two) == 1:
                codes += two.pop()
            else:
                return "", "the colour %s is not known" % text
    return "/".join(codes), ""


class _Ends:
    """What a table calls the connectors and pins of a design."""

    def __init__(self, design: Design):
        self.d = design
        self.names: dict = {}
        for cid, c in design.connectors.items():
            for name in {cid.casefold(), str(c.get("label") or "").strip().casefold()} - {""}:
                self.names.setdefault(name, []).append(cid)
        self.used = {e["key"] for w in design.wires for e in (w["_from"], w["_to"])}

    def connector(self, text: str) -> tuple:
        """``(id, reason)`` of a connector by its id, or by its id or label in any case where one has it."""
        found = [text] if text in self.d.connectors else self.names.get(text.casefold(), [])
        return (found[0], "") if len(found) == 1 else ("", "%s could be %s" % (text, " or ".join(found)) if found
                                                       else "%s is no connector of the design" % text)

    def pin(self, cid: str, text: str) -> tuple:
        """``(key, reason)`` of a pin of a connector. Excel makes 1.0 or 1,0 of a pin 1."""
        d, whole = self.d, re.fullmatch(r"(?:pin\s*)?([0-9]+)(?:[.,]0+)?", text, re.I)
        text = whole.group(1) if whole else text
        found = d.cavities(cid, text)
        if len(found) > 1:
            return "", "pin %s of %s could be cavity %s: the name is given to more than one" % (text, cid, " or ".join(map(str, found)))
        pin, count = d.cavity(cid, text), d.pincount(cid)
        key = "%s.%s" % (cid, pin)
        if key in self.used:
            return key, ""
        number = _NUMBER.fullmatch(pin)
        if not pin or "." in pin or (count and not (1 <= int(pin) <= count if number else pin in d.pin_names(cid))):
            names = d.pin_names(cid)
            return "", "%s has no pin %s%s" % (cid, text, "" if not names else " (it has pins 1 to %d)" % count
                                               if names == [str(i + 1) for i in range(count)] else " (it has pins %s)" % ", ".join(names))
        return key, ""

    def end(self, text: str) -> tuple:
        """``(key, reason)`` of a whole end: ``J2.1``, also written J2:1, J2-1 or J2 1, a splice or a loose end."""
        if text in self.d.splices or text in self.d.loose_ends:
            return text, ""
        whole = "%s is a connector, and no pin of it is given" % text
        if text in self.d.connectors:               # CDH-1 is that connector, not pin 1 of a CDH
            return "", whole
        cuts = [(text[:m.start()], text[m.end():]) for m in re.finditer(r"\s*[.:/\-\s]\s*(?:pin\s*)?", text, re.I)]
        cuts = [(self.connector(a)[0], b) for a, b in cuts if a and b]
        tried = [self.pin(cid, b) for cid, b in cuts if cid]
        keys = list(dict.fromkeys(k for k, _ in tried if k))
        if len(keys) == 1:
            return keys[0], ""
        if keys:
            return "", "%s could be %s" % (text, " or ".join(keys))
        if tried:
            return "", tried[0][1]
        return "", whole if self.connector(text)[0] \
            else "%s is no pin, splice or loose end of the design" % text


# ---- the rows against the design --------------------------------------------------------------------------

def _same(field: str, a, b) -> bool:
    """Whether a wire says this already: a colour by its code, a size as a number."""
    if a in (None, ""):
        return False
    if field == "color":
        return (color(str(a).strip())[0] or str(a)) == b
    try:
        return float(a) == float(b) if field in ("awg", "mm2") else str(a) == str(b)
    except (TypeError, ValueError):
        return False


def plan(doc: dict, table: dict, columns: dict | None = None, connector: str = "", unit: str = "") -> dict:
    """What the rows of a table (:func:`read_table`) say of a design: ``{columns, rows, skipped, edits, issues}``.

    ``columns`` is which column has what (``{"pin": 0, "signal": 2}``, by ``ROLES``; as the headings say if
    not given), ``connector`` the one the pins are of where the table does not say, ``unit`` that of a size
    without one (``awg`` or ``mm2``).

    ``rows``, one for each row taken: its ``line``, what it ``does`` (``add`` a wire, ``change`` one, or
    nothing as the design says it already, ``same``), the ``wire`` if there is one, ``from``, ``to``, what is
    ``set`` and what that ``was``, and ``notes``. ``skipped``, each row not taken: ``line``, ``code``,
    ``reason``, ``cells``. ``edits``: ``{add: [wire without id], change: [{wire, set, drop}], runs: [[a, b]]}``."""
    out = {"columns": {}, "rows": [], "skipped": [], "edits": {"add": [], "change": [], "runs": []}, "issues": []}
    heads = table["columns"]
    if columns is None:
        columns = {c["role"]: i for i, c in enumerate(heads) if c["role"]}
    good = lambda i: isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(heads)       # noqa: E731
    if not (isinstance(columns, dict) and all(r in ROLES and good(i) for r, i in columns.items())
            and len(set(columns.values())) == len(columns)) or unit not in ("", "awg", "mm2"):
        out["issues"].append(_issue("bad-choice", "Each column can be one thing: %s." % ", ".join(ROLES)))
        return out
    out["columns"] = columns
    if not table["rows"]:
        return out
    d = Design(doc)
    ends = _Ends(d)
    if connector and connector not in d.connectors:
        out["issues"].append(_issue("unknown-connector", "%s is no connector of the design." % connector))
        return out
    if "pin" not in columns:
        out["issues"].append(_issue("no-pin-column", "Say which column has the pins."))
        return out
    if not connector and "connector" not in columns:
        pins = [r["cells"][columns["pin"]] for r in table["rows"] if r["line"] > table["heading"] and len(r["cells"]) > columns["pin"]]
        if not any(ends.end(p)[0] for p in pins):       # 1, 2, 3: of which connector is a person's to say
            out["issues"].append(_issue("no-connector", "Say which connector these are the pins of: the table names none."))
            return out
    unit = unit or (heads[columns["gauge"]]["unit"] if "gauge" in columns else "")
    width = len(next((r["cells"] for r in table["rows"] if r["line"] == table["heading"]), heads))

    def skip(row, code, reason):
        out["skipped"].append({"line": row["line"], "code": code, "reason": reason, "cells": row["cells"]})

    # first which wire each row is, for a wire the table lists is not in the way of another it lists
    read = []
    for row in table["rows"]:
        if row["line"] <= table["heading"]:
            if row["line"] < table["heading"]:
                skip(row, "above-heading", "it is above the heading")
            continue
        cells = row["cells"]
        if any(cells[width:]):
            skip(row, "too-many-cells", "it has %d cells and the heading %d: a cell with a %s in it has to be in quotes" % (
                len(cells), width, DELIMITERS.get(table["delimiter"], table["delimiter"])))
            continue
        said = {r: "" if i >= len(cells) or cells[i] in _DASH else cells[i] for r, i in columns.items()}
        at, why = _near(ends, said, connector)
        if not at:
            skip(row, *why)
            continue
        to, why = _far(ends, said)
        if why:
            skip(row, *why)
            continue
        read.append((row, said, at, to))
    listed = {frozenset((at, to)) for _, _, at, to in read if to}

    on: dict = {}                               # the wires on each end, as the design has them
    for w in d.wires:
        for e in {w["_from"]["key"], w["_to"]["key"]}:
            on.setdefault(e, []).append(w)
    pair = lambda w: frozenset((w["_from"]["key"], w["_to"]["key"]))       # noqa: E731
    runs = _Runs(d)
    lines: dict = {}                            # the line that already spoke for a wire, by its ends
    for row, said, at, to in read:
        size, why = gauge(said["gauge"], unit) if said.get("gauge") else ({}, "")
        if why:
            skip(row, "bad-gauge", why)
            continue
        code, why = color(said["color"]) if said.get("color") else ("", "")
        if why:
            skip(row, "bad-color", why)
            continue
        if at == to:
            skip(row, "same-end", "both ends are %s" % at)
            continue
        given = dict({k: v for k, v in (("signal", said.get("signal")), ("color", code)) if v}, **size)
        wires = [w for w in on.get(at, []) if to is None or pair(w) == {at, to}]
        name = "%s to %s" % (at, to) if to else at
        if to is None and not wires:
            skip(row, "no-wire", "%s has no wire, and the row does not say where one goes" % at)
        elif len(wires) > 1:
            skip(row, "several-wires", "%s: wires %s are there, and the row does not say which it is" % (name, ", ".join(w["id"] for w in wires)))
        elif wires and pair(wires[0]) in lines or frozenset((at, to)) in lines:
            skip(row, "repeated", "line %d is the same wire" % lines[pair(wires[0]) if wires else frozenset((at, to))])
        elif wires:
            w = wires[0]
            lines[pair(w)] = row["line"]
            new = {k: v for k, v in given.items() if not _same(k, w.get(k), v)}
            drop = [k for k in ("awg", "mm2") if size and k not in size and w.get(k) not in (None, "")]
            out["rows"].append({"line": row["line"], "does": "change" if new or drop else "same", "wire": w["id"], "from": w["_from"]["key"],
                                "to": w["_to"]["key"], "set": new, "was": {k: w.get(k) for k in [*new, *drop] if w.get(k) not in (None, "")},
                                "notes": []})
            if new or drop:
                out["edits"]["change"].append({"wire": w["id"], "set": new, "drop": drop})
        else:
            other = next((w for w in on.get(at, []) if pair(w) not in listed), None)
            if other:
                skip(row, "already-wired", "%s has wire %s, to %s, which the table does not list" % (
                    at, other["id"], next(iter(pair(other) - {at}), at)))
                continue
            loose = next((e for e in (at, to) if e in d.loose_ends and (on.get(e) or any(e in pr for pr in lines))), None)
            if loose:
                skip(row, "already-wired", "the loose end %s has its wire" % loose)
                continue
            lines[frozenset((at, to))] = row["line"]
            there = [w["id"] for w in on.get(to, []) if pair(w) not in listed]
            out["rows"].append({"line": row["line"], "does": "add", "wire": "", "from": at, "to": to, "set": given, "was": {},
                                "notes": (["%s has wire %s too" % (to, ", ".join(there))] if there else []) + runs.join(at, to)})
            out["edits"]["add"].append(dict({"from": at, "to": to}, **given))
    out["edits"]["runs"] = runs.added
    out["skipped"].sort(key=lambda r: r["line"])
    return out


def _near(ends: _Ends, said: dict, connector: str) -> tuple:
    """``(key, (code, reason))`` of the pin a row is of."""
    pin, cid = said["pin"], connector
    if not pin:
        return "", ("no-pin", "it names no pin")
    if said.get("connector"):
        cid, why = ends.connector(said["connector"])
        if not cid:
            return "", ("unknown-connector", why)
    key, why = ends.pin(cid, pin) if cid else ends.end(pin)
    if not key and cid and ends.end(pin)[0]:            # the whole end is in the pin's cell: J1.3
        key = ends.end(pin)[0]
        cid = key.rsplit(".", 1)[0]
    if key and connector and cid != connector:
        return "", ("other-connector", "it is of %s, not of %s" % (cid, connector))
    return key, None if key else ("unknown-pin", why)


def _far(ends: _Ends, said: dict) -> tuple:
    """``(key, (code, reason))`` of where a row goes: no key and no reason where it does not say."""
    to, conn = said.get("to") or "", said.get("to_connector") or ""
    if to.casefold() in ("nc", "n.c.", "n/c", "n/a"):
        to = ""
    if not to and not conn:
        return None, None
    if not conn:
        key, why = ends.end(to)
    elif not to:
        key, why = ends.end(conn)
    else:
        cid, why = ends.connector(conn)
        key, why = ends.pin(cid, to) if cid else ("", why)
    return (key, None) if key else (None, ("unknown-end", why))


class _Runs:
    """Whether a run of the harness joins two ends, and the run to add where one of them has none yet. A new
    run to a place no other reaches changes the way of no wire; where both have runs it could, so it is the
    person's to draw."""

    def __init__(self, design: Design):
        self.d, self.added = design, []
        self.group = {n: n for n in design.nodes}
        self.bare = set(design.nodes)
        for s in design.segments:
            self._link(*s["between"])

    def _top(self, n):
        while self.group[n] != n:
            n = self.group[n]
        return n

    def _link(self, a, b):
        self.group[self._top(a)] = self._top(b)
        self.bare -= {a, b}

    def _node(self, key: str) -> str:
        it = self.d.splices.get(key) or self.d.loose_ends.get(key)
        return it["at"] if it else key.rsplit(".", 1)[0]

    def join(self, a: str, b: str) -> list:
        """What a person should know of the way between two ends."""
        a, b = self._node(a), self._node(b)
        if self._top(a) == self._top(b):
            return []
        if not {a, b} & self.bare:
            return ["no run joins %s and %s: draw one" % (a, b)]
        self._link(a, b)
        self.added.append([a, b])
        return ["a run from %s to %s is added; measure it" % (a, b)]


def pin_table(doc: dict, data, choices: dict | None = None) -> dict:
    """``{table, plan}``: a CSV file (its bytes) read, and what it says of a design. ``choices`` is what a
    person said instead of what was found out: ``{delimiter, heading, columns, connector, unit}``."""
    c = choices or {}
    table = read_table(data, c.get("delimiter") or "", c.get("heading"))
    return {"table": table, "plan": plan(doc, table, c.get("columns"), c.get("connector") or "", c.get("unit") or "")}
