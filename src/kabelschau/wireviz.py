"""Read a WireViz harness description (the syntax of WireViz 0.4.1) as a Kabelschau design.

    from kabelschau.wireviz import import_wireviz
    result = import_wireviz(text, name="harness")
    result["document"]    # a format 2 design (4 when it says more), or None when it cannot be imported
    result["issues"]      # [{level, code, where, message, refs}], as Design.report() writes issues
    result["sourceMap"]   # where each connector, cable, wire, shield end and mate came from in the WireViz file
    result["summary"]     # {connectors, cables, wires}

An issue of level "error" means the file uses something whose wiring this reader cannot keep
(a loop, a wire that splits, a cable to more than two connectors, a pin mated twice...): nothing is
imported then, so that no drawing, cut list or BOM is made from a half-understood harness. A
"warning" means something was left out that does not change what is joined to what (colours of
the drawing, notes, images) or that changed form (a computed quantity now fixed).

Pure data: nothing is read from or written to disk, no image or URL is opened, nothing in the
file is executed, and the file's size, nesting, anchors and ranges are limited. The text is parsed
with PyYAML as WireViz parses it, so `ON`, `NO` and `001` mean here what they mean to WireViz; the
editor runs this same code in the browser for that reason.

This is an independent implementation of the WireViz input format as documented, written for
Kabelschau; it contains no WireViz code. docs/compatibility.md lists what is read and how.
"""
from __future__ import annotations

import math
import re

from . import bought
from .design import Design
from .formats import format_version

WIREVIZ_VERSION = "0.4.1"
MAX_BYTES = 1_000_000           # WireViz files are a few kilobytes
MAX_ITEMS = 200_000             # every value visited, each repeat of an anchor counted again
MAX_DEPTH = 64
MAX_RANGE = 1000                # pins or wires in one written range such as 1-1000

_TOP = ("connectors", "cables", "connections", "additional_bom_items", "metadata", "options", "tweak")
_LOOK = ("bgcolor", "bgcolor_title", "color", "image", "show_name")
_CONNECTOR_KEYS = set(_LOOK) | {
    "manufacturer", "mpn", "supplier", "spn", "pn", "style", "category", "type", "subtype", "pincount",
    "notes", "pins", "pinlabels", "pincolors", "show_pincount", "hide_disconnected_pins", "loops",
    "ignore_in_bom", "additional_components"}
_CABLE_KEYS = set(_LOOK) | {
    "manufacturer", "mpn", "supplier", "spn", "pn", "category", "type", "gauge", "gauge_unit",
    "show_equiv", "length", "length_unit", "wirecount", "shield", "notes", "colors", "wirelabels",
    "color_code", "show_wirecount", "show_wirenumbers", "ignore_in_bom", "additional_components"}
_CONNECTOR_LOOK = set(_LOOK) | {"pincolors", "show_pincount", "hide_disconnected_pins"}
_CABLE_LOOK = set(_LOOK) | {"show_wirecount", "show_wirenumbers", "show_equiv"}
_COMPONENT_KEYS = {"type", "subtype", "manufacturer", "mpn", "supplier", "spn", "pn", "qty", "unit",
                   "qty_multiplier", "bgcolor"}
_LENGTH_MM = {"mm": 1.0, "cm": 10.0, "dm": 100.0, "m": 1000.0, "in": 25.4, "ft": 304.8}
_CODES = ("BK", "WH", "GY", "PK", "RD", "OG", "YE", "OL", "GN", "TQ", "LB", "BU", "VT", "BN", "BG", "IV",
          "SL", "CU", "SN", "SR", "GD")
_ARROW = re.compile(r"<?(-+|=+)>?")


def _colour_codes() -> dict:
    """The colour sequences of the cable colour standards WireViz names, built from the standards."""
    major, minor = ("WH", "RD", "BK", "YE", "VT"), ("BU", "OG", "GN", "BN", "SL")
    tel, telalt = [], []
    for a in major:                       # 25-pair code: each pair as ring then tip, or tip then ring
        for b in minor:
            tel += [b + a, a + b]
            telalt += [a + b, b if a == "WH" else b + a]
    din = ("WH BN GN YE GY PK BU RD BK VT GYPK RDBU WHGN BNGN WHYE YEBN WHGY GYBN WHPK PKBN WHBU BNBU "
           "WHRD BNRD WHBK BNBK GYGN YEGY PKGN YEPK GNBU YEBU GNRD YERD GNBK YEBK GYBU PKBU GYRD PKRD "
           "GYBK PKBK BUBK RDBK").split()                         # DIN 47100, 44 conductors
    return {"DIN": din, "IEC": "BN RD OG YE GN BU VT GY WH BK".split(), "BW": ["BK", "WH"],
            "TEL": tel, "TELALT": telalt,
            "T568A": "WHGN GN WHOG BU WHBU OG WHBN BN".split(), "T568B": "WHOG OG WHGN BU WHBU GN WHBN BN".split()}


_COLOUR_CODES = _colour_codes()


