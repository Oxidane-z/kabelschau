"""Read a WireViz harness description (the syntax of WireViz 0.4.1) as a Kabelschau design.

    from kabelschau.wireviz import import_wireviz
    result = import_wireviz(text, name="harness")
    result["document"]    # a format 2 design, or None when the file cannot be imported
    result["issues"]      # [{severity, code, path, message, refs}]
    result["sourceMap"]   # where each connector, cable and wire came from in the WireViz file
    result["summary"]     # {connectors, cables, wires}

An issue of severity "error" means the file uses something whose wiring this reader cannot keep
(a mate arrow, a loop, a shield connection, a cable to more than two connectors...): nothing is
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

    # ---- issues ------------------------------------------------------------------------------
    def error(self, code: str, path: str, message: str, refs=()) -> None:
        self.issues.append({"severity": "error", "code": code, "path": path, "message": message, "refs": list(refs)})

    def warn(self, code: str, path: str, message: str, refs=()) -> None:
        self.issues.append({"severity": "warning", "code": code, "path": path, "message": message, "refs": list(refs)})

    def note(self, code: str, what: str, path: str, message: str, ref: str) -> None:
        """A warning that collects every object it applies to."""
        key = (code, what)
        if key not in self._grouped:
            self._grouped[key] = {"severity": "warning", "code": code, "path": path, "message": message, "refs": []}
            self.issues.append(self._grouped[key])
        if ref not in self._grouped[key]["refs"]:
            self._grouped[key]["refs"].append(ref)

    # ---- reading -----------------------------------------------------------------------------
    def run(self, text: str) -> dict | None:
        if len(text.encode("utf-8")) > MAX_BYTES:
            self.error("too-large", "", "The file is larger than %d bytes, more than any WireViz harness needs." % MAX_BYTES)
            raise _Stop
        import yaml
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

        if any(k == "arrow" for ks in kinds for k in ks):
            arrows = sorted({d for col, ks in zip(columns, kinds) for (d, _), k in zip(col, ks) if k == "arrow"})
            self.error("mate", path, "Mating arrows (%s) join connectors without a wire; that is not read yet." % ", ".join(arrows))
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
        named = [p for p in pins if not _is_int(p) or p < 1]
        if named:
            self.error("pin-name", path + ".pins", "%s has pins named %s; Kabelschau numbers pins 1, 2, 3 and cannot "
                       "keep these names." % (designator, ", ".join(str(p) for p in named)), [designator])
            c["bad"] = True
            return
        c.update(pins=pins, labels=lists["pinlabels"], pincount=pincount)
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
        if c["bundle"] and any(a.get(k) not in (None, "") for k in ("manufacturer", "mpn")):
            self.note("not-kept", "cables.bundle-parts", path, "The part numbers of a bundle's wires are not kept.", designator)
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

    # ---- the design --------------------------------------------------------------------------
    def _document(self, data: dict) -> dict:
        styles, style_of, connectors, labels_of = [], {}, [], {}
        source: dict = {"connectors": {}, "cables": {}, "wires": {}}
        for kind, designator in self.order:
            if kind != "connector" or self.connectors[designator].get("bad"):
                continue
            c = self.connectors[designator]
            a = c["attrs"]
            count = max([c["pincount"]] + c["pins"])
            numbered = c["pins"] == list(range(1, len(c["pins"]) + 1))
            if not numbered:
                self.note("pins", "connectors.pins", "connectors.%s.pins" % c["tpl"], "Pins are numbered as written, "
                          "from 1 up to the highest: a pin left out of the list is shown as an unused pin.", designator)
            labels = [""] * count
            for pin, label in zip(c["pins"], c["labels"]):
                if isinstance(label, bool):
                    self.note("yaml-1.1", "pinlabels-bool", "connectors.%s.pinlabels" % c["tpl"],
                              "A pin label such as ON, OFF, YES or NO is read by YAML 1.1 as true or false, and WireViz "
                              "shows it as True or False; so does this import. Quote the label to keep the word.", designator)
                labels[pin - 1] = "" if label is None else _text(label)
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
                style.update({k: v for k, v in (("maker", maker), ("part", part)) if v})
                if labels:
                    style["signals"] = labels
                styles.append(style)
            connectors.append({"id": designator, "style": style_of[c["tpl"]]})
            source["connectors"][designator] = dict({"path": "connectors.%s" % c["tpl"]},
                                                    **({"template": c["tpl"]} if c["tpl"] != designator else {}),
                                                    **({} if numbered else {"pins": c["pins"]}))
        self._labels = labels_of

        segments, cables, wires = [], [], []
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
            made, unused, refused = [], [], False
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
                elif not slot["from"] or not slot["to"]:
                    (x, px), = slot["from"] or slot["to"]
                    if core == "s":
                        self.warn("shield-end", path, "The shield of %s is connected to %s.%s at one end only. A Kabelschau "
                                  "wire has two ends, so this connection is not kept; the cable stays shielded."
                                  % (designator, x, px), [designator])
                    else:
                        self.error("open-end", path, "Wire %s is connected at one end only, to %s.%s; a wire with a loose "
                                   "end is not read yet." % (ref, x, px), [designator])
                        refused = True
                elif slot["from"][0][0] == slot["to"][0][0]:
                    self.error("loopback", path, "Wire %s starts and ends on %s; a cable back to its own connector is "
                               "not read yet." % (ref, slot["from"][0][0]), [designator])
                    refused = True
                else:
                    made.append((core,) + slot["from"][0] + slot["to"][0] + (slot["sets"],))
            if refused:
                continue
            if unused and made:
                self.note("not-kept", "unused-core", path, "Wires connected at neither end are not kept.",
                          "%s:%s" % (designator, ",".join(str(u) for u in unused)))
            if not made:
                self.note("not-kept", "unused-cable", path, "Cables with no wire connected at both ends are not kept.", designator)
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
            hub, out = [], {}
            for k, group in enumerate(ends):
                if len(group) == 1:
                    hub.append(group[0])
                    continue
                node = fresh("%s-%s" % (designator, "AB"[k]))
                nodes.append({"id": node})
                hub.append(node)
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
                spec.update({k: _text(a.get(w)).strip() for k, w in (("part", "mpn"), ("maker", "manufacturer"))
                             if _text(a.get(w)).strip()})
                cables.append(spec)
            source["cables"][designator] = dict({"path": path}, **({"template": c["tpl"]} if c["tpl"] != designator else {}),
                                                **({"category": "bundle"} if c["bundle"] else {}),
                                                **({"segment": trunk} if trunk != designator else {}),
                                                **{k: _text(a[k]) for k in ("length", "gauge", "color_code") if k in a})
            for core, ca, pa, cb, pb, sets in made:
                wid = "%s-%s" % (designator, core)
                w = {"id": wid, "from": "%s.%s" % (ca, pa), "to": "%s.%s" % (cb, pb)}
                named = {x for x in (self._labels[ca][pa - 1], self._labels[cb][pb - 1]) if x}
                if len(named) == 1:             # the pins' labels agree, or only one pin has one
                    w["signal"] = named.pop()
                if core == "s":
                    self.note("shield", "shield", path, "A shield connected at both ends is kept as a wire of its cable, "
                              "named after it with -s, with no colour or gauge.", wid)
                else:
                    colour = _colour(c["colors"][core - 1])
                    if colour:
                        w["color"] = colour
                    w.update(gauge)
                route = [x for x in (out.get(ca), trunk, out.get(cb)) if x]
                w.update({"cable": designator, "via": route})
                if core != "s":
                    w["core"] = core
                    if core <= len(c["wirelabels"]) and _text(c["wirelabels"][core - 1]):
                        w["label"] = _text(c["wirelabels"][core - 1])
                wires.append(w)
                source["wires"][wid] = {"cable": designator, "core": core, "sets": sets}

        doc = {"kabelschau": 2, "name": self.name}
        meta = self._meta(data, doc)
        if meta:
            doc["meta"] = meta
        doc.update({"styles": styles, "connectors": connectors, "topology": {"nodes": nodes, "segments": segments},
                    "splices": []})
        if cables:
            doc["cables"] = cables
        parts = self._parts(data)
        if parts:
            doc["parts"] = parts
        doc["wires"] = wires
        self.source = source
        return doc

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
    if doc is not None and not any(i["severity"] == "error" for i in r.issues):
        from .design import Design
        d = Design(doc)
        for issue in d.errors:
            r.error("invalid-result", issue.where, "The design made from this file is not valid: %s" % issue.message, [issue.where])
    refused = any(i["severity"] == "error" for i in r.issues)
    if refused:
        doc = None
    return {"format": "wireviz", "version": WIREVIZ_VERSION, "document": doc,
            "sourceMap": {} if refused else getattr(r, "source", {}), "issues": r.issues,
            "summary": {"connectors": len(doc["connectors"]) if doc else 0,
                        "cables": len(r.source["cables"]) if doc else 0,
                        "wires": len(doc["wires"]) if doc else 0}}
