"""The certain lines of a list of connections made into cables (docs/harnesses-from-a-list.md).

A line that is certain (lines.py) has everything a cable is made of: the two board connectors, a housing for each, and which
pin goes to which. ``make`` writes that into a design: a harness connector for each board connector that has none yet, one
run between the two, a wire for each pair of pins, and beside the row of the list what was made of it (``made``), so that
the list can be compared again later. What a line leaves out, as its length, stays out.

What a coax, a twist and a finished cable are in a design, the colours and the places on the canvas are the editor's
(web/src/made.ts), as they are for a harness between two boards.
"""
from __future__ import annotations

from . import wiretypes
from .boards import _natural, cavities, pin_state
from .cells import issue
from .connections import insulation, rows
from .design import Design
from .kicad import _free, _id, _next
from .names import base as base_name


# What a row of the list says. Anything else a kept row has (what was made of it, a field of a later version) stays.
FIELDS = ("id", "from", "to", "kind", "awg", "mm2", "length_mm", "od_mm", "type", "pins", "note", "unread")


class Refused(ValueError):
    """Nothing is taken: a choice that cannot be read, or a design that cannot be added to."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.issue = issue(code, message)


def signal(on) -> str:
    """The signal of a wire that meets these two recorded board pins: the name of their nets, where both have one name."""
    a, b = (base_name(str(r.get("net") or "")) for r in on)
    return a if all(pin_state(r) == "net" for r in on) and a.upper() == b.upper() else ""


class _Ids:
    """New ids, none of which was ever another thing's: not one that is gone (``last``, the highest number of each kind),
    nor one that something still names, as a confirmation or the record of a line does."""

    def __init__(self, doc: dict, design, last):
        gone = {"%s%s" % (k, n) for k, n in (last if isinstance(last, dict) else {}).items()}
        made = [r["made"] for r in rows(doc) if isinstance(r.get("made"), dict)]
        named = [w for c in doc.get("confirmations") or [] if isinstance(c, dict) and isinstance(c.get("wires"), list) for w in c["wires"]]
        self.wires = gone | {w["id"] for w in design.wires} | {str(w) for w in named} | {str(w.get("id")) for m in made for w in m.get("wires") or []}
        self.runs = gone | {s["id"] for s in design.segments} | {v for w in design.wires for v in w["_via"] or ()} | {str(s) for m in made for s in m.get("runs") or []}
        self.places = set(design.nodes) | set(design.splices) | set(design.loose_ends)

    def new(self, prefix: str) -> str:
        used = self.wires if prefix == "W" else self.runs
        out = _next(prefix, used)
        used.add(out)
        return out

    def connector(self, interface: str) -> str:
        out = _free(_id(interface, "X"), self.places)
        self.places.add(out)
        return out


def readable(made: dict) -> dict:
    """The record of a line, without what somebody wrote into the file that is no record of anything."""
    lists = {k: made[k] if isinstance(made.get(k), list) else [] for k in ("runs", "ends", "wires")}
    return dict(made, runs=[r for r in lists["runs"] if isinstance(r, (str, int))], ends=[e if isinstance(e, dict) else {} for e in [*lists["ends"], {}, {}][:2]],
                wires=[w if isinstance(w.get("nets", []), list) else {k: v for k, v in w.items() if k != "nets"} for w in lists["wires"] if isinstance(w, dict)])


def recognise(made: list, wanted: list, same=(True, True)) -> dict:
    """Which of the wires ``wanted`` each wire ``made`` is, by their places. Each is ``((pin, pin), (net, net))``: first the same
    nets on the same pins, then the same nets on others, in the order of the pins where several have one net, then the same
    pins with a net of another name. ``same`` says which ends are at the connector they were at: elsewhere a pin says nothing."""
    first = lambda all_: sorted(range(len(all_)), key=lambda i: [_natural(str(p)) for p in all_[i][0]])      # noqa: E731
    found, left, todo = {}, first(wanted), first(made)

    def pair(fits) -> None:
        for i in todo:
            j = next((j for j in left if fits(made[i], wanted[j])), None) if i not in found else None
            if j is not None:
                found[i] = j
                left.remove(j)

    def pins(m, w) -> bool:
        return all(a == b for a, b, here in zip(m[0], w[0], same) if here)
    for called in (str, base_name):                     # without the sheet a net is on, where the whole name finds none
        def nets(m, w, called=called) -> bool:
            return any(w[1]) and all(called(a).upper() == called(b).upper() for a, b in zip(m[1], w[1]))
        pair(lambda m, w: nets(m, w) and pins(m, w))
        pair(nets)
    if any(same):
        pair(pins)
    return found


class _Maker:
    """Writes lines into a document, one after the other."""

    def __init__(self, doc: dict, styles, last):
        self.doc, self.before = doc, Design(doc)
        self.ids = _Ids(doc, self.before, last)
        self.styles = {str(s["id"]): s for s in [*(styles or []), *self.before.styles.values()] if isinstance(s, dict) and s.get("id")}
        self.plugs = {b["interface"]: (b["connector"], dict(b["_pins"])) for b in self.before.bindings}
        self.runs: dict = {}                            # the run of each new wire

    def _plug(self, end: dict) -> tuple:
        """The harness connector on a board connector, ``(id, {board pin: harness pin})``: the one that is there, else a new one."""
        iid = end["interface"]
        if iid not in self.plugs:
            pins, _count = cavities([str(p) for p in self.before.interfaces[iid]["_pins"]])
            cid, style = self.ids.connector(iid), self.model(end["housing"])
            self.doc.setdefault("connectors", []).append({"id": cid, "style": style})
            self.doc.setdefault("bindings", []).append({"interface": iid, "connector": cid, "pins": dict(pins)})
            self.plugs[iid] = (cid, {k: str(v) for k, v in pins.items()})
        return self.plugs[iid]

    def plug(self, end: dict) -> str:
        return self._plug(end)[0]

    def _style(self, cid: str) -> str:
        return next((str(c.get("style") or "") for c in self.doc["connectors"] if str(c.get("id")) == cid), "")

    def model(self, sid: str) -> str:
        """A connector model, put into the design where it has it not yet."""
        if sid not in self.before.styles and all(s.get("id") != sid for s in self.doc.setdefault("styles", [])):
            self.doc["styles"].append({k: v for k, v in self.styles[sid].items() if not str(k).startswith("_")})
        return sid

    def _look(self, row: dict) -> dict:
        """What every wire of a line is, by its row: a coax and a finished cable are not made of wire."""
        kind, od = row.get("kind"), insulation(self.doc.get("connections"), row)
        look = {} if kind == "coax" else {k: row[k] for k in ("awg", "mm2") if row.get(k) not in (None, "")}
        if kind not in ("coax", "finished"):
            kind_of = wiretypes.called(row.get("type"))
            look.update({k: v for k, v in dict(wiretypes.figures(row), od_mm=od).items() if v}, **({"type": kind_of} if kind_of else {}))
        return look

    def wire(self, at, on, row: dict, via=None) -> tuple:
        """A new wire of a line between two harness pins ``at``, which meet the recorded board pins ``on``, and what is kept of it
        with its line."""
        look, name = self._look(row), signal(on)
        wire = dict({"id": self.ids.new("W"), "from": at[0], "to": at[1]}, **({"via": via} if via else {}), **({"signal": name} if name else {}), **look)
        return wire, dict({k: wire[k] for k in ("id", "from", "to")}, nets=[str(r.get("net") or "") for r in on], **{k: look[k] for k in ("awg", "mm2") if k in look})

    def line(self, row: dict, line: dict) -> None:
        ends = [line["ends"][end] for end in ("from", "to")]
        plugs, pins = [self._plug(e) for e in ends], [self.before.interfaces[e["interface"]]["_pins"] for e in ends]
        run = {"id": self.ids.new("S"), "between": [p[0] for p in plugs]}
        if row.get("length_mm"):
            run["length_mm"] = row["length_mm"]
        self.doc.setdefault("topology", {}).setdefault("segments", []).append(run)
        made = []
        for w in line["wires"]:
            on = (w["from"], w["to"])
            wire, kept = self.wire(["%s.%s" % (cid, at[pin]) for (cid, at), pin in zip(plugs, on)], [p.get(pin) or {} for p, pin in zip(pins, on)], row)
            self.doc.setdefault("wires", []).append(wire)
            self.runs[wire["id"]] = run["id"]
            made.append(kept)
        row["made"] = {"runs": [run["id"]], "ends": [{"connector": cid, "style": self._style(cid)} for cid, _on in plugs], "wires": made}

    def ways(self) -> None:
        """Keeps each wire on its way, where a new cable offers another one. The cables of a system close loops: fc to A, fc
        to B and A to B. A wire takes the shortest way there is, so that a new one could run through another cable, and one
        that was there could change its way without anybody having said so. ``via`` says which it is."""
        after = Design(self.doc)
        loops = after._loop_segments() - self.before._loop_segments()
        if not loops:
            return
        old = {w["id"]: w for w in self.before.wires}
        for raw, w in zip(self.doc["wires"], after.wires):
            way = [self.runs[w["id"]]] if w["id"] in self.runs else [s["id"] for s in self.before.route(old[w["id"]]) or []]
            if not way or w["_via"]:
                continue
            now = after.route(w) or []
            if loops & set(way) or [s["id"] for s in now] != way or (w["id"] in old and after._other_way(w, now) and not self.before._other_way(old[w["id"]], now)):
                raw["via"] = way


def make(doc: dict, pairs: list, styles=(), last=None) -> None:
    """Makes the lines of ``pairs``, ``[(row, line)]`` with each row of ``doc`` and what lines.judge says of it, all of them
    certain. ``doc`` is changed. ``last``: the highest number an id had that is no longer in the design, by its prefix."""
    maker = _Maker(doc, styles, last)
    for row, line in pairs:
        maker.line(row, line)
    maker.ways()


def hold(doc: dict, ways) -> None:
    """Keeps each wire on the way it had, ``{wire: [run, ...]}``, where the runs lead elsewhere now and offer it another one:
    ``via`` says which it is. ``doc`` is changed."""
    after = Design(doc)
    loops = after._loop_segments()
    for raw, w in zip(doc.get("wires") or [], after.wires) if isinstance(ways, dict) else ():
        way = ways.get(w["id"]) or []
        if not way or w["_via"] or any(all(s["id"] != v for s in after.segments) for v in way):
            continue
        now = after.route(w) or []
        if [s["id"] for s in now] != way or (loops & set(way) and after._other_way(w, now)):
            raw["via"] = list(way)
