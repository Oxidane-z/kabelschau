"""A list of connections: a row for each cable of a system, saying which connector of which board it joins to which.

:func:`read` takes such a list from a CSV file or from cells pasted from a spreadsheet; lines.py says of each row
whether it can be made, and taking.py puts the list and its boards into a design, which keeps it in its section
``connections`` (docs/format-v2.md). making.py makes the certain ones into cables.

A cell is text: nothing in it is run or looked up. Nothing is guessed: a number without a unit, a word that could mean
two things and an id that is there twice are not taken. What such a cell said is kept (``unread``), so that the line
can say why at any time. An empty cell is not given, and never filled in.
"""
from __future__ import annotations

import re
import unicodedata

from . import wiretypes
from .cells import DASH, DELIMITERS, gauge, gauge_unit, issue, key, read_table
from .values import _fmt_len, _num, _number, size_text

# ---- the columns: what each holds, and what its heading may say -------------------------------------------
#
# To take another heading, add a word: as cells.key makes it, small letters and digits only, without its unit. ``any``
# is said of both ends alike: the first such column is of the end a cable comes from, the second of the other.

COLUMNS = {
    "id": "id cable cableid cableno cablename cablenumber line no name kabel kabelid kabelnr kabelnummer kabelname nr leitung leitungsnr bezeichnung",
    "from_board": "fromboard fromdevice fromunit boarda vonplatine vonboard vongerät vongeraet platinea",
    "from_connector": "fromconnector fromplug connectora vonstecker vonsteckverbinder vonbuchse steckera",
    "to_board": "toboard todevice tounit boardb nachplatine nachboard nachgerät nachgeraet zuplatine platineb",
    "to_connector": "toconnector toplug connectorb nachstecker nachsteckverbinder nachbuchse zustecker steckerb",
    "from": "from fromend enda von",             # both in one cell, fc.J3; the board alone where the connector has a column
    "to": "to toend endb nach",
    "any_board": "board device unit platine gerät geraet",
    "any_connector": "connector plug refdes stecker steckverbinder buchse",
    "kind": "kind cablekind art kabelart ausführung ausfuehrung",
    "gauge": "gauge wiregauge size wiresize awg mm2 crosssection wirecrosssection querschnitt aderquerschnitt leiterquerschnitt",
    "length": "length cablelength cutlength länge laenge kabellänge kabellaenge",
    "insulation": "insulation insulationdiameter insulationod od wireod diameteroverinsulation isolation isolationsdurchmesser "
                  "aussendurchmesser aderdurchmesser",
    "type": "type cabletype part partnumber typ kabeltyp bestellnummer artikelnummer teilenummer",
    "pins": "pins pinmap pinning pinout belegung pinbelegung pinzuordnung",
    "note": "note notes remark remarks comment comments notiz bemerkung bemerkungen kommentar hinweis",
}
ROLES = tuple(r for r in COLUMNS if not r.startswith("any_"))
NAMES = {r: r.replace("_", " ") for r in ROLES}                    # as a person reads them
_HEADINGS = {word: role for role, words in COLUMNS.items() for word in words.split()}

KINDS = ("loose", "twisted", "coax", "finished")
SETTLED = ("pins", "from", "to")        # what a person may settle of a row that waits: which pins go together, and the housing at each end
_KINDS = {
    "loose": "loose loosewires separate separatewires single singlewires wires lose loseadern einzeladern einzelneadern adern litzen",
    "twisted": "twisted twistedpair twistedpairs tp verdrillt verdrilltespaar verdrilltepaare",
    "coax": "coax coaxial coaxcable coaxialcable koax koaxial koaxkabel koaxialkabel",
    "finished": "finished finishedcable readymade premade bought assembly cableassembly fertig fertigkabel konfektioniert gekauft",
}
_KINDS = {word: kind for kind, words in _KINDS.items() for word in words.split()}
_TWO_KINDS = dict.fromkeys(("cable", "kabel", "shielded", "geschirmt"), "twisted, coax or finished")
_TWO_KINDS.update(dict.fromkeys(("pair", "pairs", "paar", "paare"), "loose or twisted"), rf="coax or finished", hf="coax or finished")

