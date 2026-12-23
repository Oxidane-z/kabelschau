"""The branching-harness model (format version 2): topology + connectivity, and what follows from them.

Three layers, authored separately:

* **components** -- ``styles`` (reusable connector models) and ``connectors`` (the instances).
* **topology**   -- ``nodes`` (branch points) and ``segments`` (a run between two nodes, with a
  length). Connectors are nodes too. Loops and parallel runs are allowed.
* **connectivity** -- ``wires`` (pin to pin, or pin to splice) and ``splices`` (a joint located at
  a node). A wire end that goes to no pin is one of the ``loose_ends`` (``loose.py``).

Everything else is DERIVED, never authored: a wire's route is the shortest path between its two
ends (through the nodes or segments named in its ``via``, if any), its length is the sum of the
segments on that path, nets are the groups of pins joined by wires and splices, and the cut list
falls out of those.

Optional detail: ``cables`` (multi-core cables that wires belong to), a segment's ``covering``
(sleeve, braid, heat-shrink ...), and ``allowance`` (extra length added to every cut).

:class:`Design` never raises on bad content; it records :class:`Issue` objects (``errors`` block
the derived results they touch, ``warnings`` do not). See ``docs/format-v2.md`` for the format.
"""
from __future__ import annotations

import json
import re

import heapq
from dataclasses import dataclass, field
from pathlib import Path

from . import bought, calc, erc, loose, names, progress, quote, revision, rules
from .reader import section_keys

FORMAT_VERSION = 2
BOARD_FORMAT_VERSION = 3        # format 2 with devices (boards) and the bindings of their connectors
END_FORMAT_VERSION = 4          # format 3 with what it would drop: shield ends, pin names
FINISHED_FORMAT_VERSION = 5     # format 4 with cables bought finished, which it would cut and crimp
LABEL_KINDS = ("flag", "sleeve", "wrap")
WIRE_LABEL_AT_MM = 20.0        # where a label on a wire end sits when the design does not say


def format_version(doc: dict) -> int:
    """The lowest format that holds everything ``doc`` says: 5 when it lists finished cables, else 4 when
    a cable lists the ends of its shield, a connector model names its pins or connectors are mated, else 3
    when it records boards, else 2. A Kabelschau after 0.2.0 refuses a version it does not know, rather than
    reading the file without what it cannot hold; 0.2.0 itself only warns."""
    doc = doc if isinstance(doc, dict) else {}
    listed = lambda key, field: any(isinstance(x, dict) and x.get(field) not in (None, [], "")   # noqa: E731
                                    for x in (doc.get(key) if isinstance(doc.get(key), list) else []))
    if doc.get("finished_cables"):
        return FINISHED_FORMAT_VERSION
    if listed("cables", "shield_ends") or listed("styles", "pins") or doc.get("mates"):
        return END_FORMAT_VERSION
    return BOARD_FORMAT_VERSION if doc.get("devices") or doc.get("bindings") else FORMAT_VERSION


@dataclass(frozen=True)
class Issue:
    level: str      # "error" | "warning"
    code: str       # stable machine-readable id, e.g. "no-route", "bad-endpoint"
    where: str      # the id of the offending item ("" when it has none)
    message: str
    item: dict = field(default=None, compare=False, repr=False)    # what a rule found, or a void confirmation of it

    def __str__(self) -> str:
        rule = " (rule %s)" % self.item["rule"] if self.item and self.item.get("severity") else ""
        return "%s: %s%s%s" % (self.level, ("[%s] " % self.where) if self.where else "", self.message, rule)


def _num(v):
    """A non-negative number, or None. Infinity, not-a-number and an integer past any float are none."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= 1e300:
        return None
    return float(v)


MAX_PINS = 10000                        # more is a mistake in the file, and every cavity is counted through
_NUMBER = re.compile(r"[0-9]+")         # a cavity number; str.isdigit() also takes ² and other digits int() refuses


def _count(v):
    """A whole number from 1, or None."""
    return v if isinstance(v, int) and not isinstance(v, bool) and v >= 1 else None


def _pin_count(v):
    """A number of pins, also as JSON or another program may give it (``4.0``, ``"4"``), or None."""
    if isinstance(v, float) and v.is_integer() or isinstance(v, str) and _NUMBER.fullmatch(v.strip()):
        v = int(v)
    return v if _count(v) and v <= MAX_PINS else None


_LOOKALIKE = str.maketrans("lio", "110", " _-")


def meant(name, known) -> str:
    """The end of a message on a ``name`` that names nothing: ``; did you mean 'C1'?`` where one of
    ``known`` is close to it, or the same but for what the eye confuses (Cl for C1, case, ``-`` for ``_``)."""
    import difflib
    plain = lambda x: str(x).lower().translate(_LOOKALIKE)          # noqa: E731
    near = [k for k in known if plain(k) == plain(name)] or difflib.get_close_matches(str(name), list(known), n=1, cutoff=0.75)
    return "; did you mean %r?" % near[0] if near else ""


def _fmt_len(v: float) -> float | int:
    return int(v) if float(v).is_integer() else round(v, 3)


# Typical outside diameter of an insulated hook-up wire, in mm, by AWG. An ESTIMATE for sizing
# bundles: real wire varies with insulation type, so treat the derived diameters as a guide.
_WIRE_OD_MM = {32: 0.6, 30: 0.8, 28: 0.9, 26: 1.0, 24: 1.2, 22: 1.4, 20: 1.6, 18: 2.0, 16: 2.4,
               14: 2.9, 12: 3.6, 10: 4.5}
_DEFAULT_OD_MM = 1.0        # a wire with no (or an unlisted) AWG
BEND_FACTOR = 6             # minimum bend radius = this many bundle diameters (rule of thumb)


# colour codes (DIN 47100 / IEC 60757 and the further ones the drawings know)
COLOR_CODES = ("BK", "WH", "GY", "PK", "RD", "OG", "YE", "GN", "TQ", "BU", "VT", "BN",
               "OL", "LB", "BG", "IV", "SL", "CU", "SN", "SR", "GD")


def _known_color(color) -> bool:
    """A hex colour, or one or more codes: RD, or RD/WH or RD:WH for a stripe."""
    c = str(color).strip()
    if c.startswith("#"):
        return True
    parts = [p for p in c.replace(":", "/").replace("-", "/").split("/") if p]
    return bool(parts) and all(p.upper() in COLOR_CODES for p in parts)


# what an issue found by an electrical rule carries in a report, besides its level, code, where and message
_FINDING = ("rule", "severity", "wires", "refs", "endpoints", "evidence", "fingerprint", "net", "nets", "path")

# the fields of each section (fields.json, which the editor reads too), to tell a misspelt one from
# a note of the user's own
_KEYS = {s: section_keys(s) for s in ("top", "meta", "allowance", "connectors", "nodes", "segments",
                                      "splices", "loose_ends", "wires", "cables", "finished_cables", "labels", "parts", "devices", "bindings",
                                      "confirmations", "review", "parent", "loads")}


def wire_area_mm2(awg) -> float | None:
    """Conductor cross-section of an AWG size in mm2, or None if `awg` is not a number."""
    try:
        n = float(awg)
    except (TypeError, ValueError, OverflowError):
        return None
    return None if n != n else 0.012668 * 92 ** ((36 - max(-150.0, min(n, 1000.0))) / 19.5)     # a mistyped size stays finite


def _size(v) -> float | None:
    return None if isinstance(v, bool) else _num(v)


def wire_gauge(w: dict) -> str:
    """A wire's size as text, for reading: ``AWG 24``, ``0.5 mm²``, or "" if it has neither. The
    numbers themselves are in the rows' ``awg`` and ``mm2``."""
    if _size(w.get("awg")) is not None:
        return "AWG %s" % _fmt_len(float(w["awg"]))
    if _size(w.get("mm2")) is not None:
        return "%s mm²" % _fmt_len(float(w["mm2"]))
    return ""


def gauge_cells(w: dict) -> dict:
    """``{awg, mm2, gauge}`` for a row: the two sizes as numbers (None where not given) and the text."""
    a, m = _size(w.get("awg")), _size(w.get("mm2"))
    return {"awg": None if a is None else _fmt_len(a), "mm2": None if m is None else _fmt_len(m),
            "gauge": wire_gauge(w)}


def size_text(size) -> str:
    """A size as ``(unit, number)`` (see ``Design.cable_spec``) as text: ``24 AWG``, ``0.5 mm²`` or ``no size``."""
    unit, v = size
    return "%s AWG" % _fmt_len(v) if unit == "awg" else "%s mm²" % _fmt_len(v) if unit == "mm2" else "no size"


def spec_text(spec: dict) -> str:
    """A cable's spec (``Design.cable_spec``) as text: ``2 x 24 AWG, shielded``, or ``3 cores: 22 AWG,
    24 AWG`` where its wires differ in size."""
    n, sizes = spec["cores"], spec["sizes"]
    if len(sizes) == 1 and sizes[0][0]:
        head = "%d x %s" % (n, size_text(sizes[0]))
    else:
        head = "%d core%s" % (n, "" if n == 1 else "s") + (": " + ", ".join(map(size_text, sizes))
                                                           if any(s[0] for s in sizes) else "")
    return ", ".join([head] + [word for word, on in (("shielded", spec["shield"]), ("twisted", spec["twisted"]),
                                                    ("pair", spec["pair"])) if on])


def wire_area(w: dict) -> float | None:
    """A wire's conductor cross-section in mm2: its ``mm2`` if given, else from its AWG."""
    m = w.get("mm2")
    if _num(m) is not None and not isinstance(m, bool) and float(m) > 0:
        return float(m)
    return wire_area_mm2(w.get("awg"))


def wire_od_mm(awg) -> float:
    try:
        return _WIRE_OD_MM.get(int(float(awg)), _DEFAULT_OD_MM)
    except (TypeError, ValueError, OverflowError):
        return _DEFAULT_OD_MM


def wire_od(w: dict) -> float:
    """Estimated outside diameter of a wire in mm: by its AWG where the table lists it, else from its
    conductor's cross-section (0.4 mm + 1.56 x the conductor's diameter, which matches the table
    within 0.1 mm), else 1 mm."""
    a = _size(w.get("awg"))
    if a is not None and float(a).is_integer() and int(a) in _WIRE_OD_MM:
        return _WIRE_OD_MM[int(a)]
    area = wire_area(w)
    if area:
        return round(0.4 + 1.56 * (4 * area / 3.141592653589793) ** 0.5, 2)
    return _DEFAULT_OD_MM


