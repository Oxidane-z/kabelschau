"""A table of text cells: a CSV file, or cells pasted from a spreadsheet. Which columns it has is for whoever reads it
(pintable.py, connections.py): they say what a heading means, and this finds the row that has the headings.

A cell is text. Nothing in it is run, looked up or fetched, a formula neither: ``=A1`` is the text ``=A1``.
"""
from __future__ import annotations

import csv
import io
import re
import unicodedata

MAX_ROWS, HEADING_IN = 5000, 10             # rows of a table, and how far down its heading is looked for
DASH = ("-", "–", "—")                      # a cell that says there is nothing
DELIMITERS = {";": "semicolon", "\t": "tab", ",": "comma"}


def issue(code: str, message: str, level: str = "error", refs=()) -> dict:
    return {"level": level, "code": code, "where": "", "message": message, "refs": list(refs)}


# ---- the file as rows of cells ---------------------------------------------------------------------------

def _decode(data: bytes) -> tuple:
    """``(text, encoding, issues)``; the text is None for a file that is none."""
    for mark, name in ((b"\xef\xbb\xbf", "utf-8-sig"), (b"\xff\xfe", "utf-16"), (b"\xfe\xff", "utf-16")):
        if data.startswith(mark):
            try:
                return data.decode(name), name.replace("-sig", ""), []
            except UnicodeDecodeError:
                return None, "", [issue("not-text", "The file says it is %s text, and is not." % name.replace("-sig", "").upper())]
    if data.startswith((b"PK\x03\x04", b"\xd0\xcf\x11\xe0")):
        return None, "", [issue("not-text", "This is a workbook, not a CSV file. In Excel, save it as CSV (File > Save As, CSV UTF-8).")]
    if b"\0" in data:
        return None, "", [issue("not-text", "The file is not text.")]
    try:
        return data.decode("utf-8"), "utf-8", []
    except UnicodeDecodeError:
        return data.decode("cp1252", "replace"), "windows-1252", [issue(
            "encoding", "The file is not UTF-8, and is read as Windows-1252, as Excel writes a plain CSV. Check letters with accents.", "warning")]


def _rows(text: str, delimiter: str, strict: bool = True, most: int = MAX_ROWS + HEADING_IN):
    """The rows with something in them, as ``{line, cells}``: the line each starts on, and its cells
    without spaces around them. Raises ValueError, which says the line."""
    out, start = [], 1
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=strict)
    while True:
        try:
            cells = [" ".join(c.split()) for c in next(reader)]
        except StopIteration:
            break
        except csv.Error as e:
            raise ValueError("line %d: %s" % (start, e)) from None
        if any(cells):
            out.append({"line": start, "cells": cells})
        start = reader.line_num + 1
        if len(out) > most:
            break
    return out


def key(heading: str) -> str:
    """A heading as it is compared: its letters and digits alone, in small letters."""
    return "".join(ch for ch in unicodedata.normalize("NFKC", heading).casefold() if ch.isalnum())


def _sniff(text: str, roles) -> str:
    """The delimiter whose rows have the most known headings, then the most columns throughout."""
    def score(d):
        try:
            rows = _rows(text[:20000], d, strict=False, most=30)
        except ValueError:
            return 0, 0
        widths = [len(r["cells"]) for r in rows]
        usual = max(set(widths), key=lambda n: (widths.count(n), n), default=1)
        heads = max((sum(1 for r in roles(r["cells"]) if r) for r in rows[:HEADING_IN]), default=0)
        return (heads if usual > 1 else 0), (usual - 1) * widths.count(usual) / max(len(rows), 1)
    return max(DELIMITERS, key=score)          # the first of equals