class _Stop(Exception):
    """The file cannot be read any further."""


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _number(v):
    """A finite int or float (not a bool), else None."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return None
    return v


def _tidy(x: float):
    x = round(x, 6)
    return int(x) if x == int(x) else x


def _text(v) -> str:
    return "" if v is None else str(v)


def _colour(c) -> str:
    """WireViz colour (RD, RDWH, #FF0000) as Kabelschau writes it (RD, RD/WH, #FF0000)."""
    s = _text(c).strip()
    if not s or s.startswith("#"):
        return s
    up = s.upper()
    if len(up) % 2 == 0 and all(up[i:i + 2] in _CODES for i in range(0, len(up), 2)):
        return "/".join(up[i:i + 2] for i in range(0, len(up), 2))
    return s


def _measure(data) -> str | None:
    seen, stack = 0, [(data, 0)]
    while stack:
        v, depth = stack.pop()
        seen += 1
        if seen > MAX_ITEMS:
            return "it has more than %d values, counting each repeat of an anchor" % MAX_ITEMS
        if depth > MAX_DEPTH:
            return "it is nested more than %d levels deep" % MAX_DEPTH
        if isinstance(v, dict):
            stack.extend((x, depth + 1) for kv in v.items() for x in kv)
        elif isinstance(v, list):
            stack.extend((x, depth + 1) for x in v)
    return None


class _Reader:
    def __init__(self, name: str):
        self.name = name or "harness"
        self.issues: list = []
        self._grouped: dict = {}            # (code, what) -> issue, so one note covers every object
        self.connectors: dict = {}          # designator -> {"tpl", "pins", "pincount", "labels", "attrs", "used"}
        self.cables: dict = {}              # designator -> {"tpl", "attrs", "colors", "wirecount", ...}
        self.cores: dict = {}               # (cable, core) -> {"from": [...], "to": [...], "sets": [...]}
        self.order: list = []               # creation order of instances: ("connector"|"cable", designator)
        self.mates: list = []               # {"from", "to", "direction", "pins": [(pin, pin)] or None, "path"}

    # ---- issues ------------------------------------------------------------------------------
    def error(self, code: str, path: str, message: str, refs=()) -> None:
        self.issues.append({"level": "error", "code": code, "where": path, "message": message, "refs": list(refs)})

    def warn(self, code: str, path: str, message: str, refs=()) -> None:
        self.issues.append({"level": "warning", "code": code, "where": path, "message": message, "refs": list(refs)})

    def note(self, code: str, what: str, path: str, message: str, ref: str) -> None:
        """A warning that collects every object it applies to."""
        key = (code, what)
        if key not in self._grouped:
            self._grouped[key] = {"level": "warning", "code": code, "where": path, "message": message, "refs": []}
            self.issues.append(self._grouped[key])
        if ref not in self._grouped[key]["refs"]:
            self._grouped[key]["refs"].append(ref)

    # ---- reading -----------------------------------------------------------------------------
    def run(self, text: str) -> dict | None:
        if len(text.encode("utf-8")) > MAX_BYTES:
            self.error("too-large", "", "The file is larger than %d bytes, more than any WireViz harness needs." % MAX_BYTES)
            raise _Stop
        import yaml                 # not at the top: see reader._loader
        try:
            data = yaml.safe_load(text)
        except yaml.YAMLError as e:
            self.error("parse-error", "", "Not valid YAML: %s" % str(e).splitlines()[0])
            raise _Stop
        except RecursionError:
            self.error("too-complex", "", "The file is not read: it is nested more than %d levels deep." % MAX_DEPTH)
            raise _Stop
        too_much = _measure(data)
        if too_much:
            self.error("too-complex", "", "The file is not read: %s." % too_much)
            raise _Stop
        if not isinstance(data, dict):
            self.error("not-wireviz", "", "A WireViz file is a mapping of sections at its top level.")
            raise _Stop
        for key in data:
            if key not in _TOP:
                self.warn("unknown-section", str(key), "'%s' is not a WireViz section and is not read; WireViz ignores it too." % key)

        self.templates = {"connector": self._section(data, "connectors"), "cable": self._section(data, "cables")}
        options = data.get("options") or {}
        if not isinstance(options, dict):
            self.error("invalid-wireviz", "options", "'options' must be a mapping.")
            raise _Stop
        self.sep = options.get("template_separator", ".")
        if not isinstance(self.sep, str) or not self.sep:
            self.error("invalid-wireviz", "options.template_separator", "The template separator must be a text.")
            raise _Stop
        for key in options:
            if key != "template_separator":
                self.note("appearance", "options", "options", "WireViz's drawing options are not kept.", str(key))
        if data.get("tweak"):
            self.warn("appearance", "tweak", "'tweak' changes WireViz's Graphviz output only and is not kept.")

        sets = data.get("connections")
        if sets is None:
            sets = []
        if not isinstance(sets, list):
            self.error("invalid-wireviz", "connections", "'connections' must be a list of connection sets.")
            raise _Stop
        self._spent = 0                     # pins and wires named by ranges, against MAX_ITEMS
        self._designators: dict = {}        # designator -> template, as in a connection set
        self._auto: dict = {}               # template -> instances made without a name
        for i, cset in enumerate(sets):
            self._connection_set(i, cset)
        used = set(self._designators.values())
        for kind in ("connector", "cable"):
            unused = [str(k) for k in self.templates[kind] if k not in used]
            if unused:
                self.warn("unused-definition", kind + "s", "Not used in any connection, so WireViz does not draw "
                          "them either, and they are not imported: %s." % ", ".join(unused), unused)
        return self._document(data)

    def _section(self, data: dict, key: str) -> dict:
        sec = data.get(key)
        if sec is None:
            return {}
        if not isinstance(sec, dict):
            self.error("invalid-wireviz", key, "'%s' must be a mapping of designators to their attributes." % key)
            raise _Stop
        allowed = _CONNECTOR_KEYS if key == "connectors" else _CABLE_KEYS
        for name, attrs in sec.items():
            if not isinstance(name, str):
                self.error("bad-designator", "%s.%s" % (key, name), "Designator %r must be a text." % (name,))
                raise _Stop
            if not isinstance(attrs, dict):
                self.error("invalid-wireviz", "%s.%s" % (key, name), "%s must be a mapping of attributes." % name)
                raise _Stop
            unknown = sorted(str(k) for k in attrs if k not in allowed)
            if unknown:
                self.error("invalid-wireviz", "%s.%s" % (key, name), "%s has attributes WireViz %s does not know: %s."
                           % (name, WIREVIZ_VERSION, ", ".join(unknown)), [name])
        return sec

    # ---- connection sets ---------------------------------------------------------------------
    def _expand(self, value, path: str) -> list:
        """Pins or wires as written (5, 'GND', '1-4', a list of these) as a list, like WireViz."""
        out = []
        for e in (value if isinstance(value, list) else [value]):
            if isinstance(e, (list, dict)):
                raise ValueError("%s: a pin or wire cannot be a %s" % (path, type(e).__name__))
            s = str(e)
            if "-" in s:
                a, b = s.split("-", 1)
                try:
                    a, b = int(a), int(b)
                except ValueError:
                    out.append(s)
                    continue
                if abs(b - a) + 1 > MAX_RANGE:
                    raise ValueError("%s: the range %s covers more than %d pins or wires" % (path, s, MAX_RANGE))
                out.extend(range(a, b + 1) if a <= b else range(a, b - 1, -1))
                self._spent += abs(b - a) + 1
                if self._spent > MAX_ITEMS:
                    self.error("too-complex", path, "The file is not read: its connections name more than %d pins "
                               "and wires." % MAX_ITEMS)
                    raise _Stop
            else:
                try:
                    out.append(int(s))
                except ValueError:
                    out.append(s)
        return out

    def _resolve(self, item, path: str) -> str:
        if not isinstance(item, str):
            raise ValueError("%s: %r is not a designator" % (path, item))
        if self.sep in item:
            if item.count(self.sep) > 1:
                raise ValueError("%s: %s has more than one template separator '%s'" % (path, item, self.sep))
            tpl, designator = item.split(self.sep)
            if designator == "":
                self._auto[tpl] = self._auto.get(tpl, 0) + 1
                designator = "__%s_%d" % (tpl, self._auto[tpl])
            if self._designators.get(designator, tpl) != tpl:
                raise ValueError("%s: %s is made from %s already, not from %s"
                                 % (path, designator, self._designators[designator], tpl))
            self._designators[designator] = tpl
            return designator
        self._designators.setdefault(item, item)
        return item

    def _kind(self, designator: str) -> str:
        tpl = self._designators[designator]
        if designator in self.connectors:
            return "connector"
        if tpl in self.templates["connector"]:
            self._make_connector(designator, tpl)
            return "connector"
        if designator in self.cables:
            return "cable"
        if tpl in self.templates["cable"]:
            self._make_cable(designator, tpl)
            return "cable"
        if _ARROW.fullmatch(designator):
            return "arrow"
        raise ValueError("%s is not a connector, a cable or an arrow" % tpl)

    def _connection_set(self, i: int, cset) -> None:
        path = "connections[%d]" % i
        if not isinstance(cset, list):
            self.error("invalid-wireviz", path, "A connection set must be a list.")
            return
        try:
            counts = []
            for entry in cset:
                if isinstance(entry, list):
                    counts.append(len(entry))
                elif isinstance(entry, dict):
                    if len(entry) != 1:
                        raise ValueError("an entry names %d components; write one per line" % len(entry))
                    counts.append(len(self._expand(next(iter(entry.values())), path)))
                elif not isinstance(entry, str):
                    raise ValueError("%r is not a component" % (entry,))
            if counts and any(counts) and len(set(counts)) > 1:
                raise ValueError("its entries name different numbers of connections (%s)"
                                 % ", ".join(str(c) for c in counts))
            n = counts[0] if counts and any(counts) else 1
            columns = []
            for entry in cset:
                if isinstance(entry, str):
                    column = [(self._resolve(entry, path), 1) for _ in range(n)]
                elif isinstance(entry, list):
                    column = [(self._resolve(x, path), 1) for x in entry]
                else:
                    key, value = next(iter(entry.items()))
                    designator = self._resolve(key, path)
                    column = [(designator, p) for p in self._expand(value, path)]
                columns.append(column)
            want = None
            kinds = []
            for column in columns:
                ks = {self._kind(d) for d, _ in column}
                k = "connector" if ks == {"connector"} else "cable/arrow" if ks <= {"cable", "arrow"} else "mixed"
                if k == "mixed" or (want is not None and k != want):
                    raise ValueError("connectors and cables must alternate (found %s)"
                                     % ", ".join(sorted({d for d, _ in column})))
                want = "cable/arrow" if k == "connector" else "connector"
                kinds.append([self._kind(d) for d, _ in column])
        except ValueError as e:
            self.error("invalid-wireviz", path, "%s." % str(e)[:1].upper() + str(e)[1:] if str(e) else "Not readable.")
            return

        for j, ks in enumerate(kinds):
            if "arrow" not in ks:
                continue
            if set(ks) != {"arrow"} or j in (0, len(columns) - 1):
                self.error("mate", path, "A mating arrow joins the connectors on either side of it, in a column of "
                           "arrows only; %s." % ("this column mixes arrows and cables" if set(ks) != {"arrow"}
                                                else "an arrow cannot start or end a connection set"))
                return
            try:
                for row, (arrow, _) in enumerate(columns[j]):
                    self._mate(path, arrow, columns[j - 1][row], columns[j + 1][row], row)
            except ValueError as e:
                self.error("mate", path, str(e) + ".")
                return
        for row in range(len(columns[0]) if columns else 0):
            for j, column in enumerate(columns):
                designator, core = column[row]
                if kinds[j][row] != "cable":
                    continue
                left = columns[j - 1][row] if j > 0 else None
                right = columns[j + 1][row] if j + 1 < len(columns) else None
                try:
                    self._connect(i, designator, core, left, right)
                except ValueError as e:
                    self.error("invalid-wireviz", path, str(e) + ".", [designator])

    def _mate(self, path: str, arrow: str, left, right, row: int) -> None:
        """A mating arrow: ``-`` mates the pins on either side, row by row; ``=`` mates the two
        connectors as a whole (WireViz reads it in the first row only). ``<`` and ``>`` say which way
        it is drawn."""
        direction = {(True, True): "both", (False, True): "forward", (True, False): "back",
                     (False, False): "none"}[(arrow.startswith("<"), arrow.endswith(">"))]
        a, b = left[0], right[0]
        if any(self.connectors[x].get("bad") for x in (a, b)):
            return
        if "-" in arrow:
            pair = (self._pin(a, left[1]), self._pin(b, right[1]))
        elif row:
            return
        else:
            pair = None
        for m in self.mates:
            if (m["from"], m["to"], m["direction"]) == (a, b, direction) and m["path"] == path and pair and m["pins"] is not None:
                m["pins"].append(pair)
                return
        self.mates.append({"from": a, "to": b, "direction": direction, "pins": [pair] if pair else None, "path": path})

    def _pin(self, connector: str, pin) -> int:
        c = self.connectors[connector]
        pins, labels = c["pins"], c["labels"]
        if pin in pins and pin in labels and pins.index(pin) != labels.index(pin):
            raise ValueError("%s:%s names one pin by number and another by label" % (connector, pin))
        if pin in labels:
            if labels.count(pin) > 1:
                raise ValueError("%s has more than one pin labelled %s, so the label names none of them" % (connector, pin))
            pin = pins[labels.index(pin)]
        if pin not in pins:
            raise ValueError("%s has no pin %s" % (connector, pin))
        c["used"].add(pin)
        return pin

    def _core(self, cable: str, ref) -> int | str:
        c = self.cables[cable]
        colors, labels = c["colors"], c["wirelabels"]
        if ref in colors and ref in labels and colors.index(ref) != labels.index(ref):
            raise ValueError("%s:%s names one wire by colour and another by label" % (cable, ref))
        if ref in colors:
            if colors.count(ref) > 1:
                raise ValueError("%s has more than one %s wire, so the colour names none of them" % (cable, ref))
            return colors.index(ref) + 1
        if ref in labels:
            if labels.count(ref) > 1:
                raise ValueError("%s has more than one wire labelled %s" % (cable, ref))
            return labels.index(ref) + 1
        if ref == "s" and c["shield"]:
            return "s"
        if not _is_int(ref) or not 1 <= ref <= c["wirecount"]:
            raise ValueError("%s has %d wires; there is no wire %s" % (cable, c["wirecount"], ref))
        return ref

    def _connect(self, i: int, cable: str, ref, left, right) -> None:
        if cable not in self.cables or self.cables[cable].get("bad"):
            return
        ends = []
        for end in (left, right):
            if end is None:
                ends.append(None)
            elif end[0] not in self.connectors or self.connectors[end[0]].get("bad"):
                return
            else:
                ends.append((end[0], self._pin(end[0], end[1])))
        core = self._core(cable, ref)
        self.cables[cable]["terminations"] += 1
        slot = self.cores.setdefault((cable, core), {"from": [], "to": [], "sets": []})
        if ends[0]:
            slot["from"].append(ends[0])
        if ends[1]:
            slot["to"].append(ends[1])
        if i not in slot["sets"]:
            slot["sets"].append(i)

    # ---- components --------------------------------------------------------------------------
    def _make_connector(self, designator: str, tpl: str) -> None:
        a = self.templates["connector"][tpl]
        path = "connectors.%s" % tpl
        c = {"tpl": tpl, "attrs": a, "pins": [], "labels": [], "pincount": 0, "used": set()}
        self.connectors[designator] = c
        self.order.append(("connector", designator))
        if "." in designator or any(ch.isspace() for ch in designator):
            self.error("bad-designator", path, "%s: a designator with '.' or a space cannot name a Kabelschau connector." % designator, [designator])
            c["bad"] = True
            return
        lists = {}
        for key in ("pins", "pinlabels", "pincolors"):
            v = a.get(key)
            if v is not None and not isinstance(v, list):
                self.error("invalid-wireviz", "%s.%s" % (path, key), "%s must be a list." % key, [designator])
                c["bad"] = True
                return
            lists[key] = list(v or [])
        pincount = a.get("pincount")
        if pincount is not None and (not _is_int(pincount) or pincount < 1):
            self.error("invalid-wireviz", path + ".pincount", "pincount must be a whole number above 0.", [designator])
            c["bad"] = True
            return
        if a.get("style") == "simple":
            if pincount and pincount > 1:
                self.error("invalid-wireviz", path, "A connector of style simple has one pin.", [designator])
                c["bad"] = True
                return
            pincount = 1
        if not pincount:
            pincount = max(len(lists["pins"]), len(lists["pinlabels"]), len(lists["pincolors"]))
        if not pincount:
            self.error("invalid-wireviz", path, "%s needs a pincount, pins, pinlabels or pincolors." % tpl, [designator])
            c["bad"] = True
            return
        pins = lists["pins"] or list(range(1, pincount + 1))
        try:
            unique = len(set(pins)) == len(pins)
        except TypeError:
            unique = False
        if not unique:
            self.error("invalid-wireviz", path + ".pins", "The pins of %s are not unique." % tpl, [designator])
            c["bad"] = True
            return
        names = None
        if any(not _is_int(p) or p < 1 for p in pins):
            # pins named by letters (T, R, S; z2, b2...): kept as the names of the model's cavities, in
            # their order, which is how Kabelschau numbers them
            bad = [p for i, p in enumerate(pins, 1) if not isinstance(p, (str, int)) or isinstance(p, bool)
                   or (_is_int(p) and p != i) or not _text(p).strip() or "." in _text(p)
                   or any(ch.isspace() for ch in _text(p))]
            if bad:
                self.error("pin-name", path + ".pins", "%s has pins named %s. Kabelschau keeps pin names that are text "
                           "without a dot or a space, and a pin named by a number must be that cavity (in the order "
                           "of pins)." % (designator, ", ".join(repr(p) for p in bad)), [designator])
                c["bad"] = True
                return
            names = [_text(p) for p in pins]
        c.update(pins=pins, labels=lists["pinlabels"], pincount=pincount, names=names)
        if a.get("loops"):
            self.error("loops", path + ".loops", "%s joins pins with loops; loops are not read yet." % designator, [designator])
        if set(a) & _CONNECTOR_LOOK:
            self.note("appearance", "connectors", "connectors", "How WireViz draws a connector (its colours, image, "
                      "and which pins and counts it shows) is not kept.", designator)
        if a.get("notes") not in (None, ""):
            self.note("not-kept", "connectors.notes", path + ".notes", "Connector notes are not kept.", designator)
        if any(a.get(k) not in (None, "") for k in ("pn", "supplier", "spn")):
            self.note("not-kept", "connectors.order", path, "A connector's own part number (pn) and supplier "
                      "(supplier, spn) are not kept; its maker and part (manufacturer, mpn) are.", designator)
        if a.get("ignore_in_bom"):
            self.note("bom", "connectors.ignore_in_bom", path + ".ignore_in_bom",
                      "ignore_in_bom is not kept: Kabelschau counts these connectors in its bill of materials.", designator)

    def _make_cable(self, designator: str, tpl: str) -> None:
        a = self.templates["cable"][tpl]
        path = "cables.%s" % tpl
        c = {"tpl": tpl, "attrs": a, "colors": [], "wirelabels": [], "wirecount": 0, "shield": bool(a.get("shield")),
             "terminations": 0, "bundle": a.get("category") == "bundle"}
        self.cables[designator] = c
        self.order.append(("cable", designator))
        try:
            if "." in designator or any(ch.isspace() for ch in designator):
                raise ValueError("%s: a designator with '.' or a space cannot name a Kabelschau cable" % designator)
            for key in ("colors", "wirelabels"):
                if a.get(key) is not None and not isinstance(a[key], list):
                    raise ValueError("%s must be a list" % key)
            wirecount, colors = a.get("wirecount"), list(a.get("colors") or [])
            if wirecount is not None and (not _is_int(wirecount) or wirecount < 1):
                raise ValueError("wirecount must be a whole number above 0")
            if wirecount:
                if not colors and a.get("color_code") is not None:
                    code = a["color_code"]
                    if code not in _COLOUR_CODES:
                        raise ValueError("color_code %s is not one WireViz knows" % code)
                    if code == "DIN" and wirecount > len(_COLOUR_CODES["DIN"]):
                        raise ValueError("DIN 47100 colours are read for up to %d wires" % len(_COLOUR_CODES["DIN"]))
                    colors = list(_COLOUR_CODES[code])
                elif not colors:
                    colors = [""] * wirecount
                colors = (colors * (wirecount // len(colors) + 1))[:wirecount]
            elif colors:
                wirecount = len(colors)
            else:
                raise ValueError("%s needs a wirecount or colors" % tpl)
            if c["shield"] and "s" in (a.get("wirelabels") or []):
                raise ValueError("'s' cannot label a wire of a shielded cable")
            for key in ("manufacturer", "mpn", "supplier", "spn", "pn"):
                if isinstance(a.get(key), list):
                    if not c["bundle"]:
                        raise ValueError("a list of %s is allowed for a bundle only" % key)
                    if len(a[key]) != wirecount:
                        raise ValueError("the list of %s must have one entry per wire" % key)
        except ValueError as e:
            self.error("invalid-wireviz", path, "%s." % e, [designator])
            c["bad"] = True
            return
        c.update(colors=colors, wirelabels=list(a.get("wirelabels") or []), wirecount=wirecount)
        if set(a) & _CABLE_LOOK or not isinstance(a.get("shield", False), bool):
            self.note("appearance", "cables", "cables", "How WireViz draws a cable (its colours, image, the colour of "
                      "its shield, and which numbers it shows) is not kept.", designator)
        if a.get("notes") not in (None, ""):
            self.note("not-kept", "cables.notes", path + ".notes", "Cable notes are not kept.", designator)
        if any(a.get(k) not in (None, "") for k in ("pn", "supplier", "spn")):
            self.note("not-kept", "cables.order", path, "A cable's own part number (pn) and supplier "
                      "(supplier, spn) are not kept; its maker and part (manufacturer, mpn) are.", designator)
        if c["bundle"] and _text(a.get("type")).strip():
            self.note("not-kept", "cables.bundle-type", path + ".type", "The type of a bundle's wires is not kept: a "
                      "bundle is loose wires, not a cable with a type.", designator)
        if a.get("ignore_in_bom"):
            self.note("bom", "cables.ignore_in_bom", path + ".ignore_in_bom",
                      "ignore_in_bom is not kept: Kabelschau counts these wires in its bill of materials.", designator)

    def _gauge(self, designator: str) -> dict:
        a, path = self.cables[designator]["attrs"], "cables.%s.gauge" % self.cables[designator]["tpl"]
        g, unit = a.get("gauge"), a.get("gauge_unit")
        if g is None:
            return {}
        if isinstance(g, str):
            parts = g.split(" ")
            if len(parts) != 2:
                self.error("invalid-wireviz", path, "%s: a gauge is a number, or a number and a unit separated by a space." % designator, [designator])
                return {}
            g, unit = parts
            try:
                g = float(g)
            except ValueError:
                g = None
        elif _number(g) is None:
            self.error("invalid-wireviz", path, "%s: the gauge %r is not a number." % (designator, g), [designator])
            return {}
        unit = "mm2" if unit is None else str(unit)
        if g is None or not math.isfinite(g) or g <= 0:
            self.note("not-kept", "gauge-value", path, "A gauge that is not a positive number is not kept.", designator)
            return {}
        if unit.upper() == "AWG":
            return {"awg": _tidy(g)}
        if unit in ("mm2", "mm\u00b2"):
            return {"mm2": _tidy(g)}
        self.note("not-kept", "gauge-unit", path, "Gauges in units other than AWG and mm2 are not kept.", designator)
        return {}

    def _length(self, designator: str):
        a, path = self.cables[designator]["attrs"], "cables.%s.length" % self.cables[designator]["tpl"]
        v, unit = a.get("length", 0), a.get("length_unit")
        if isinstance(v, str):
            parts = v.split(" ")
            try:
                if len(parts) != 2:
                    raise ValueError
                v, unit = float(parts[0]), parts[1]
            except ValueError:
                self.error("invalid-wireviz", path, "%s: a length is a number, or a number and a unit separated by a space." % designator, [designator])
                return None
        elif _number(v) is None:
            self.error("invalid-wireviz", path, "%s: the length %r is not a number." % (designator, v), [designator])
            return None
        if not math.isfinite(v) or v <= 0:
            return None                     # WireViz's default of 0 means no length is given
        unit = "m" if unit is None else str(unit)
        if unit not in _LENGTH_MM:
            self.note("not-kept", "length-unit", path, "Lengths in units other than %s are not kept."
                      % ", ".join(_LENGTH_MM), designator)
            return None
        return _tidy(v * _LENGTH_MM[unit])

    def _label(self, connector: str, pin) -> str:
        """The label of a pin, by its number, or by its place among the connector's named pins."""
        names = self.connectors[connector].get("names")
        return self._labels[connector][names.index(_text(pin)) if names else pin - 1]

    # ---- the design --------------------------------------------------------------------------
    def _document(self, data: dict) -> dict:
        styles, style_of, connectors, labels_of = [], {}, [], {}
        source: dict = {"connectors": {}, "cables": {}, "wires": {}}
        for kind, designator in self.order:
            if kind != "connector" or self.connectors[designator].get("bad"):
                continue
            c = self.connectors[designator]
            a = c["attrs"]
            names = c.get("names")
            count = max(c["pincount"], len(names)) if names else max([c["pincount"]] + c["pins"])
            numbered = names is not None or c["pins"] == list(range(1, len(c["pins"]) + 1))
            if not numbered:
                self.note("pins", "connectors.pins", "connectors.%s.pins" % c["tpl"], "Pins are numbered as written, "
                          "from 1 up to the highest: a pin left out of the list is shown as an unused pin.", designator)
            labels = [""] * count
            for i, (pin, label) in enumerate(zip(c["pins"], c["labels"])):
                if isinstance(label, bool):
                    self.note("yaml-1.1", "pinlabels-bool", "connectors.%s.pinlabels" % c["tpl"],
                              "A pin label such as ON, OFF, YES or NO is read by YAML 1.1 as true or false, and WireViz "
                              "shows it as True or False; so does this import. Quote the label to keep the word.", designator)
                labels[i if names else pin - 1] = "" if label is None else _text(label)
            if len(c["labels"]) > len(c["pins"]):
                self.note("not-kept", "pinlabels-extra", "connectors.%s.pinlabels" % c["tpl"],
                          "There are more pin labels than pins; the extra labels are not kept.", designator)
            labels_of[designator] = labels
            while labels and labels[-1] == "":
                labels = labels[:-1]
            model = ", ".join(_text(a.get(k)).strip() for k in ("type", "subtype") if _text(a.get(k)).strip())
            maker, part = _text(a.get("manufacturer")).strip(), _text(a.get("mpn")).strip()
            if c["tpl"] not in style_of:        # a WireViz template is a connector model: one style each
                style_of[c["tpl"]] = c["tpl"]
                style = {"id": c["tpl"], "model": model or part or "%d-pin connector" % count, "pincount": count}
                if names:
                    style["pins"] = names
                style.update({k: v for k, v in (("maker", maker), ("part", part)) if v})
                if labels:
                    style["signals"] = labels
                styles.append(style)
            connectors.append({"id": designator, "style": style_of[c["tpl"]]})
            source["connectors"][designator] = dict({"path": "connectors.%s" % c["tpl"]},
                                                    **({"template": c["tpl"]} if c["tpl"] != designator else {}),
                                                    **({} if numbered else {"pins": c["pins"]}))
        self._labels = labels_of

        segments, cables, wires, loose_ends = [], [], [], []
        nodes, taken = [], {c["id"] for c in connectors}

        def fresh(want: str) -> str:
            name, n = want, 1
            while name in taken:
                n += 1
                name = "%s-%d" % (want, n)
            taken.add(name)
            return name

        for kind, designator in self.order:
            if kind != "cable" or self.cables[designator].get("bad"):
                continue
            c = self.cables[designator]
            path = "cables.%s" % c["tpl"]
            made, unused, refused, shield_end = [], [], False, None
            for core in list(range(1, c["wirecount"] + 1)) + (["s"] if c["shield"] else []):
                slot = self.cores.get((designator, core))
                ref = "%s:%s" % (designator, core)
                if not slot:
                    if core != "s":
                        unused.append(core)
                    continue
                if len(slot["from"]) > 1 or len(slot["to"]) > 1:
                    self.error("split-wire", path, "Wire %s is joined to more than one pin at one end; a wire that "
                               "splits is not read yet." % ref, [designator])
                    refused = True
                elif core == "s" and not (slot["from"] and slot["to"]):
                    # an end of the shield, terminated on that pin (shield_ends); the file says nothing
                    # of the other end, and nothing is assumed of it
                    for x, px in slot["from"] or slot["to"]:
                        shield_end = ("%s.%s" % (x, px), slot["sets"])
                elif not slot["from"] or not slot["to"]:
                    # joined to a pin at one end only, or at neither: a loose end stands for the connector
                    # that is not there, on its side of the cable, by a key of its own ((core, 0) or (core, 1))
                    a, b = (slot[k][0] if slot[k] else ((core, i), None) for i, k in enumerate(("from", "to")))
                    made.append((core,) + a + b + (slot["sets"],))
                    self.note("loose-end", "loose-end", path, "Wires connected at one end only are kept with a loose end "
                              "where the cable ends. WireViz does not say how such an end is finished: say it on each, "
                              "or join it if it was left out by mistake.", ref)
                elif slot["from"][0][0] == slot["to"][0][0]:
                    self.error("loopback", path, "Wire %s starts and ends on %s; a cable back to its own connector is "
                               "not read yet." % (ref, slot["from"][0][0]), [designator])
                    refused = True
                else:
                    made.append((core,) + slot["from"][0] + slot["to"][0] + (slot["sets"],))
            if refused:
                continue
            if unused and made:
                self.note("not-kept", "unused-core", path, "Wires connected at neither end are not kept; a cable "
                          "keeps its number of cores.",
                          "%s:%s" % (designator, ",".join(str(u) for u in unused)))
            if not made:
                self.note("not-kept", "unused-cable", path, "Cables with no wire connected are not kept.", designator)
                continue
            # The cable has two ends: put every connector at one of them, each wire joining one to the other.
            side: dict = {}
            links: dict = {}
            for _core, ca, _pa, cb, _pb, _sets in made:
                links.setdefault(ca, []).append(cb)
                links.setdefault(cb, []).append(ca)
            clash = None
            for _core, start, _pa, _cb, _pb, _sets in made:
                if start in side:
                    continue
                side[start], todo = 0, [start]
                while todo and not clash:
                    here = todo.pop()
                    for there in links[here]:
                        if there not in side:
                            side[there] = 1 - side[here]
                            todo.append(there)
                        elif side[there] == side[here]:
                            clash = (here, there)
            if clash:
                self.error("cable-ends", path, "The wires of %s join %s and %s to connectors at both of the cable's ends, "
                           "so it cannot be laid as one cable with two ends." % ((designator,) + clash), [designator])
                continue
            ends = [[x for x in side if side[x] == k] for k in (0, 1)]
            hub, out, loose = [], {}, {}
            for k, group in enumerate(ends):
                open_, group = [x for x in group if isinstance(x, tuple)], [x for x in group if not isinstance(x, tuple)]
                if len(group) == 1:
                    loose.update({x: group[0] for x in open_})
                    hub.append(group[0])
                    continue
                node = fresh("%s-%s" % (designator, "AB"[k]))
                nodes.append({"id": node})
                hub.append(node)
                loose.update({x: node for x in open_})
                for x in group:
                    sid = fresh("%s-%s" % (designator, x))
                    segments.append({"id": sid, "between": [node, x], "length_mm": 0})
                    out[x] = sid
            if out:
                self.note("fan-out", "fan-out", path, "A cable that fans out to several connectors at one end is laid "
                          "with a branch point where it splits and runs of 0 mm from there to each connector, so every "
                          "wire keeps the cable's length, as in WireViz. Give those runs their real lengths.", designator)
            trunk = fresh(designator)
            seg = {"id": trunk, "between": hub}
            length = self._length(designator)
            if length is not None:
                seg["length_mm"] = length
            segments.append(seg)
            a = c["attrs"]
            gauge = self._gauge(designator)
            if not c["bundle"]:
                spec = {"id": designator, "type": _text(a.get("type")).strip() or self._describe(c, gauge)}
                if c["shield"]:
                    spec["shield"] = True
                spec["cores"] = c["wirecount"]       # what is bought, though a core is connected at neither end
                spec.update({k: _text(a.get(w)).strip() for k, w in (("part", "mpn"), ("maker", "manufacturer"))
                             if _text(a.get(w)).strip()})
                if shield_end:
                    spec["shield_ends"] = [{"to": shield_end[0]}]
                    source.setdefault("shields", {})["%s.s" % designator] = {"cable": designator, "to": shield_end[0],
                                                                            "sets": shield_end[1]}
                cables.append(spec)
            elif shield_end:
                self.note("not-kept", "bundle-shield", path, "The shield of a bundle, connected at one end, is not "
                          "kept: a bundle is not a cable that has one.", "%s.s" % designator)
            source["cables"][designator] = dict({"path": path}, **({"template": c["tpl"]} if c["tpl"] != designator else {}),
                                                **({"category": "bundle"} if c["bundle"] else {}),
                                                **({"segment": trunk} if trunk != designator else {}),
                                                **{k: _text(a[k]) for k in ("length", "gauge", "color_code") if k in a})
            def key(end, pin):
                """An end as a wire names it: its pin, or a loose end made for it, at that end of the cable."""
                if not isinstance(end, tuple):
                    return "%s.%s" % (end, pin)
                lid = fresh("%s-%s-%s" % (designator, end[0], "AB"[side[end]]))
                loose_ends.append({"id": lid, "at": loose[end]})
                return lid

            for core, ca, pa, cb, pb, sets in made:
                wid = "%s-%s" % (designator, core)
                w = {"id": wid, "from": key(ca, pa), "to": key(cb, pb)}
                named = {self._label(x, px) for x, px in ((ca, pa), (cb, pb)) if not isinstance(x, tuple)} - {""}
                if len(named) == 1:             # the pins' labels agree, or only one pin has one
                    w["signal"] = named.pop()
                if core == "s":
                    self.note("shield", "shield", path, "A shield connected at both ends is kept as a wire of its cable, "
                              "core s, with no colour or gauge.", wid)
                else:
                    colour = _colour(c["colors"][core - 1])
                    if colour:
                        w["color"] = colour
                    w.update(gauge)
                route = [x for x in (out.get(ca), trunk, out.get(cb)) if x]
                # a bundle is no cable to buy: its wires are grouped by the name of their run
                w.update({"cable": trunk if c["bundle"] else designator, "via": route, "core": core})
                if core != "s":
                    if core <= len(c["wirelabels"]) and _text(c["wirelabels"][core - 1]):
                        w["label"] = _text(c["wirelabels"][core - 1])
                    for field, k in (("maker", "manufacturer"), ("part", "mpn")) if c["bundle"] else ():
                        v = c["attrs"].get(k)               # one for each wire of the bundle, or one for all
                        v = _text(v[core - 1] if isinstance(v, list) else v).strip()
                        if v:
                            w[field] = v
                wires.append(w)
                source["wires"][wid] = {"cable": designator, "core": core, "sets": sets}

        doc = {"kabelschau": 2, "name": self.name}
        meta = self._meta(data, doc)
        if meta:
            doc["meta"] = meta
        doc.update({"styles": styles, "connectors": connectors, "topology": {"nodes": nodes, "segments": segments},
                    "splices": []})
        if loose_ends:
            doc["loose_ends"] = loose_ends
        if cables:
            doc["cables"] = cables
        parts = self._parts(data)
        if parts:
            doc["parts"] = parts
        doc["wires"] = wires
        mates = self._mates(source)
        if mates:
            doc["mates"] = mates
        doc["kabelschau"] = format_version(doc)
        self.source = source
        return doc

    def _mates(self, source: dict) -> list:
        """The mates, each pin by its name or number; a pin mated twice is refused, as WireViz would
        draw it but the pin cannot meet two."""
        out, seen = [], {}
        for m in self.mates:
            entry = {"from": m["from"], "to": m["to"]}
            if m["direction"] != "none":
                entry["direction"] = m["direction"]
            if m["pins"] is not None:
                entry["pins"] = {}
                for pa, pb in m["pins"]:
                    for key in ("%s.%s" % (m["from"], pa), "%s.%s" % (m["to"], pb)):
                        if key in seen:
                            self.error("mate", m["path"], "%s is mated twice (%s); a pin meets one other." % (key, seen[key]),
                                       [m["from"], m["to"]])
                        seen[key] = "%s-%s" % (m["from"], m["to"])
                    entry["pins"][_text(pa)] = _text(pb)
            source.setdefault("mates", {})["%s-%s" % (m["from"], m["to"])] = {"path": m["path"]}
            out.append(entry)
        return out

    @staticmethod
    def _describe(c: dict, gauge: dict) -> str:
        size = ("%s AWG" % gauge["awg"]) if "awg" in gauge else ("%s mm2" % gauge["mm2"]) if "mm2" in gauge else ""
        return "Cable, %d x %s%s" % (c["wirecount"], size or "wire", ", shielded" if c["shield"] else "") if size else \
            "Cable, %d wires%s" % (c["wirecount"], ", shielded" if c["shield"] else "")

    def _meta(self, data: dict, doc: dict) -> dict:
        md = data.get("metadata") or {}
        if not isinstance(md, dict):
            self.warn("not-kept", "metadata", "'metadata' is not a mapping and is not read.")
            return {}
        meta = {}
        if _text(md.get("title")).strip():
            doc["name"] = _text(md["title"]).strip()
        if _text(md.get("pn")).strip():
            meta["part_number"] = _text(md["pn"]).strip()
        notes = md.get("notes")
        if notes not in (None, ""):
            meta["notes"] = [_text(n) for n in notes] if isinstance(notes, list) else [_text(notes)]
        for key in md:
            if key not in ("title", "pn", "notes"):
                self.note("not-kept", "metadata", "metadata." + str(key), "These metadata are not kept.", str(key))
        return meta

    def _parts(self, data: dict) -> list:
        parts = []
        items = data.get("additional_bom_items") or []
        if not isinstance(items, list):
            self.error("invalid-wireviz", "additional_bom_items", "'additional_bom_items' must be a list.")
            return []
        for i, it in enumerate(items):
            path = "additional_bom_items[%d]" % i
            if not isinstance(it, dict):
                self.error("invalid-wireviz", path, "A BOM item must be a mapping.")
                continue
            part = self._part(it, path, _text(it.get("description")).strip(), it.get("qty", 1))
            if part:
                designators = it.get("designators")
                if designators:
                    part["note"] = "for " + ", ".join(_text(d) for d in (designators if isinstance(designators, list) else [designators]))
                parts.append(part)
        for kind, designator in self.order:
            comp = (self.connectors if kind == "connector" else self.cables)[designator]
            if comp.get("bad"):
                continue
            extra = comp["attrs"].get("additional_components") or []
            path = "%ss.%s.additional_components" % (kind, comp["tpl"])
            if not isinstance(extra, list):
                self.error("invalid-wireviz", path, "additional_components must be a list.", [designator])
                continue
            for j, it in enumerate(extra):
                if not isinstance(it, dict) or "type" not in it or set(it) - _COMPONENT_KEYS:
                    self.error("invalid-wireviz", "%s[%d]" % (path, j), "An additional component is a mapping with a "
                               "type and the attributes WireViz knows.", [designator])
                    continue
                times = self._multiplier(kind, comp, it.get("qty_multiplier"), "%s[%d]" % (path, j), designator)
                if times is None:
                    continue
                qty = _number(it.get("qty", 1))
                name = ", ".join(_text(it.get(k)).strip() for k in ("type", "subtype") if _text(it.get(k)).strip())
                part = self._part(it, "%s[%d]" % (path, j), name, None if qty is None else qty * times)
                if part:
                    part["note"] = "for " + designator
                    parts.append(part)
                    if it.get("qty_multiplier"):
                        self.note("bom", "multiplier", path, "Quantities WireViz works out (qty_multiplier) are worked "
                                  "out once here and kept as numbers; they do not follow later edits.", designator)
        return parts

    def _part(self, it: dict, path: str, item: str, qty) -> dict | None:
        q = _number(qty)
        if q is None or q < 0:
            self.error("invalid-wireviz", path, "qty must be a number (found %r)." % (qty,))
            return None
        part = {"item": item} if item else {}
        mpn, maker = _text(it.get("mpn")).strip(), _text(it.get("manufacturer")).strip()
        if mpn:
            part["part"] = mpn
        if maker:
            part["maker"] = maker
        if not part:
            self.error("invalid-wireviz", path, "A BOM item needs a description, a type or a part number.")
            return None
        part["qty"] = _tidy(q)
        if _text(it.get("unit")).strip():
            part["unit"] = _text(it["unit"]).strip()
        if any(_text(it.get(k)).strip() for k in ("pn", "supplier", "spn")):
            self.note("not-kept", "bom-order", path, "The own part number (pn) and supplier (supplier, spn) of "
                      "additional BOM items are not kept; their maker and part (manufacturer, mpn) are.", path)
        return part

    def _multiplier(self, kind: str, comp: dict, how, path: str, designator: str):
        if not how:
            return 1
        if kind == "connector":
            populated = len(comp["used"])
            table = {"pincount": comp["pincount"], "populated": populated,
                     "unpopulated": max(0, comp["pincount"] - populated)}
        else:
            length = _number(comp["attrs"].get("length", 0))
            table = {"wirecount": comp["wirecount"], "terminations": comp["terminations"]}
            if length is not None:
                table.update(length=length, total_length=length * comp["wirecount"])
        if how not in table:
            self.error("invalid-wireviz", path, "qty_multiplier %r is not one this reader works out for a %s." % (how, kind), [designator])
            return None
        return table[how]


# errors of the design made from a file that do not change what is joined to what: it opens with them
_OPENS_WITH = ("cable-spec-conflict",)


def import_wireviz(text: str, name: str = "harness") -> dict:
    """A WireViz file's text as a format 2 design, with what was left out or refused."""
    r = _Reader(name)
    doc = None
    try:
        doc = r.run(text if isinstance(text, str) else "")
    except _Stop:
        pass
    except Exception as e:                  # a file no rule above foresaw: refuse it, do not crash the editor
        r.error("not-readable", "", "The file could not be read (%s: %s)." % (type(e).__name__, e))
    if doc is not None and not any(i["level"] == "error" for i in r.issues):
        d = Design(doc)
        for issue in d.errors:
            if issue.item is not None:                  # a rule found it: the file is read right, what it joins is wrong
                r.warn(issue.code, issue.where, "The design opens with an error to resolve before it is made: %s" % issue.message,
                       [issue.where])
            elif issue.code in _OPENS_WITH:
                r.warn(issue.code, issue.where, "The design opens with an error to resolve before its bill of "
                       "materials is used: %s." % issue.message, [issue.where])
            else:
                r.error("invalid-result", issue.where, "The design made from this file is not valid: %s" % issue.message,
                        [issue.where])
    refused = any(i["level"] == "error" for i in r.issues)
    if refused:
        doc = None
    return {"format": "wireviz", "version": WIREVIZ_VERSION, "document": doc,
            "sourceMap": {} if refused else getattr(r, "source", {}), "issues": r.issues,
            "summary": {"connectors": len(doc["connectors"]) if doc else 0,
                        "cables": len(r.source["cables"]) if doc else 0,
                        "wires": len(doc["wires"]) if doc else 0}}


# ---- writing ------------------------------------------------------------------------------------
# A design's items, by what becomes of each field in a WireViz file: written; left out without a
# word because it is only how the editor shows the item or keeps its files; or left out and reported.
_WRITTEN = {
    "connectors": {"id", "style", "model", "pincount"},
    "styles": {"id", "model", "maker", "part", "pincount", "signals", "pins"},
    "wires": {"id", "from", "to", "signal", "color", "awg", "mm2", "cable", "core", "label", "maker", "part"},      # of a core: _cable
    "cables": {"id", "type", "shield", "cores", "part", "maker", "shield_ends"},
    "splices": {"id", "at", "label"},
    "loose_ends": {"id", "at"},
    "parts": {"item", "part", "maker", "qty", "unit", "note"},
    "meta": {"part_number", "notes"}, "twists": {"id"},
}
_SHOWN = {
    "connectors": {"pos", "exit", "rot", "flip"},
    "styles": {"image", "image_size", "pin_at", "thumb", "exit", "category", "family", "note", "gender", "pitch_mm",
               "row_pitch_mm", "rows", "cables"},
    "wires": {"via", "network"},           # the runs a wire takes are reported once, for the whole topology
    "cables": set(), "splices": set(), "loose_ends": set(), "parts": set(), "meta": set(), "twists": set(),
}
_LEFT_OUT = {
    "wires.extra_mm": "a wire's extra length (WireViz gives each cable one length)",
    "wires.from_terminal": "the terminal chosen for a wire end", "wires.to_terminal": "the terminal chosen for a wire end",
    "wires.stripe": "how a wire's stripe is drawn", "wires.twist": "which wires are twisted together",
    "wires.ohm_per_m": "a wire's resistance per metre", "wires.g_per_m": "a wire's mass per metre",
    "wires.od_mm": "a wire's outside diameter", "wires.min_bend_mm": "a wire's least bend radius",
    "cables.ohm_per_m": "a cable's resistance per metre", "cables.g_per_m": "a cable's mass per metre",
    "cables.od_mm": "a cable's outside diameter", "cables.min_bend_mm": "a cable's least bend radius",
    "cables.kind": "that a cable is a coax", "cables.impedance_ohm": "a cable's impedance",
    "twists.pitch_mm": "the length of one turn of twisted wires", "twists.pair": "which twisted wires are a differential pair",
    "cables.twisted": "whether a cable is twisted", "cables.pair": "whether a cable is a pair",
    "loose_ends.finish": "how a loose end is finished", "loose_ends.strip_mm": "how far a loose end is stripped",
    "loose_ends.goes_to": "what a loose end goes to", "connectors.label": "the name a connector is shown with",
    "styles.terminal": "the crimp terminals of connector models", "styles.terminals": "the crimp terminals of connector models",
    "styles.seal": "the seals of connector models", "styles.plug": "the cavity plugs of connector models",
    "styles.strip_mm": "strip lengths", "styles.mates": "the mating parts of connector models",
    "styles.prebuilt": "that a connector is bought as a finished cable assembly",
    "styles.wirings": "the wirings of finished cable assemblies", "styles.pairs": "the pairs of finished cable assemblies",
    "styles.shield_pins": "the shield pins of finished cable assemblies", "styles.cable_type": "the cable type of finished cable assemblies",
    "styles.colors": "the fixed wire colours of a connector model", "parts.network": "which system network an extra item is for",
    "meta.revision": "the revision", "meta.author": "the author", "meta.date": "the date",
    "meta.length_tolerance": "the length tolerance", "meta.workmanship": "the workmanship standard",
}


def _code(colour) -> tuple:
    """A Kabelschau colour (RD, RD/WH, RD:WH, #ff8000) as WireViz writes it (RD, RDWH, #ff8000); and
    whether it could be written."""
    s = _text(colour).strip()
    if not s:
        return "", True
    if re.fullmatch(r"#[0-9A-Fa-f]{6}", s):
        return s, True
    parts = [p.strip().upper() for p in re.split(r"[/:]", s)]
    if all(p in _CODES for p in parts):
        return "".join(parts), True
    return "", False


def _pin_key(pin: str):
    return int(pin) if pin.isdigit() else pin


def _gauge_of(w: dict) -> str:
    """A wire's size as a WireViz gauge (``24 AWG``, ``0.5 mm2``), or "" if it has none."""
    if w.get("awg") is not None:
        return "%s AWG" % _tidy(float(w["awg"]))
    return "" if w.get("mm2") is None else "%s mm2" % _tidy(float(w["mm2"]))


def _natural(s: str) -> list:
    return [(0, int(t), "") if t.isdigit() else (1, 0, t) for t in re.findall(r"\d+|\D+", s)]


class _Writer:
    def __init__(self):
        self.issues: list = []
        self._grouped: dict = {}
        self.mixed: list = []

    def warn(self, code: str, where: str, message: str, refs=()) -> None:
        key = (code, where, message)
        if key in self._grouped:
            self._grouped[key]["refs"] += [r for r in refs if r not in self._grouped[key]["refs"]]
            return
        issue = {"level": "warning", "code": code, "where": where, "message": message, "refs": list(refs)}
        self._grouped[key] = issue
        self.issues.append(issue)

    # ---- fields with no place in WireViz -------------------------------------------------------
    def _fields(self, section: str, items, ref=None) -> None:
        for it in items:
            if not isinstance(it, dict):
                continue
            for key, value in it.items():
                k = str(key)
                if k.startswith("_") or k in _WRITTEN[section] or k in _SHOWN[section] or value in (None, "", [], {}, False):
                    continue
                what = _LEFT_OUT.get("%s.%s" % (section, k), "%s of %s" % (k, section))
                self.warn("not-written", "%s.%s" % (section, k), "Not written: %s." % what,
                          [ref or str(it.get("id", section))])

    def run(self, doc: dict, gauges=None, accept_loss=False):
        d = Design(doc)
        if d.errors:
            self.issues.append({"level": "error", "code": "design-errors", "where": "", "refs": [i.where for i in d.errors],
                                "message": "The design has %d error(s); resolve them before writing it as WireViz."
                                % len(d.errors)})
            return None
        for section, items in (("connectors", d.connectors.values()), ("styles", d.styles.values()), ("wires", d.wires),
                               ("cables", d.cables.values()), ("splices", d.splices.values()),
                               ("loose_ends", d.loose_ends.values()), ("parts", d.parts), ("twists", doc.get("twists") or [])):
            self._fields(section, items)
        self._fields("meta", [d.meta], ref="meta")
        for key in doc:
            if key not in ("kabelschau", "kabelplot", "name", "assembly", "meta", "styles", "connectors", "topology",
                           "splices", "loose_ends", "cables", "finished_cables", "wires", "parts", "labels", "allowance", "devices", "bindings", "mates",
                           "twists", "system_view"):       # where the system view draws things: layout, as positions are
                self.warn("not-written", str(key), "Not written: '%s'." % key, [str(key)])
        if d.devices or d.bindings:
            self.warn("not-written", "devices", "Not written: the boards the harness connects, and which pin of theirs "
                      "each harness pin meets (devices and bindings).", sorted(b["interface"] for b in d.bindings) or sorted(d.devices))
        if d.finished:
            self.warn("not-written", "finished_cables", "Not written: that these cables are bought finished, with their part "
                      "numbers and lengths. WireViz lists their connectors and wires as if they were made here.", list(d.finished))
        idle = set(d.loose_ends) - {e.get("loose") for _w, _side, e in d._held()}
        if idle:
            self.warn("not-written", "loose_ends", "Not written: loose ends no wire ends on.", sorted(idle))
        if d.label_defs:
            self.warn("not-written", "labels", "Not written: the printed labels.",
                      [l["id"] for l in d.label_defs])
        if d.allowance["per_end_mm"] or d.allowance["percent"]:
            self.warn("not-written", "allowance", "Not written: the allowance added to every cut; WireViz lengths are "
                      "the cables' own.", ["allowance"])
        covered = [s["id"] for s in d.segments if s.get("covering")]
        if covered:
            self.warn("not-written", "topology.segments.covering", "Not written: the coverings of runs (sleeve, braid, "
                      "heat-shrink).", covered)

        names = list(d.connectors) + list(d.splices)
        taken = set(names)
        groups = self._groups(d, taken)
        if not self._one_gauge(groups, gauges if isinstance(gauges, dict) else {}, accept_loss is True):
            return None

        connectors = {}
        for cid in d.connectors:
            connectors[cid] = self._connector(d, cid)
        for sid, sp in d.splices.items():
            connectors[sid] = {"style": "simple", "type": _text(sp.get("label")).strip() or "Splice"}
            signals = {_text(w.get("signal")).strip() for w in d.wires if sid in (w["_from"]["key"], w["_to"]["key"])}
            signals.discard("")
            if len(signals) == 1:
                connectors[sid]["pinlabels"] = [signals.pop()]
            elif signals:
                self.warn("signal", "splices", "A WireViz pin has one label; the wires of a splice with several signals "
                          "are written without one.", [sid])
        if d.splices:
            self.warn("splice", "splices", "Written as connectors of style simple, with one pin that the spliced wires "
                      "join: WireViz has no splices. Read back, they are one-pin connectors.", list(d.splices))

        cables, connections, wired = {}, [], 0
        for name, g in groups.items():
            entry, sets = self._cable(d, name, g)
            cables[name] = entry
            connections += sets
            wired += len(g["wires"])
        connections += [self._mate(m) for m in d.mates]
        self._runs(d, groups)

        data = {}
        meta = {"title": d.name}
        if d.meta.get("part_number"):
            meta["pn"] = _text(d.meta["part_number"])
        if d.meta.get("notes"):
            meta["notes"] = list(d.meta["notes"]) if isinstance(d.meta["notes"], list) else [_text(d.meta["notes"])]
        data["metadata"] = meta
        data["connectors"] = connectors
        if cables:
            data["cables"] = cables
        if connections:
            data["connections"] = connections
        items = [self._bom_item(p) for p in d.parts]
        if items:
            data["additional_bom_items"] = items
        self.summary = {"connectors": len(connectors), "cables": sum(1 for g in groups.values() if not g["bundle"]),
                        "bundles": sum(1 for g in groups.values() if g["bundle"]), "wires": wired}
        return data

    # ---- cables and bundles --------------------------------------------------------------------
    def _groups(self, d, taken: set) -> dict:
        """The WireViz cables: each Kabelschau cable; the wires naming a cable that is not described,
        as a bundle of that name; the other wires, as bundles of the wires that take the same way."""
        by_key, order = {}, []
        for w in d.wires:
            cid = _text(w.get("cable")).strip()
            if cid:
                key = ("cable", cid)
            else:
                route = tuple(s["id"] for s in d.route(w) or [])
                key = ("loose", route, _text(w.get("awg")), _text(w.get("mm2")))
            if key not in by_key:
                by_key[key] = []
                order.append(key)
            by_key[key].append(w)

        def fresh(want: str) -> str:
            want = re.sub(r"[.\s]", "_", want)          # a '.' would name a template's instance
            name, n = want, 1
            while name in taken:
                n += 1
                name = "%s-%d" % (want, n)
            taken.add(name)
            return name

        groups, renamed, loose = {}, [], 0
        for key in order:
            if key[0] == "cable":
                name = fresh(key[1])
                if name != key[1]:
                    renamed.append(key[1])
                groups[name] = {"bundle": key[1] not in d.cables, "spec": d.cables.get(key[1], {}), "wires": by_key[key],
                                "cable": key[1]}
            else:
                route = [s for s in key[1] if s]
                long = [s for s in route if next(x for x in d.segments if x["id"] == s).get("length_mm") != 0]
                want = long[0] if len(long) == 1 and long[0] not in taken else None
                if want is None:
                    loose += 1
                    want = "B%d" % loose
                    while want in taken:
                        loose += 1
                        want = "B%d" % loose
                groups[fresh(want)] = {"bundle": True, "spec": {}, "wires": by_key[key]}
        if renamed:
            self.warn("renamed", "cables", "Written under another name: a cable named like a connector (WireViz names "
                      "both from one list), or with a '.' or a space in its name (which WireViz reads as a template's "
                      "instance).", renamed)
        return groups

    def _one_gauge(self, groups: dict, gauges: dict, accept_loss: bool) -> bool:
        """A WireViz cable has one gauge. A cable whose wires differ in size is not written, unless one of
        their sizes is chosen for it in ``gauges`` and ``accept_loss`` confirms that the others are lost.
        Each such cable is listed in ``self.mixed``, sorted, so that the refusal does not depend on the
        order of the wires or on Python's hashing."""
        ok = True
        for name, g in sorted(groups.items(), key=lambda x: _natural(x[1].get("cable") or x[0])):
            by = {}
            for w in g["wires"]:
                if w.get("core") != "s":
                    by.setdefault(_gauge_of(w), []).append(w["id"])
            if len(by) < 2:
                continue
            cid = g["cable"]
            sizes = [{"gauge": k, "wires": sorted(by[k], key=_natural)}
                     for k in sorted(by, key=lambda k: (k.split(" ")[-1], float(k.split(" ")[0]) if k else 0.0))]
            self.mixed.append({"cable": cid, "sizes": sizes})
            pick = gauges.get(cid)
            if pick and pick in by and accept_loss:
                g["gauge"] = pick
                continue
            listed = ", ".join("%s (%s)" % (s["gauge"] or "no size", ", ".join(s["wires"])) for s in sizes)
            why = ("A WireViz cable has one gauge, so the copy is not written: give its wires one size, or choose "
                   "the one to write it with." if not pick else
                   "%s, chosen for it, is not the size of any of its wires." % pick if pick not in by else
                   "It is written with %s, as chosen, once the loss of the other sizes is accepted." % pick)
            self.issues.append({"level": "error", "code": "mixed-gauge", "where": "cables.%s" % name, "refs": [cid],
                                "message": "Cable %s has wires of different sizes: %s. %s" % (cid, listed, why)})
            ok = False
        return ok

    def _cable(self, d, name: str, g: dict):
        spec, wires = g["spec"], g["wires"]
        numbers, used, shield = {}, set(), None
        for w in wires:
            core = w.get("core")
            if core == "s":
                shield = w
            elif _is_int(core):
                numbers[w["id"]] = core
                used.add(core)
        n = 1
        for w in wires:
            if w is not shield and w["id"] not in numbers:
                while n in used:
                    n += 1
                numbers[w["id"]] = n
                used.add(n)
        cores = spec.get("cores")
        count = max(list(used) + ([cores] if _is_int(cores) else []) + [0])
        entry = {}
        if g["bundle"]:
            entry["category"] = "bundle"
        for key, field in (("type", "type"), ("manufacturer", "maker"), ("mpn", "part")):
            if _text(spec.get(field)).strip():
                entry[key] = _text(spec[field]).strip()

        cores = [w for w in wires if w is not shield]
        ordered = [w for w in cores if bought.number(w, "maker") or bought.number(w)]
        if not g["bundle"] and ordered:
            self.warn("not-written", "wires.part", "Not written: a maker and part number of single cores. A WireViz "
                      "cable has one, for all of it.", [w["id"] for w in ordered])
        for key, field in (("manufacturer", "maker"), ("mpn", "part")) if g["bundle"] and ordered else ():
            each = [""] * count
            for w in cores:
                each[numbers[w["id"]] - 1] = bought.number(w, field)
            if any(each):                               # one for all of it, or a list with one for each wire
                entry[key] = each[0] if count == len(cores) and len({(bought.number(w, "maker"), bought.number(w)) for w in cores}) == 1 else each
        sizes = {_gauge_of(w) for w in cores}           # one, unless a size was chosen for it (_one_gauge)
        if g.get("gauge"):
            entry["gauge"] = g["gauge"]
            lost = ", ".join("%s (%s)" % (w["id"], _gauge_of(w) or "no size")
                             for w in sorted(cores, key=lambda x: _natural(x["id"])) if _gauge_of(w) != g["gauge"])
            self.warn("gauge", "cables.%s" % name, "Written with %s, as chosen: a WireViz cable has one gauge. Read "
                      "back, %s is %s." % (g["gauge"], lost, g["gauge"]), [g["cable"]])
        elif len(sizes) == 1 and "" not in sizes:
            entry["gauge"] = sizes.pop()
        lengths = {d.wire_length(w) for w in wires}
        if None in lengths and not any(s.get("length_mm") for w in wires for s in d.route(w) or []):
            pass                                        # no run on the way has one: there is none to lose
        elif None in lengths:
            self.warn("length", "cables.%s" % name, "Written without a length: a run on the way has no length.", [name])
        elif lengths == {0}:
            self.warn("length", "cables.%s" % name, "Written without a length: its wires run 0 mm, and WireViz takes "
                      "a length of 0 for none.", [name])
        elif lengths:
            if len(lengths) > 1:
                self.warn("length", "cables.%s" % name, "The wires of a WireViz cable have one length; these run "
                          "different lengths, and the cable is written with the longest.", [name])
            entry["length"] = _tidy(max(lengths) / 1000.0)
        entry["wirecount"] = count
        if count:
            colours, labels = [""] * count, [""] * count
            for w in cores:
                code, ok = _code(w.get("color"))
                if not ok:
                    self.warn("colour", "wires.color", "Not written: colours that are neither colour codes nor "
                              "#rrggbb.", [w["id"]])
                colours[numbers[w["id"]] - 1] = code
                labels[numbers[w["id"]] - 1] = _text(w.get("label"))
            if any(colours):
                entry["colors"] = colours
            if any(labels):
                if spec.get("shield") or shield is not None:
                    for w in cores:
                        if labels[numbers[w["id"]] - 1] == "s":
                            self.warn("label", "wires.label", "Not written: the label s, which WireViz keeps for the "
                                      "shield of a shielded cable.", [w["id"]])
                    labels = ["" if x == "s" else x for x in labels]
                entry["wirelabels"] = labels
        if spec.get("shield") or shield is not None:
            entry["shield"] = True
        # a type that only says what WireViz says of the cable itself, as the import names a cable
        # with none (_Reader._describe), is not written: WireViz would show it twice
        size = _text(entry.get("gauge"))
        if entry.get("type") == ("Cable, %d x %s%s" % (count, size, ", shielded" if entry.get("shield") else "") if size
                                 else "Cable, %d wires%s" % (count, ", shielded" if entry.get("shield") else "")):
            del entry["type"]

        # each wire from one end of the cable to the other: put every connector at one end. A loose end
        # stands in for a connector here, and is left out of the set, as WireViz has it
        ends = lambda w: (w["_from"]["key"].rsplit(".", 1)[0] if w["_from"]["connector"] else w["_from"]["key"],   # noqa: E731
                          w["_to"]["key"].rsplit(".", 1)[0] if w["_to"]["connector"] else w["_to"]["key"])
        side, links = {}, {}
        for w in wires:
            a, b = ends(w)
            if a != b:
                links.setdefault(a, []).append(b)
                links.setdefault(b, []).append(a)
        clash = False
        for w in wires:
            start = ends(w)[0]
            if start in side or start not in links:
                continue
            side[start], todo = 0, [start]
            while todo:
                here = todo.pop()
                for there in links[here]:
                    if there not in side:
                        side[there] = 1 - side[here]
                        todo.append(there)
                    elif side[there] == side[here]:
                        clash = True
        if clash:
            self.warn("cable-ends", "cables.%s" % name, "Its wires join connectors at both of the cable's ends; it is "
                      "written as it is, which WireViz draws, but Kabelschau reads back only a cable with two ends.", [name])
        loops = [w["id"] for w in wires if ends(w)[0] == ends(w)[1]]
        if loops:
            self.warn("loopback", "cables.%s" % name, "A wire from a connector back to the same connector is written as "
                      "it is, which WireViz draws, but Kabelschau reads back only wires between two connectors.", loops)

        sets: dict = {}
        pin = lambda e: _pin_key(e["pin"]) if e["connector"] else 1          # noqa: E731
        for w in sorted(wires, key=lambda x: (x is shield, numbers.get(x["id"], 0))):
            a, b = w["_from"], w["_to"]
            if not clash and side.get(ends(w)[0], 0) == 1:
                a, b = b, a
            left, right = (None if e.get("loose") else e["key"].rsplit(".", 1)[0] if e["connector"] else e["key"]
                           for e in (a, b))
            slot = sets.setdefault((left, right), ([], [], []))
            slot[0].append(pin(a))
            slot[1].append("s" if w is shield else numbers[w["id"]])
            slot[2].append(pin(b))
        out = [[{x: p} for x, p in ((left, pins_a), (name, via), (right, pins_b)) if x is not None]
               for (left, right), (pins_a, via, pins_b) in sets.items()]
        # an end of the shield terminated on its own: on the side of the cable that end is at
        for e in d.shield_ends:
            if e["cable"] != g.get("cable"):
                continue
            if e["insulated"]:
                self.warn("not-written", "cables.shield_ends", "Not written: that an end of a shield is insulated and "
                          "left floating. WireViz has no way to say it; read back, that end is not given.", [e["ref"]])
                continue
            if not e["_to"]:
                continue
            if e["_to"].get("loose"):
                self.warn("not-written", "cables.shield_ends", "Not written: an end of a shield brought out to a loose "
                          "end. WireViz has a shield's end on a pin, or says nothing of it.", [e["ref"]])
                continue
            if e["terminal"]:
                self.warn("not-written", "cables.shield_ends.terminal", "Not written: the terminal chosen for an end "
                          "of a shield.", [e["ref"]])
            at = e["_to"]["connector"] or e["_to"]["key"]
            term = {at: [pin(e["_to"])]}
            out.append([{name: ["s"]}, term] if not clash and side.get(e["at"], 0) == 1 else [term, {name: ["s"]}])
        return entry, out

    def _runs(self, d, groups: dict) -> None:
        """A WireViz cable is one run with one length, so a design whose runs are only that keeps its
        topology. Anything more (runs shared by cables, branch points, runs no wire takes) is reported."""
        owner, lost = {}, []
        for name, g in groups.items():
            long = set()
            for w in g["wires"]:
                long |= {s["id"] for s in d.route(w) or [] if s.get("length_mm") != 0}
            if len(long) > 1:
                lost += sorted(long)
            for s in long:
                owner.setdefault(s, set()).add(name)
        lost += [s for s, names in owner.items() if len(names) > 1]
        lost += [s["id"] for s in d.segments if s["id"] not in owner and s.get("length_mm") != 0]
        for nid in d.nodes:
            if nid in d.connectors or nid in d.splices:
                continue
            at = [s for s in d.segments if nid in s["between"]]
            long = [s for s in at if s.get("length_mm") != 0]
            outward = all(next(x for x in s["between"] if x != nid) in d.connectors for s in at if s not in long)
            if len(long) != 1 or not outward:
                lost.append(nid)
        lost = list(dict.fromkeys(lost))
        if lost:
            self.warn("runs", "topology", "Not written: how the harness branches and which runs its cables share. "
                      "Each WireViz cable keeps its wires and their length, as one run.", lost)

    # ---- connectors and parts ------------------------------------------------------------------
    def _connector(self, d, cid: str) -> dict:
        c = d.connectors[cid]
        style = d.styles.get(_text(c.get("style"))) or {}
        count = d.pincount(cid)
        entry = {}
        model = _text(c.get("model") or style.get("model")).strip()
        if model and model != "%d-pin connector" % count:
            entry["type"] = model
        for key, field in (("manufacturer", "maker"), ("mpn", "part")):
            if _text(style.get(field)).strip():
                entry[key] = _text(style[field]).strip()
        ends = [(w, e) for w, _side, e in d._held() if e["connector"] == cid]
        cavities = d.pin_names(cid)               # by the names its model gives them, else by number
        named = sorted({e["pin"] for _, e in ends if e["pin"] not in cavities}, key=_natural)
        pins = [_pin_key(p) for p in cavities] + named
        if named:
            self.warn("pin-name", "connectors.%s" % cid, "Pins named outside the connector model's cavities are "
                      "written after them in its pins list; read back, each is a cavity of its own.", [cid])
        if named or d._names(cid):
            entry["pins"] = pins
        else:
            entry["pincount"] = max(count, 1)
        signals = style.get("signals") if isinstance(style.get("signals"), list) else []
        labels = [_text(signals[i]) if i < len(signals) and signals[i] is not None else "" for i in range(len(pins))]
        for w, e in ends:
            signal = _text(w.get("signal")).strip()
            if not signal:
                continue
            i = pins.index(_pin_key(e["pin"]))
            if not labels[i]:
                labels[i] = signal
            elif labels[i] != signal:
                self.warn("signal", "wires.signal", "A WireViz pin has one label; a wire whose signal differs from "
                          "its pin's is written with the pin's.", [w["id"]])
        if any(labels):
            entry["pinlabels"] = labels
        return entry

    @staticmethod
    def _mate(m: dict) -> list:
        """A mate as a connection set: ``[{X2: [1, 2]}, -->, {X3: [1, 2]}]`` pin by pin, ``[X1, ==>, X2]``
        for connectors mated as a whole; ``<`` and ``>`` as its direction."""
        arrow = ("<" if m["direction"] in ("back", "both") else "") + ("--" if m["kind"] == "pins" else "==") \
            + (">" if m["direction"] in ("forward", "both") else "")
        if m["kind"] != "pins":
            return [m["from"], arrow, m["to"]]
        return [{m["from"]: [_pin_key(x["pin"]) for x, _ in m["_pairs"]]}, arrow,
                {m["to"]: [_pin_key(y["pin"]) for _, y in m["_pairs"]]}]

    def _bom_item(self, p: dict) -> dict:
        item = {"description": _text(p.get("item")).strip() or _text(p.get("part")).strip()}
        item["qty"] = p.get("qty", 1)
        if _text(p.get("unit")).strip():
            item["unit"] = _text(p["unit"]).strip()
        if _text(p.get("maker")).strip():
            item["manufacturer"] = _text(p["maker"]).strip()
        if _text(p.get("part")).strip():
            item["mpn"] = _text(p["part"]).strip()
        note = _text(p.get("note")).strip()
        if note.startswith("for ") and note[4:].strip():
            item["designators"] = [x.strip() for x in note[4:].split(",") if x.strip()]
        elif note:
            self.warn("not-written", "parts.note", "Not written: notes on extra parts.",
                      [item["description"]])
        return item


def export_wireviz(doc: dict, gauges: dict | None = None, accept_loss: bool = False, strict: bool = False) -> dict:
    """A format 2 design as a WireViz 0.4.1 file, written as a copy for WireViz.

    Returns ``{format, version, data, text, complete, issues, summary, mixed}``: ``data`` is the file
    as mappings and lists, ``text`` the file. ``complete`` is True when the file says everything the
    design says, apart from how the editor shows it (positions, pictures); otherwise each thing left
    out or changed is an issue of level "warning". A design with errors is not written: ``data`` and
    ``text`` are None and the issue is an "error". Values are quoted where YAML 1.1, which WireViz
    reads, would take them for something else (``ON``, ``0123``, ``1.10``).

    A WireViz cable has one gauge. A cable whose wires differ in size is not written either (error
    ``mixed-gauge``, naming each wire's size), unless ``gauges`` chooses one of those sizes for it,
    by cable id (``{"C1": "24 AWG"}``), and ``accept_loss`` is True: it is then written with that
    size, and a warning ``gauge`` names each wire that reads back with another. ``mixed`` lists every
    such cable with its sizes, ``[{cable, sizes: [{gauge, wires}]}]`` ("" for wires with no size).

    With ``strict``, a copy that would not say everything the design says is not written: the error
    ``not-equivalent`` names each thing it would leave out or change (the warnings above, kept with
    it), so that only a copy WireViz reads as the same harness is written."""
    w = _Writer()
    data = None
    try:
        if not isinstance(doc, dict):
            raise TypeError("a design is a mapping of sections, not %s" % type(doc).__name__)
        data = w.run(doc, gauges, accept_loss)
    except Exception as e:                  # a design no rule above foresaw: report it, do not crash the editor
        w.issues.append({"level": "error", "code": "not-writable", "where": "", "refs": [],
                         "message": "The design could not be written (%s: %s)." % (type(e).__name__, e)})
        data = None
    lost = [i for i in w.issues if i["level"] == "warning"]
    if strict and data is not None and lost:
        w.issues.append({"level": "error", "code": "not-equivalent", "where": "", "refs": [i["where"] for i in lost],
                         "message": "The copy would not say all the design says, so it is not written: %s."
                         % "; ".join("%s (%s)" % (i["code"], i["where"] or "design") for i in lost)})
        data = None
    text = None
    if data is not None:
        import yaml                 # not at the top: see reader._loader
        text = ("# Written by Kabelschau as a copy for WireViz %s. Kabelschau keeps the design itself;\n"
                "# what this file leaves out is listed when it is written.\n" % WIREVIZ_VERSION
                + yaml.safe_dump(data, sort_keys=False, allow_unicode=True, width=120, default_flow_style=None))
    errors = any(i["level"] == "error" for i in w.issues)
    return {"format": "wireviz", "version": WIREVIZ_VERSION, "data": data, "text": text,
            "complete": data is not None and not w.issues, "issues": w.issues,
            "summary": getattr(w, "summary", {"connectors": 0, "cables": 0, "bundles": 0, "wires": 0})
            if not errors else {"connectors": 0, "cables": 0, "bundles": 0, "wires": 0}, "mixed": w.mixed}
