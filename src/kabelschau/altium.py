"""Board interfaces from Altium: the connectors of a .PcbDoc, their pins, and the nets on those pins.

Read only, and only what a harness needs. A board is read into the same plain data as a KiCad one
(kicad.read_board), and everything after that, from the preview to an update, is kicad.py's:

    read_board(data, name)    the bytes of a .PcbDoc
    detect(data)              which Altium document some bytes are, as file_format.detect answers

A .PcbDoc is an OLE compound file (Microsoft's [MS-CFB]), with one stream of records for each kind
of thing on the board. Read here: Components6 and PrimitiveParameters (each part, its fields and its
place in the schematic), Nets6, Pads6 and Texts6 with WideStrings6 (what is written beside each part).
The layout of the records was worked out from boards; no code is taken from another reader.

What differs from KiCad, and is kept as the board has it:

* A part's reference is the one written on the board. A sheet used several times gives its parts one
  designator in the schematic and one each on the board (``C39 P7``), and only the second is the part.
* A part is known by its unique id in the schematic, below the sheets it is on (``/<sheet>/<symbol>``).
* The board does not say whether a part is fitted: variants are kept in the project. It is not known.
* Pins have no function or type, and nothing marks a pin as not to be connected.
* A net no one named is called after one of its pins, ``NetC4_1`` or, for a part a person named,
  ``NetGPIO 2_1``. Nothing else marks it: it is taken as made up where a part it names is on that net, or
  where it is written like a reference and a pin. Its pins then say so (``auto`` in a design's record).
* Footprints number the tabs that hold a connector to the board after its contacts, as pads 5 and 6 of a
  4-pin connector. They are listed apart from the pins, and the reader says so (:func:`_tabs`).
"""
from __future__ import annotations

import re
import struct

from .boards import _MAKER_FIELDS, _PART_FIELDS, _pins, _REF_CONNECTOR, _summary
from .formats import issue, result
from .names import net_role
from .problems import issue as _issue

SIGNATURE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
TESTED = ((20, 0), (24, 4))             # the oldest and newest file format read in tests, by Altium's release
_NONE = 0xFFFF                           # no net, no component

_FREE, _LAST = 0xFFFFFFFF, 0xFFFFFFFA    # sector numbers from _LAST on are marks, not sectors


class Damaged(ValueError):
    """The file is not whole, or not built as Altium builds it."""