_LENGTHS = {"mm": 1, "cm": 10, "m": 1000}
_UNITS = ("awg", "mm2", "qmm", *_LENGTHS)
MAX_LENGTH_MM, MAX_OD_MM = 1_000_000, 100
TOP = 10                    # so many rows are shown of a list


# ---- headings ----------------------------------------------------------------------------------------------

def _words(heading: str) -> list:
    return re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", heading).casefold())


def _role(heading: str) -> str:
    words = _words(heading)
    while len(words) > 1 and words[-1] in _UNITS + ("in",):          # "Length (mm)", "Länge in mm"
        words.pop()
    bare = re.sub(r"\(.*?\)|\[.*?\]", " ", heading)
    return next((_HEADINGS[k] for k in ("".join(words), key(bare), key(heading)) if k in _HEADINGS), "")


def _roles(cells) -> list:
    """What each column holds by its heading, each thing once."""
    said: list = []
    for r in (_role(c) for c in cells):
        said.append(r if not r.startswith("any_") else "from" + r[3:] if "from" + r[3:] not in said else "to" + r[3:])
    said = [r + "_board" if r in ("from", "to") and r + "_connector" in said and r + "_board" not in said else r for r in said]
    return ["" if r in said[:i] else r for i, r in enumerate(said)]


def _unit(heading: str, role: str | None = None) -> str:
    """The unit a heading gives what is in its column, which holds ``role``."""
    role = _role(heading) if role is None else role
    if role == "gauge":
        return gauge_unit(heading)
    last = (_words(heading) or [""])[-1]
    return last if role in ("length", "insulation") and last in _LENGTHS else ""


def _sure(known) -> bool:
    """Whether a row with these headings is the heading of a list."""
    return "id" in known and bool(known & {"from", "from_board", "to", "to_board"}) or len(known) > 2


# ---- what a cell says --------------------------------------------------------------------------------------

def _measure(text: str, unit: str, what: str, most: float, grouped: bool = True) -> tuple:
    """``(mm, reason)`` of a length. ``grouped``: 1.200 may as well be one thousand and two hundred."""
    t = unicodedata.normalize("NFKC", text).casefold().lstrip("ø⌀ ")
    m = re.fullmatch(r"([0-9]+(?:[.,][0-9]+)?)\s*(mm|cm|m)?", t)
    if not m:
        return None, "the %s %s is not one number in mm, cm or m" % (what, text)
    unit = m.group(2) or unit
    if not unit:
        return None, "the %s %s has no unit: write it with mm, cm or m, in the cell or in the heading" % (what, text)
    if grouped and re.fullmatch(r"[1-9][0-9]{0,2}[.,][0-9]{3}", m.group(1)):
        whole = m.group(1).replace(",", ".")
        return None, "the %s %s could be %s or %s %s" % (what, text, _fmt_len(float(whole)), whole.replace(".", ""), unit)
    mm = round(float(m.group(1).replace(",", ".")) * _LENGTHS[unit], 4)
    if not 0 < mm <= most:
        return None, "the %s %s is not above 0 and up to %d mm" % (what, text, most)
    return _fmt_len(mm), ""


def _kind(text: str) -> tuple:
    word = key(text)
    if word in _TWO_KINDS:
        return "", "the kind %s could be %s" % (text, _TWO_KINDS[word])
    return (_KINDS[word], "") if word in _KINDS else ("", "the kind %s is not known: it can be %s" % (text, ", ".join(KINDS)))


def pairs(text: str) -> tuple:
    """``(pairs, reason)`` of what ``pins`` says: ``straight``, or ``[[pin, pin], ...]`` of ``1-4, 2-3``."""
    t = unicodedata.normalize("NFKC", text).strip()
    if key(t) in ("straight", "gerade"):
        return "straight", ""
    if re.fullmatch(r"1\s*[:=]\s*1", t):
        return None, "the pins %s could be pin 1 to pin 1 only, or every pin to its own number: write 1-1, or straight" % text
    out = []
    for one in re.split(r"[,;\s]+", re.sub(r"\s*(?:->|=>|[-–—→>:=])\s*", "-", t).strip(",; ")):
        a, dash, b = one.partition("-")
        if not dash or not a or not b or "-" in b:
            return None, "the pins %s are not straight, and not pairs such as 1-4, 2-3%s" % (
                text, " (a spreadsheet makes a date of 1-4 unless the cell is text)" if re.search(r"[A-Za-zä]{3}", t) else "")
        out.append([a, b])
    for side, of in ((0, "first"), (1, "second")):
        seen = [p[side] for p in out]
        twice = next((p for p in seen if seen.count(p) > 1), None)
        if twice:
            return None, "the pins %s have pin %s of the %s connector twice: a pin takes one wire" % (text, twice, of)
    return out, ""