def read_table(data, roles, unit, sure, what: str, delimiter: str = "", heading: int | None = None) -> dict:
    """A CSV file as a table: ``{encoding, delimiter, heading, rows, columns, issues}``. ``rows`` are
    ``{line, cells}``, empty ones left out; ``heading`` is the line of the heading, 0 for none; ``columns``
    are ``{heading, role, unit}``. The delimiter and heading are found out where they are not given.

    ``roles(cells)`` says what each column holds by its heading ("" for one it does not know), ``unit(heading)`` the
    unit a heading gives, ``sure(roles)`` whether a row with these is the heading, and ``what`` the table is called."""
    text, encoding, issues = _decode(data) if isinstance(data, (bytes, bytearray)) else (str(data).lstrip("\ufeff"), "", [])
    out = {"encoding": encoding, "delimiter": delimiter, "heading": 0, "rows": [], "columns": [], "issues": issues}
    if text is None:
        return out
    said = re.match(r"sep=(.)[ \t]*(?:\r\n|\r|\n|$)", text)          # as Excel writes and reads it
    if said:
        delimiter = delimiter or said.group(1)
    if delimiter and (len(delimiter) != 1 or delimiter in '"\r\n'):
        issues.append(issue("bad-choice", "A delimiter is one character: a comma, a semicolon or a tab."))
        return out
    out["delimiter"] = delimiter = delimiter or _sniff(text, roles)
    try:
        rows = _rows(text, delimiter)
    except ValueError as e:
        issues.append(issue("bad-csv", "The file cannot be read as CSV, %s. A quote inside a quoted cell is written twice." % e))
        return out
    if said:
        rows = [r for r in rows if r["line"] != 1]
    if len(rows) > MAX_ROWS:
        issues.append(issue("too-long", "The file has more than %d rows: it is not %s." % (MAX_ROWS, what)))
        return out
    if not rows:
        issues.append(issue("empty-file", "The file has no rows."))
        return out
    out["rows"] = rows
    if heading is None:                         # the row with the most known headings
        known = [set(roles(row["cells"])) - {""} for row in rows[:HEADING_IN]]
        best = max(known, key=len)
        heading = rows[known.index(best)]["line"] if sure(best) else 0
    head = next((r["cells"] for r in rows if heading and r["line"] == heading), [])
    if heading and not head:
        issues.append(issue("bad-choice", "Line %s has no heading: it is empty, or not the start of a row." % heading))
        heading = 0
    out["heading"] = heading
    width = max(len(r["cells"]) for r in rows if r["line"] >= heading)
    head = head + [""] * (width - len(head))
    out["columns"] = [{"heading": h, "role": r, "unit": unit(h)} for h, r in zip(head, roles(head))]
    return out


# ---- what a cell says --------------------------------------------------------------------------------------

def gauge(text: str, unit: str = "") -> tuple:
    """``({awg: 26} or {mm2: 0.5}, reason)``. The unit in the cell counts before that of its column; a comma
    is a decimal point, as Excel writes it in German."""
    t = unicodedata.normalize("NFKC", text).casefold().replace("mm^2", "mm2").replace("qmm", "mm2")
    m = re.fullmatch(r"(awg)?\s*([0-9]+(?:[.,][0-9]+)?)\s*(awg|mm2)?", t)
    if not m or (m.group(1) and m.group(3) == "mm2"):
        return {}, "the size %s is not one number in AWG or mm²" % text
    unit, n = m.group(1) or m.group(3) or unit, float(m.group(2).replace(",", "."))
    if not unit:
        return {}, "the size %s has no unit: say whether the column is in AWG or mm²" % text
    if unit == "awg" and not (n == int(n) and 0 <= n <= 50):
        return {}, "%s is no AWG size, a whole number from 0 to 50" % text
    if unit == "mm2" and not 0 < n <= 500:
        return {}, "%s mm² is no cross-section of a wire" % text
    return {unit: int(n) if n == int(n) else n}, ""


def gauge_unit(heading: str) -> str:
    """The unit a heading gives its sizes: a cross-section is in mm². Nothing where it names both, or neither."""
    t = key(heading)
    awg, mm2 = "awg" in t, any(x in t for x in ("mm2", "qmm", "querschnitt", "crosssection"))
    return "" if awg == mm2 else "awg" if awg else "mm2"