class Storage:
    """The streams of an OLE compound file, by path (``Pads6/Data``). A file that is cut short, or
    whose chains of sectors go in circles, is refused as a whole: what it says cannot be trusted."""

    def __init__(self, data: bytes):
        if len(data) < 512 or data[:8] != SIGNATURE:
            raise Damaged("it is not an OLE compound file")
        major, order, shift, mini = struct.unpack_from("<4H", data, 26)
        if order != 0xFFFE or (major, shift) not in ((3, 9), (4, 12)) or mini != 6:
            raise Damaged("its header is not that of an OLE compound file")
        self._data, self._size = data, 1 << shift
        self._count = len(data) // self._size - 1                       # whole sectors, after the header's
        directory, _, self._cutoff, minifat, _, difat, _ = struct.unpack_from("<7I", data, 48)
        words = "<%dI" % (self._size // 4)
        fats, seen = [n for n in struct.unpack_from("<109I", data, 76) if n < _LAST], set()
        while difat < _LAST:
            if difat in seen:
                raise Damaged("its list of sectors goes in circles")
            seen.add(difat)
            *more, difat = struct.unpack(words, self._sector(difat))
            fats += [n for n in more if n < _LAST]
        if len(fats) > self._count:
            raise Damaged("its list of sectors is longer than the file")
        self._fat: list = []
        for n in fats:
            self._fat += struct.unpack(words, self._sector(n))
        if any(n != _FREE for n in self._fat[self._count:]):
            raise Damaged("it is cut short: sectors it uses are not in it")
        raw = self._chain(directory, self._fat, self._sector)
        self._entries: list = []
        for at in range(0, len(raw), 128):
            length, kind = struct.unpack_from("<HB", raw, at + 64)
            self._entries.append((raw[at:at + max(0, min(length, 64) - 2)].decode("utf-16-le", "replace"), kind,
                                  *struct.unpack_from("<3I", raw, at + 68), *struct.unpack_from("<2I", raw, at + 116)))
        if not self._entries or self._entries[0][1] != 5:
            raise Damaged("it has no directory")
        root = self._entries[0]
        self._mini = self._chain(root[5], self._fat, self._sector) if root[5] < _LAST else b""
        minis = self._chain(minifat, self._fat, self._sector) if minifat < _LAST else b""
        self._minifat = struct.unpack("<%dI" % (len(minis) // 4), minis)
        self.streams: dict = {}                                         # path -> (first sector, size)
        self._list(root[4])

    def _sector(self, n: int) -> bytes:
        if n >= self._count:
            raise Damaged("it is cut short: sectors it uses are not in it")
        return self._data[(n + 1) * self._size:(n + 2) * self._size]

    def _minisector(self, n: int) -> bytes:
        out = self._mini[n * 64:(n + 1) * 64]
        if len(out) < 64:
            raise Damaged("it is cut short: sectors it uses are not in it")
        return out

    @staticmethod
    def _chain(first: int, table, get) -> bytes:
        out, n, left = [], first, len(table)
        while n < _LAST:
            if n >= len(table) or not left:
                raise Damaged("a chain of its sectors %s" % ("goes in circles" if not left else "leads nowhere"))
            left -= 1
            out.append(get(n))
            n = table[n]
        return b"".join(out)

    def _list(self, first: int) -> None:
        todo, seen = [(first, "")], set()
        while todo:
            n, path = todo.pop()
            if n >= _LAST:
                continue
            if n in seen or n >= len(self._entries):
                raise Damaged("its directory %s" % ("goes in circles" if n in seen else "leads nowhere"))
            seen.add(n)
            name, kind, left, right, child, start, size = self._entries[n]
            todo += [(left, path), (right, path)]
            if kind == 1:
                todo.append((child, path + name + "/"))
            elif kind == 2:
                self.streams[path + name] = (start, size)

    def read(self, name: str) -> bytes:
        """A stream's bytes; none where there is no such stream."""
        start, size = self.streams.get(name, (_FREE, 0))
        if not size:
            return b""
        out = (self._chain(start, self._minifat, self._minisector) if size < self._cutoff
               else self._chain(start, self._fat, self._sector))
        if len(out) < size:
            raise Damaged("its stream %s is cut short" % name)
        return out[:size]


# ---- which document ------------------------------------------------------------------------------

_KINDS = (("Harness Wiring", "altium-wiring"), ("Library", "altium-library"), ("Schematic Capture", "altium-sch"))


def _kind(store: Storage):
    if "Board6/Data" in store.streams and "Pads6/Data" in store.streams:
        return "altium-pcb"
    header = store.read("FileHeader")[:600].replace(b"\0", b"").decode("latin-1")
    return next((kind for words, kind in _KINDS if words in header), None)


def detect(data: bytes) -> dict:
    """What an OLE compound file is, in the words of ``file_format.detect``."""
    try:
        kind = _kind(Storage(data))
    except Damaged as e:
        return result(None, [issue("damaged-file", "An OLE compound file, as Altium writes, but %s." % e)])
    if kind is None:
        return result(None, [issue("unknown-structure", "An OLE compound file, but not an Altium document Kabelschau knows.")])
    return result(kind, [])


# ---- records -------------------------------------------------------------------------------------

def _blocks(data: bytes, what: str):
    """The blocks of a stream, each after its length: ``(flags, bytes)``."""
    at = 0
    while at < len(data):
        if at + 4 > len(data):
            raise Damaged("its %s end in the middle of a record" % what)
        word = struct.unpack_from("<I", data, at)[0]
        size = word & 0xFFFFFF
        if at + 4 + size > len(data):
            raise Damaged("its %s end in the middle of a record" % what)
        yield word >> 24, data[at + 4:at + 4 + size]
        at += 4 + size


def _fields(record: bytes) -> dict:
    """A text record, ``|NAME=VALUE|NAME=VALUE``. Its values are in the code page of the computer that
    wrote it; one that page cannot hold is there again in full, as ``UNICODE__NAME`` in numbers or
    ``%UTF8%NAME``, and that is the one taken."""
    out, full = {}, {}
    for item in record.rstrip(b"\0").split(b"|"):
        key, given, value = item.partition(b"=")
        if not given:
            continue
        key = key.decode("latin-1").strip().upper()
        if key.startswith("%UTF8%"):
            full[key[6:]] = value.decode("utf-8", "replace")
        elif key.startswith("UNICODE__"):
            units = [int(n) for n in value.split(b",") if n.strip().isdigit()]
            full[key[9:]] = b"".join(struct.pack("<H", n & 0xFFFF) for n in units).decode("utf-16-le", "replace")
        else:
            out[key] = value.decode("cp1252", "replace")
    return {**out, **full}


def _table(store: Storage, name: str, what: str) -> list:
    return [_fields(record) for flags, record in _blocks(store.read(name + "/Data"), what) if not flags]


def _whole(store: Storage, name: str, what: str, found: list) -> list:
    """``found``, if it is as many as the board says it has."""
    head = store.read(name + "/Header")
    if len(head) >= 4 and struct.unpack_from("<I", head)[0] != len(found):
        raise Damaged("it says it has %d %s, and %d can be read" % (struct.unpack_from("<I", head)[0], what, len(found)))
    return found


def _primitives(data: bytes, kind: int, parts: int, what: str):
    """The records of a stream of one kind of thing, each a byte for the kind and ``parts`` blocks."""
    at = 0
    while at < len(data):
        if data[at] != kind:
            raise Damaged("its %s are not laid out as Kabelschau knows them" % what)
        at += 1
        out = []
        for _ in range(parts):
            size = struct.unpack_from("<I", data, at)[0] if at + 4 <= len(data) else len(data)
            if at + 4 + size > len(data):
                raise Damaged("its %s end in the middle of a record" % what)
            out.append(data[at + 4:at + 4 + size])
            at += 4 + size
        yield out


def _short(block: bytes) -> str:
    """A string after its length in one byte."""
    return block[1:1 + block[0]].decode("cp1252", "replace") if block else ""


def _pads(data: bytes) -> list:
    out = []
    for name, _, _, _, main, _ in _primitives(data, 2, 6, "pads"):
        if len(main) < 61:
            raise Damaged("its pads are not laid out as Kabelschau knows them")
        net, _, part = struct.unpack_from("<3H", main, 3)
        size = struct.unpack_from("<2i", main, 21)
        hole = struct.unpack_from("<I", main, 45)[0]
        out.append({"pin": _short(name).strip(), "net": net, "part": part, "size": tuple(sorted(size)),
                    "bare": bool(hole) and not main[60]})                # a hole without plating holds, and connects nothing
    return out


def _wide(data: bytes) -> dict:
    """WideStrings6: the texts in Unicode, by number. An empty one is given the length of its closing
    zero, which is then not written."""
    out, at = {}, 0
    while at < len(data):
        if at + 8 > len(data):
            raise Damaged("its texts end in the middle of a record")
        n, size = struct.unpack_from("<2I", data, at)
        at += 8
        if size > 2:
            if at + size > len(data):
                raise Damaged("its texts end in the middle of a record")
            out[n] = data[at:at + size].decode("utf-16-le", "replace").rstrip("\0")
            at += size
        else:
            out[n] = ""
    return out


def _written(store: Storage) -> tuple:
    """``(designators, comments)`` by component: what the board has written for each part."""
    wide = _wide(store.read("WideStrings6/Data"))
    texts = list(_primitives(store.read("Texts6/Data"), 5, 2, "texts"))
    _whole(store, "Texts6", "texts", texts)
    refs, comments = {}, {}
    for main, plain in texts:
        if len(main) < 42:
            raise Damaged("its texts are not laid out as Kabelschau knows them")
        part = struct.unpack_from("<H", main, 7)[0]
        if part == _NONE or not (main[40] or main[41]):
            continue
        n = struct.unpack_from("<I", main, 115)[0] if len(main) >= 119 else None
        text = wide.get(n, _short(plain)).strip()
        (refs if main[41] else comments).setdefault(part, text)
    return refs, comments


def _parameters(store: Storage) -> dict:
    """The fields of each part, by the part's id on the board. Those of a variant of the board are left out."""
    out: dict = {}
    into = None
    for r in _table(store, "PrimitiveParameters", "parameters"):
        if "PRIMITIVEID" in r:
            into = None if r.get("VARIANTGUID") else out.setdefault(r["PRIMITIVEID"], {})
        elif into is not None and r.get("NAME"):
            into.setdefault(r["NAME"], r.get("VALUE", ""))
    return out


# ---- parts ---------------------------------------------------------------------------------------

# words that name a connector where a part is described, and those that name something else
_WORDS = re.compile(r"\b(conn(?:ector)?s?\d*|(?:pin)?headers?|receptacles?|rcpt|jacks?|sockets?|plugs?|terminal blocks?|"
                    r"wire[- ]to[- ]board|board[- ]to[- ]board|board stacking|ff[cp]|fpc|d-?sub|rj-?45|mmcx|u\.?fl|bnc|"
                    r"pico-?(?:lock|blade|clasp)|micro-?lock|high[- ]speed terminal)\b", re.I)
_OTHERS = re.compile(r"\b(crystals?|xtal|oscillators?|resonators?|(?:solder ?)?(?:jumpers?|bridge)|switch(?:es)?|net ?tie|"
                     r"fiducials?|test ?points?|mounting ?holes?|transceivers?|controllers?|chargers?|converters?|transistors?|"
                     r"mosfets?|diodes?|resistors?|capacitors?|inductors?|leds?|fuses?|batter(?:y|ies)|sensors?)\b|\d ?[kM]Hz\b", re.I)
# a net named after a pin of a part that has since been given another reference
_MADE_UP = re.compile(r"Net(?:[A-Z]{1,4}\d+[A-Z]?|[A-Z]{0,4}[?*]+)_\w+\Z")
_SHELL = re.compile(r"(?:MP|MH|SH|SHELL|SHIELD|TAB|G|H|M|S)[-_]?\d*\Z", re.I)
_CHASSIS = re.compile(r"(?:CHASSIS|CHGND|SHIELD|SHLD|SHELL|EARTH|PE)", re.I)


def _connector(ref: str, words: list, kind: str) -> list:
    """Why a part looks like a connector: its reference, or how it is described (``words``, each with where it
    is from). ``[]`` where it does not."""
    plain = [w.replace("_", " ") for _, w in words]
    if kind in ("1", "2", "3", "4") or any(_OTHERS.search(w) for w in plain):       # mechanical, graphical, net ties
        return []
    why = ["reference %s" % ref] if _REF_CONNECTOR.match(ref) else []
    said = next(("%s %s" % (place, w if len(w) <= 60 else w[:59].rstrip() + "…")
                 for (place, w), p in zip(words, plain) if _WORDS.search(p)), None)
    return why + ([said] if said else [])


def _idle(nets) -> bool:
    """Every net is none, a ground or the chassis: what a tab or a shell is soldered to."""
    return all(not n or net_role(n)["role"] == "ground" or _CHASSIS.match(n) for n in nets)


def _tabs(pads: dict) -> list:
    """The pads of a connector that hold it to the board and carry no contact, by name. ``pads``: name ->
    ``[(net, size)]``. All its contacts are numbered from 1 and their pads are of one size. A tab is
    numbered after them (at most four are), or named as a shell is (``MP1``, ``S2``), is of another size, and
    is on no net, a ground or the chassis. Anything less certain stays a pin."""
    numbered = sorted(int(p) for p in pads if re.fullmatch(r"[1-9]\d{0,3}", p))
    named = [p for p in pads if not p.isdigit()]
    if numbered != list(range(1, len(numbered) + 1)) or len(numbered) + len(named) != len(pads):
        return []
    if not all(_SHELL.match(p) for p in named):
        return []
    out = [p for p in named if _idle(n for n, _ in pads[p])]
    sizes = [{s for _, s in pads[str(n)]} for n in numbered]
    contacts = next((k for k, s in enumerate(sizes) if s != sizes[0]), len(sizes))
    after = [str(n) for n in numbered[contacts:]]
    if contacts >= 2 and 1 <= len(after) <= 4 and all(not s & sizes[0] for s in sizes[contacts:]) and all(
            _idle(n for n, _ in pads[p]) for p in after):
        out = after + out
    return out


def _field(props: dict, names: tuple) -> str:
    """The first field of one of these names with a value. ``Manufacturer #`` is a part number, not a maker."""
    for k, v in props.items():
        k = re.sub(r"#|\bno\.?\s*\Z", " part number", k.lower()) if re.search(r"manuf|mfr|mfg", k, re.I) else k.lower()
        if re.sub(r"[^a-z]", "", k) in names and v.strip() not in ("", "~", "*"):
            return v.strip()
    return ""


def _overbar(net: str) -> str:
    """A net's name with an overbar as KiCad writes one, ``~{INIT}``, where Altium writes ``I\\N\\I\\T\\``."""
    return re.sub(r"(?:[^\\]\\)+", lambda m: "~{%s}" % m.group().replace("\\", ""), net)


def _release(store: Storage) -> str:
    """The newest release of Altium Designer whose additions to the format the file uses, such as ``24.4``."""
    said = {k: v for r in _table(store, "FileVersionInfo", "versions") for k, v in r.items() if re.fullmatch(r"VER\d+", k)}
    if not said:
        return ""
    last = said[max(said, key=lambda k: int(k[3:]))]
    text = "".join(chr(int(n)) for n in last.split(",") if n.strip().isdigit() and int(n) < 0x110000)
    m = re.search(r"\d+(?:\.\d+)?", text)
    return m.group() if m else ""


def _board(store: Storage, name: str) -> tuple:
    issues: list = []
    comps = _whole(store, "Components6", "components", _table(store, "Components6", "components"))
    nets = [_overbar(n.get("NAME", "")) for n in _whole(store, "Nets6", "nets", _table(store, "Nets6", "nets"))]
    pads = _whole(store, "Pads6", "pads", _pads(store.read("Pads6/Data")))
    refs, comments = _written(store)
    params = _parameters(store)
    for p in pads:
        if (p["net"] != _NONE and p["net"] >= len(nets)) or (p["part"] != _NONE and p["part"] >= len(comps)):
            raise Damaged("a pad is on a net or a component that is not there")

    drawn = [c.get("SOURCEDESIGNATOR", "").strip() for c in comps]         # as the schematic has them
    ref = []
    for i, c in enumerate(comps):
        text = refs.get(i, "")
        ref.append(drawn[i] if not text or text.lower() == ".designator" else text)
    mine: dict = {}
    on: dict = {}                                                          # net -> how Altium may name it
    for p in pads:
        if p["part"] == _NONE:                                             # a pad of the board, not of a part
            continue
        p["name"] = nets[p["net"]] if p["net"] != _NONE else ""
        mine.setdefault(p["part"], []).append(p)
        on.setdefault(p["name"], set()).update("Net%s_" % r for r in (ref[p["part"]], drawn[p["part"]]) if r)
    auto = {n for n, starts in on.items() if n.startswith("Net") and (n.startswith(tuple(starts)) or _MADE_UP.match(n))}

    parts, held, twice = [], [], {}
    counts: dict = {}
    for i, c in enumerate(comps):
        ids = [x for x in c.get("SOURCEUNIQUEID", "").split("\\") if x]
        if i not in mine and not ids:                                      # a logo, or a hole
            continue
        props = params.get(c.get("UNIQUEID", ""), {})
        value = comments.get(i, "")
        if value.startswith("="):
            value = next((v for k, v in props.items() if k.lower() == value[1:].strip().lower()), "")
        words = [(place, w) for place, w in (
            ("description", c.get("SOURCEDESCRIPTION")), ("description", c.get("FOOTPRINTDESCRIPTION")),
            ("library part", c.get("SOURCELIBREFERENCE")), ("comment", value), ("footprint", c.get("PATTERN"))) if w]
        why = _connector(ref[i], words, c.get("COMPONENTKIND", ""))
        named: dict = {}
        mechanical = []
        for p in mine.get(i, []):
            if p["bare"] or not p["pin"]:
                mechanical.append(p["pin"] or "(no number)")
            else:
                named.setdefault(p["pin"], []).append(p)
        tabs = _tabs({k: [("?" if p["name"] in auto else p["name"], p["size"]) for p in v] for k, v in named.items()}) if why else []
        numbered = [t for t in tabs if t.isdigit()]
        if numbered:
            held.append((ref[i], numbered))
        mechanical += [t for t in tabs for _ in named.pop(t)]
        for k, v in named.items():
            for net in {p["name"] for p in v if p["name"]}:                # each pin counts once, however many pads it has
                counts[net] = counts.get(net, 0) + 1
        sheets = [s for s in c.get("SOURCEHIERARCHICALPATH", "").split("\\") if s][1:]
        part = {"ref": ref[i], "value": "" if value == "Comment" else value, "footprint": c.get("PATTERN", ""),
                "part": _field(props, _PART_FIELDS), "maker": _field(props, _MAKER_FIELDS), "uuid": "/" + "/".join(ids) if ids else "",
                "connector": bool(why and named), "why": why if named else [], "pins": named, "mechanical": mechanical,
                "dnp": None, "dnp_by": {}}
        if sheets:
            part["sheet"] = "/".join(sheets)
        twice.setdefault(ref[i], []).append((part, drawn[i]))
        parts.append(part)

    # one reference on several parts names none of them: the schematic's is added where it tells them apart,
    # else their order in the file
    for r, same in twice.items():
        if len(same) < 2:
            continue
        apart = len({d for _, d in same}) == len(same)
        for n, (part, d) in enumerate(same, 1):
            part["ref"] = ("%s (%s)" % (r, d if apart else n)).strip() if not apart or d != r else r
        if any(p["connector"] for p, _ in same):
            issues.append(_issue("duplicate-ref", "%d parts are called %s on the board. They are told apart here as %s%s: annotate "
                                 "the board." % (len(same), r or "nothing", ", ".join(p["ref"] for p, _ in same[:4]),
                                                 "…" if len(same) > 4 else ""), r, refs=[r] if r else []))
    for part in parts:
        entries = {pin: [(p["name"] or None, "", "") for p in v] for pin, v in part["pins"].items()}
        part["pins"] = _pins(entries, counts, part["ref"], issues, auto)
    if held:
        shown = ["%s (%s)" % (r, ", ".join(t)) for r, t in held]
        issues.append(_issue("tabs", "Pads numbered after the contacts, of another size, and on no net or a ground are read as "
                             "the tabs that hold a connector to the board, not as pins: %s." % "; ".join(
                                 shown[:12] + (["and %d more connectors" % (len(shown) - 12)] if len(shown) > 12 else [])),
                             refs=[r for r, _ in held]))
    if not parts:
        issues.append(_issue("no-parts", "The board has no parts of its own%s." % (
            ": it is a panel of other boards. Open the board itself" if store.read("EmbeddedBoards6/Data") else "")))
    release = _release(store)
    if not TESTED[0] <= tuple(int(n) for n in (release or "0").split(".")) + (0,) * (1 - release.count(".")) <= TESTED[1]:
        issues.append(_issue("untested-version", "Its file format is %s. Kabelschau is tested on boards of Altium Designer %s to %s; "
                             "check what it read." % ("that of Altium Designer %s" % release if release else "older than Altium "
                                                      "says", *("%d.%d" % t for t in TESTED))))
    return {"name": name, "title": "", "parts": parts,
            "source": {"file": name, "format": "altium-pcb", "version": release, "tool": "Altium Designer"}}, issues


def read_board(data: bytes, name: str = "board") -> dict:
    """``{format, board, issues, summary}`` of a .PcbDoc's bytes, as ``kicad.read_board`` gives them for a
    KiCad board, or why there is none. ``board["source"]["format"]`` is ``altium-pcb``."""
    fail = lambda fmt, code, message: {"format": fmt, "board": None, "summary": _summary(None),      # noqa: E731
                                       "issues": [_issue(code, message, level="error")]}
    try:
        store = Storage(bytes(data))
        kind = _kind(store)
        if kind != "altium-pcb":
            found = detect(data)["issues"] or [_issue("unsupported-format", "It is an Altium harness wiring diagram, not a board: "
                                                      "altium_wiring.import_wiring reads it.")]
            return fail(kind, found[0]["code"], found[0]["message"])
        board, issues = _board(store, name)
    except Damaged as e:
        return fail(None, "damaged-file", "The board cannot be read: %s. Save it again in Altium, or fetch it again." % e)
    board["name"] = re.sub(r"\.pcbdoc\Z", "", name, flags=re.I) or name
    return {"format": "altium-pcb", "board": board, "issues": issues, "summary": _summary(board)}