def _end(text: str) -> tuple:
    """``("fc.J3", reason)`` of an end in one cell: ``fc.J3``, also written fc:J3, fc/J3 or fc J3."""
    cuts = [(text[:m.start()], text[m.end():]) for m in re.finditer(r"\s*[.:/]\s*|\s+", text)]
    if len(cuts) == 1 and all(cuts[0]):
        return "%s.%s" % cuts[0], ""
    if not cuts:
        return "", "the end %s is not a board and a connector, such as fc.J3" % text
    return "", "the end %s could be %s: give the board and the connector a column each" % (
        text, " or ".join("%s of %s" % (b or "nothing", a or "nothing") for a, b in cuts))


def split_end(text) -> tuple:
    """``(board, connector)`` of an end as a design keeps it: ``fc.J3``."""
    board, _dot, connector = str(text or "").rpartition(".")
    return board, connector


def _cell(role: str, text: str, unit: str = "") -> tuple:
    """``(fields, reason)``: what one cell says of its row, or why it is not taken."""
    if role == "gauge":
        return gauge(text, unit)
    if role in ("length", "insulation"):
        mm, why = _measure(text, unit, role, *((MAX_LENGTH_MM,) if role == "length" else (MAX_OD_MM, False)))
        return ({"length_mm" if role == "length" else "od_mm": mm} if not why else {}), why
    if role == "kind":
        kind, why = _kind(text)
        return ({"kind": kind} if kind else {}), why
    if role in ("from", "to"):
        end, why = _end(text)
        return ({role: end} if end else {}), why
    if role == "pins":
        got, why = pairs(text)
        return ({"pins": got if isinstance(got, str) else ", ".join("-".join(p) for p in got)} if got else {}), why
    return {role: text}, ""


_WAY = {"from": "comes from", "to": "goes to"}
_WIDE = "it has more cells than the heading: a cell with a %s in it has to be in quotes"


def reasons(row: dict) -> list:
    """Why a row of a design's list is not one that can be made, whatever the boards say: ``bad-line``, in sentences."""
    out = []
    unread = row.get("unread") if isinstance(row.get("unread"), dict) else {}
    for role, text in unread.items():
        if role == "row":
            out.append(_WIDE % (text if text in DELIMITERS.values() else "comma"))
        else:
            out.append(_cell(role, str(text))[1] if role in ROLES else "")
            out[-1] = out[-1] or "the %s %s could not be read" % (NAMES.get(role, role), text)
    if row.get("id") in (None, ""):
        out.append("the row has no id, which is how a cable is known again")
    for end in ("from", "to") if "row" not in unread else ():
        board, connector = split_end(row.get(end))
        if end in unread or (board and connector):
            continue
        out.append("the end the cable %s has the %s and no %s" % (_WAY[end], *(("board " + board, "connector") if board else ("connector " + connector, "board")))
                   if board or connector else "the row does not say where the cable %s" % _WAY[end])
    if row.get("from") and row.get("from") == row.get("to"):
        out.append("both ends are %s" % row["from"])
    kind, awg, mm2 = row.get("kind"), row.get("awg"), row.get("mm2")
    if kind not in (None, "") and kind not in KINDS:
        out.append("the kind %s is not known: it can be %s" % (kind, ", ".join(KINDS)))
    if awg not in (None, "") and mm2 not in (None, ""):
        out.append("the size is given twice, in AWG and in mm²")
    elif (awg not in (None, "") and (_num(awg) is None or awg > 50)) or (mm2 not in (None, "") and not (_number(mm2) and mm2 <= 500)):
        out.append("the size %s is no size of a wire" % (awg if awg not in (None, "") else mm2,))
    for field, what in (("length_mm", "length"), ("od_mm", "insulation")):
        if row.get(field) not in (None, "") and not _number(row[field]):
            out.append("the %s %s is not above 0" % (what, row[field]))
    if row.get("pins") not in (None, ""):
        out.append(pairs(str(row["pins"]))[1])
    return [x[0].upper() + x[1:] + "." for x in dict.fromkeys(out) if x]


