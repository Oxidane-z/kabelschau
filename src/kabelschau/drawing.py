"""The manufacturing drawing of a branching design (format 2), on sheets of paper, as SVG.

Not a picture of the harness but the sheets you build it from: the layout with every run dimensioned, a
pin table per connector, the splices, the cut list, what to do at every wire end, the bill of materials,
the revisions, and what is still missing for a quote. A design whose segments are labelled with system
networks has a set of sheets for each network, then one for what is bought for all of them.

:func:`sheets` gives the sheets, landscape A3 or A4, each with a border, a title block and its number; :func:`draw`
gives all of them in one SVG, one below the other. Runs are drawn in proportion to their lengths where that
leaves room for the labels, but the drawing is NOT to scale: build from the dimensions. ``sheets.py`` is
the paper and its tables, ``runs.py`` the layout.
"""
from __future__ import annotations

from . import twist
from .names import join
from .quote import missing
from .runs import LONGEST, TITLE, Runs
from .sheets import BORDER, COLORS, GAP, GREY, INK, INSET, PAPERS, RED, RULE, SANS, SMALL, Sheets, Table, css, fmt, path, rect, text, \
    width, wrap

__all__ = ["COLORS", "PAPERS", "LENGTH_TOLERANCE", "draw", "revisions", "sheets"]

# what a length may be off by where the design does not say: plus only, as IPC/WHMA-A-620 has it,
# but tighter than its table, which allows 25 mm on the shortest lead
LENGTH_TOLERANCE = "+3 mm or +2 %, whichever is more, and -0"
STAMP = "NOT FOR MANUFACTURE"
PALE = "#fae3e6"           # of the stamp across a sheet: under all that is on it, so that it hides nothing
PIN_TABLE = 84.0           # the least width of a pin table
ALL = "All networks"       # the set of what is bought for the whole harness
NOTE_WIDTH = 194.0         # of a column of notes: longer lines are hard to read
FIELDS = (("NAME", 74), ("PART NUMBER", 43), ("REVISION", 22), ("DATE", 22), ("AUTHOR", 30), ("LENGTH TOLERANCE", 39),
          ("WORKMANSHIP", 28), ("SHEET", 19))      # the title block, in shares of its width


def _size(r: dict) -> str:
    """A wire's size, short: its AWG number, or its cross-section such as 0.5 mm²; "" if neither."""
    for key, unit in (("awg", ""), ("mm2", " mm²")):
        v = r.get(key)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return ("%d" % v if float(v).is_integer() else ("%g" % v)) + unit
    return ""


def _coax(c: dict) -> str:
    """A coaxial cable, a row of ``cable_list``, by its type: "RG316 coax"."""
    return c["type"] if "coax" in c["type"].lower() else ("%s coax" % c["type"]).strip()


def _plural(n: int, one: str, more: str = "") -> str:
    return "%d %s" % (n, one if n == 1 else more or one + "s")


# ---- what the design records of its revisions ----------------------------------------------------------
def revisions(d, releases=()) -> list:
    """The revisions the design knows of, itself first: ``[{revision, state, date, by, why, source}]``. It is one of
    them, and names the release it was made from (``parent``, revision.py). ``releases`` are those kept
    beside the designs (web/src/releases.ts: ``{name, revision, released, by, why, fingerprint, sha256,
    source_sha256, parent}``): they say when and by whom, and what each was made from in turn. What
    neither records is left open; nothing is made up."""
    release, seen, parent = d.release(), d.review, d.parent
    row = {"revision": str(d.meta.get("revision") or "").strip(), "state": release["state"], "date": "", "by": "", "why": "", "source": ""}
    kept = [r for r in releases or [] if isinstance(r, dict)]
    said = lambda r: {"date": str(r.get("released") or "")[:10], "by": str(r.get("by") or ""), "why": str(r.get("why") or "")}      # noqa: E731
    same = lambda a, b: str(a or "").strip().lower() == str(b or "").strip().lower()                                              # noqa: E731
    mine = next((r for r in kept if r.get("fingerprint") == d.fingerprint and same(r.get("name"), d.name)
                 and same(r.get("revision"), row["revision"])), None)
    if mine:
        row.update(said(mine), state="released")
    elif seen and seen["state"] == "holds":
        row.update(date=seen["date"], by=seen["by"], why=seen["why"])
    elif seen and seen["by"]:
        row["why"] = "The review by %s no longer holds: %s." % (seen["by"], seen["reason"])
    out, done = [row], set()
    while parent:
        ids = tuple(str(parent.get(k) or "") for k in ("package_sha256", "source_sha256"))
        if ids in done:
            break
        done.add(ids)
        name = str(parent.get("name") or "")
        out[-1]["source"] = "revision %s%s" % (parent.get("revision"), " of %s" % name if name and name != d.name else "")
        found = next((r for r in kept if (ids[0] and r.get("sha256") == ids[0]) or (ids[1] and r.get("source_sha256") == ids[1])), None)
        out.append(dict({"revision": str(parent.get("revision") or ""), "state": "released", "source": ""},
                        **(said(found) if found else {"date": "", "by": "", "why": "Recorded with that release: SHA-256 %s." % (ids[0] or ids[1])[:16]})))
        parent = (found or {}).get("parent")
    return out


