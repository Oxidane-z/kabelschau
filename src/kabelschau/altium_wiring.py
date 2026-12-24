"""Read an Altium harness wiring diagram (.WirDoc) as a Kabelschau design.

    from kabelschau.altium_wiring import import_wiring
    result = import_wiring(data, name="harness")      # the bytes of the file
    result["document"]    # a design, or None when the file cannot be read
    result["issues"]      # [{level, code, where, message, refs}], as Design.report() writes issues
    result["summary"]     # {connectors, cables, wires, splices}

A .WirDoc is an OLE compound file, as a board is (altium.Storage), with one stream of text records.
The layout of the records was worked out from two diagrams, of minor versions 6 and 11; no code is taken
from another reader, and Altium itself was not used to check it. So it is read as a format little known:

* A wire's end is written twice, as the id of what it is on and as the place it is drawn at, and what it
  is on lists the wire. All must agree. An end where they do not is never joined to the likeliest pin: the
  wire keeps an open end there marked ``unresolved``, an error that stops formal output.
* A kind of record, or a field of a wire, that is not known here is counted and named in ``issues``.
* The diagram has no lengths, and may leave out a gauge or a colour (a gauge of 0 is none). None is made
  up: the design opens to be completed, and the checks hold it back until it is.
"""
from __future__ import annotations

import re

from .altium import Damaged, Storage, _blocks, _fields, _kind, _overbar
from .boards import _field, _MAKER_FIELDS, _PART_FIELDS
from .design import Design
from .formats import format_version
from .values import MAX_PINS

TESTED = ("6", "11")            # the minor versions of the format read in tests
UNRESOLVED = "unresolved"       # the finish of an end the file leaves in doubt: none loose.FINISHES knows

# records by number. The first two lists only draw, or link to a footprint or a 3D model.
_SHAPES = {"3": "symbol", "5": "curve", "6": "line", "7": "polygon", "8": "ellipse", "9": "pie chart", "10": "rectangle",
           "11": "arc", "12": "arc", "13": "line", "14": "rectangle", "30": "picture"}
_LINKS = ("44", "45", "46", "47", "48")
_TEXTS = ("4", "28", "209")
_HOLDERS = {"113": "pin", "108": "splice", "119": "no-connect"}        # what a wire may end on
_GROUPS = {"123": "cable", "117": "shield", "118": "twist"}            # what is drawn around wires
_READ = {"106", "107", "112", "104", "34", "41", *_SHAPES, *_LINKS, *_TEXTS, *_HOLDERS, *_GROUPS}
_NAMED = {**_HOLDERS, **_GROUPS, "106": "connector", "107": "wire"}

# the fields known of what carries the wiring: another may say something that matters
_DRAWN = {"RECORD", "INDEXINSHEET", "OWNERPARTID", "OWNERINDEX", "UNIQUEID", "LINEWIDTH", "COLOR", "AREACOLOR", "BORDERCOLOR",
          "ISSOLID", "FONTID", "SHOWNAME", "TEXT", "STYLE", "ORIENTATION", "LOCATION.X", "LOCATION.Y", "CORNER.X", "CORNER.Y",
          "CONNECTEDWIRESUNIQUEIDSCOUNT", "CONNECTEDWIREUNIQUEID#"}
_KNOWN = {**{k: _DRAWN for k in ("108", "119", "117", "118", "123")},
          "107": _DRAWN | {"LOCATIONCOUNT", "X#", "Y#", "SECONDARYCOLOR", "TERTIARYCOLOR", "LIBREFERENCE", "LIBRARYPATH",
                           "SOURCELIBRARYNAME", "ENDVERTEX#CONNECTEDOBJECTUNIQUEID", "CONNECTEDCABLESUNIQUEIDSCOUNT",
                           "CONNECTEDCABLEUNIQUEID#", "CONNECTEDSHIELDSUNIQUEIDSCOUNT", "CONNECTEDSHIELDUNIQUEID#",
                           "CONNECTEDTWISTSUNIQUEIDSCOUNT", "CONNECTEDTWISTUNIQUEID#"}}

_COLOURS = {"black": "BK", "white": "WH", "grey": "GY", "gray": "GY", "pink": "PK", "red": "RD", "orange": "OG", "yellow": "YE",
            "green": "GN", "turquoise": "TQ", "blue": "BU", "violet": "VT", "purple": "VT", "brown": "BN"}
_EXITS = ("right", "up", "left", "down")
_OWN_IDS = ("pinuniqueid", "systemdesignuniqueid")     # parameters that only tie the diagram to others of its project

# issues in the order they are read: what may be wrong with the wiring first
_ORDER = ("unresolved-end", "link-conflict", "not-wired", "duplicate-ref", "nc-wired", "nc-nowhere", "multi-part", "pin-names",
          "pin-gap", "open-end", "nc-pins", "loopback", "cable-conflict", "shield", "twist", "no-gauge", "gauge", "no-colour",
          "colour", "no-length", "no-part")

SCALE = 2                       # drawn units to the editor's: pins 10 apart become the 20 of a line of a pin table


class _Refused(Exception):
    """The file is whole, but is not a diagram this reader can take."""


def _ids(r: dict, key: str) -> list:
    """The unique ids a record lists as ``KEY1``, ``KEY2``…, in order."""
    found = [(int(m.group(1)), v) for k, v in r.items() for m in [re.fullmatch(re.escape(key) + r"(\d+)", k)] if m and v]
    return [v for _, v in sorted(found)]