# ---- the list as read ---------------------------------------------------------------------------------------

_PLAIN = ("id", "from_board", "from_connector", "to_board", "to_connector")       # taken as they are


def _row(said: dict, units: dict) -> dict:
    """A row of the design's list from what its cells say, by what each column holds."""
    got, unread = {}, {}
    for role, text in said.items():
        if role in _PLAIN:
            continue
        unit = units.get(role, "")
        fields, why = _cell(role, text, unit)
        got.update(fields)
        if why:                         # with the unit of its heading, so that it says the same without the heading
            unread[role] = text if not unit or re.search(r"[^\W\d_]", text) else "%s %s" % (text, {"awg": "AWG"}.get(unit, unit))
    for end in ("from", "to"):
        board, connector = said.get(end + "_board", ""), said.get(end + "_connector", "")
        if "." in connector:
            unread[end] = "%s %s" % (board, connector)
        elif board or connector:
            got[end] = "%s.%s" % (board, connector)
    out = {"id": said["id"]} if said.get("id") else {}
    out.update((k, got[k]) for k in ("from", "to", "kind", "awg", "mm2", "length_mm", "od_mm", "type", "pins", "note") if k in got)
    return dict(out, unread=unread) if unread else out


def read(data, delimiter: str = "", heading: int | None = None, columns: dict | None = None) -> dict:
    """A list as ``{encoding, delimiter, heading, columns, top, rows, issues}``. ``top`` are the first rows of the file, as
    ``{line, cells}``, for a person who has to say which column is which. ``rows`` are ``{line, row}``: the line of the
    file, and the row as a design keeps it, with ``unread`` for what a cell said that could not be taken (:func:`reasons`
    says why). ``columns`` are ``{heading, role, unit}``, "" for one that is not read. What is found out may be given:
    ``delimiter``, the line of the ``heading``, and which column has what (``{"id": 0, "from_board": 1}``)."""
    table = read_table(data, _roles, _unit, _sure, "a list of connections", delimiter, heading)
    heads, issues = table["columns"], table["issues"]
    out = {k: table[k] for k in ("encoding", "delimiter", "heading")}
    out.update(columns=heads, top=table["rows"][:TOP], rows=[], issues=issues)
    if columns is not None and heads:
        good = isinstance(columns, dict) and all(r in ROLES and isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(heads)
                                                 for r, i in columns.items()) and len(set(columns.values())) == len(columns)
        if not good:
            issues.append(issue("bad-choice", "Each column can be one thing: %s." % ", ".join(NAMES.values())))
            return out
        named = {i: r for r, i in columns.items()}
        for i, h in enumerate(heads):
            h.update(role=named.get(i, ""), unit=_unit(h["heading"], named.get(i, "")))
    if any(i["level"] == "error" for i in issues):
        return out
    at = {h["role"]: i for i, h in enumerate(heads) if h["role"]}
    lacks = ["the id"] * ("id" not in at) + ["where a cable %s" % _WAY[end] for end in ("from", "to") if not {end, end + "_board"} & set(at)]
    if lacks:
        issues.append(issue("no-columns", "%s The list needs id, from board, from connector, to board and to connector, each with its heading." % (
            "No column says %s." % " or ".join(lacks) if table["heading"] or columns else "No row has the headings.")))
        return out
    said = [_role(h["heading"]) for h in heads]
    for h, r in zip(heads, said):
        if not h["role"] and h["heading"]:
            issues.append(issue("column-not-read", "The column %s is not read%s." % (h["heading"], ": another one says the same" if r else ""), "warning"))
    above = [str(r["line"]) for r in table["rows"] if r["line"] < table["heading"]]
    if above:
        issues.append(issue("above-heading", "Above the headings, and not read: line %s." % ", ".join(above), "warning"))
    units, width = {h["role"]: h["unit"] for h in heads if h["role"]}, len(heads)
    head = next((len(r["cells"]) for r in table["rows"] if r["line"] == table["heading"]), width)
    for r in table["rows"]:
        if r["line"] <= table["heading"]:
            continue
        cells = r["cells"]
        said = {role: cells[i] for role, i in at.items() if i < len(cells) and cells[i] and cells[i] not in DASH}
        if any(cells[head:width]):                              # nobody can say which cell is which
            row = dict({"id": said["id"]} if said.get("id") else {}, unread={"row": DELIMITERS.get(table["delimiter"], "comma")})
        else:
            row = _row(said, units)
        out["rows"].append({"line": r["line"], "row": row})
    if not out["rows"]:
        issues.append(issue("empty-file", "The list has headings and no rows."))
    return out