# ---- the sheets ------------------------------------------------------------------------------------------
def sheets(d, date: str = "", paper: str = "A3", releases=()) -> list:
    """The drawing of design ``d`` on sheets of ``paper`` ("A3" or "A4"), landscape: ``[{sheet, of, network, svg}]``.
    ``date`` is printed in the title block unless the design gives one (left out by default, so that
    the drawing depends on the design only). ``releases``: see :func:`revisions`."""
    return [{"sheet": n, "of": of, "network": name, "svg": _svg(paper, 0, body)} for n, of, name, body in _drawn(d, date, paper, releases)]


def draw(d, date: str = "", paper: str = "A3", releases=()) -> str:
    """All sheets of the drawing in one SVG, one below the other."""
    got, step = _drawn(d, date, paper, releases), PAPERS[paper][1] + 8
    return _svg(paper, step * (len(got) - 1), "".join('<g transform="translate(0 %d)">%s</g>' % (step * i, body)
                                                       for i, (_n, _of, _name, body) in enumerate(got)))


def _svg(paper: str, more: int, body: str) -> str:
    w, h = PAPERS[paper][0], PAPERS[paper][1] + more
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%dmm" height="%dmm" viewBox="0 0 %d %d" font-family="%s">%s</svg>\n'
            % (w, h, w, h, SANS, body))


def _drawn(d, date, paper, releases) -> list:
    """``[(sheet, of, network, body)]``."""
    if paper not in PAPERS:
        raise ValueError("A drawing is made on %s, not on %s." % (" or ".join(PAPERS), paper))
    sheet = _Drawing(d, date, paper, releases)
    done = sheet.flow.done()
    sets: dict = {}
    for s in done:
        sets.setdefault(s["set"], []).append(s)
    out = []
    for n, s in enumerate(done, 1):
        mine = sets[s["set"]]
        at = next(i for i, x in enumerate(mine, 1) if x is s)
        out.append((n, len(done), s["set"], sheet.frame(n, len(done), s["set"], "sheet %d of %d of this set" % (at, len(mine)) if len(sets) > 1 else "")
                    + s["body"]))
    return out