def _place(r: dict, x: str, y: str) -> tuple:
    """A place in the diagram, exactly: whole units and hundred-thousandths, as they are written."""
    return tuple(int(r.get(k) or 0) * 100000 + int(r.get(k + "_FRAC") or 0) for k in (x, y))


def _given(text) -> str:
    """A text, or nothing where the file has ``*`` for one that is not given."""
    text = str(text or "").strip()
    return "" if text == "*" else text


def _plain(name: str) -> str:
    """A name as an id or a pin may be written, without a dot or a space."""
    return re.sub(r"[.\s]+", "-", name.strip()).strip("-")


def _key(name: str) -> str:
    return re.sub(r"[^a-z]", "", name.lower())


def _natural(text: str) -> list:
    return [(0, int(t), "") if t.isdigit() else (1, 0, t) for t in re.findall(r"[0-9]+|[^0-9]+", text)]


def _gauge(text: str) -> dict | None:
    """A gauge with its unit, as ``awg`` or ``mm2``; None where it cannot be told."""
    m = re.fullmatch(r"(?:AWG\s*#?\s*(\d+)|#?(\d+)\s*AWG)", text, re.I)
    if m and int(m.group(1) or m.group(2)) <= 50:
        return {"awg": int(m.group(1) or m.group(2))}
    m = re.fullmatch(r"(\d+(?:[.,]\d+)?)\s*(?:mm2|mm\^2|mm²|sq\.?\s*mm)", text, re.I)
    size = float(m.group(1).replace(",", ".")) if m else 0
    return {"mm2": int(size) if size == int(size) else size} if 0 < size <= 500 else None


def _colour(text: str) -> tuple:
    """``(colour, known)``: a name as its code, a hex colour as it is, anything else as written."""
    if re.fullmatch(r"#[0-9a-fA-F]{6}", text):
        return text, True
    codes = [_COLOURS.get(w.strip().lower()) for w in text.split("/")]
    return ("/".join(codes), True) if all(codes) else (text, False)