# ---- the section of a design --------------------------------------------------------------------------------

def rows(doc) -> list:
    """The rows of a design's list that are mappings, as written."""
    held = doc.get("connections") if isinstance(doc, dict) else None
    held = held.get("rows") if isinstance(held, dict) else None
    return [r for r in held if isinstance(r, dict)] if isinstance(held, list) else []


def is_made(row: dict) -> bool:
    """Whether something was made of a row: its record is there, with wires."""
    made = row.get("made")
    return isinstance(made, dict) and bool(made.get("wires"))


def insulation(held, row: dict):
    """The diameter over the insulation of a row's wire in mm: its own, else that of its type in this size where it is
    known, else the one given for every wire of its size (``insulation`` of the section, by ``28 AWG`` or ``0.5 mm²``),
    else None."""
    for v in (row.get("od_mm"), wiretypes.figures(row).get("od_mm"), (held.get("insulation") or {}).get(size(row)) if isinstance(held, dict) and isinstance(held.get("insulation"), dict) else None):
        if _number(v):
            return float(v)
    return None


def size(row: dict) -> str:
    """``28 AWG`` or ``0.5 mm²``: what a wire size is called where something is given for it; "" for a row without one."""
    return next((size_text((k, float(row[k]))) for k in ("awg", "mm2") if _num(row.get(k)) is not None), "")


def problems(doc: dict) -> list:
    """``[(where, message)]``: what in the section ``connections`` has not the shape it is to have. It is kept, and not read."""
    held = doc.get("connections")
    if held is None:
        return []
    if not isinstance(held, dict):
        return [("connections", "'connections' must be a mapping: the list the cables come from, with its rows")]
    out = [("connections", "'%s' of connections must be a mapping" % k) for k in ("source", "boards", "insulation")
           if held.get(k) is not None and not isinstance(held[k], dict)]
    raw = held.get("rows")
    if raw is not None and not isinstance(raw, list):
        return out + [("connections", "the rows of connections must be a list")]
    for i, r in enumerate(raw or []):
        where = "connections.rows[%d]" % i
        if not isinstance(r, dict):
            out.append((where, "a row of connections must be a mapping"))
            continue
        made, where = r.get("made"), str(r.get("id") or where)
        if r.get("settled") is not None and not isinstance(r["settled"], dict):
            out.append((where, "settled of %s must be a mapping: pins, and the connector model for from and to" % where))
        if made is None:
            continue
        lists = {"runs": (str, int), "ends": dict, "wires": dict}
        if not isinstance(made, dict) or any(made.get(k) is not None and not (
                isinstance(made[k], list) and all(isinstance(x, of) for x in made[k])) for k, of in lists.items()):
            out.append((where, "made of %s must say what was made of the row: runs, ends and wires, each a list" % where))
        elif any(w.get("id") in (None, "") for w in made.get("wires") or []):
            out.append((where, "a wire in made of %s has no id" % where))
    if isinstance(held.get("insulation"), dict):
        out += [("connections", "insulation of %s must be a diameter in mm above 0 (found %r)" % (k, v))
                for k, v in held["insulation"].items() if not _number(v)]
    return out