class _Drawing:
    """One drawing in the making: what goes on its sheets, in order."""

    def __init__(self, d, date, paper, releases):
        self.d, self.paper, self.release, self.releases = d, paper, d.release(), releases
        self.wide, self.high = PAPERS[paper]
        self.bom = d.bom()
        self.short: dict = {}                           # what the frame has no room for in full
        self.title = self._title(date)
        self.sets = self._sets()
        self.names = {name: wrap(name, (self.wide - 2 * BORDER) * 0.5, 4.2, True, False, 3, self.short) for name in list(self.sets) + [ALL] if name}
        self.head = INSET + 4.6 * max([len(n) for n in self.names.values()] or [1]) + 1
        self.flow = Sheets(paper, self.head + (0 if self.release["formal"] else 8), self.title[0] + 2)
        self.find = self._find()
        self.layout = Runs(d, self.flow, self.find)
        self._index()
        longest = max(self.layout.length.values() or [0])
        for name, parts in self.sets.items():
            self.flow.start(name)
            self._layout(parts, LONGEST / longest if longest else 0)
            self._pins(parts)
            self._tables(parts)
        if len(self.sets) != 1:
            self.flow.start(ALL if self.sets else "")
        self._common()

    # ---- who is where --------------------------------------------------------------------------------
    def _sets(self) -> dict:
        """The connected parts of the harness by the system network their segments are labelled with, in the
        order of the file: ``{network: [part, ...]}``. One set named "" where no segment names one."""
        out: dict = {}
        for part in Runs(self.d, Sheets(self.paper, 20, 20), {}).parts:
            names = dict.fromkeys(str(s.get("network") or "").strip() for s in part[2])
            out.setdefault(" + ".join(n for n in names if n), []).append(part)
        if len(out) > 1 and "" in out:
            out.setdefault("No network", []).extend(out.pop(""))
        return out

    def _find(self) -> dict:
        """The numbers in circles: ``{connector, segment or splice: [find, ...]}``. Wire, cable and what goes in the
        pins of a housing are told by the tables; any other row is shown at the connectors it names, else on the runs."""
        d, out = self.d, {}
        runs = {s["id"] for s in d.segments}
        for b in self.bom:
            kind, refs = b.get("kind"), [str(r) for r in b.get("refs") or []]
            if kind in ("wire", "cable", "terminal", "seal", "cavity plug", "label", "part"):
                continue
            of = runs if kind == "covering" else d.splices if kind == "splice" else d.nodes if b.get("finished") else d.connectors
            for r in [r for r in refs if r in of] or [r for r in refs if r in runs]:
                out.setdefault(r, []).append(b["find"])
        return out

    def _index(self) -> None:
        """The rows of each table by the node they are about, and what of the wires is coax or twisted."""
        d = self.d
        cables = {c["cable"]: c for c in d.cable_list() if c["kind"] == "coax"}
        # what a wire of a coax is, as it has no size of its own: (its cable, "RG316 coax"), or that it is the shield of one
        self.coax = {w["id"]: (cid, "shield" if w.get("core") == "s" else _coax(cables[cid]))
                     for w in d.wires for cid in [str(w.get("cable") or "")] if cid in cables}
        self.twists = [t for t in twist.rows(d) if not set(t["wires"]) <= self._inside()]       # what comes in a finished cable is made
        self.at_pin: dict = {}
        for w in d.wires:
            for near, far in (("_from", "_to"), ("_to", "_from")):
                rows = self.at_pin.setdefault(w[near]["key"], [])
                if not any(r is w for r, _far in rows):
                    rows.append((w, w[far]["key"]))
        self.held = d.populated()
        self.shields: dict = {}
        for e in d.shield_ends:                                    # terminated here, one end
            self.shields.setdefault(e["to"], []).append(e["ref"])
        self.mated: dict = {}
        for m in d.mates:
            for a, b in m["_pairs"]:
                self.mated.setdefault(a["key"], []).append(b["key"])
                self.mated.setdefault(b["key"], []).append(a["key"])
        self.wire_at = {w["id"]: w["_from"]["node"] for w in d.wires}

    def _gauge(self, row, wire) -> str:
        """A wire's size, or else the coax it is in."""
        return _size(row) or ": ".join(self.coax.get(wire, ()))

    # ---- a network -------------------------------------------------------------------------------------
    def _layout(self, parts, scale) -> None:
        flow = self.flow
        nodes = [n for p in parts for n in p[1]]
        here = set(nodes)
        counts = [_plural(sum(n in self.d.connectors for n in nodes), "connector"), _plural(sum(n not in self.d.connectors for n in nodes), "branch node"),
                  _plural(sum(len(p[2]) for p in parts), "run"), _plural(sum(at in here for at in self.wire_at.values()), "wire"),
                  _plural(sum(sp["at"] in here for sp in self.d.splices.values()), "splice")]
        flow.put(text(flow.left, flow.y + 3, "LAYOUT", 2.9, bold=True) + text(flow.left + 17, flow.y + 3, " · ".join(c for c in counts if c[:2] != "0 "), fill=GREY))
        flow.y += TITLE
        flow.pack([self.layout.pieces(part, scale) for part in parts])
        flow.y += 1

    def _pins(self, parts) -> None:
        d, flow = self.d, self.flow
        across = max(1, int((flow.width + GAP) // (PIN_TABLE + GAP)))
        wide = (flow.width + GAP) / across - GAP
        whole = {c: a for a in d.assemblies() for c in a["connectors"]}         # those on a cable bought ready-made
        tables = []
        for cid in (n for p in parts for n in p[1] if n in d.connectors):
            c, rows = d.connectors[cid], []
            style = d.styles.get(str(c.get("style"))) or {}
            names = d.pin_names(cid)
            for pin in names + [p for p in self.held[cid] if p not in names]:      # its cavities, then any other pin wires use
                key = "%s.%s" % (cid, pin)
                mine = [[str(w.get("signal") or ""), ("color", str(w.get("color") or "")), self._gauge(w, w["id"]), w["id"], far] for w, far in self.at_pin.get(key, [])]
                mine += [["shield", "", "", ref, ""] for ref in self.shields.get(key, [])]
                mine += [["mated", "", "", "", far] for far in self.mated.get(key, [])]
                rows += [[pin if not i else ""] + r for i, r in enumerate(mine or [[""] * 5])]
            made = whole.get(cid)
            order = " ".join(str(v) for v in map((made or style).get, ("maker", "part")) if v)      # what to buy, if known
            tables.append((("pins", cid), Table(
                cid + ("   " + str(c["label"]) if c.get("label") else ""),
                [("PIN", "start"), ("SIGNAL", "start"), ("COLOUR", "start"), ("SIZE", "end"), ("WIRE", "start"), ("TO", "start")], rows, wide, flow.high,
                sub=(order or str(style.get("model") or "")) + ("" if not made else "  (pre-built, finished cable %s)" % made["id"] if made["id"] else "  (pre-built)"),
                side="layout: sheet %d" % flow.where[("node", cid)], wide=wide,
                extra=[] if made else self._face(cid, wide))))
        for _key, t in tables:
            self.short.update(t.short)
        flow.columns(tables, wide)
        flow.y += 1

    def _face(self, cid, wide) -> list:
        """The cavities of a connector in rows, pin 1 first and marked, each filled with the colour of its wire and
        crossed where it stays empty. Nominal: the format does not hold the housing's shape, so this says which
        cavity takes which wire, not how the housing looks. As lines of its table; none for a connector with no
        numbered pins."""
        names = self.d.pin_names(cid)
        said, left = names, 20.0
        pitch = max([4.6] + [width(n, mono=True) + 0.8 for n in names])
        if pitch > 16:                                             # long names: by place, in the order of the table above
            said = [str(i) for i in range(1, len(names) + 1)]
            pitch = max(4.6, width(said[-1], mono=True) + 0.8)
        per = max(1, int((wide - left - 1) // pitch))

        def line(first, x, y):
            out = [] if first else [text(x + 1.2, y + 3.6, "CAVITIES", bold=True, fill=GREY), text(x + 1.2, y + 7, "pin 1 first", fill=GREY)]
            for i in range(first, min(first + per, len(names))):
                key, cx, cy = "%s.%s" % (cid, names[i]), x + left + (i - first) * pitch, y + 1
                ws = self.at_pin.get(key, [])
                out.append(rect(cx + (pitch - 3.6) / 2, cy, 3.6, 3.6, (css(ws[0][0].get("color")) if ws else None) or "#fff", INK, 0.2 if i else 0.5))
                if not ws and names[i] not in self.held[cid]:
                    a = cx + (pitch - 3.6) / 2
                    out.append(path("M%.2f,%.2f l3.6,3.6 M%.2f,%.2f l3.6,-3.6" % (a, cy, a, cy + 3.6), 0.15, GREY))
                out.append(text(cx + pitch / 2, cy + 6.2, said[i], anchor="middle", bold=not i, mono=True))
            return "".join(out)
        return [(8.0, lambda x, y, first=first: line(first, x, y)) for first in range(0, len(names), per)]

    def _table(self, title, cols, rows, keep=(), **more) -> None:
        if rows:
            whole = more.pop("whole", False)
            self.flow.table(Table(title, cols, rows, more.pop("room", self.flow.width), self.flow.high, keep=keep, **more), whole)

    def _tables(self, parts) -> None:
        """The splices, loose ends, cut list, cables, twisted wires, wire ends and labels of one network."""
        d, start, end = self.d, "start", "end"
        here = {n for p in parts for n in p[1]}
        mine = {w for w, at in self.wire_at.items() if at in here}
        runs = {s["id"] for p in parts for s in p[2]}
        self._table("SPLICES", [("SPLICE", start), ("AT", start), ("JOINS", start)],
                    [[sid, sp["at"], ", ".join(["%s (%s)" % (w["id"], far) for w, far in self.at_pin.get(sid, [])]
                                               + ["%s (shield)" % ref for ref in self.shields.get(sid, [])])]
                     for sid, sp in d.splices.items() if sp["at"] in here])
        ends = d.ends()
        self._table("ENDS IN NO CONNECTOR", [("END", start), ("AT", start), ("WIRE", start), ("SIZE", start), ("COLOUR", start), ("FINISH", start),
                                             ("STRIP mm", end), ("GOES TO", start)],
                    [[e["at"], d.loose_ends[e["at"]]["at"], e["wire"], self._gauge(e, e["wire"]), ("color", e["color"]), e["finish"],
                      "" if e["strip_mm"] is None else fmt(e["strip_mm"]), e["goes_to"]]
                     for e in ends if e["kind"] == "loose" and d.loose_ends[e["at"]]["at"] in here])
        number = {ref: str(b.get("find", "")) for b in self.bom if b.get("kind") in ("wire", "cable") for ref in b.get("refs") or []}
        twists = [t for t in self.twists if any(w in mine for w in t["wires"])]
        group = {w: t["twist"] for t in twists for w in t["wires"]}
        cuts = [r for r in d.cut_list() if r["wire"] in mine and r["wire"] not in self._inside()]
        typed = any(r["type"] for r in cuts)
        self._table("CUT LIST", [("WIRE", start), ("FIND", end), ("SIGNAL", start), ("COLOUR", start)] + [("TYPE", start)] * typed + [("SIZE", end), ("CABLE", start)]
                    + [("TWIST", start)] * bool(group)
                    + [("FROM", start), ("TO", start), ("ROUTED mm", end), ("CUT mm", end), ("ROUTE", start)],
                    [[r["wire"], number.get(r["wire"], ""), r["signal"], ("color", r["color"])] + [r["type"]] * typed
                     + [_size(r) or self.coax.get(r["wire"], ("", ""))[1], r["cable"]]
                     + [group.get(r["wire"], "")] * bool(group) + [r["from"], r["to"], fmt(r["length_mm"]), fmt(r["cut_mm"]), r["route"]]
                     for r in cuts])
        rated = lambda c: ", %g Ω" % c["impedance_ohm"] if c["impedance_ohm"] is not None else ", impedance not given"      # noqa: E731
        self._table("CABLES", [("CABLE", start), ("FIND", end), ("TYPE", start), ("SHIELD", start), ("TWISTED", start), ("CORES", start), ("CUT mm", end)],
                    [[c["cable"], number.get(c["cable"], ""), _coax(c) + rated(c) if c["kind"] == "coax" else c["type"], "yes" if c["shield"] else "", "yes" if c["twisted"] else "", ", ".join(c["wires"]), fmt(c["cut_mm"])]
                     for c in d.cut_cables() if c["wires"][0] in mine])
        cores = any(t["cable"] for t in twists)
        self._table("TWISTED WIRES", [("TWIST", start), ("WIRES", start), ("PAIR", start), ("PITCH mm", end)] + [("CORES OF CABLE", start)] * cores,
                    [[t["twist"], ", ".join(t["wires"]), "yes" if t["pair"] else "", "not given" if t["pitch_mm"] is None else "%g" % t["pitch_mm"]] + [t["cable"]] * cores
                     for t in twists])
        ends = [e for e in ends if e["kind"] != "loose"]           # those have a table of their own
        if any(e["terminal"] or e["seal"] or e["finish"] or e["strip_mm"] is not None for e in ends):
            self._table("WIRE ENDS", [("WIRE", start), ("END", start), ("AT", start), ("SIZE", start), ("COLOUR", start), ("TERMINAL", start), ("SEAL", start),
                                      ("STRIP mm", end), ("SAME TERMINAL AS", start)],
                        [[e["wire"], e["end"], e["at"], self._gauge(e, e["wire"]), ("color", e["color"]), e["terminal"] or e["finish"], e["seal"],
                          "" if e["strip_mm"] is None else fmt(e["strip_mm"]), e["shared"]]
                         for e in ends if (e["wire"] in mine if e["end"] != "shield" else e["at"].rsplit(".", 1)[0] in here or (d.splices.get(e["at"]) or {}).get("at") in here)],
                        keep=("TERMINAL", "SEAL"))
        self._table("LABELS", [("LABEL", start), ("TEXT", start), ("KIND", start), ("ON", start), ("AT mm", end), ("PART NO.", start)],
                    [[r["label"], r["text"], r["kind"], r["where"], "" if r["at_mm"] is None else fmt(r["at_mm"]), r["part"]]
                     for r in d.labels() if r["where"] in runs or r["where"].rsplit(".", 1)[0] in mine], keep=("PART NO.",))

    def _inside(self) -> set:
        if not hasattr(self, "_bought"):
            self._bought = set(self.d.prebuilt_wires())
        return self._bought

    # ---- the whole harness -------------------------------------------------------------------------------
    def _common(self) -> None:
        d, start, end, where = self.d, "start", "end", self.flow.where
        some = lambda n, what: "+ %d %s of unknown length" % (n, what) if n else ""      # noqa: E731
        if not self.flow.number:
            self.flow.turn()
        reels, sleeves = d.cut_summary(), d.coverings()
        order = lambda rows: [("MAKER", start), ("PART NO.", start)] if any(r["part"] for r in rows) else []      # noqa: E731
        typed = any(t["type"] for t in reels)
        self._table("WIRE TO CUT", [("TYPE", start)] * typed + [("SIZE", end), ("COLOUR", start)] + order(reels) + [("WIRES", end), ("TOTAL mm", end), ("NOTE", start)],
                    [[t["type"]] * typed + [_size(t) or "?", ("color", t["color"])] + [t[h.split()[0].lower()] for h, _a in order(reels)]
                     + [str(t["wires"]), fmt(t["total_mm"]), "+ %d of unknown length" % t["unknown"] if t["unknown"] else ""] for t in reels], keep=("PART NO.",))
        self._table("COVERINGS", [("COVERING", start)] + order(sleeves) + [("ON RUNS", start), ("TOTAL mm", end), ("NOTE", start)],
                    [[c["covering"]] + [c[h.split()[0].lower()] for h, _a in order(sleeves)]
                     + [", ".join(c["segments"]), fmt(c["total_mm"]), some(c["unknown"], "run" if c["unknown"] == 1 else "runs")] for c in sleeves], keep=("PART NO.",))
        on: dict = {}                                              # the sheets each number in a circle is on
        for ref, numbers in self.find.items():
            at = where.get(("node", (d.splices.get(ref) or {}).get("at", ref))) or where.get(("segment", ref))
            for n in numbers:
                on.setdefault(n, set()).update([at] if at else [])
        self._table("BILL OF MATERIALS", [("FIND", end), ("KIND", start), ("ITEM", start), ("MAKER", start), ("PART NO.", start), ("QTY", end), ("UNIT", start),
                                          ("NOTE", start), ("ON SHEET", start)],
                    [[str(b.get("find", "")), b.get("kind"), b.get("item"), b.get("maker"), b.get("part"), fmt(b.get("qty")), b.get("unit"), b.get("note"),
                      ", ".join(str(s) for s in sorted(on.get(b.get("find"), ())))] for b in self.bom], keep=("PART NO.",))
        self._table("REVISIONS", [("REV", start), ("STATE", start), ("DATE", start), ("BY", start), ("WHY", start), ("MADE FROM", start)],
                    [[r["revision"] or "none", r["state"], r["date"], r["by"], r["why"], r["source"]] for r in revisions(d, self.releases)], whole=True)
        self._table("NOTES", [("", end), ("", start)], [["%d." % i, n] for i, n in enumerate(self._notes(), 1)], mono=False, room=min(NOTE_WIDTH, self.flow.width))
        self._table("MISSING FOR A QUOTE", [("WHAT", start), ("WHERE", start), ("WHY", start), ("SETTLED BY", start)],
                    [[m["need"], ", ".join(m["where"][:12]) + (" and %d more" % (len(m["where"]) - 12) if len(m["where"]) > 12 else ""), m["message"], m["confirmed"]]
                     for m in missing(d)], whole=True, mono=False)

    def _notes(self) -> list:
        d, ends = self.d, self.d.ends()
        notes = list(d.meta.get("notes") or [])
        notes += ["Cut short on a sheet, here in full: %s" % s for s in dict(self.short, **self.layout.short)]
        if d.meta.get("workmanship") not in (None, ""):
            notes.append("Workmanship: %s." % str(d.meta["workmanship"]).rstrip("."))
        notes.append("Not to scale. Dimensions in mm, measured along the run: from the centre of a branch point, "
                     "and to the face of a housing its wires enter by.")
        notes.append("Length tolerance unless stated: %s." % str(d.meta.get("length_tolerance") or LENGTH_TOLERANCE).rstrip("."))
        if self.bom:
            notes.append("A number in a circle is the FIND number of that part in the bill of materials.")
        if d.cut_cables():
            notes.append("A wire in a cable that CABLES lists is a core of it: cut the cable, once, to its length there. WIRE TO "
                         "CUT is the loose wire only.")
        if any(c["kind"] == "coax" for c in d.cut_cables()):
            notes.append("The wire of a coax is its centre conductor. On a connector made for coax its shield goes on the shell.")
        notes += self._twisting()
        inside = self._inside()
        if inside:
            notes.append("%d wire%s run%s inside a finished cable assembly, bought as it comes: %s in the pin tables, and not in the "
                         "cut list." % (len(inside), *(("", "s", "it is") if len(inside) == 1 else ("s", "", "they are"))))
        if any(e["terminal"] for e in ends):
            notes.append("Crimp every terminal with the tool, and to the crimp height, that its maker gives for the wire's gauge; "
                         "strip lengths are in WIRE ENDS.")
        tests = d.test_table() + d.isolation()
        if tests:
            notes.append("Test every harness built: continuity along each net, and none between nets or to a pin "
                         "listed open (%d checks in the test table)." % len(tests)
                         + (" Reach a loose or soldered end by hand: ENDS IN NO CONNECTOR says what is bare there." if d.loose_ends else ""))
        if d.connectors:
            notes.append("CAVITIES shows which cavity takes which wire, pin 1 with a heavy outline. It is not the "
                         "housing's shape: find pin 1 by the marking on the housing itself.")
        if d.allowance["per_end_mm"] or d.allowance["percent"]:
            notes.append("Cut lengths include an allowance of %s%% plus %s mm at each end."
                         % (fmt(d.allowance["percent"]), fmt(d.allowance["per_end_mm"])))
        if any(i["diameter_mm"] for i in self.layout.info.values()):
            notes.append("Ø is the estimated bundle diameter; keep the bend radius to at least 6 diameters.")
        if d.errors or d.warnings:
            notes.append("This design has %d error(s) and %d warning(s): see Problems in the editor before building."
                         % (len(d.errors), len(d.warnings)))
        if not self.release["formal"]:
            notes.append(self.release["message"])
        return notes

    def _twisting(self) -> list:
        """What is twisted by hand, one note for each pitch: loose wires only. Cores of a cable are bought as they are. And
        which of them are cut to their run alone, as what their turns take up is not known."""
        by, short = {}, []
        for t in self.twists:
            if len(t["wires"]) > 1 and not t["cable"]:
                by.setdefault(t["pitch_mm"], []).append(join(t["wires"]))
                short += t["wires"] if t["take_up_percent"] is None else []
        said = ["The cut lengths of %s leave out what their turns take up: allow for it." % join(short)] if short else []
        return ["Twist %s together%s." % (groups[0], "; the pitch is not given" if pitch is None else ", %g mm per turn" % pitch)
                + (" The same for each of these: %s." % "; ".join(groups[1:]) if groups[1:] else "") for pitch, groups in by.items()] + said

    # ---- what is on every sheet ------------------------------------------------------------------------
    def _title(self, date) -> tuple:
        """The title block: its height, and each field as ``(heading, lines, x, width)``. A text too long for it ends in
        "…" there and is a note in full."""
        meta = self.d.meta
        given = lambda key: "not given" if meta.get(key) in (None, "") else str(meta[key])                      # noqa: E731
        said = {"NAME": self.d.name, "PART NUMBER": given("part_number"), "REVISION": given("revision"),
                "DATE": str(meta.get("date") or date or "not given"), "AUTHOR": given("author"), "LENGTH TOLERANCE": str(meta.get("length_tolerance") or LENGTH_TOLERANCE),
                "WORKMANSHIP": given("workmanship"), "SHEET": ""}
        room, x, out = self.wide - 2 * BORDER, BORDER, []
        for head, share in FIELDS:
            w = room * share / sum(s for _h, s in FIELDS)
            size = 3.6 if head == "NAME" else 2.8
            lines = wrap(said[head], w - 3, size, head == "NAME", False, 6, self.short)
            out.append((head, lines, x, w))
            x += w
        return max(12.0, 5.2 + max((4.3 if h == "NAME" else 3.5) * len(lines) for h, lines, _x, _w in out)), out

    def frame(self, n: int, of: int, name: str, count: str) -> str:
        """Everything of a sheet but its contents: border, name of the set, title block, and the stamp of a draft."""
        w, h, right = self.wide, self.high, self.wide - BORDER - INSET
        out = [rect(0, 0, w, h, "#fff")]
        if not self.release["formal"]:                             # still drawn, to show what is there, but on every sheet as a draft
            size = 0.8 * (w - 2 * BORDER) / width(STAMP, 1, True)
            out.append('<text data-stamp="" x="%.1f" y="%.1f" font-size="%.1f" font-weight="700" text-anchor="middle" fill="%s" '
                       'transform="rotate(-22 %.1f %.1f)">%s</text>' % (w / 2, h / 2, size, PALE, w / 2, h / 2, STAMP))
        out.append(rect(BORDER, BORDER, w - 2 * BORDER, h - 2 * BORDER, "none", INK, 0.6))
        top = BORDER + INSET + 3
        out += [text(BORDER + INSET, top + 4.6 * i, line, 4.2, bold=True) for i, line in enumerate(self.names.get(name, []))]
        out.append(text(right, top, " · ".join(x for x in (count, "HARNESS DRAWING", "not to scale, dimensions in mm") if x), 2.8, "end", fill=GREY))
        if not self.release["formal"]:
            y = BORDER + self.head
            out.append(rect(BORDER + INSET, y, w - 2 * (BORDER + INSET), 6, RED)
                       + text(w / 2, y + 4.2, "%s  ·  %s" % (STAMP, self.release["summary"].upper()), 3.4, "middle", True, "#fff"))
        high, fields = self.title
        y = h - BORDER - high
        out.append(path("M%.2f,%.2f H%.2f" % (BORDER, y, w - BORDER), 0.4))
        for head, lines, x, _w in fields:
            if x > BORDER:
                out.append(path("M%.2f,%.2f V%.2f" % (x, y, h - BORDER), 0.2))
            out.append(text(x + 1.5, y + 3.3, head, SMALL, fill=GREY))
            if head == "SHEET":
                lines = ["%d of %d" % (n, of)]
            out += [text(x + 1.5, y + (7.4 if head == "NAME" else 6.9) + (4.3 if head == "NAME" else 3.5) * i, line, 3.6 if head == "NAME" else 2.8, bold=head in ("NAME", "SHEET"))
                    for i, line in enumerate(lines)]
        return "".join(out)