class _Reader:
    def __init__(self, name: str):
        self.name = re.sub(r"\.wirdoc\Z", "", name, flags=re.I) or "harness"
        self.issues: list = []
        self._grouped: dict = {}
        self.taken: dict = {}           # ids of connectors, splices, open ends, nodes, cables and runs
        self.wire_ids: dict = {}
        self.style_ids: dict = {}

    def note(self, code: str, message: str, *refs: str, level: str = "warning", where: str = "") -> None:
        """An issue that collects everything it applies to."""
        key = (code, message)
        if key not in self._grouped:
            self._grouped[key] = {"level": level, "code": code, "where": where, "message": message, "refs": []}
            self.issues.append(self._grouped[key])
        self._grouped[key]["refs"] += [r for r in refs if r not in self._grouped[key]["refs"]]

    # ---- records ---------------------------------------------------------------------------------
    def read(self, data: bytes) -> dict:
        store = Storage(data)
        if _kind(store) != "altium-wiring":
            raise _Refused("It is not an Altium harness wiring diagram.")
        found = [{} if flags else _fields(block) for flags, block in _blocks(store.read("FileHeader"), "records")]
        head, self.records = found[0], found[1:]
        if head.get("WEIGHT", "").isdigit() and int(head["WEIGHT"]) != len(self.records):
            raise Damaged("it says it has %s records, and %d can be read" % (head["WEIGHT"], len(self.records)))
        self.version = head.get("MINORVERSION", "")
        if self.version not in TESTED:
            self.note("untested-version", "The diagram is of minor version %s of its format, and this reader was tried on %s: "
                      "compare the design with the diagram." % (self.version or "unknown", " and ".join(TESTED)))
        self.owned: dict = {}
        for r in self.records:
            if r.get("OWNERINDEX", "").isdigit():
                self.owned.setdefault(int(r["OWNERINDEX"]), []).append(r)
        self.about = {r["NAME"]: _given(r.get("TEXT")) for r in self._all("41") if r.get("NAME") and not r.get("OWNERINDEX")}
        self._leftovers()
        self._parts()
        self._holders()
        self._cables()
        self._wires()
        self._around()
        self._asked()
        if not self.connectors and not self.wires:
            raise _Refused("It has no connectors and no wires.")
        return self._document()

    def _all(self, kind: str) -> list:
        return [r for r in self.records if r.get("RECORD") == kind]

    def _said(self, i: int, kind: str) -> tuple:
        """``(designator, parameters)`` of record ``i``, those that are given."""
        mine = self.owned.get(i, [])
        ref = next((_given(r.get("TEXT")) for r in mine if r.get("RECORD") == "34"), "")
        params = {r["NAME"]: _given(r.get("TEXT")) for r in mine if r.get("RECORD") == "41" and r.get("NAME")}
        near = {k.lower(): v for k, v in list(self.about.items()) + list(params.items())}
        for k, v in params.items():             # "=Manufacturer Part Number": the text of another parameter
            if v.startswith("="):
                other = near.get(v[1:].strip().lower(), "")
                params[k] = "" if other.startswith("=") else other
        used = {"106": ("comment",) + _PART_FIELDS + _MAKER_FIELDS, "123": ("comment",) + _PART_FIELDS + _MAKER_FIELDS,
                "107": ("gauge", "color", "colour", "includecut")}.get(kind, ())
        rest = [k for k, v in params.items() if v and _key(k) not in used + _OWN_IDS and not (kind == "107" and v == "0")]
        return ref, params, sorted(rest)

    def _rest(self, what: str, ref: str, names: list) -> None:
        for n in names:
            self.others.setdefault(what, {}).setdefault(n, []).append(ref)

    def _leftovers(self) -> None:
        """What is in the file and not in the design, by kind."""
        self.others: dict = {}
        shapes, unknown = {}, {}
        for i, r in enumerate(self.records):
            kind = r.get("RECORD", "")
            if kind in _SHAPES or kind in _LINKS:
                name = _SHAPES.get(kind, "model link")
                shapes[name] = shapes.get(name, 0) + 1
            elif kind not in _READ:
                unknown.setdefault(kind, []).append(_given(r.get("TEXT")) or _given(r.get("NAME")) or self._said(i, kind)[0])
            if kind not in ("106", "107", "123"):       # these say theirs with the name of each
                self._rest(_NAMED[kind] + "s" if kind in _NAMED else "records of kind %s" % kind, "", self._said(i, kind)[2])
            for k in r if kind in _KNOWN else ():
                k = re.sub(r"\d+", "#", re.sub(r"_FRAC\Z", "", k))
                if k not in _KNOWN[kind]:
                    self.note("unknown-field", "The field %s of a %s is not known to Kabelschau: what it says is not kept."
                              % (k, _NAMED[kind]), where=k)
        if shapes:
            self.note("drawing", "What only draws the diagram, or links to footprints and models, is not kept: %s."
                      % ", ".join("%d %s%s" % (n, name, "s" * (n > 1)) for name, n in sorted(shapes.items())))
        for kind, found in sorted(unknown.items(), key=lambda kv: _natural(kv[0])):
            texts = [t for t in found if t]
            self.note("unknown-record", "%d record%s of a kind Kabelschau does not know (%s): what %s not kept.%s" % (
                len(found), "s" * (len(found) > 1), "number " + kind if kind else "with no number",
                "they say is" if len(found) > 1 else "it says is",
                " Text in %s: %s." % ("them" if len(found) > 1 else "it", ", ".join(texts[:5]) + ("…" if len(texts) > 5 else ""))
                if texts else ""), where="record %s" % kind)

    # ---- names -----------------------------------------------------------------------------------
    def _id(self, said: str, other: str, what: str, taken: dict | None = None, quiet: bool = False) -> str:
        """An id no other item has, after the name the diagram gives."""
        taken = self.taken if taken is None else taken
        base = name = _plain(said) or other
        n = 1
        while name in taken:
            n += 1
            name = "%s-%d" % (base, n)
        taken[name] = what
        if name == said or quiet:
            return name
        if not said:
            self.note("renamed", "A %s with no designator is given one." % what, name)
        elif name == base:
            self.note("renamed", "An id has no dot and no space, so these names are changed.", "%s is %s" % (said, name))
        elif what == "wire":
            self.note("duplicate-ref", "Several wires have one designator. They are kept as separate wires, each with its own "
                      "id: join them if they are one wire drawn in pieces.", "%s is also %s" % (said, name))
        else:
            self.note("duplicate-ref", "Several things have one designator. They are kept apart, each with its own id.",
                      "%s is also %s" % (said, name))
        return name

    def _next(self, letter: str) -> str:
        name = next(n for n in ("%s%d" % (letter, i) for i in range(1, len(self.taken) + 2)) if n not in self.taken)
        self.taken[name] = "place"
        return name

    # ---- connectors and their pins ---------------------------------------------------------------
    def _parts(self) -> None:
        self.connectors, self.styles, self.pins, of, styles = [], [], [], {}, {}
        for i, r in enumerate(self.records):
            if r.get("RECORD") != "106":
                continue
            ref, params, rest = self._said(i, "106")
            part, count = r.get("CURRENTPARTID", "1"), int(r.get("PARTCOUNT") or 2) - 1
            key = (ref, r.get("LIBREFERENCE"), r.get("DESIGNITEMID"))
            c = of.get(key)
            if count > 1 and ref and c and part not in c["drawn"]:      # another part of one symbol drawn in parts
                c["drawn"].add(part)
            else:
                c = {"said": ref, "params": params, "rest": rest, "record": r, "drawn": {part}, "count": count, "pins": {}, "shape": []}
                c["id"] = self._id(ref, "X", "connector")
                of[key] = c
                self.connectors.append(c)
                self._rest("connectors", c["id"], rest)
            c.setdefault("uids", []).append(r.get("UNIQUEID"))
            self._pins_of(c, i, r, part)
        lost = sum(1 for p in self._all("113") if self._owner(p).get("RECORD") != "106")
        if lost:
            self.note("unknown-record", "%d pin%s of no connector: not kept." % (lost, "s are" if lost > 1 else " is"))
        for c in self.connectors:
            self._cavities(c)
            self._style(c, styles)
            if c["count"] > 1:
                self.note("multi-part", "A connector drawn in several parts is kept as one, with the pins of the parts that are in "
                          "this diagram.", "%s (%d of %d parts)" % (c["id"], len(c["drawn"]), c["count"]))

    def _owner(self, r: dict) -> dict:
        i = r.get("OWNERINDEX", "")
        return self.records[int(i)] if i.isdigit() and int(i) < len(self.records) else {}

    def _pins_of(self, c: dict, i: int, comp: dict, part: str) -> None:
        mine, seen = [r for r in self.owned.get(i, []) if r.get("RECORD") == "113"], {}
        if comp.get("ALLPINCOUNT", "").isdigit() and int(comp["ALLPINCOUNT"]) != len(mine):
            self.note("pin-names", "The file counts another number of pins on a connector than it has. The pins it has are kept.",
                      "%s: %s counted, %d there" % (c["id"], comp["ALLPINCOUNT"], len(mine)))
        for r in mine:
            # a symbol may hold the pins of parts drawn elsewhere, and each pin once for every way of drawing it
            of, way, name = r.get("OWNERPARTID", "-1"), r.get("OWNERPARTDISPLAYMODE", "0"), _given(r.get("DESIGNATOR"))
            nth = seen[way, of, name] = seen.get((way, of, name), 0) + 1
            pin = c["pins"].get((of, name, nth))
            if pin is None:
                pin = c["pins"][of, name, nth] = {"c": c, "said": name, "label": "", "kind": "pin", "tips": [], "uids": []}
                self.pins.append(pin)
            label = _given(r.get("NAME"))
            pin["label"] = pin["label"] or ("" if label == name else _overbar(label))
            pin["uids"].append((r.get("UNIQUEID"), r))
            if of in ("0", "-1", part) and way == comp.get("DISPLAYMODE", "0"):
                turn = int(r.get("PINCONGLOMERATE") or 0) & 3
                x, y = _place(r, "LOCATION.X", "LOCATION.Y")
                long = _place(r, "PINLENGTH", "PINLENGTH")[0]
                pin["tips"].append((x + (long, 0, -long, 0)[turn], y + (0, long, 0, -long)[turn]))
                c["shape"].append((x, y, turn))

    def _cavities(self, c: dict) -> None:
        """A cavity number for each pin. A pin named by a number is the cavity of that number; the others
        take the numbers left over, and keep their names."""
        taken, named = {}, []
        for p in c["pins"].values():
            n = int(p["said"]) if re.fullmatch(r"[0-9]+", p["said"]) else 0
            if 1 <= n <= MAX_PINS and n not in taken:
                p["name"], p["cavity"], taken[n] = p["said"], n, p["said"]
            else:
                named.append(p)
        c["gaps"] = [str(n) for n in range(1, max(taken, default=0)) if n not in taken][len(named):]
        names, n = set(taken.values()) | {str(i) for i in taken}, 1
        for p in sorted(named, key=lambda p: _natural(p["said"])):
            base = _plain(p["said"]) or "pin"
            number = re.fullmatch(r"[0-9]+", base)      # one that is not its cavity's own number cannot stay a number
            name, k = "P" + base if number and not 1 <= int(base) <= MAX_PINS else base, 1
            while name in names or re.fullmatch(r"[0-9]+", name):
                k += 1
                name = "%s-%d" % (base, k)
            while n in taken:
                n += 1
            names.add(name)
            p["name"], p["cavity"], taken[n] = name, n, name
            if name != p["said"]:
                self.note("pin-names", "A pin's name has no dot and no space, and is used once on a connector, so these are changed.",
                          "%s.%s is %s" % (c["id"], p["said"] or "(no name)", name))
        c["names"] = taken
        if c["gaps"]:
            self.note("pin-gap", "Pins are numbered up to the highest one drawn. The numbers between that are not drawn are shown "
                      "as unused pins.", c["id"])

    def _style(self, c: dict, styles: dict) -> None:
        count, names = max(c["names"], default=0), c["names"]
        part, maker = _field(c["params"], _PART_FIELDS), _field(c["params"], _MAKER_FIELDS)
        library = _given(c["record"].get("LIBREFERENCE")) or _given(c["record"].get("DESIGNITEMID"))
        comment = next((v for k, v in c["params"].items() if _key(k) == "comment"), "")
        model = comment or library or part or ("%d-pin connector" % count if count else "connector")
        listed = [names.get(n, str(n)) for n in range(1, max((n for n in names if names[n] != str(n)), default=0) + 1)]
        by = {p["cavity"]: p["label"] for p in c["pins"].values()}
        signals = [by.get(n, "") for n in range(1, max((n for n in by if by[n]), default=0) + 1)]
        style = {k: v for k, v in (("model", model), ("pincount", count), ("maker", maker), ("part", part), ("pins", listed),
                                   ("signals", signals), ("note", _given(c["record"].get("COMPONENTDESCRIPTION")))) if v}
        same = repr((library, style))
        if same not in styles:
            styles[same] = self._id(model, "connector", "model", self.style_ids, quiet=True)
            self.styles.append({"id": styles[same], **style})
        c["style"] = styles[same]
        if not part:
            self.note("no-part", "These connectors have no part number in the diagram. What it calls them is kept as their model.", c["id"])
        if not count:
            self.note("pin-names", "These have no pins, and are kept as connectors without any.", c["id"])

    # ---- what a wire ends on ---------------------------------------------------------------------
    def _holders(self) -> None:
        """Everything a wire may end on, by unique id and by where it is drawn."""
        self.by_id, self.drawn, self.splices, self.markers = {}, {}, [], []
        for p in self.pins:
            p["lists"] = None
            for uid, r in p["uids"]:
                self._list(p, uid, r)
        for r in self.records:
            kind = _HOLDERS.get(r.get("RECORD", ""))
            if kind in ("splice", "no-connect"):
                h = {"kind": kind, "said": _given(r.get("TEXT")), "tips": [_place(r, "LOCATION.X", "LOCATION.Y")], "lists": None}
                if kind == "splice":
                    h["id"] = self._id(h["said"], "SP1", "splice")
                    h["at"] = self._next("B")
                (self.splices if kind == "splice" else self.markers).append(h)
                self._list(h, r.get("UNIQUEID"), r)
        for h in self.pins + self.splices + self.markers:
            for tip in dict.fromkeys(h["tips"]):
                self.drawn.setdefault(tip, []).append(h)
        self.kinds = {r["UNIQUEID"]: r.get("RECORD", "") for r in self.records if r.get("UNIQUEID")}

    def _list(self, holder: dict, uid, r: dict) -> None:
        if uid and not any(h is holder for h in self.by_id.setdefault(uid, [])):
            self.by_id[uid].append(holder)
        listed = _ids(r, "CONNECTEDWIREUNIQUEID")
        if listed or "CONNECTEDWIRESUNIQUEIDSCOUNT" in r:
            holder["lists"] = (holder["lists"] or []) + listed

    @staticmethod
    def _call(h: dict) -> str:
        if h["kind"] == "pin":
            return "%s.%s" % (h["c"]["id"], h["name"])
        return h.get("id") or ("the no-connect %s" % h["said"]).rstrip()

    def _end(self, wire: str, uid: str, at: tuple) -> tuple:
        """``(what the end is on, "")``, or ``(None, why it cannot be told)``."""
        there = self.drawn.get(at, [])
        drawn = "it is drawn on %s" % " and ".join(self._call(h) for h in there) if there else "it is drawn on nothing"
        if not uid:
            return None, "the file does not say what it is on; %s" % drawn
        on = self.by_id.get(uid, [])
        if not on:
            kind = self.kinds.get(uid)
            what = ("a thing that is not in it" if kind is None else "a %s" % _NAMED[kind] if kind in _NAMED
                    else "a record of kind %s, which Kabelschau does not know" % (kind or "?"))
            return None, "the file says it is on %s; %s" % (what, drawn)
        if len(on) > 1:
            return None, "the file gives one id to %s; %s" % (" and ".join(self._call(h) for h in on), drawn)
        if not any(h is on[0] for h in there):
            return None, "the file says it is on %s, but %s" % (self._call(on[0]), drawn)
        if on[0]["lists"] is not None and wire not in on[0]["lists"]:
            return None, "it is drawn on %s, which does not list the wire" % self._call(on[0])
        if on[0]["kind"] == "no-connect" and len(on[0]["lists"] or []) > 1:
            return None, "several wires end on %s" % self._call(on[0])
        return on[0], ""

    # ---- cables ----------------------------------------------------------------------------------
    def _members(self, r: dict, wires_say: str, what: str) -> list:
        """The wires in a cable, shield or twist: those it lists that say so too."""
        mine = _ids(r, "CONNECTEDWIREUNIQUEID")
        theirs = [w.get("UNIQUEID") for w in self._all("107") if r.get("UNIQUEID") in _ids(w, wires_say)]
        odd = [u for u in mine if u not in theirs] + [u for u in theirs if u not in mine]
        if odd:
            self.unsure.append((what, odd))
        return [u for u in mine if u in theirs]

    def _cables(self) -> None:
        self.cables, self.unsure, of = [], [], {}
        for i, r in enumerate(self.records):
            if r.get("RECORD") != "123":
                continue
            ref, params, rest = self._said(i, "123")
            c = of.get(ref) if ref else None        # one cable drawn at several places has one designator
            if c is None:
                c = {"id": self._id(ref, "C1", "cable"), "wires": []}
                comment = next((v for k, v in params.items() if _key(k) == "comment"), "")
                c["fields"] = {k: v for k, v in (("type", comment), ("part", _field(params, _PART_FIELDS)),
                                                 ("maker", _field(params, _MAKER_FIELDS))) if v}
                self.cables.append(c)
                of[ref] = c
                self._rest("cables", c["id"], rest)
            c["wires"] += [u for u in self._members(r, "CONNECTEDCABLEUNIQUEID", "cable %s" % c["id"]) if u not in c["wires"]]

    # ---- wires -----------------------------------------------------------------------------------
    def _wires(self) -> None:
        self.wires, self.runs, self.nodes, self.ends = [], {}, {}, []
        self.wire_of: dict = {}                 # unique id -> wire
        self.run_of: dict = {}                  # wire -> the run it goes through
        for s in self.splices:
            self.nodes[s["at"]] = s["tips"][0]
        in_cable = {}
        for c in self.cables:
            for u in c["wires"]:
                in_cable.setdefault(u, []).append(c["id"])
        self.on: dict = {}                      # holder (by identity) -> the wires that end on it
        for i, r in enumerate(self.records):
            if r.get("RECORD") != "107":
                continue
            ref, params, rest = self._said(i, "107")
            w = {"id": self._id(ref, "W", "wire", self.wire_ids)}
            uid, last = r.get("UNIQUEID"), max(1, int(r.get("LOCATIONCOUNT") or 1))
            points = [_place(r, "X%d" % n, "Y%d" % n) for n in range(1, last + 1)]
            places, labels = [], []
            for k, side, at in ((1, "from", points[0]), (2, "to", points[-1])):
                h, why = self._end(uid, r.get("ENDVERTEX%dCONNECTEDOBJECTUNIQUEID" % k, ""), at)
                if h is None:
                    end = {"id": self._id("", w["id"] + "-end", "end", quiet=True), "at": self._next("B"), "finish": UNRESOLVED}
                    self.note("unresolved-end", "%s: one end is not joined, as it cannot be told what it is on: %s. It is an open "
                              "end marked unresolved, an error until it is joined or its finish is chosen." % (w["id"], why),
                              w["id"], where=w["id"])
                elif h["kind"] == "no-connect":
                    end = {"id": self._id(h["said"], w["id"] + "-end", "end", quiet=True), "at": self._next("B")}
                    self.note("open-end", "Wires that end on a no-connect are kept with an open end there. How it is finished is not "
                              "in the diagram.", w["id"])
                if h is None or h["kind"] == "no-connect":
                    self.ends.append(end)
                    self.nodes[end["at"]] = at
                    w[side], place = end["id"], end["at"]
                elif h["kind"] == "splice":
                    w[side], place = h["id"], h["at"]
                else:
                    w[side], place = self._call(h), h["c"]["id"]
                    labels += [h["label"]] if h["label"] else []
                if h is not None:
                    self.on.setdefault(id(h), []).append(uid)
                places.append(place)
            if labels and len(set(labels)) == 1:
                w["signal"] = labels[0]
            self._spec(w, r, params)
            cables = in_cable.get(uid, [])
            if cables:
                w["cable"] = cables[0]
            if len(cables) > 1:
                self.note("cable-conflict", "A wire is in one cable. These are in several, and are kept in the first.",
                          "%s (%s)" % (w["id"], ", ".join(cables)))
            self.run_of[w["id"]], through = self._run(places, points, w["id"])
            if not {w["from"], w["to"]} & {e["id"] for e in self.ends}:     # an open end has one run: joined, it need not go there
                w["via"] = [through]
            self._rest("wires", w["id"], rest)
            self.wires.append(w)
            if uid:
                self.wire_of[uid] = w
        self._cross_check()

    def _spec(self, w: dict, r: dict, params: dict) -> None:
        said = {_key(k): v for k, v in params.items()}
        colour, gauge = said.get("color") or said.get("colour") or "", said.get("gauge", "")
        if colour:
            w["color"], known = _colour(colour)
            if not known:
                self.note("colour", "These colours are not ones Kabelschau knows, and are kept as written.", "%s: %s" % (w["id"], colour))
        else:
            self.note("no-colour", "These wires have no colour. The colour of their line is not taken for one.", w["id"])
        size = _gauge(gauge)
        if size:
            w.update(size)
        elif re.fullmatch(r"0*(?:\.0*)?", gauge):
            self.note("no-gauge", "These wires have no gauge (Altium writes 0). It has to be filled in.", w["id"])
        else:
            self.note("gauge", "These gauges cannot be read, as they are not a number with AWG or mm² after it. They are left out "
                      "and have to be filled in.", "%s: %s" % (w["id"], gauge))
        more = [int(v) for v, usual in ((r.get("SECONDARYCOLOR"), "255"), (r.get("TERTIARYCOLOR"), "65535"))
                if v and v != usual and v.isdigit()]
        if more:                                # blue, green, red from the top byte down
            self.note("colour", "These wires are drawn in a second or third colour, which is not kept.", "%s: %s" % (
                w["id"], " ".join("#%02X%02X%02X" % (n & 255, n >> 8 & 255, n >> 16 & 255) for n in more)))
        if _given(r.get("LIBREFERENCE")):
            self.note("parameters", "These wires are parts of a library. Which part is not kept.",
                      "%s: %s" % (w["id"], _given(r["LIBREFERENCE"])))
        if said.get("includecut", "").lower() == "no":
            self.note("include-cut", "These wires are left out of Altium's wiring list (Include Cut is No). Here they are "
                      "wires as any other, and are cut.", w["id"])

    def _run(self, places: list, points: list, wire: str) -> tuple:
        """The run a wire goes through, and what to call it by in the wire's ``via``. There is one run between
        each two places, for all the wires between them."""
        a, b = places
        if a == b:                              # there and back, so that its length is asked for
            node = self._next("B")
            self.nodes[node] = points[len(points) // 2] if len(points) > 2 else tuple((p + q) // 2 for p, q in zip(points[0], points[-1]))
            self.runs[node] = {"id": self._next("S"), "between": [a, node]}
            self.note("loopback", "A wire from a connector back to it is laid out to a branch point and back. Give that run half the "
                      "wire's length.", wire)
            return self.runs[node]["id"], node
        key = tuple(sorted(places))
        if key not in self.runs:
            self.runs[key] = {"id": self._next("S"), "between": [a, b]}
        return self.runs[key]["id"], self.runs[key]["id"]

    def _cross_check(self) -> None:
        """What is listed at one end only, and what a no-connect that no wire ends on is drawn at."""
        name = lambda u: self.wire_of[u]["id"] if u in self.wire_of else "a wire that is not in the file"    # noqa: E731
        doubt = {e["id"] for e in self.ends if e.get("finish")}         # said already, each with its reason
        doubt = {u for u, w in self.wire_of.items() if w["from"] in doubt or w["to"] in doubt}
        for h in self.pins + self.splices + self.markers:
            odd = [u for u in h["lists"] or [] if u not in self.on.get(id(h), []) and u not in doubt]
            if odd:
                self.note("link-conflict", "%s lists %s, which is not joined to it here." % (
                    self._call(h), " and ".join(dict.fromkeys(name(u) for u in odd))), where=h.get("id", ""))
        for what, odd in self.unsure:
            self.note("link-conflict", "The file says that %s of %s in one place and not in another: left out of it." % (
                " and ".join(dict.fromkeys(name(u) for u in odd)) + (" is part" if len(odd) == 1 else " are part"), what))
        for m in self.markers:
            if self.on.get(id(m)):
                continue
            pins = [h for h in self.drawn[m["tips"][0]] if h["kind"] == "pin"]
            if len(pins) != 1:
                self.note("nc-nowhere", "These no-connects are on no pin and no end of a wire, and are not kept.", m["said"] or "(no name)")
            elif self.on.get(id(pins[0])):
                self.note("nc-wired", "These pins are marked as not connected, and a wire ends on them. The wire is kept.", self._call(pins[0]))
            else:
                self.note("nc-pins", "These pins are marked as not connected. The mark is not kept: they are pins with no wire, "
                          "which the test table lists as open.", self._call(pins[0]))

    # ---- shields, twists, and what the project asks for --------------------------------------------
    def _around(self) -> None:
        """A shield or twist around all of a cable is the cable's, and a shield around all of a run of loose wires
        covers the run. Wires of a twist name it. Any other is said, as nothing in a design is just that."""
        for kind, say, key in (("117", "CONNECTEDSHIELDUNIQUEID", "shield"), ("118", "CONNECTEDTWISTUNIQUEID", "twisted")):
            for r in self._all(kind):
                before, found = len(self.unsure), self._members(r, say, "a %s" % _GROUPS[kind])
                inside = sorted((self.wire_of[u] for u in found if u in self.wire_of), key=lambda w: _natural(w["id"]))
                names = ", ".join(w["id"] for w in inside) or "no wire"
                if len(self.unsure) > before:
                    self.note(_GROUPS[kind], "The file does not agree with itself on the wires in a %s, so it is not kept: %s."
                              % (_GROUPS[kind], names))
                    continue
                ids = {w["id"] for w in inside}
                cable = next((c for c in self.cables if ids and ids == {w["id"] for w in self.wires if w.get("cable") == c["id"]}), None)
                runs = {self.run_of[w] for w in ids}
                whole = len(runs) == 1 and ids == {w for w, run in self.run_of.items() if run in runs}
                if cable:
                    cable["fields"][key] = True
                elif kind == "118":
                    self._twist(inside, names)
                elif kind == "117" and whole and not any(w.get("cable") for w in inside):
                    next(s for s in self.runs.values() if s["id"] in runs)["covering"] = "shield"
                else:
                    self.note(_GROUPS[kind], "A shield around some of the wires of a cable or a run is not kept: say it on a cable of "
                              "those wires.", names)

    def _twist(self, inside: list, names: str) -> None:
        had = {w.get("twist") for w in inside}
        if len(had) == 1 and None not in had and len(inside) == sum(w.get("twist") in had for w in self.wires):
            return                              # drawn a second time along the same wires
        why = ("fewer than two wires" if len(inside) < 2 else "wires that are not all in one cable" if
               len({w.get("cable") for w in inside}) > 1 else "wires that are in another twist already" if had != {None} else "")
        if why:
            return self.note("twist", "A twist is not kept, as it is around %s." % why, names)
        name = self._next("T")
        for w in inside:
            w["twist"] = name

    def _asked(self) -> None:
        """The connections the project's system design asks for, that no wire makes."""
        joined: dict = {}

        def root(x):
            while joined.setdefault(x, x) != x:
                x = joined[x]
            return x
        for w in self.wires:
            joined[root(w["from"])] = root(w["to"])
        for r in self._all("112"):
            pins = [self.by_id.get(r.get("HARNESSLOGICALSIGNALCONNECTION%dPIN" % n, ""), []) for n in (1, 2)]
            name = _given(r.get("NAME"))
            if any(len(p) != 1 or p[0]["kind"] != "pin" for p in pins):
                self.note("not-wired", "The project asks for connections to pins that are not in the diagram.", name or "(no name)")
            elif root(self._call(pins[0][0])) != root(self._call(pins[1][0])):
                self.note("not-wired", "The project asks for these connections, and no wire makes them.", "%s to %s%s" % (
                    self._call(pins[0][0]), self._call(pins[1][0]), " (%s)" % name if name else ""))

    # ---- the design ------------------------------------------------------------------------------
    def _document(self) -> dict:
        about = {_key(k): v for k, v in self.about.items()}
        meta = {k: about[k] for k in ("revision", "author", "date") if about.get(k) and not about[k].startswith("=")}
        texts = [t.replace("~1", "\n") for k in _TEXTS for r in self._all(k) for t in (_given(r.get("TEXT")),) if t and t[0] != "="]
        if texts:
            meta["notes"] = texts
            self.note("text", "Text written on the diagram is kept as notes of the design, without its place.")
        rest = sorted(k for k, v in self.about.items() if v and not v.startswith("=") and _key(k) not in (
            "title", "revision", "author", "date", "currentdate", "currenttime", "time", "documentname",
            "documentfullpathandname", "modifieddate", "applicationbuildnumber"))
        if rest:
            self.note("parameters", "Other parameters of the diagram are not kept: %s." % ", ".join(rest))
        for what, names in self.others.items():
            self.note("parameters", "Other parameters of %s are not kept: %s." % (what, ", ".join(sorted(names, key=str.lower))),
                      *{r for refs in names.values() for r in refs if r})
        empty = [c["id"] for c in self.cables if not any(w.get("cable") == c["id"] for w in self.wires)]
        if empty:
            self.note("cable-conflict", "Cables with no wire in them are not kept.", *empty)
        if self.runs:
            self.note("no-length", "A diagram has no lengths. Every run is without one, and formal output is held back until they are "
                      "filled in.")
        connectors = [{"id": c["id"], **({"label": c["said"]} if c["said"] and c["said"] != c["id"] else {}), "style": c["style"]}
                      for c in self.connectors]
        self._lay(connectors)
        nodes = [{"id": n, "pos": [round(v) for v in at]} for n, at in self.nodes.items()]
        title = about.get("title", "")
        doc = {"kabelschau": 2, "name": title if title and title[0] != "=" else self.name, "meta": meta, "styles": self.styles,
               "connectors": connectors, "topology": {"nodes": nodes, "segments": list(self.runs.values())},
               "splices": [{"id": s["id"], "at": s["at"], **({"label": s["said"]} if s["said"] not in ("", s["id"]) else {})}
                           for s in self.splices],
               "loose_ends": self.ends, "cables": [{"id": c["id"], **c["fields"]} for c in self.cables if c["id"] not in empty],
               "wires": self.wires}
        doc = {k: v for k, v in doc.items() if v or k in ("styles", "connectors", "topology", "wires")}
        doc["kabelschau"] = format_version(doc)
        return doc

    def _lay(self, connectors: list) -> None:
        """Everything where the diagram has it, at the size the editor draws connectors, and moved apart
        where a connector's pin table would cover another. The diagram's y points up."""
        spots, boxes = [(x * SCALE / 100000, -y * SCALE / 100000) for x, y in self.nodes.values()], []
        for c, out in zip(self.connectors, connectors):
            at = c["shape"] or [(*_place(c["record"], "LOCATION.X", "LOCATION.Y"), None)]
            sides = [sum(1 for s in at if s[2] == k) for k in range(4)]
            most = sides.index(max(sides))
            if sides.count(max(sides)) == 1:    # else the editor turns it to its first run
                out["exit"] = _EXITS[most]
            across, pins = most in (0, 2), max(c["names"], default=0)
            long = pins * 16 + 14               # the editor's own sizes (web/src/doc.ts)
            w, h = (38, long) if across else (long, 38)
            x, y = ((min(s[i] for s in at) + max(s[i] for s in at)) / 2 * SCALE / 100000 for i in (0, 1))
            x, y = x - w / 2, -y - h / 2
            table = pins * 20 + 30
            if across:
                left, right = (194, 34) if most == 0 else (34, 194)
                box = [x - left, y - max(22, (table - h) / 2), x + w + right, y + h + max(0, (table - h) / 2)]
            else:
                above, below = (34, 18 + table) if most == 1 else (18 + table, 34)
                side = max(0, (176 - w) / 2)
                box = [x - side, y - max(22, above), x + w + side, y + h + below]
            boxes.append((out, box, [x, y]))
        done: list = []
        for out, box, pos in sorted(boxes, key=lambda b: (b[1][1], b[1][0])):
            while hit := next((d for d in done if box[0] < d[2] and d[0] < box[2] and box[1] < d[3] and d[1] < box[3]), None):
                dx, dy = hit[2] - box[0], hit[3] - box[1]
                dx, dy = (dx, 0) if dx < dy else (0, dy)
                box[:] = [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy]
                pos[:] = [pos[0] + dx, pos[1] + dy]
            done.append(box)
            out["pos"] = pos
        places = [c["pos"] for c in connectors] + spots
        if places:
            left, top = (min(p[i] for p in places) for i in (0, 1))
            for c in connectors:
                c["pos"] = [round(c["pos"][0] - left), round(c["pos"][1] - top)]
            self.nodes = {n: (x - left, y - top) for n, (x, y) in zip(self.nodes, spots)}


def import_wiring(data: bytes, name: str = "harness") -> dict:
    """A .WirDoc's bytes as a design, with everything that was left out or is in doubt."""
    r, doc = _Reader(name), None
    try:
        doc = r.read(bytes(data))
    except Damaged as e:
        r.note("damaged-file", "The file cannot be read: %s." % e, level="error")
    except _Refused as e:
        r.note("not-a-diagram", str(e), level="error")
    except Exception as e:                  # a file no rule above foresaw: refuse it, do not crash the editor
        r.note("not-readable", "The file could not be read (%s: %s)." % (type(e).__name__, e), level="error")
    if doc is not None:
        for issue in Design(doc).errors:
            if issue.code == "bad-loose-end":       # an end marked unresolved, and said above
                continue
            if issue.item is not None or issue.code == "cable-spec-conflict":
                r.note(issue.code, "The design opens with an error to resolve before it is made: %s" % issue.message, issue.where)
            else:
                r.note("invalid-result", "The design made from this file is not valid: %s" % issue.message, issue.where, level="error")
    if any(i["level"] == "error" for i in r.issues):
        doc = None
    for i in r.issues:
        i["refs"].sort(key=_natural)
    r.issues.sort(key=lambda i: (i["level"] != "error", _ORDER.index(i["code"]) if i["code"] in _ORDER else len(_ORDER)))
    return {"format": "altium-wiring", "version": getattr(r, "version", ""), "document": doc, "issues": r.issues,
            "summary": {"connectors": len(doc["connectors"]) if doc else 0, "cables": len(doc.get("cables", [])) if doc else 0,
                        "wires": len(doc["wires"]) if doc else 0, "splices": len(doc.get("splices", [])) if doc else 0}}