class Design:
    """A parsed harness. Attributes ``styles``, ``connectors``, ``nodes``, ``splices`` are dicts by
    id; ``segments`` and ``wires`` are lists of dicts in file order; ``issues`` is every problem
    found while parsing."""

    def __init__(self, doc: dict | None):
        doc = doc if isinstance(doc, dict) else {}
        self.name: str = str(doc.get("name") or "harness")
        self.issues: list[Issue] = []
        self.styles: dict = {}
        self.connectors: dict = {}
        self.nodes: dict = {}          # every topology node: connectors + branch points
        self.splices: dict = {}
        self.loose_ends: dict = {}     # wire ends that go to no pin, by id (loose.py)
        self.segments: list = []
        self.unmeasured: list = []     # ids of the segments whose length is not given
        self.wires: list = []
        self.cables: dict = {}
        self.finished: dict = {}       # cables bought ready-made, by id (bought.py, format 5)
        self.allowance: dict = {"per_end_mm": 0.0, "percent": 0.0}
        self.meta: dict = {}           # title block: part_number, revision, author, date, notes
        self.parts: list = []          # extra items for the bill of materials (ties, labels, tape)
        self.label_defs: list = []     # printed labels, each on a segment or a wire end
        self.devices: dict = {}        # boards the harness connects, by id (format 3)
        self.interfaces: dict = {}     # their connectors, by id: what the board said about each pin
        self.bindings: list = []       # which harness connector mates which board connector, pin by pin
        self.risks: list = []          # what the electrical rules found (rules.py), worked out on each check
        self.confirmations: list = []  # a person's confirmations of those, each matched with what is found now
        self.erc: dict = {}            # each net's verdict of the electrical rules, and what they still need (rules.states)
        self._graph = None             # the connectivity graph the rules read (system.core), worked out once
        self.shield_ends: list = []    # an end of a cable's shield each, as its cable lists it (format 4)
        self.mates: list = []          # connectors mated to each other, with no wire (format 4)
        self.fingerprint: str = ""     # an id of what in the design decides what is made (revision.py)
        self.review: dict | None = None   # a person's review of it, and whether that still holds
        self.parent: dict | None = None   # the release it is a new revision of
        self.loads: list = []          # currents through known pins, for the calculations (calc.py)
        self.dropped_wires: list = []  # ids of the wires left out of ``wires`` for their errors
        self._adj: dict = {}           # node id -> [(neighbour id, segment)]
        self._routes: dict = {}        # wire id -> route (filled on demand)
        self._bought: dict | None = None  # which pre-built ends are of one assembly (_assemblies, on demand)
        self._classes: dict | None = None  # what each wire is to whoever makes the harness (wire_classes, on demand)
        self._loops: set | None = None # ids of the segments on a loop of the topology (on demand)
        self._ways: dict = {}          # (from node, to node) -> why another way is as good, or None
        self._parse(doc)

    # ---- loading -------------------------------------------------------------------------------
    @classmethod
    def load(cls, path: str | Path) -> "Design":
        from .reader import load
        return cls(load(Path(path).read_text(encoding="utf-8")))

    def _issue(self, level: str, code: str, where, message: str) -> None:
        self.issues.append(Issue(level, code, str(where or ""), message))

    def _items(self, raw, section: str) -> list:
        if raw is None:
            return []
        if not isinstance(raw, list):
            self._issue("error", "bad-section", section, "'%s' must be a list" % section)
            return []
        out = []
        for i, it in enumerate(raw):
            if isinstance(it, dict):
                out.append(it)
            else:
                self._issue("error", "bad-item", "%s[%d]" % (section, i), "must be a mapping")
        return out

    def _claim_id(self, it: dict, section: str, taken: dict):
        """Return the item's id if it is usable and not already taken (ids are global across
        connectors, nodes, splices and loose ends, so an endpoint or a segment end is never
        ambiguous)."""
        iid = it.get("id")
        if iid in (None, ""):
            self._issue("error", "missing-id", section, "an item in '%s' has no id" % section)
            return None
        iid = str(iid)
        if "." in iid or any(ch.isspace() for ch in iid):
            self._issue("error", "bad-id", iid, "ids may not contain '.' or spaces")
            return None
        if iid in taken:
            self._issue("error", "duplicate-id", iid,
                        "id is already used by a %s" % taken[iid])
            return None
        taken[iid] = section.rstrip("s").replace("_", " ")
        return iid

    def _parse(self, doc: dict) -> None:
        v = doc.get("kabelschau", doc.get("kabelplot"))   # "kabelplot" was the project's first name
        need = format_version(doc)
        if v not in (FORMAT_VERSION, BOARD_FORMAT_VERSION, END_FORMAT_VERSION, FINISHED_FORMAT_VERSION) or isinstance(v, bool):
            self._issue("warning", "format-version", "",
                        "expected 'kabelschau: %d' at the top of the file (found %r)" % (need, v))
        elif need == FINISHED_FORMAT_VERSION and v != FINISHED_FORMAT_VERSION:
            self._issue("warning", "format-version", "",
                        "finished cables are format 5: write 'kabelschau: 5', so that an older Kabelschau refuses the file "
                        "instead of cutting and crimping what is bought")
        elif need == END_FORMAT_VERSION and v < END_FORMAT_VERSION:
            self._issue("warning", "format-version", "",
                        "the ends of a cable's shield, the names of pins and mates are format 4: write 'kabelschau: 4', "
                        "so that an older Kabelschau refuses the file instead of dropping them")
        elif need == BOARD_FORMAT_VERSION and v == FORMAT_VERSION:
            self._issue("warning", "format-version", "",
                        "devices and bindings are format 3: write 'kabelschau: 3', so that an older Kabelschau "
                        "refuses the file instead of dropping them")

        for s in self._items(doc.get("styles"), "styles"):
            sid = s.get("id")
            if sid in (None, ""):
                self._issue("error", "missing-id", "styles", "a style has no id")
            elif str(sid) in self.styles:
                self._issue("error", "duplicate-id", sid, "duplicate style id")
            else:
                self.styles[str(sid)] = dict(s, _terminals=self._parse_terminals(s, str(sid)),
                                             _pins=self._parse_pin_names(s, str(sid)))

        taken: dict = {}
        for c in self._items(doc.get("connectors"), "connectors"):
            cid = self._claim_id(c, "connectors", taken)
            if cid is None:
                continue
            ref = c.get("style")
            if ref is not None and str(ref) not in self.styles:
                self._issue("error", "unknown-style", cid, "style %r is not defined%s" % (ref, meant(ref, self.styles)))
            self.connectors[cid] = c
            self.nodes[cid] = {"id": cid, "kind": "connector"}

        topo = doc.get("topology") if isinstance(doc.get("topology"), dict) else {}
        if doc.get("topology") is not None and not isinstance(doc.get("topology"), dict):
            self._issue("error", "bad-section", "topology", "'topology' must be a mapping")
        for n in self._items(topo.get("nodes"), "nodes"):
            nid = self._claim_id(n, "nodes", taken)
            if nid is not None:
                self.nodes[nid] = dict(n, id=nid, kind=str(n.get("kind") or "branch"))

        self._parse_segments(self._items(topo.get("segments"), "segments"))

        for s in self._items(doc.get("splices"), "splices"):
            sid = self._claim_id(s, "splices", taken)
            if sid is None:
                continue
            at = s.get("at")
            if at is None or str(at) not in self.nodes:
                self._issue("error", "unknown-node", sid,
                            "splice must be located 'at' an existing node (found %r)%s" % (at, meant(at, self.nodes)))
                continue
            self.splices[sid] = dict(s, id=sid, at=str(at))
        self.loose_ends = loose.parse(self, self._items(doc.get("loose_ends"), "loose_ends"), taken)

        for c in self._items(doc.get("cables"), "cables"):
            cid = c.get("id")
            if cid in (None, ""):
                self._issue("error", "missing-id", "cables", "a cable has no id")
            elif str(cid) in self.cables:
                self._issue("error", "duplicate-id", cid, "duplicate cable id")
            else:
                self.cables[str(cid)] = dict(c, id=str(cid))
        self.finished = bought.parse(self, self._items(doc.get("finished_cables"), "finished_cables"))

        al = doc.get("allowance")
        if al is not None and not isinstance(al, dict):
            self._issue("error", "bad-allowance", "allowance", "'allowance' must be a mapping")
        elif al:
            for key in ("per_end_mm", "percent"):
                if al.get(key) is None:
                    continue
                v = _num(al.get(key))
                if v is None:
                    self._issue("error", "bad-allowance", "allowance",
                                "%s must be a non-negative number (found %r)" % (key, al.get(key)))
                else:
                    self.allowance[key] = v

        meta = doc.get("meta")
        if meta is not None and not isinstance(meta, dict):
            self._issue("error", "bad-section", "meta", "'meta' must be a mapping")
        elif meta:
            self.meta = dict(meta)
            notes = meta.get("notes")
            self.meta["notes"] = ([str(n) for n in notes] if isinstance(notes, list)
                                  else [str(notes)] if notes not in (None, "") else [])
        for i, it in enumerate(self._items(doc.get("parts"), "parts"), 1):
            if it.get("item") in (None, "") and it.get("part") in (None, ""):
                self._issue("error", "bad-part", "parts[%d]" % (i - 1), "a part needs an 'item' or a 'part' number")
                continue
            qty = _num(it.get("qty", 1))
            if qty is None:
                self._issue("error", "bad-part", "parts[%d]" % (i - 1),
                            "qty must be a non-negative number (found %r)" % it.get("qty"))
                continue
            self.parts.append(dict(it, qty=qty))
            runs = {str(s.get("network") or "").strip() for s in self.segments}
            if it.get("network") not in (None, "") and str(it["network"]).strip() not in runs:
                self._issue("warning", "bad-part", "parts[%d]" % (i - 1), "network must be that of a segment, %r is not one%s"
                            % (it["network"], meant(it["network"], runs - {""})))

        self._check_pincounts()
        self._parse_wires(self._items(doc.get("wires"), "wires"))
        self._parse_shields()
        self._parse_mates(self._items(doc.get("mates"), "mates"))
        self._parse_labels(self._items(doc.get("labels"), "labels"))
        self.loads = calc.read_loads(self, self._items(doc.get("loads"), "loads"))
        self._parse_boards(doc)
        self._check_usage()
        self._check_labels()
        self._check_wires()
        self._check_boards()
        for where, message in erc.problems(self):
            self._issue("warning", "bad-pin-data", where, message)
        for level, code, where, message in calc.problems(self):
            self._issue(level, code, where, message)
        self._check_keys(doc, topo)
        self.risks = rules.check(self) + calc.bend_findings(self) + bought.findings(self)
        self.confirmations = rules.settle(self, doc.get("confirmations"))
        self.erc = rules.states(self)
        for it in self.risks:
            if not it.get("confirmed"):             # a confirmed one is listed by release(), not as a problem
                self.issues.append(Issue(it["level"], it["code"], it["where"], it["message"], item=it))
        for c in self.confirmations:
            where = c["wires"][0] if c["wires"] else "confirmations[%d]" % c["index"]
            if c["state"] == "bad":
                self._issue("warning", "bad-confirmation", where, "a confirmation needs a rule, a fingerprint, who "
                            "confirmed it (by) and why; confirmations[%d] is ignored: %s" % (c["index"], c["reason"]))
            elif c["state"] == "void":
                self.issues.append(Issue("warning", "confirmation-void", where, "The confirmation of %s (%s) by %s no "
                                         "longer holds: %s." % (names.join(c["wires"], 8) or "a finding about no wire", c["rule"],
                                                                c["by"], c["reason"]),
                                         item={"rule": c["rule"], "wires": c["wires"], "refs": c["wires"],
                                               "fingerprint": c["fingerprint"]}))
        self.fingerprint = revision.fingerprint(doc)
        self.review = seen = revision.settle(self, doc.get("review"))
        if seen and seen["state"] == revision.BAD:
            self._issue("warning", "bad-review", "review", "A review needs who made it (by), why, and what it was of "
                        "(fingerprint and rules); this one is ignored: %s." % seen["reason"])
        elif seen and seen["state"] == revision.VOID:
            self._issue("warning", "review-void", "review", "The review by %s%s no longer holds: %s."
                        % (seen["by"], " (%s)" % seen["date"] if seen["date"] else "", seen["reason"]))
        self.parent = revision.origin(doc.get("parent"))
        if self.parent is None and doc.get("parent"):
            self._issue("warning", "bad-parent", "parent", "parent names the release a design was made from: its revision "
                        "and the checksum of its source or package. This one does not say which release that is.")

    def _sources(self, d: dict, did: str) -> dict:
        """A device with the files it was read from as the rest reads them: ``source`` a mapping, ``sources``
        a list of mappings. What is written there as anything else is reported, and left out."""
        source, more = d.get("source"), d.get("sources")
        files = [s for s in more if isinstance(s, dict)] if isinstance(more, list) else []
        if (source is not None and not isinstance(source, dict)) or (more is not None and (
                not isinstance(more, list) or len(files) < len(more))):
            self._issue("warning", "bad-source", did, "source of device %s is the file it was read from, such as {file: "
                        "fc.kicad_pcb}, and sources a list of them; what is written otherwise is ignored" % did)
        return dict(d, **{k: v for k, v, has in (("source", source if isinstance(source, dict) else None, "source" in d),
                                                 ("sources", files, "sources" in d)) if has})

    def _parse_boards(self, doc: dict) -> None:
        """Devices: the boards the harness connects, each with the connectors read from it (its
        interfaces: reference, part, and each pin's net as the board had it). Bindings: which
        harness connector mates which interface, board pin to harness pin. The harness keeps its
        own colours, gauges, routes and lengths; a binding only says what each pin meets."""
        for d in self._items(doc.get("devices"), "devices"):
            did = d.get("id")
            if did in (None, ""):
                self._issue("error", "missing-id", "devices", "a device has no id")
                continue
            did = str(did)
            if did in self.devices:
                self._issue("error", "duplicate-id", did, "duplicate device id")
                continue
            self.devices[did] = self._sources(d, did)
            for it in self._items(d.get("interfaces"), "devices.interfaces"):
                iid = it.get("id")
                if iid in (None, ""):
                    self._issue("error", "missing-id", did, "an interface of device %s has no id" % did)
                    continue
                iid = str(iid)
                if iid in self.interfaces:
                    self._issue("error", "duplicate-id", iid, "interface id is used by device %s already"
                                % self.interfaces[iid]["_device"])
                    continue
                pins: dict = {}
                raw = it.get("pins")
                for p in raw if isinstance(raw, list) else []:
                    key = str(p.get("pin")) if isinstance(p, dict) and p.get("pin") not in (None, "") else None
                    if key is None:
                        self._issue("error", "bad-interface", iid, "a pin of interface %s has no pin number" % iid)
                    elif key in pins:
                        self._issue("error", "bad-interface", iid, "pin %s of interface %s is listed twice" % (key, iid))
                    else:
                        if p.get("nets") is not None and not isinstance(p["nets"], list):
                            self._issue("error", "bad-interface", iid, "nets of pin %s of interface %s must be a list: the "
                                        "names the board's files give it, where they disagree" % (key, iid))
                            p = {k: v for k, v in p.items() if k != "nets"}
                        pins[key] = p
                if raw is not None and not isinstance(raw, list):
                    self._issue("error", "bad-interface", iid, "the pins of interface %s must be a list" % iid)
                dnp = it.get("dnp")
                if dnp is not None and not isinstance(dnp, bool) and not (
                        isinstance(dnp, dict) and all(isinstance(v, bool) for v in dnp.values())):
                    self._issue("warning", "bad-interface", iid, "dnp of interface %s says, for each file read, whether the "
                                "board leaves it out (true) or fits it (false), such as {kicad-pcb: false}; %r is read as "
                                "%s" % (iid, dnp, rules.dnp_words(dnp)))
                self.interfaces[iid] = dict(it, id=iid, _device=did, _pins=pins)
        bound_interfaces, bound_connectors = set(), set()        # two kinds of id, which may be spelled alike
        for i, b in enumerate(self._items(doc.get("bindings"), "bindings")):
            iid, cid = str(b.get("interface") or ""), str(b.get("connector") or "")
            itf = self.interfaces.get(iid)
            if itf is None:
                self._issue("error", "bad-binding", "bindings[%d]" % i, "binding names interface %r, which no device "
                            "has%s" % (iid, meant(iid, self.interfaces)))
                continue
            if cid not in self.connectors:
                self._issue("error", "bad-binding", iid, "interface %s is bound to %r, which is not a connector%s"
                            % (iid, cid, meant(cid, self.connectors)))
                continue
            if iid in bound_interfaces or cid in bound_connectors:
                self._issue("error", "bad-binding", iid, "%s is bound twice: a board connector mates one harness "
                            "connector, and a harness connector one board connector"
                            % (iid if iid in bound_interfaces else cid))
                continue
            bound_interfaces.add(iid)
            bound_connectors.add(cid)
            raw = b.get("pins")
            if raw is not None and not isinstance(raw, dict):
                self._issue("error", "bad-binding", iid, "the pins of a binding map board pins to harness pins, "
                            "such as {\"1\": 1}")
                raw = {}
            count = self.pincount(cid)
            mapping, by_harness = {}, {}
            for bp, hp in (raw or {}).items():
                bp, hps = str(bp), self.cavity(cid, hp)        # the board pin as the board has it; the harness cavity
                if bp not in itf["_pins"]:
                    self._issue("error", "bad-binding", iid, "board pin %s is not a pin of interface %s" % (bp, iid))
                elif hp is None or hps == "" or isinstance(hp, bool) or isinstance(hp, float):
                    self._issue("error", "bad-binding", iid, "board pin %s is bound to %r, which is not a pin" % (bp, hp))
                elif count and _NUMBER.fullmatch(hps) and not 1 <= int(hps) <= count:
                    self._issue("error", "pin-out-of-range", iid, "%s has %d pins; pin %s does not exist" % (cid, count, hps))
                elif hps in by_harness:
                    self._issue("error", "bad-binding", iid, "pin %s of %s is bound to board pins %s and %s"
                                % (hps, cid, by_harness[hps], bp))
                else:
                    mapping[bp], by_harness[hps] = hps, bp
            self.bindings.append(dict(b, interface=iid, connector=cid, _pins=mapping, _harness=by_harness))

    def _check_boards(self) -> None:
        """A wire on a pin the board marks not connected, or that its files disagree on; and, only as a
        note, a board connector the board does not fit that nothing meets (with a wire on it, the rules
        report it, as they do a wire on a pin that meets no board pin: rules.board_connectors)."""
        on = {ep.get("connector") for _owner, _side, ep in self._held() if ep}      # wire ends and shield ends
        on |= {c for m in self.mates for c in (m["from"], m["to"])}
        for b in self.bindings:
            itf = self.interfaces[b["interface"]]
            state = rules.dnp_state(itf.get("dnp"))
            if state in ("yes", "conflict") and b["connector"] not in on:
                self._issue("warning", "dnp-unwired", b["connector"], "%s plugs into %s of %s, which is %s. No wire "
                            "ends on it." % (b["connector"], itf.get("ref") or itf["id"], itf["_device"],
                                             rules.dnp_words(itf.get("dnp"))))
        by_connector = {b["connector"]: b for b in self.bindings}
        for w, _side, ep in self._held():
            b = by_connector.get(ep.get("connector"))
            if b is None:
                continue
            itf = self.interfaces[b["interface"]]
            bp = b["_harness"].get(str(ep["pin"]))
            if bp is None:
                continue
            if itf["_pins"][bp].get("nc") and not erc.declares_nc(itf["_pins"][bp]):    # else erc.py blocks it
                self._issue("warning", "nc-pin", w["id"], "wire %s ends on %s, which meets pin %s of %s, marked not "
                            "connected on the board" % (w["id"], ep["key"], bp, itf.get("ref") or itf["id"]))
            elif itf["_pins"][bp].get("nets"):
                self._issue("warning", "board-conflict", w["id"], "wire %s ends on %s, which meets pin %s of %s, "
                            "where the board and its netlist disagree (%s)" % (w["id"], ep["key"], bp,
                            itf.get("ref") or itf["id"], ", ".join(map(str, itf["_pins"][bp]["nets"]))))

    def _check_wires(self) -> None:
        """What is written about a wire: a gauge that is a number, a colour that is a known code, and the
        core of a cable it is. What it lacks before it can be cut and bought the rules find."""
        cores: dict = {}
        for w in self.wires:
            awg, color, mm2 = w.get("awg"), w.get("color"), w.get("mm2")
            if awg not in (None, "") and (_num(awg) is None or isinstance(awg, bool) or not 0 <= float(awg) <= 50):
                self._issue("error", "bad-awg", w["id"], "awg must be a wire gauge, a number from 0 to 50 (found %r)" % (awg,))
            if mm2 not in (None, "") and (_num(mm2) is None or isinstance(mm2, bool) or not 0 < float(mm2) <= 500):
                self._issue("error", "bad-mm2", w["id"],
                            "mm2 must be a cross-section in mm², a number above 0 (found %r)" % (mm2,))
            elif mm2 not in (None, "") and awg not in (None, ""):
                self._issue("error", "bad-gauge", w["id"], "give the wire's size as awg or as mm2, not both")
            core = w.get("core")
            if core is not None:
                spec = self.cables.get(str(w.get("cable")))
                if core != "s" and (not isinstance(core, int) or isinstance(core, bool) or core < 1):
                    self._issue("error", "bad-core", w["id"], "core must be a whole number from 1, or s for the "
                                "cable's shield (found %r)" % (core,))
                elif w.get("cable") in (None, ""):
                    self._issue("warning", "bad-core", w["id"], "core %s is given, but the wire is in no cable" % core)
                elif (str(w["cable"]), core) in cores:
                    self._issue("error", "bad-core", w["id"], "core %s of cable %s is wire %s already"
                                % (core, w["cable"], cores[(str(w["cable"]), core)]))
                else:
                    cores[(str(w["cable"]), core)] = w["id"]
                    if core == "s" and spec is not None and not spec.get("shield"):
                        self._issue("warning", "bad-core", w["id"], "core s is the shield of cable %s, which is not "
                                    "marked shield: true" % w["cable"])
            if color not in (None, "") and not _known_color(color):
                self._issue("warning", "unknown-color", w["id"],
                            "colour %r is not a known code (%s) or a hex colour such as #ff8000"
                            % (color, " ".join(sorted(COLOR_CODES))))
        needed = rules.lengths_needed(self)           # these the rules hold for review; what they lack too (rules.unfinished)
        for sid in self.unmeasured:
            if sid not in needed:
                self._issue("warning", "no-length", sid, "segment has no length_mm; no wire that needs it runs through it")
        self._check_cables()
        bought.check(self)

    def _check_cables(self) -> None:
        """What each wire's ``cable`` names, a cable's count of cores against the wires in it, and one
        part number bought as one spec. A name is a cable of ``cables``, or a run: loose wires named
        after the run they were listed with, as a converted cable list has them."""
        runs, unknown = {s["id"] for s in self.segments}, {}
        for w in self.wires:
            name = str(w.get("cable") or "")
            if name and name not in self.cables and name not in runs:
                unknown.setdefault(name, []).append(w["id"])
        for name, ids in unknown.items():
            self._issue("error", "unknown-cable", ids[0], "%s in cable %r, which is neither one of the design's cables nor "
                        "a run, so it would not be bought%s" % (
                            "wire %s is" % ids[0] if len(ids) == 1 else "wires %s are" % ", ".join(ids), name,
                            meant(name, [*self.cables, *sorted(runs)]) or ": describe it in cables, by its type or part number"))
        for cid, spec in self.cables.items():
            n = spec.get("cores")
            if n is None:
                continue
            if _count(n) is None:
                self._issue("error", "bad-core", cid, "cores is the number of cores of cable %s, a whole number "
                            "from 1 (found %r)" % (cid, n))
                continue
            inside = [w for w in self.wires if str(w.get("cable")) == cid and w.get("core") != "s"]
            over = [w for w in inside if isinstance(w.get("core"), int) and w["core"] > n]
            for w in over:
                self._issue("error", "bad-core", w["id"], "cable %s has %d cores; there is no core %s" % (cid, n, w["core"]))
            if not over and len(inside) > n:
                self._issue("error", "bad-core", cid, "cable %s has %d cores, and %d wires are in it" % (cid, n, len(inside)))
        by_part: dict = {}
        for cid, spec in self.cables.items():
            part = str(spec.get("part") or "").strip()
            if not part or not any(str(w.get("cable")) == cid for w in self.wires):
                continue
            key = (str(spec.get("maker") or "").strip(), part)
            if key not in by_part:
                by_part[key] = cid
                continue
            first = by_part[key]
            a, b = self.cable_spec(first), self.cable_spec(cid)
            # a count of cores not given is the wires in the cable: the part may have more
            na, nb = (_count(self.cables[x].get("cores")) for x in (first, cid))
            cores = a["cores"] != b["cores"] if na and nb else (na or b["cores"]) < b["cores"] or (nb or a["cores"]) < a["cores"]
            if cores or any(a[k] != b[k] for k in ("sizes", "shield", "twisted", "pair")):
                self._issue("error", "cable-spec-conflict", cid, "cable %s is bought as %s, as cable %s is, but is %s, "
                            "not %s" % (cid, " ".join(x for x in key if x), first, spec_text(b), spec_text(a)))

    def _check_keys(self, doc: dict, topo: dict) -> None:
        """A field the format does not know is kept and ignored, so that a file may carry notes of
        its own. One that is nearly the name of a known field is most likely that field misspelt,
        and is reported."""
        import difflib

        def look(where, item, known):
            for key in item:
                k = str(key)
                if k in known or k.startswith(("x-", "x_", "_")):
                    continue
                near = difflib.get_close_matches(k, known, n=1, cutoff=0.75)
                if near:
                    self._issue("warning", "unknown-key", where,
                                "%r is not a field; did you mean %r? It is ignored as written" % (k, near[0]))

        look("", doc, _KEYS["top"])
        if isinstance(doc.get("meta"), dict):
            look("meta", doc["meta"], _KEYS["meta"])
        for key in ("allowance", "review", "parent"):
            if isinstance(doc.get(key), dict):
                look(key, doc[key], _KEYS[key])
        for section, raw in (("connectors", doc.get("connectors")), ("nodes", topo.get("nodes")),
                             ("segments", topo.get("segments")), ("splices", doc.get("splices")),
                             ("loose_ends", doc.get("loose_ends")),
                             ("wires", doc.get("wires")), ("cables", doc.get("cables")),
                             ("finished_cables", doc.get("finished_cables")),
                             ("labels", doc.get("labels")), ("parts", doc.get("parts")),
                             ("devices", doc.get("devices")), ("bindings", doc.get("bindings")),
                             ("confirmations", doc.get("confirmations")), ("loads", doc.get("loads"))):
            for i, it in enumerate(raw if isinstance(raw, list) else []):
                if isinstance(it, dict):
                    look(str(it.get("id") or "%s[%d]" % (section, i)), it, _KEYS[section])

    def _parse_labels(self, raw: list) -> None:
        """Printed labels: ``{id, text, where, at_mm, kind, part, maker}``. ``where`` is a segment id, or
        a wire end written ``W7.from`` or ``W7.to``."""
        seen: set = set()
        segs = {s["id"]: s for s in self.segments}
        wires = {w["id"]: w for w in self.wires}
        for i, it in enumerate(raw, 1):
            lid = str(it.get("id") or "L%d" % i)
            if lid in seen:
                self._issue("error", "duplicate-id", lid, "duplicate label id")
                continue
            seen.add(lid)
            on = str(it.get("where") or "")
            wid, _, end = on.rpartition(".")
            if on in segs:
                target = ("segment", segs[on], "")
            elif wid in wires and end in ("from", "to"):
                target = ("wire", wires[wid], end)
            else:
                self._issue("error", "bad-label", lid,
                            "'where' must name a segment, or a wire end such as W1.from (found %r)%s"
                            % (on or None, meant(on, [*segs, *("%s.%s" % (w, e) for w in wires for e in ("from", "to"))])))
                continue
            if it.get("text") in (None, ""):
                self._issue("error", "bad-label", lid, "a label needs a 'text'")
                continue
            kind = str(it.get("kind") or "flag")
            if kind not in LABEL_KINDS:
                self._issue("error", "bad-label", lid, "kind must be one of %s (found %r)" % (", ".join(LABEL_KINDS), kind))
                continue
            if it.get("at_mm") is not None and _num(it.get("at_mm")) is None:
                self._issue("error", "bad-label", lid, "at_mm must be a non-negative number (found %r)" % it.get("at_mm"))
                continue
            unknown = sorted(set(re.findall(r"\{(\w*)\}", str(it["text"]))) - set(self._label_words(target)))
            if unknown:
                self._issue("error", "bad-label", lid, "the text uses %s, which a label on a %s does not have"
                            % (", ".join("{%s}" % u for u in unknown), "wire end" if target[0] == "wire" else "segment"))
                continue
            self.label_defs.append(dict(it, id=lid, kind=kind, _target=target))

    def _label_words(self, target) -> dict:
        """What a label's text may quote in braces, and what each stands for."""
        kind, it, end = target
        words = {"name": self.name, "part_number": str(self.meta.get("part_number") or ""),
                 "revision": str(self.meta.get("revision") or "")}
        if kind == "segment":
            words.update(segment=it["id"], **{"from": it["between"][0], "to": it["between"][1]})
        else:
            a, b = it["_from"]["key"], it["_to"]["key"]
            words.update(wire=it["id"], signal=str(it.get("signal") or ""), color=str(it.get("color") or ""),
                         here=a if end == "from" else b, there=b if end == "from" else a, **{"from": a, "to": b})
        return words

    def _check_labels(self) -> None:
        for row in self.labels():
            if row["run_mm"] is not None and row["at_mm"] is not None and row["at_mm"] > row["run_mm"]:
                self._issue("warning", "label-off-run", row["label"],
                            "sits %s mm along %s, which is only %s mm long"
                            % (_fmt_len(row["at_mm"]), row["where"], _fmt_len(row["run_mm"])))

    def _parse_terminals(self, style: dict, sid: str) -> list:
        """A style's terminals as ``[{part, lo, hi, strip_mm, seal, maker}]``. ``lo``..``hi`` is the
        range of AWG numbers the terminal takes (None for any). The short form, one ``terminal`` for
        the whole style, is a single entry for any gauge."""
        raw = style.get("terminals")
        if raw is None:
            if style.get("terminal") in (None, ""):
                return []
            return [{"part": str(style["terminal"]), "lo": None, "hi": None,
                     "strip_mm": _num(style.get("strip_mm")), "seal": str(style.get("seal") or ""),
                     "maker": str(style.get("maker") or "")}]
        out = []
        if not isinstance(raw, list):
            self._issue("error", "bad-terminal", sid, "'terminals' must be a list")
            return out
        for i, t in enumerate(raw):
            where = "%s terminals[%d]" % (sid, i)
            if not isinstance(t, dict) or t.get("part") in (None, ""):
                self._issue("error", "bad-terminal", where, "a terminal needs a 'part' number")
                continue
            awg = t.get("awg")
            sizes = awg if isinstance(awg, list) else [] if awg is None else [awg]
            if len(sizes) > 2 or any(_num(a) is None for a in sizes):
                self._issue("error", "bad-terminal", where,
                            "awg must be one size or [from, to] (found %r)" % (awg,))
                continue
            if t.get("strip_mm") is not None and _num(t.get("strip_mm")) is None:
                self._issue("error", "bad-terminal", where,
                            "strip_mm must be a non-negative number (found %r)" % t.get("strip_mm"))
                continue
            out.append({"part": str(t["part"]), "lo": min(sizes) if sizes else None,
                        "hi": max(sizes) if sizes else None, "strip_mm": _num(t.get("strip_mm")),
                        "seal": str(t.get("seal") or style.get("seal") or ""),
                        "maker": str(t.get("maker") or style.get("maker") or "")})
        return out

    def _parse_segments(self, raw: list) -> None:
        seen_ids: set = set()
        for i, s in enumerate(raw, 1):
            sid = str(s.get("id") or "S%d" % i)
            if sid in seen_ids:
                self._issue("error", "duplicate-id", sid, "duplicate segment id")
                continue
            seen_ids.add(sid)
            ends = s.get("between")
            if not (isinstance(ends, list) and len(ends) == 2):
                self._issue("error", "bad-segment", sid, "'between' must list exactly two node ids")
                continue
            a, b = str(ends[0]), str(ends[1])
            missing = [e for e in (a, b) if e not in self.nodes]
            if missing:
                self._issue("error", "unknown-node", sid,
                            "segment end %s is not a connector or node%s" % (", ".join(missing), meant(missing[0], self.nodes)))
                continue
            if a == b:
                self._issue("error", "bad-segment", sid, "a segment cannot join a node to itself")
                continue
            length = _num(s.get("length_mm"))
            if s.get("length_mm") is None:
                self.unmeasured.append(sid)
            elif length is None:
                self._issue("error", "bad-length", sid,
                            "length_mm must be a non-negative number (found %r)" % s.get("length_mm"))
            elif length == 0:
                self._issue("warning", "zero-length", sid, "is 0 mm long: %s and %s are drawn apart but are at one place. "
                            "Give it its length if it has one" % (a, b))
            seg = dict(s, id=sid, between=[a, b], length_mm=length)
            self.segments.append(seg)
            self._adj.setdefault(a, []).append((b, seg))
            self._adj.setdefault(b, []).append((a, seg))

    def _endpoint(self, raw, wid: str):
        """Resolve a wire end. Returns ``{"key", "node", "connector", "pin", "splice"}``, with
        ``loose`` too for a loose end, which has no pin, or None."""
        if raw in (None, ""):
            self._issue("error", "bad-endpoint", wid, "wire end is missing")
            return None
        if not isinstance(raw, str):
            self._issue("error", "bad-endpoint", wid, "wire end %s is a %s, not text like 'J1.2'; a number would lose "
                        "the pin (1.10 reads as 1.1)" % (json.dumps(raw, default=str), type(raw).__name__))
            return None
        text = raw
        if text in self.splices:
            sp = self.splices[text]
            return {"key": text, "node": sp["at"], "connector": None, "pin": None, "splice": text}
        if text in self.loose_ends:
            return {"key": text, "node": self.loose_ends[text]["at"], "connector": None, "pin": None, "splice": None,
                    "loose": text}
        if "." not in text:
            hint = " (a connector end is written 'CONNECTOR.PIN')" if text in self.connectors else \
                " (it is a node: a wire left loose there ends on one of the loose_ends, such as LE1, at %s)" % text \
                if text in self.nodes else ""
            self._issue("error", "bad-endpoint", wid,
                        "%r is neither a splice nor a loose end nor a CONNECTOR.PIN reference%s"
                        % (text, hint or meant(text, list(self.splices) + list(self.loose_ends))))
            return None
        cid, pin = text.rsplit(".", 1)
        found = self.cavities(cid, pin) if cid in self.connectors else []
        if len(found) > 1:
            self._issue("error", "ambiguous-pin", wid, "%r could be cavity %s of %s: the name is given to more than "
                        "one; name the cavity by its number" % (text, " or ".join(map(str, found)), cid))
            return None
        pin = self.cavity(cid, pin)
        if cid not in self.connectors or pin == "":
            names = self._names(cid) if cid in self.connectors else []
            self._issue("error", "bad-endpoint", wid, "%r does not name a pin of a known connector%s" % (
                text, " (the pins of %s are %s)" % (cid, ", ".join(names)) if names else
                "" if cid in self.connectors else meant(cid, self.connectors)))
            return None
        count = self.pincount(cid)
        if count and _NUMBER.fullmatch(pin) and not 1 <= int(pin) <= count:
            self._issue("error", "pin-out-of-range", wid,
                        "%s has %d pins; pin %s does not exist" % (cid, count, pin))
            return None
        return {"key": "%s.%s" % (cid, pin), "node": cid, "connector": cid, "pin": pin, "splice": None}

    def _parse_wires(self, raw: list) -> None:
        seen: set = set()
        for i, w in enumerate(raw, 1):
            wid = str(w.get("id") or "W%d" % i)
            self.dropped_wires.append(wid)              # until it is found to be one
            if wid in seen:
                self._issue("error", "duplicate-id", wid, "duplicate wire id")
                continue
            seen.add(wid)
            a, b = self._endpoint(w.get("from"), wid), self._endpoint(w.get("to"), wid)
            if a is None or b is None:
                continue
            if a["key"] == b["key"]:
                self._issue("error", "bad-wire", wid, "wire starts and ends at the same place")
                continue
            self.dropped_wires.pop()
            via = w.get("via")
            via = [] if via in (None, "") else via if isinstance(via, list) else [via]
            via = [str(v) for v in via]
            seg_ids = {s["id"] for s in self.segments}
            unknown = [v for v in via if v not in self.nodes and v not in seg_ids]
            if unknown:
                self._issue("error", "bad-via", wid,
                            "via names %s, which is not a node or a segment%s"
                            % (", ".join(unknown), meant(unknown[0], [*seg_ids, *self.nodes])))
                via = [v for v in via if v not in unknown]
            if w.get("extra_mm") is not None and _num(w.get("extra_mm")) is None:
                self._issue("error", "bad-allowance", wid,
                            "extra_mm must be a non-negative number (found %r)" % w.get("extra_mm"))
            self.wires.append(dict(w, id=wid, _from=a, _to=b, _via=via))

    MATE_DIRECTIONS = ("forward", "back", "both", "none")

    def _parse_mates(self, raw: list) -> None:
        """Connectors mated to each other: plugged together, or a ferrule put in a screw terminal,
        with no wire between them. ``pins`` maps a pin of ``from`` to the pin of ``to`` it meets,
        each a pin of its own that conducts to the other; without ``pins`` the two are mated as a
        whole and which pin meets which is not given, so nothing is joined. ``direction`` is which way
        the mating is drawn, ``forward`` (from ``from`` to ``to``), ``back``, ``both`` or ``none``."""
        mated: dict = {}                       # pin key -> the mate it is in, to find a pin mated twice
        for i, m in enumerate(raw, 1):
            a, b = str(m.get("from") or ""), str(m.get("to") or "")
            where = a if a in self.connectors else "mates[%d]" % (i - 1)
            bad = [x for x in (a, b) if x not in self.connectors]
            if bad:
                self._issue("error", "bad-mate", where, "a mate joins two connectors: %s %s%s" % (
                    " and ".join(repr(x) for x in bad), "is not one" if len(bad) == 1 else "are not",
                    meant(bad[0], self.connectors)))
                continue
            if a == b:
                self._issue("error", "bad-mate", where, "%s is mated to itself" % a)
                continue
            direction = str(m.get("direction") or "none")
            if direction not in self.MATE_DIRECTIONS:
                self._issue("error", "bad-mate", where, "direction %r is none of %s" % (
                    direction, ", ".join(self.MATE_DIRECTIONS)))
                continue
            pins = m.get("pins")
            if pins is not None and not isinstance(pins, dict):
                self._issue("error", "bad-mate", where, "pins of the mate %s-%s must map a pin of %s to a pin of %s "
                            "(pins: {1: 1})" % (a, b, a, b))
                continue
            pairs, ok = [], True
            for pa, pb in (pins or {}).items():
                ends = [self._endpoint("%s.%s" % (cid, str(p).strip()), where) for cid, p in ((a, pa), (b, pb))]
                if None in ends:
                    ok = False
                    continue
                for ep in ends:
                    if ep["key"] in mated:
                        self._issue("error", "bad-mate", where, "%s is mated twice (%s)" % (ep["key"], mated[ep["key"]]))
                        ok = False
                    mated[ep["key"]] = "%s-%s" % (a, b)
                pairs.append(tuple(ends))
            if ok:
                self.mates.append({"from": a, "to": b, "direction": direction, "kind": "pins" if pins else "connector",
                                   "_pairs": pairs})

    def mated(self) -> dict:
        """``{pin key: the pin key it is mated to}``, both ways, for each pin mated pin to pin."""
        out = {}
        for m in self.mates:
            for x, y in m["_pairs"]:
                out[x["key"]], out[y["key"]] = y["key"], x["key"]
        return out

    def _parse_shields(self) -> None:
        """The ends of a cable's shield, as the cable lists them in ``shield_ends``, each on its own:
        terminated on a pin or a splice (``to``, the termination), or insulated and left floating
        (``insulated: true``). A terminated end may name the ``terminal`` crimped on it. An end the
        cable does not list is not given, and nothing is assumed of it. ``at`` is the node that end
        of the cable is at; a terminated end is at its pin's connector or its splice's node unless it
        says otherwise. A shield joined at both ends is a wire of its cable, ``core: s``, which runs
        from end to end; ``shield_ends`` is for the rest."""
        as_wire = {str(w["cable"]): w["id"] for w in self.wires if w.get("core") == "s" and w.get("cable") not in (None, "")}
        for cid, spec in self.cables.items():
            raw = spec.get("shield_ends")
            if raw in (None, []):
                continue
            ref = "%s.s" % cid
            if not isinstance(raw, list):
                self._issue("error", "bad-shield", cid, "the shield_ends of cable %s must be a list" % cid)
                continue
            if not spec.get("shield"):
                self._issue("error", "bad-shield", cid, "cable %s lists the ends of its shield, but is not marked "
                            "shield: true" % cid)
                continue
            if cid in as_wire:
                self._issue("error", "bad-shield", cid, "the shield of cable %s is wire %s, which joins it at both "
                            "ends: it has no other ends to list" % (cid, as_wire[cid]))
                continue
            ends = []
            for e in raw:
                if not isinstance(e, dict):
                    self._issue("error", "bad-shield", ref, "each end of the shield of cable %s is a mapping, such as "
                                "{to: J1.3} or {at: J2, insulated: true}" % cid)
                    continue
                to, at, insulated = e.get("to"), e.get("at"), e.get("insulated")
                if insulated not in (None, True, False):
                    self._issue("error", "bad-shield", ref, "insulated is true or false (found %r)" % (insulated,))
                    continue
                if to not in (None, "") and insulated is True:
                    self._issue("error", "bad-shield", ref, "an end of the shield of cable %s is terminated (to) or "
                                "insulated, not both" % cid)
                    continue
                ep = self._endpoint(to, ref) if to not in (None, "") else None
                if to not in (None, "") and ep is None:
                    continue
                node = str(at) if at not in (None, "") else ep["node"] if ep else None
                if node is None:
                    self._issue("error", "bad-shield", ref, "an end of the shield of cable %s needs 'to', what it is "
                                "terminated on, or 'at', the node that end is at" % cid)
                    continue
                if node not in self.nodes:
                    self._issue("error", "unknown-node", ref, "an end of the shield of cable %s is at %s, which is not "
                                "a connector or node%s" % (cid, node, meant(node, self.nodes)))
                    continue
                if any(x["at"] == node for x in ends):
                    self._issue("error", "bad-shield", ref, "the shield of cable %s has two ends at %s" % (cid, node))
                    continue
                ends.append({"cable": cid, "ref": ref, "at": node, "to": ep["key"] if ep else None,
                             "insulated": insulated is True, "terminal": str(e.get("terminal") or ""), "_to": ep})
            if len(ends) > 2:
                self._issue("error", "bad-shield", ref, "a cable has two ends, and the shield of cable %s lists %d"
                            % (cid, len(ends)))
                continue
            if len(ends) == 2 and all(x["_to"] for x in ends):
                self._issue("error", "bad-shield", ref, "the shield of cable %s is terminated at both ends: write it as "
                            "a wire of the cable, core s, which joins %s to %s" % (cid, ends[0]["to"], ends[1]["to"]))
                continue
            here = {ep["node"] for w in self.wires if str(w.get("cable")) == cid for ep in (w["_from"], w["_to"])}
            for x in ends:
                if here and x["at"] not in here:
                    self._issue("warning", "shield-off-end", ref, "the shield of cable %s ends at %s, where none of the "
                                "cable's wires ends" % (cid, x["at"]))
            self.shield_ends += ends

    def _held(self):
        """Every conductor end held in a pin or a splice, or left loose: ``(owner, side, endpoint)`` for each end of a
        wire, and for each end of a shield terminated there. ``owner`` is the wire, or for a shield a
        mapping with the shield's ``id`` (``W1.s``) and ``cable``; ``side`` is "from", "to" or
        "shield"."""
        for w in self.wires:
            yield w, "from", w["_from"]
            yield w, "to", w["_to"]
        for e in self.shield_ends:
            if e["_to"]:
                yield {"id": e["ref"], "cable": e["cable"], "core": "s", "shield_terminal": e["terminal"]}, "shield", e["_to"]

    def _check_usage(self) -> None:
        per_pin: dict = {}
        per_splice = {s: 0 for s in self.splices}
        wired_connectors: set = set()
        for _owner, _side, ep in self._held():
            if ep["splice"]:
                per_splice[ep["splice"]] += 1
            elif ep["connector"]:
                per_pin[ep["key"]] = per_pin.get(ep["key"], 0) + 1
                wired_connectors.add(ep["connector"])
        for w in self.wires:
            path = self.route(w)
            if path is None:
                self._issue("error", "no-route", w["id"],
                            "no path through the topology from %s to %s"
                            % (w["_from"]["key"], w["_to"]["key"]))
            elif not w.get("_via"):
                why = self._other_way(w, path)
                if why:
                    self._issue("warning", "ambiguous-route", w["id"], "it can run more than one way from %s to %s%s: "
                                "it takes %s. Give it a via to choose%s." % (
                                    w["_from"]["key"], w["_to"]["key"],
                                    ", each as short" if why == "tie" else ", and a run on the way has no length, so "
                                    "which way is shortest is not known", " > ".join(s["id"] for s in path),
                                    "" if why == "tie" else ", or the missing lengths"))
        for key, n in per_pin.items():
            if n > 2:
                self._issue("warning", "crowded-pin", key,
                            "%d wires share this pin; more than two rarely fit one terminal" % n)
        for key, t in self.pin_terminals().items():
            if t["problem"] == "gauge":
                size = "AWG %s" % _fmt_len(t["awg"]) if t["awg"] is not None else "%s mm²" % _fmt_len(t["mm2"])
                self._issue("error", "no-terminal-for-gauge", key, "none of the connector's terminals takes %s (%s)"
                            % (size, ", ".join(t["offered"])))
            elif t["problem"] == "unknown":
                self._issue("warning", "terminal-needs-gauge", key,
                            "the connector has several terminals, chosen by wire size, and the wire has no awg "
                            "or mm2 to choose by")
            elif t["problem"] == "area":
                self._issue("warning", "double-crimp-area", key,
                            "%d wires of %s mm2 together exceed what terminal %s takes (%s mm2)"
                            % (len(t["wires"]), round(t["area"], 3), t["part"], round(t["limit"], 3)))
        for sid, n in per_splice.items():
            if n < 2:
                self._issue("warning", "idle-splice", sid, "splice joins %d wire(s)" % n)
        loose.check(self)
        wired_connectors |= {c for m in self.mates for c in (m["from"], m["to"])}   # in use, though not by a wire
        for cid in self.connectors:
            if cid not in wired_connectors:
                self._issue("warning", "unwired-connector", cid, "connector has no wires")
        self._assemblies()                      # says so where it cannot tell which two ends are one
        for w in self.wires:                    # one made here; what is inside a bought assembly is as long as it comes
            if self.wire_length(w) == 0 and not self._bought_made(w):
                cut, at = self.cut_length(w), w["_from"]["node"]
                why = "both its ends are at %s" % at if at == w["_to"]["node"] else "every run on its way is 0 mm"
                if cut == 0:
                    self._issue("error", "zero-cut", w["id"], "its cut length is 0 mm: %s. Give it an extra_mm" % why)
                elif not _num(w.get("extra_mm")):
                    self._issue("warning", "zero-length", w["id"], "is 0 mm long, and is cut to the allowance alone (%s mm): "
                                "%s. Give it an extra_mm" % (_fmt_len(cut), why))
        load = self.segment_load()
        for seg in self.segments:
            if not load[seg["id"]]:
                self._issue("warning", "empty-segment", seg["id"], "no wire runs through this segment")
        info = self.segment_info()
        for seg in self.segments:
            need = info[seg["id"]]["min_bend_mm"]
            if seg["length_mm"] and need and seg["length_mm"] < need:         # one of 0 mm is zero-length
                self._issue("warning", "tight-segment", seg["id"],
                            "%s mm is shorter than the bundle's minimum bend radius (about %s mm); "
                            "the harness cannot change direction along it"
                            % (_fmt_len(seg["length_mm"]), need))
        routes_by_cable: dict = {}
        for w in self.wires:
            if w.get("cable") not in (None, ""):
                # The same chain can be specified from either end. Keep the actual route ordered.
                route = tuple(s["id"] for s in self.route(w) or [])
                routes_by_cable.setdefault(str(w["cable"]), set()).add(min(route, route[::-1]))
        for cid, routes in routes_by_cable.items():
            if len(routes) > 1:
                self._issue("warning", "cable-split", cid,
                            "the wires of this cable do not all take the same route")
        # A wire whose cable is named after a run joining its two ends came from a point-to-point
        # cable list. Without `via` it takes the shortest way, which may be another cable's run.
        by_id = {s["id"]: s for s in self.segments}
        strayed: dict = {}
        for w in self.wires:
            seg = by_id.get(str(w.get("cable") or ""))
            if seg is None or w["_via"] or set(seg["between"]) != {w["_from"]["node"], w["_to"]["node"]}:
                continue
            route = self.route(w)
            if route is not None and [s["id"] for s in route] != [seg["id"]]:
                strayed.setdefault(seg["id"], []).append(w["id"])
        for sid, ids in strayed.items():
            self._issue("warning", "cable-off-run", sid,
                        "%s belong%s to this run but %s routed another way; add 'via: [%s]' to keep "
                        "the cable's own length" % (", ".join(ids), "s" if len(ids) == 1 else "",
                                                    "is" if len(ids) == 1 else "are", sid))

    # ---- queries -------------------------------------------------------------------------------
    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "error"]

    @property
    def faults(self) -> list[Issue]:
        """The errors in the design itself: every error but what the electrical rules found, which
        is about what the harness joins, not about whether it can be read and worked out."""
        return [i for i in self.errors if i.item is None]

    def release(self) -> dict:
        """Whether the design may be made, and if not, what stands in the way (rules.release); and where it
        stands on the way to a release: its state, and what the next one needs (revision.standing)."""
        return revision.standing(self, rules.release(self))

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "warning"]

    def cavity(self, connector_id: str, pin) -> str:
        """The cavity of harness connector ``connector_id`` that ``pin`` names: a number however it is
        written (``01``, ``001`` and ``1`` are cavity 1), else the name as written, without spaces around
        it. Every harness pin is resolved here, at a wire end or in a binding, before pins are counted,
        compared or checked against the pin count, so that a cavity cannot take wires under two names
        unseen. Board pins are not: KiCad pad numbers ``01``, ``1`` and ``A1`` stay three pins, which
        meet the harness only where a binding maps them.

        A connector whose model names its pins (``pins: [T, R, S]``, cavity 1 first) has a cavity for
        each name: ``T`` and ``1`` are one cavity, kept as ``T``. A name it does not have is no cavity
        (""), and nor is one its model gives to several cavities: ``cavities`` lists them, so that a
        wire end is not put in the first of them unseen."""
        text = str(pin).strip()
        names = self._names(connector_id)
        if not names:
            return str(int(text)) if _NUMBER.fullmatch(text) else text
        found = self.cavities(connector_id, text)
        if len(found) != 1:
            return ""
        return names[found[0] - 1] if found[0] <= len(names) else str(found[0])

    def cavities(self, connector_id: str, pin) -> list:
        """The cavities, by number, that ``pin`` can name on harness connector ``connector_id``: the
        one its model names so, and the one of its number. One, as a rule; none for a name the
        connector does not have; several where its model lists a name twice (``bad-pins``)."""
        text = str(pin).strip()
        names = self._names(connector_id)
        num = int(text) if _NUMBER.fullmatch(text) else None
        same = lambda n: n == text or (num is not None and bool(_NUMBER.fullmatch(n)) and int(n) == num)  # noqa: E731
        found = [i + 1 for i, n in enumerate(names) if same(n)]
        if num is not None and num >= 1 and num not in found:
            found.append(num)
        return found

    def pin_names(self, connector_id: str) -> list:
        """The cavities of a harness connector in order, as their pins are written: the names its
        model gives them, else their numbers (``["T", "R", "S"]``, ``["1", "2", "3"]``)."""
        names = self._names(connector_id)
        return [names[i] if i < len(names) else str(i + 1) for i in range(max(self.pincount(connector_id), len(names)))]

    def _names(self, connector_id: str) -> list:
        c = self.connectors.get(connector_id) or {}
        return (self.styles.get(str(c.get("style"))) or {}).get("_pins") or []

    def _parse_pin_names(self, style: dict, sid: str) -> list:
        """A model's ``pins``: the name of each cavity, cavity 1 first. A name is text without a dot or
        a space; one that is a number is the number of its own cavity, so that a pin written as a
        number means one cavity whichever way it is read."""
        raw = style.get("pins")
        if raw in (None, []):
            return []
        if not isinstance(raw, list):
            self._issue("error", "bad-pins", sid, "pins lists the name of each cavity, cavity 1 first, such as [T, R, S]")
            return []
        names, seen = [str(p).strip() if p is not None else "" for p in raw], {}
        for i, n in enumerate(names, 1):
            key = str(int(n)) if _NUMBER.fullmatch(n) else n
            if n == "" or "." in n or re.search(r"\s", n):
                self._issue("error", "bad-pins", sid, "pin %d is named %r: a pin name is text without a dot or a space"
                            % (i, n))
            elif _NUMBER.fullmatch(n) and int(n) != i:
                self._issue("error", "bad-pins", sid, "cavity %d is named %s, which is the number of cavity %s: a "
                            "number names the cavity of that number" % (i, n, int(n)))
            elif key in seen:
                self._issue("error", "bad-pins", sid, "the name %s is given to cavities %d and %d" % (n, seen[key], i))
            seen.setdefault(key, i)
        count = _num(style.get("pincount"))
        if count is not None and count < len(names):
            self._issue("error", "bad-pins", sid, "%d pins are named, and the model has %d" % (len(names), int(count)))
        return names

    def pincount(self, connector_id: str) -> int:
        """The connector's pin count (its own ``pincount``, else its style's, else the number of pins
        its style names), or 0 if unknown. One that is not a number of pins is ``bad-pincount``."""
        c = self.connectors.get(connector_id) or {}
        style = self.styles.get(str(c.get("style"))) or {}
        return _pin_count(c.get("pincount")) or _pin_count(style.get("pincount")) or len(style.get("_pins") or [])

    def _check_pincounts(self) -> None:
        """A ``pincount`` is a whole number from 1. ``4p`` is not read as 4: 2x4p would be as good a guess."""
        for section in (self.styles, self.connectors):
            for iid, it in section.items():
                n = it.get("pincount")
                if n not in (None, "") and _pin_count(n) is None:
                    self._issue("error", "bad-pincount", iid, "pincount is the number of pins, a whole number from 1 "
                                "(found %r)" % (n,))

    def _loop_segments(self) -> set:
        """Ids of the segments that lie on a loop of the topology: every segment but the bridges,
        the ones whose removal would cut the harness in two. Two runs between the same ends are a loop."""
        if self._loops is not None:
            return self._loops
        index: dict = {}
        low: dict = {}
        bridges = set()
        for root in self._adj:
            if root in index:
                continue
            index[root] = low[root] = len(index)
            stack = [(root, None, iter(self._adj[root]))]
            while stack:
                node, came, todo = stack[-1]
                for nxt, seg in todo:
                    if seg is came:                     # back the way it came; a second run is not
                        continue
                    if nxt in index:
                        low[node] = min(low[node], index[nxt])
                    else:
                        index[nxt] = low[nxt] = len(index)
                        stack.append((nxt, seg, iter(self._adj.get(nxt, []))))
                        break
                else:
                    stack.pop()
                    if stack:
                        up = stack[-1][0]
                        low[up] = min(low[up], low[node])
                        if low[node] > index[up]:
                            bridges.add(came["id"])
        self._loops = {s["id"] for s in self.segments} - bridges
        return self._loops

    def _other_way(self, wire: dict, path: list) -> str | None:
        """For a wire with no ``via``: "tie" if another way between its ends is as short as its route,
        "unknown" if another way might be shorter because a length is missing, else None."""
        loops = self._loop_segments()
        if not any(s["id"] in loops for s in path):
            return None                                 # every segment on the way is the only one
        key = (wire["_from"]["node"], wire["_to"]["node"])
        if key in self._ways:
            return self._ways[key]
        known = all(s["length_mm"] is not None for s in path)
        length = sum(s["length_mm"] or 0.0 for s in path)
        why = None
        for s in path:
            if s["id"] not in loops:
                continue
            alt = self._shortest(key[0], key[1], avoid=s["id"])
            if alt is None:
                continue
            if not known:
                why = "unknown"
                break
            if sum(x["length_mm"] or 0.0 for x in alt) <= length + 1e-9:
                why = "tie" if all(x["length_mm"] is not None for x in alt) else "unknown"
                break
        self._ways[key] = why
        return why

    def _shortest(self, start: str, goal: str, via=(), avoid: str | None = None) -> list | None:
        """Shortest walk of segments from one node to another (by length, then fewest segments, then
        file order) that uses each node and segment of ``via`` in order, and never segment ``avoid``.
        A segment without a length counts as zero. A segment ``via`` asks for is run along once: the
        walk goes back over it only where nothing else leads on, however much longer the way round."""
        runs = {s["id"] for s in self.segments}

        def met(done: int, node: str) -> int:   # how many places of via are behind a walk that is at node
            while done < len(via) and via[done] not in runs and via[done] == node:
                done += 1
            return done

        asked = [None]                          # by places behind it: the segment last asked for
        for v in via:
            asked.append(v if v in runs else asked[-1])
        first, last = (met(0, start), start), (len(via), goal)
        best: dict = {first: (0, 0.0, 0)}       # (times back over a segment asked for, length, segments)
        prev: dict = {}
        heap = [(best[first], 0, first)]
        tick = 0                                # keeps heap entries comparable and the order stable
        while heap:
            cost, _t, at = heapq.heappop(heap)
            if at == last:
                break
            if cost > best[at]:
                continue
            done, node = at
            for nxt, seg in self._adj.get(node, []):
                if seg["id"] == avoid:
                    continue
                due = done < len(via) and via[done] == seg["id"]      # the segment asked for next
                to = (met(done + due, nxt), nxt)
                cand = (cost[0] + (not due and seg["id"] == asked[done]), cost[1] + (seg["length_mm"] or 0.0), cost[2] + 1)
                if to not in best or cand < best[to]:
                    best[to] = cand
                    prev[to] = (at, seg)
                    tick += 1
                    heapq.heappush(heap, (cand, tick, to))
        if last not in best:
            return None
        path, at = [], last
        while at != first:
            at, seg = prev[at]
            path.append(seg)
        return path[::-1]

    def route(self, wire: dict) -> list | None:
        """The segments a wire runs through, in order from its ``from`` end: the shortest walk that
        uses each node or segment in the wire's ``via`` in turn (see ``_shortest``). ``[]`` when both
        ends sit at the same node and there is no ``via``; None when nothing connects them."""
        wid = wire["id"]
        if wid in self._routes:
            return self._routes[wid]
        path = self._shortest(wire["_from"]["node"], wire["_to"]["node"], wire.get("_via") or ())
        self._routes[wid] = path
        return path

    def wire_length(self, wire: dict) -> float | None:
        """Routed length in mm, or None if there is no route or a segment on it has no length."""
        path = self.route(wire)
        if path is None or any(s["length_mm"] is None for s in path):
            return None
        return sum(s["length_mm"] for s in path)

    def cut_length(self, wire: dict) -> float | None:
        """Length to cut: the routed length plus the design's allowance (a percentage and a fixed
        amount at each end) and the wire's own ``extra_mm``. None when the routed length is unknown."""
        length = self.wire_length(wire)
        if length is None:
            return None
        return (length * (1 + self.allowance["percent"] / 100.0) + 2 * self.allowance["per_end_mm"]
                + (_num(wire.get("extra_mm")) or 0.0))

    def segment_info(self) -> dict:
        """``{segment id: {wires, diameter_mm, min_bend_mm}}``: each bundle's diameter and the least
        radius it may be bent to, as given for what runs through it, else estimated from its wires' sizes
        (``wire_od``). 0 for an empty segment. ``calc.bundles`` says which it is, and what an estimate
        assumes."""
        return {r["segment"]: {k: r[k] for k in ("wires", "diameter_mm", "min_bend_mm")} for r in calc.bundles(self)}

    def coverings(self) -> list:
        """How much of each covering the harness needs: ``[{covering, maker, part, segments, total_mm,
        unknown}]`` (``unknown`` counts covered segments without a length). One with a part number and one
        without are two rows, though they are called the same."""
        acc: dict = {}
        for seg in self.segments:
            maker, part = bought.number(seg, "covering_maker"), bought.number(seg, "covering_part")
            name = str(seg.get("covering") or "").strip() or part
            if not name:
                continue
            a = acc.setdefault((name, maker, part), {"covering": name, "maker": maker, "part": part, "segments": [],
                                                     "total_mm": 0.0, "unknown": 0})
            a["segments"].append(seg["id"])
            if seg["length_mm"] is None:
                a["unknown"] += 1
            else:
                a["total_mm"] += seg["length_mm"]
        return [dict(a, total_mm=_fmt_len(a["total_mm"])) for _k, a in sorted(acc.items())]

    def cable_list(self) -> list:
        """One row per cable that has wires: ``[{cable, type, shield, twisted, wires, length_mm,
        cut_mm}]``. A cable is cut once, to its longest wire."""
        groups: dict = {}
        for w in self.wires:
            if w.get("cable") not in (None, ""):
                groups.setdefault(str(w["cable"]), []).append(w)
        rows = []
        for cid, ws in groups.items():
            spec = self.cables.get(cid, {})
            lengths, cuts = [self.wire_length(w) for w in ws], [self.cut_length(w) for w in ws]
            known = None not in lengths
            rows.append({
                "cable": cid, "type": str(spec.get("type") or ""),
                "shield": bool(spec.get("shield")), "twisted": bool(spec.get("twisted")),
                "wires": [w["id"] for w in ws],
                "length_mm": _fmt_len(max(lengths)) if known else None,
                "cut_mm": _fmt_len(max(cuts)) if known else None,
            })
        return rows

    def cable_spec(self, cid: str) -> dict:
        """What a cable is bought as: ``{type, cores, sizes, shield, twisted, pair}``. ``cores`` is the
        cable's own count when it gives one, else the number of its wires but the shield (or its highest
        core number, if more); ``sizes`` the sizes of those wires, each once and sorted, as ``(unit,
        number)`` with unit "awg" or "mm2", and ``("", 0.0)`` for a wire with neither. Cables of equal
        specs are the same thing to buy. What a cable gives for the calculations (its resistance, mass,
        diameter and least bend radius: calc.py) describes it and is not part of its spec."""
        spec = self.cables.get(cid) or {}
        cores = [w for w in self.wires if str(w.get("cable")) == cid and w.get("core") != "s"]
        numbers = [w["core"] for w in cores if isinstance(w.get("core"), int) and not isinstance(w["core"], bool)]
        n = _count(spec.get("cores")) or max([len(cores)] + numbers)
        sizes = set()
        for w in cores:
            a, m = _size(w.get("awg")), _size(w.get("mm2"))
            sizes.add(("awg", float(a)) if a is not None else ("mm2", float(m)) if m is not None else ("", 0.0))
        return {"type": str(spec.get("type") or "").strip(), "cores": n, "sizes": sorted(sizes),
                "shield": bool(spec.get("shield")), "twisted": bool(spec.get("twisted")), "pair": bool(spec.get("pair"))}

    def segment_load(self) -> dict:
        """``{segment id: [wire id, ...]}`` -- which wires run through each segment."""
        load = {s["id"]: [] for s in self.segments}
        for w in self.wires:
            for seg in self.route(w) or []:
                load[seg["id"]].append(w["id"])
        return load

    def double_crimps(self) -> dict:
        """``{"CONNECTOR.PIN": [wire id, ...]}`` for every pin holding more than one wire (a shield
        terminated there counts, as ``W1.s``)."""
        per: dict = {}
        for owner, _side, ep in self._held():
            if ep["connector"]:
                per.setdefault(ep["key"], []).append(owner["id"])
        return {k: v for k, v in per.items() if len(v) > 1}

    def pin_terminals(self) -> dict:
        """The terminal crimped into each populated pin: ``{"CONNECTOR.PIN": {part, seal, strip_mm,
        maker, wires, awg, problem, ...}}``. A pin takes one terminal whatever number of wires share
        it, chosen for its thickest wire from the terminals its connector's style offers, unless a
        wire names one itself (``from_terminal`` / ``to_terminal``). ``part`` is "" where the style
        offers none or none fits; ``problem`` says why: "gauge" (no terminal takes this size),
        "unknown" (several to choose from and no awg), "area" (the wires together are too much for
        the terminal). Pins of pre-built cable assemblies are left out. A shield terminated on a pin
        is crimped there as a wire is, as ``W1.s``, with no size of its own: its ``terminal``, if it
        names one, is the one it takes."""
        per: dict = {}
        for w, side, ep in self._held():
            if ep["connector"]:
                per.setdefault(ep["key"], []).append((w, side))
        out = {}
        for key, ends in per.items():
            cid = key.rsplit(".", 1)[0]
            style = self.styles.get(str(self.connectors[cid].get("style"))) or {}
            if self._prebuilt(cid) is not None:
                continue
            offered = style.get("_terminals") or []
            sizes = [float(w["awg"]) for w, _ in ends if _size(w.get("awg")) is not None]
            awg = min(sizes) if sizes else None          # the thickest wire in the pin, by AWG
            areas = [wire_area(w) for w, _ in ends]
            thick = max((a for a in areas if a is not None), default=None)   # by cross-section
            seal = str(style.get("seal") or "")          # the housing's, whatever terminal goes in with it
            row = {"part": "", "seal": seal, "strip_mm": None, "maker": "", "problem": "",
                   "wires": [w["id"] for w, _ in ends], "awg": awg,
                   "offered": [t["part"] for t in offered]}
            named = [str(w[side + "_terminal"]) for w, side in ends if w.get(side + "_terminal") not in (None, "")]
            pick = None
            if named:
                pick = next((t for t in offered if t["part"] == named[0]), None) or \
                    {"part": named[0], "lo": None, "hi": None, "strip_mm": None, "seal": seal, "maker": ""}
            elif offered:
                # a terminal for AWG lo..hi takes a wire whose cross-section lies between theirs, so a
                # wire sized in mm² is matched as well as one sized in AWG
                fits = [t for t in offered if t["lo"] is None or (thick is not None and
                        wire_area_mm2(t["hi"]) * 0.999 <= thick <= wire_area_mm2(t["lo"]) * 1.001)]
                if fits:
                    pick = fits[0]
                elif thick is None:
                    row["problem"] = "unknown"
                else:
                    row["problem"] = "gauge"
                    row["mm2"] = round(thick, 3)
            if pick:
                row.update(part=pick["part"], seal=pick["seal"], strip_mm=pick["strip_mm"], maker=pick["maker"])
                if len(ends) > 1 and pick["lo"] is not None and all(a is not None for a in areas):
                    row["area"], row["limit"] = sum(areas), wire_area_mm2(pick["lo"])
                    if row["area"] > row["limit"] * 1.001:
                        row["problem"] = "area"
            out[key] = row
        return out

    def ends(self) -> list:
        """One row per wire end, what to do to it: ``[{wire, end, at, signal, color, awg, terminal,
        seal, strip_mm, shared, kind, finish, goes_to}]``. ``at`` is the pin, the splice or the loose
        end, as ``kind`` says (``pin``, ``splice`` or ``loose``); ``finish`` and ``goes_to`` are what is
        known of a loose end, which takes no terminal (loose.py); ``shared`` lists the other
        wires crimped into the same terminal. ``strip_mm`` is None where it is not given. A shield
        terminated on a pin or a splice has a row of its own: ``wire`` is ``W1.s`` and ``end`` is
        "shield". A wire inside a finished cable assembly has no row: its ends come made, but for a bare
        lead of one that is finished here, loose or in a splice with wire of the harness."""
        pins, inside, joints = self.pin_terminals(), set(self.prebuilt_wires()), self._joints_here()
        rows = []
        for w, side, ep in self._held():
            if w["id"] in inside and (ep["node"] in self.connectors or (ep["splice"] and ep["splice"] not in joints)):
                continue
            t = pins.get(ep["key"]) or {}
            end = self.loose_ends.get(ep.get("loose"))
            if end:
                t = {"strip_mm": end["strip_mm"]}
            rows.append({
                "wire": w["id"], "end": side, "at": ep["key"],
                "signal": str(w.get("signal") or ""), "color": str(w.get("color") or ""),
                **gauge_cells(w),
                "terminal": t.get("part", ""), "seal": t.get("seal", ""),
                "strip_mm": None if t.get("strip_mm") is None else _fmt_len(t["strip_mm"]),
                "shared": ", ".join(i for i in t.get("wires", []) if i != w["id"]),
                "kind": "loose" if end else "splice" if ep["splice"] else "pin",
                **(loose.cells(end) if end else {"finish": "", "goes_to": ""}),
            })
        return rows

    def plugs(self) -> list:
        """One row per empty cavity to close: ``[{end, at, plug, maker}]``, with ``end`` "plug", so that
        the rows stand after those of ``ends`` in one table. Only where the connector's style names
        the plug it takes."""
        rows, populated = [], self.populated()
        for cid, c in self.connectors.items():
            style = self.styles.get(str(c.get("style"))) or {}
            if style.get("plug") and self._prebuilt(cid) is None:
                rows += [{"end": "plug", "at": "%s.%s" % (cid, pin), "plug": str(style["plug"]), "maker": str(style.get("maker") or "")}
                         for pin in dict.fromkeys(self.pin_names(cid)) if pin not in populated[cid]]
        return rows

    def labels(self) -> list:
        """The labels to print and where each goes: ``[{label, text, kind, where, at_mm, run_mm, part,
        maker}]``. ``text`` has its braces filled in. ``at_mm`` is measured along a segment from its
        first end, or along a wire from the end the label is on; where the design gives none it is
        the middle of the segment, or 20 mm from the wire end (the middle of a shorter wire).
        ``run_mm`` is the length of that segment or wire, None if unknown."""
        rows = []
        for l in self.label_defs:
            kind, it, _end = l["_target"]
            run = it["length_mm"] if kind == "segment" else self.wire_length(it)
            at = _num(l.get("at_mm"))
            if at is None and run is not None:
                at = run / 2 if kind == "segment" else min(WIRE_LABEL_AT_MM, run / 2)
            words = self._label_words(l["_target"])
            rows.append({"label": l["id"], "text": re.sub(r"\{(\w*)\}", lambda m: words[m.group(1)], str(l["text"])),
                         "kind": l["kind"], "where": str(l["where"]),
                         "at_mm": None if at is None else _fmt_len(at), "run_mm": None if run is None else _fmt_len(run),
                         "part": str(l.get("part") or ""), "maker": str(l.get("maker") or "")})
        return rows

    def nets(self) -> list:
        """Electrically joined groups: ``[{name, pins, splices, loose, wires, signals, shields}]`` in file
        order. A net is named after its wires' ``signal`` when they agree on one, else ``net-N``.
        ``shields`` lists the cables whose shield is terminated in the net at one end (``shield_ends``):
        the pin it is terminated on joins the shield, and nothing at the cable's other end. Two pins
        mated pin to pin (``mates``) are joined, with no wire between them; connectors mated as a
        whole join nothing, as which pin meets which is not given."""
        parent: dict = {}

        def find(x):
            parent.setdefault(x, x)
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        for w in self.wires:
            parent[find(w["_from"]["key"])] = find(w["_to"]["key"])
        for e in self.shield_ends:
            if e["_to"]:
                parent[find(e["ref"])] = find(e["_to"]["key"])
        for m in self.mates:
            for x, y in m["_pairs"]:
                parent[find(x["key"])] = find(y["key"])
        groups: dict = {}
        for w, side, ep in self._held():
            g = groups.setdefault(find(ep["key"]), {"pins": [], "splices": [], "loose": [], "wires": [], "signals": [], "shields": []})
            if side == "shield":
                if w["cable"] not in g["shields"]:
                    g["shields"].append(w["cable"])
            elif side == "from":
                g["wires"].append(w["id"])
                sig = str(w.get("signal") or "").strip()
                if sig and sig not in g["signals"]:
                    g["signals"].append(sig)
            bucket = g["splices"] if ep["splice"] else g["loose"] if ep.get("loose") else g["pins"]
            if ep["key"] not in bucket:
                bucket.append(ep["key"])
        for m in self.mates:                   # a mated pin with no wire of its own is in its mate's net
            for ep in (e for pair in m["_pairs"] for e in pair):
                g = groups.setdefault(find(ep["key"]), {"pins": [], "splices": [], "loose": [], "wires": [], "signals": [], "shields": []})
                if ep["key"] not in g["pins"]:
                    g["pins"].append(ep["key"])
        out, used = [], set()
        for n, g in enumerate(groups.values(), 1):
            # a net of a shield alone is named after it: W1.s
            name = g["signals"][0] if g["signals"] else "%s.s" % g["shields"][0] if g["shields"] and not g["wires"] \
                else "net-%d" % n
            base, i = name, 1
            while name in used:                # two separate nets may carry the same signal name
                i += 1
                name = "%s#%d" % (base, i)
            used.add(name)
            out.append(dict(g, name=name))
        return out

    def cut_list(self) -> list:
        """One row per wire: how long it is and where it goes. ``length_mm`` is None when unknown. ``class``
        is what the wire is (``wire_classes``): one ``inside`` a finished cable is not cut, and what is
        made from this list leaves it out."""
        rows, pins, kinds = [], self.pin_terminals(), self.wire_classes()
        for w in self.wires:
            length, cut = self.wire_length(w), self.cut_length(w)
            rows.append({
                "wire": w["id"],
                "signal": str(w.get("signal") or ""),
                "color": str(w.get("color") or ""),
                **gauge_cells(w),
                "cable": str(w.get("cable") or ""),
                "from": w["_from"]["key"],
                "to": w["_to"]["key"],
                "length_mm": None if length is None else _fmt_len(length),
                "cut_mm": None if cut is None else _fmt_len(cut),
                "route": " > ".join(s["id"] for s in self.route(w) or []),
                "from_terminal": (pins.get(w["_from"]["key"]) or {}).get("part", ""),
                "to_terminal": (pins.get(w["_to"]["key"]) or {}).get("part", ""),
                "class": kinds[w["id"]],
            })
        return rows

    def cut_summary(self) -> list:
        """The loose wire to cut, by size, colour and part number, as the bill of materials buys it
        (``bought.reels``): ``[{awg, mm2, gauge, color, maker, part, wires, total_mm, unknown}]``, summing
        the cut lengths; ``unknown``
        counts wires whose length could not be computed (not in ``total_mm``). The cores of a cable are
        cut with it (``cut_cables``), and what is inside a finished assembly is not cut."""
        return [dict(r, wires=len(r["wires"]), total_mm=_fmt_len(r["total_mm"]))
                for r in sorted(bought.reels(self), key=lambda r: (r["gauge"], r["color"], r["maker"], r["part"]))]

    def populated(self) -> dict:
        """``{connector id: [pin, ...]}`` -- the pins of each connector that hold a wire, or a shield
        terminated there, in the order the wires name them, then those mated pin to pin with a pin
        of another connector (no plug goes in them, and no terminal: what meets them is the mate's)."""
        out = {cid: [] for cid in self.connectors}
        for _owner, _side, ep in self._held():
            if ep["connector"] and ep["pin"] not in out[ep["connector"]]:
                out[ep["connector"]].append(ep["pin"])
        for m in self.mates:
            for ep in (e for pair in m["_pairs"] for e in pair):
                if ep["pin"] not in out[ep["connector"]]:
                    out[ep["connector"]].append(ep["pin"])
        return out

    def _prebuilt(self, node) -> dict | None:
        """The model of the connector at ``node`` (``{}`` if it has none), if it comes on a finished cable
        assembly: its model only does, or the design says that this one does (``finished_cables``)."""
        style = self.styles.get(str((self.connectors.get(node) or {}).get("style"))) or {}
        return style if style.get("prebuilt") or (node in self.connectors and self._declared(node)) else None

    def _declared(self, node) -> str | None:
        """The id of the finished cable of ``finished_cables`` that the connector ``node`` is on, or None."""
        return next((f["id"] for f in self.finished.values() if node in f["ends"]), None)

    def _assemblies(self) -> dict:
        """``{connector id: the first end of the assembly it is an end of}`` for each pre-built end that no
        ``finished_cables`` names, worked out from its model and its wires. An
        assembly has two ends, of one model (or of two that carry its part number). Several of one
        model are told apart by their wires: the two ends with the most between them are one."""
        if self._bought is None:
            ends = {cid: style for cid in self.connectors if self._declared(cid) is None
                    for style in [self._prebuilt(cid)] if style is not None}
            ids = {cid: {str(x) for x in (s.get("id"), "%s %s" % (s.get("maker") or "", s["part"]) if s.get("part") else None) if x}
                   for cid, s in ends.items()}
            between: dict = {}
            for w in self.wires:
                a, b = w["_from"]["node"], w["_to"]["node"]
                if a != b and a in ends and b in ends and ids[a] & ids[b]:
                    key = (b, a) if (b, a) in between else (a, b)
                    between[key] = between.get(key, 0) + 1
            self._bought, taken = {}, {}
            for a, b in sorted(between, key=lambda k: -between[k]):         # as many wires: in the file's order
                if a not in self._bought and b not in self._bought:
                    self._bought[a] = self._bought[b] = a
                    taken[a], taken[b] = b, a
                    continue
                for end, other in ((a, b), (b, a)):                         # no way to tell, so it is said
                    if end in taken and between[(a, b)] == max(between.get((end, taken[end]), 0), between.get((taken[end], end), 0)):
                        self._issue("warning", "ambiguous-assembly", end, "has as many wires to %s as to %s, which are ends of the "
                                    "same finished cable: it is taken to be one with %s, and the wires to %s are cut. If it is "
                                    "the other way round, list the wires to %s first" % (other, taken[end], taken[end], other, other))
                        break
            for cid in ends:
                self._bought.setdefault(cid, cid)
        return self._bought

    def _assembly_of(self, w: dict) -> tuple | None:
        """The finished cable a wire runs inside, or None: its ends are at two ends of one, or
        at one end, on a pin or on a splice there (the shield joint of a cable of pairs, say). One
        between two assemblies is a wire like any other."""
        fid = bought.inside(self, w)
        if fid is not None:
            return "declared", fid
        at = self._assemblies()
        a, b = at.get(w["_from"]["node"]), at.get(w["_to"]["node"])
        return ("model", a) if a is not None and a == b else None

    def wire_classes(self) -> dict:
        """What each wire is to whoever buys and makes the harness, by its id: ``inside`` a cable that
        comes finished (nothing of it is cut or crimped), a ``core`` of a cable in ``cables``, which is
        cut whole, or ``loose``, cut from a reel on its own. This is the one place that says so: the bill
        of materials, the cut lists, the wire ends and the checks all go by it."""
        if self._classes is None:
            self._classes = {w["id"]: "inside" if self._assembly_of(w) else
                             "core" if str(w.get("cable") or "") in self.cables else "loose" for w in self.wires}
        return self._classes

    def _bought_made(self, w: dict) -> bool:
        """Whether a wire runs inside a finished cable assembly."""
        return self.wire_classes()[w["id"]] == "inside"

    def _joints_here(self) -> set:
        """The splices on a wire of the harness: made here, also where a lead of a finished cable is in them."""
        return {ep["splice"] for w in self.wires if not self._bought_made(w) for ep in (w["_from"], w["_to"]) if ep["splice"]}

    def prebuilt_wires(self) -> list:
        """The ids of the wires that come inside a finished cable assembly: nothing to cut, strip or crimp."""
        return [w["id"] for w in self.wires if self._bought_made(w)]

    def loose_wires(self) -> list:
        """The wires cut from a reel each on its own: not a core of a cable in ``cables``, nor inside a
        finished cable assembly. What the bill of materials buys as wire, and ``cut_summary`` adds up."""
        return [w for w in self.wires if self.wire_classes()[w["id"]] == "loose"]

    def cut_cables(self) -> list:
        """The rows of ``cable_list`` for the cables cut here: those described in ``cables``, but not one
        that comes inside a finished cable assembly."""
        inside = set(self.prebuilt_wires())
        return [r for r in self.cable_list() if r["cable"] in self.cables and not set(r["wires"]) <= inside]

    def assemblies(self) -> list:
        """The finished cable assemblies, each one thing to buy: ``[{id, connectors, ends, wires, length_mm,
        maker, part, given_mm}]``. ``length_mm`` is its longest wire, None if one is unknown or there is
        none: the length of its run. ``given_mm`` is the length it is ordered in, None where the design
        does not say. ``id`` is that of ``finished_cables``, or "" for one worked out from its connectors'
        models, whose maker and part number it then has; ``ends`` are its connectors, and the nodes its
        bare leads end at."""
        at, groups = self._assemblies(), {}
        for cid in self.connectors:
            key = ("declared", self._declared(cid)) if self._declared(cid) is not None else ("model", at[cid]) if cid in at else None
            if key:
                groups.setdefault(key, []).append(cid)
        for fid in self.finished:                             # one with bare leads at both ends
            groups.setdefault(("declared", fid), [])
        out, within = [], {}
        for w in self.wires:
            within.setdefault(self._assembly_of(w), []).append(w)
        for key, cids in groups.items():
            f, wires = self.finished[key[1]] if key[0] == "declared" else {}, within.get(key, [])
            lengths = [self.wire_length(w) for w in wires]
            # the number of a housing is not that of the cable it is on, unless its model is that cable's
            models = [s for s in (self.styles.get(str(self.connectors[c].get("style"))) or {} for c in cids) if s.get("prebuilt")]
            said = lambda k: bought.number(f, k) or " + ".join(dict.fromkeys(x for x in (bought.number(s, k) for s in models) if x))   # noqa: E731
            out.append({"id": f.get("id", ""), "connectors": cids, "ends": list(f.get("ends") or cids), "wires": [w["id"] for w in wires],
                        "length_mm": _fmt_len(max(lengths)) if lengths and None not in lengths else None,
                        "maker": said("maker"), "part": said("part"),
                        "given_mm": None if f.get("length_mm") is None else _fmt_len(f["length_mm"])})
        return out

    def bom(self) -> list:
        """The bill of materials: ``[{find, kind, item, maker, part, qty, unit, note, refs, finished,
        length_mm, unknown, missing}]``. ``find``
        numbers the rows from 1, as the drawing's balloons refer to them; ``refs`` lists where the
        row is used: connectors, pins (for terminals, seals and plugs), wires, cables, segments,
        splices or labels. ``missing`` lists what is still to be given before the row can be ordered:
        its ``part`` number, or a ``length`` (``unknown`` says of how many of ``refs``). Connector housings
        by model; a terminal (and seal) for every populated pin, chosen by the wire's gauge (see
        ``pin_terminals``), and a cavity plug for every empty one where the style names it; loose wire by gauge and
        colour and cable by part number, or by type and spec without one (``cable_spec``, noted on the row), as
        cut; coverings; splices; and the design's own ``parts``. What is bought by length is added up by its
        part number where it has one, whatever it is called. A
        pre-built cable assembly (``finished``) is bought once, with all its ends (``assemblies``), and one of
        another length (``length_mm``) is another row; what runs inside it
        (its cores, its cables of pairs, the joints of its shield) comes with it and is not counted."""
        rows: dict = {}

        def add(kind, item, qty, unit="pcs", maker="", part="", note="", ref=(), spec=None, unknown=0, finished=False, length=None):
            item, maker, part = str(item), str(maker).strip(), str(part).strip()
            by_number = part and (finished or kind in ("cable", "wire", "covering"))
            key = (kind, None if by_number else item, maker, part, unit, spec, finished)
            r = rows.setdefault(key, {"kind": kind, "item": item, "maker": maker, "part": part, "qty": 0.0, "unit": unit, "notes": [],
                                      "refs": [], "finished": finished, "length_mm": length, "unknown": 0})
            if item != r["item"]:
                r["notes"] += [n for n in ["also called %s" % item] if n not in r["notes"]]
            r["unknown"] += unknown
            r["qty"] += qty
            r["refs"] += [x for x in ([ref] if isinstance(ref, str) else ref) if x not in r["refs"]]
            r["notes"] += [n for n in ([note] if isinstance(note, str) else note) if n and n not in r["notes"]]

        def said(cid, key):
            style = self.styles.get(str(self.connectors[cid].get("style"))) or {}
            return str(style.get(key) or (self.connectors[cid].get("model") or "%d-pin connector" % self.pincount(cid)
                                          if key == "model" else ""))

        def finished(a):
            ends, cids, length = a["ends"], a["connectors"], a["length_mm"] if a["given_mm"] is None else a["given_mm"]
            models = list(dict.fromkeys(said(c, "model") for c in cids))
            # its own model names it (AcceleRate cable); that of a housing on it is only what it ends in
            own = cids and all((self.styles.get(str(self.connectors[c].get("style"))) or {}).get("prebuilt") for c in cids)
            open_ = a["given_mm"] is None and (not a["part"] or bought.leaves_length_open(a["part"]))
            add("connector", " + ".join(models) if own else ", ".join(["finished cable"] + ([" + ".join(models)] if models else [])), 1,
                maker=a["maker"], part=a["part"], ref=ends, finished=True, length=a["given_mm"], unknown=int(open_),
                note=["pre-built cable assembly",
                      "%s, %s" % (" to ".join(ends), "length not given" if length is None else "%s mm" % length) if len(ends) > 1 else "",
                      "its ends name different part numbers" if " + " in a["part"] else ""],
                # the length tells two apart, but where the part number says it already
                spec=length if open_ or a["given_mm"] is not None else None)

        plugs: dict = {}
        for p in self.plugs():
            plugs.setdefault(p["at"].rsplit(".", 1)[0], []).append(p)
        whole = {cid: a for a in self.assemblies() for cid in a["connectors"]}
        for cid in self.connectors:
            if cid not in whole:
                add("connector", said(cid, "model"), 1, maker=said(cid, "maker"), part=said(cid, "part"), ref=cid)
                for p in plugs.get(cid, []):
                    add("cavity plug", p["plug"], 1, maker=p["maker"], ref=p["at"])
            elif cid == whole[cid]["connectors"][0]:       # one assembly with all its ends, where the first of them is
                finished(whole[cid])
        for a in self.assemblies():
            if not a["connectors"]:
                finished(a)
        for pin, t in self.pin_terminals().items():      # one terminal to a pin, however many wires
            if t["part"]:
                add("terminal", t["part"], 1, maker=t["maker"], ref=pin)
            if t["seal"]:
                style = self.styles.get(str(self.connectors[pin.rsplit(".", 1)[0]].get("style"))) or {}
                add("seal", t["seal"], 1, maker=t["maker"] or style.get("maker") or "", ref=pin)
        for row in self.cut_cables():
            spec = self.cables[row["cable"]]
            name = str(spec.get("type") or "cable %s" % row["cable"])
            # bought by its part number (one spec to a number, see _check_cables), else by its spec: cables of
            # one type differing in size, cores, shield or twist are not added up
            want = self.cable_spec(row["cable"])
            text = spec_text(want)
            key = None if str(spec.get("part") or "").strip() else (
                want["cores"], tuple(want["sizes"]), want["shield"], want["twisted"], want["pair"])
            add("cable", name, row["cut_mm"] or 0.0, "mm", maker=spec.get("maker") or "", part=spec.get("part") or "",
                note=["" if text in name else text,
                      "" if row["cut_mm"] is not None else "+ %s of unknown length" % row["cable"]],
                ref=row["cable"], spec=key, unknown=int(row["cut_mm"] is None))
        for r in bought.reels(self):
            name = " ".join(x for x in (r["gauge"], r["color"]) if x)
            add("wire", name or "wire", r["total_mm"], "mm", maker=r["maker"], part=r["part"], ref=r["wires"], unknown=r["unknown"],
                note="+ unknown lengths" if r["unknown"] else "", spec=r["color"])      # one number may come in several colours
        for c in self.coverings():
            add("covering", c["covering"], float(c["total_mm"]), "mm", maker=c["maker"], part=c["part"], unknown=c["unknown"],
                note="+ %d run(s) of unknown length" % c["unknown"] if c["unknown"] else "", ref=c["segments"])
        ours = self._joints_here()
        theirs = {ep["splice"] for w in self.wires if self._bought_made(w) for ep in (w["_from"], w["_to"])} - ours
        made = [sid for sid, sp in self.splices.items() if sid in ours or (sid not in theirs and self._prebuilt(sp["at"]) is None)]
        if made:
            add("splice", "splice", len(made), ref=made)
        for l in self.label_defs:             # only labels that are bought: one with a part number
            if l.get("part"):
                add("label", "%s label" % l["kind"], 1, maker=l.get("maker") or "", part=l["part"], ref=l["id"])
        for it in self.parts:
            add("part", it.get("item") or it.get("part"), it["qty"], str(it.get("unit") or "pcs"),
                maker=it.get("maker") or "", part=it.get("part") or "", note=str(it.get("note") or ""))
        return [{"find": n, "kind": r["kind"], "item": r["item"], "maker": r["maker"], "part": r["part"],
                 "qty": _fmt_len(r["qty"]), "unit": r["unit"], "note": "; ".join(r["notes"]), "refs": r["refs"],
                 "finished": r["finished"], "length_mm": r["length_mm"], "unknown": r["unknown"],
                 # of a terminal, seal or plug the item is the number; how a splice is made the format does not say
                 "missing": [k for k, no in (("part", not r["part"] and r["kind"] not in ("terminal", "seal", "cavity plug", "splice")),
                                             ("length", r["unknown"])) if no]}
                for n, r in enumerate(rows.values(), 1)]

    def test_table(self) -> list:
        """What to check with a continuity tester: ``[{net, from, to, expect, probe}]``. Each net is one
        chain of ``continuity`` checks from its first pin to each of its others; every numbered pin
        with no wire is listed as ``open``. A shield terminated at one end only is ``open`` from the
        pin it is on: nothing at the cable's other end is joined to it. A loose end is a test point
        too, named by its id: it has no pin for the tester to plug into, so ``probe`` says how it is
        reached (by hand) and what is known of the conductor there; it is "" where both ends are pins."""
        rows, reach = [], self._reach
        for net in self.nets():
            pins = net["pins"] + net["loose"]
            for other in pins[1:]:
                rows.append({"net": net["name"], "from": pins[0], "to": other, "expect": "continuity",
                             "probe": reach(pins[0], other)})
            if len(pins) == 1:
                rows.append({"net": net["name"], "from": pins[0], "to": "", "expect": "open", "probe": reach(pins[0])})
        populated = self.populated()
        for cid in self.connectors:
            for pin in self.pin_names(cid):
                if pin not in populated[cid]:
                    rows.append({"net": "", "from": "%s.%s" % (cid, pin), "to": "", "expect": "open", "probe": ""})
        return rows

    def _reach(self, *points) -> str:
        """How the loose ends among these points of a test are reached (``loose.probe``)."""
        return "; ".join(loose.probe(self.loose_ends[p]) for p in points if p in self.loose_ends)

    def isolation(self) -> list:
        """What must not be joined, from the same nets as ``test_table`` and with its columns: one
        ``isolated`` row for each net of several pins or loose ends. Its first pin must show no continuity to any
        pin of another net. As ``test_table`` proves each net joined through that pin, one row does for
        all of the net's pins; a net of one pin and an empty cavity are its ``open`` rows. So the pins
        of the isolated and open rows, each against all the others, are every check there is to make,
        and no pair needs a row. Connectors mated as a whole are tested apart: what meets what is not
        given."""
        points = [(n["name"], n["pins"] + n["loose"]) for n in self.nets()]
        return [{"net": net, "from": at[0], "to": "", "expect": "isolated", "probe": self._reach(at[0])}
                for net, at in points if len(at) > 1]

    def report(self) -> dict:
        """Everything derived, as plain JSON-serialisable data (what an editor needs to show)."""
        out = {
            "issues": [dict({"level": i.level, "code": i.code, "where": i.where, "message": i.message},
                            **{k: v for k, v in (i.item or {}).items() if k in _FINDING}) for i in self.issues],
            "release": self.release(),
            "nets": self.nets(),
            "routes": {w["id"]: (None if self.route(w) is None else [s["id"] for s in self.route(w)])
                       for w in self.wires},
            "segment_load": self.segment_load(),
            "double_crimps": self.double_crimps(),
            "cut_list": self.cut_list(),
            "prebuilt_wires": self.prebuilt_wires(),
            "cut_summary": self.cut_summary(),
            "segments": self.segment_info(),
            "coverings": self.coverings(),
            "cables": self.cable_list(),
            "cut_cables": self.cut_cables(),
            "bom": self.bom(),
            "test_table": self.test_table(),
            "isolation": self.isolation(),
            "ends": self.ends(),
            "plugs": self.plugs(),
            "labels": self.labels(),
            "system": self.system(),
            "calculations": calc.calculations(self),
            "build": progress.build(self.segments),
        }
        out["missing_for_quote"] = quote.missing(self, out)
        return out

    def system(self) -> dict:
        """The connectivity graph of boards, harness and wires as one (``system.py``)."""
        from .system import graph
        return graph(self)
