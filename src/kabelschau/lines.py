"""What is certain of a list of connections, and what waits. Worked out from the design each time, and never saved.

A line is one row of the list (connections.py): a cable between two board connectors. It is ``certain`` when nothing
about it is open: both connectors are recorded and fitted, their nets go together in one way only, one housing mates
each, a terminal takes the wire, and the kind of cable does not contradict the boards. Else it ``waits``, with every
reason there is, each with a stable code (``CODES``). Nothing is chosen between two that fit: a person settles that, and
the row keeps it (``settled``: which pins go together, and the housing at each end). It goes before the list and the names.

Nothing is judged here that is judged elsewhere: which nets go together and which housings mate is for proposals.py,
whether a connector is fitted for boards.py, whether a terminal takes a wire for terminals.py, a coax for coax.py.

``judge(design, doc, styles)`` looks for housings in ``styles``. A report has no library to look in: without
``styles`` what hangs on a housing is not said, and a line with no other reason is ``open``.
"""
from __future__ import annotations

import json
from functools import lru_cache

from . import terminals
from .boards import _natural, dnp_state, dnp_words, electrical_count, pin_state
from .coax import is_rf, takes
from .connections import insulation, is_made, pairs, reasons, rows, size, split_end
from .names import join as _join
from .proposals import housings, propose_wires
from .values import _num, meant, wire_area

CODES = ("bad-line", "no-board", "no-connector", "not-fitted", "names-open", "pin-taken", "no-housing", "several-housings",
         "kind-differs", "no-terminal", "insulation-missing")
CERTAIN, WAITS, OPEN, MADE = "certain", "waits", "open", "made"
ENDS = ("from", "to")


# ---- which board a name in the list is ---------------------------------------------------------------------

def device_of(design, held, name: str) -> str:
    """The id of the recorded board a name in the list stands for, or "": the one it was tied to (``boards`` of the
    section), else the one with that id, in any case where only one has it."""
    tied = held.get("boards") if isinstance(held, dict) else None
    tied = str(tied.get(name) or "") if isinstance(tied, dict) else ""
    if tied in design.devices or name in design.devices:
        return tied if tied in design.devices else name
    found = [d for d in design.devices if d.casefold() == name.casefold()]
    return found[0] if len(found) == 1 else ""


def part_of(itf: dict) -> dict:
    """A recorded board connector as the boards' readers give one, for what looks at those."""
    pins = [dict({"pin": str(p.get("pin")), "state": pin_state(p)}, **{k: p[k] for k in ("net", "type", "function") if p.get(k)})
            for p in itf.get("pins") or [] if isinstance(p, dict) and p.get("pin") not in (None, "")]
    return dict({k: itf.get(k) for k in ("ref", "footprint", "part", "value", "maker")}, pins=pins)


@lru_cache(maxsize=2048)
def _proposed(a: str, b: str) -> dict:
    """proposals.propose_wires, kept: a report asks for the same connectors again after every edit."""
    return propose_wires({"pins": json.loads(a)}, {"pins": json.loads(b)})


class _Quiet:
    """Stands in for a design where only what a model says is wanted: what is wrong in a model of the library is for
    the check of a design that has it."""

    def _issue(self, *_a, **_k):
        pass


class _Library:
    """What the lines are looked up in, each thing once: the connector models a housing may be, and the board connectors
    of each device."""

    def __init__(self, design, styles):
        self.recorded: dict = {}
        for i in design.interfaces.values():
            self.recorded.setdefault(i["_device"], []).append(i)
        self.known = {str(s["id"]): s for s in [*(styles or []), *design.styles.values()] if isinstance(s, dict) and s.get("id")}
        self.there, self.mating, self.crimps = styles is not None, {}, {}
        self.plugs = {b["interface"]: b["connector"] for b in design.bindings}
        self.cavities = {b["interface"]: b["_pins"] for b in design.bindings}

    def mates(self, part: dict) -> list:
        """The models that mate a board connector; two of one maker's part number are one housing."""
        key = (part.get("part"), part.get("footprint"), electrical_count(part))
        if key not in self.mating:
            found, seen = [], set()
            for h in housings(part, list(self.known.values()), limit=1000):
                same = (h["maker"], h["part"]) if h["part"] else h["style"]
                if same not in seen:
                    seen.add(same)
                    found.append(self.known[h["style"]])
            self.mating[key] = found
        return self.mating[key]

    def terminals(self, style: dict) -> list:
        sid = str(style["id"])
        if sid not in self.crimps:
            self.crimps[sid] = terminals.parse(_Quiet(), style, sid)
        return self.crimps[sid]


def _model(style: dict) -> str:
    return str(style.get("model") or style.get("part") or style.get("id"))


# ---- one line ----------------------------------------------------------------------------------------------

class _Line:
    """One row, with what is found of it."""

    def __init__(self, design, held, row: dict, library: _Library):
        self.d, self.held, self.row, self.library = design, held, row, library
        self.settled = row["settled"] if isinstance(row.get("settled"), dict) else {}
        self.unread = row["unread"] if isinstance(row.get("unread"), dict) else {}
        self.reasons: list = []
        self.wires, self.left, self.notes = [], {"from": [], "to": []}, []
        self.ends = {end: self._end(end) for end in ENDS}

    def say(self, code: str, message: str, end: str = "", **more) -> None:
        self.reasons.append(dict({"code": code, "message": message, "end": end}, **more))

    def _end(self, end: str) -> dict:
        """Where the line ends: ``{board, connector, device, interface, plug, housing, housings, pins}``."""
        board, connector = split_end(self.row.get(end))
        out = {"board": board, "connector": connector, "device": "", "interface": "", "plug": "", "housing": "", "housings": [], "pins": [],
               "_itf": None, "_found": []}
        if not board or not connector:                  # reasons() of the row says so
            return out
        out["device"] = did = device_of(self.d, self.held, board)
        if not did:
            self.say("no-board", "The design has no board called %s. Read its file, or say which board it is." % board, end)
            return out
        mine = self.library.recorded.get(did, [])
        found = [i for i in mine if str(i.get("ref") or i["id"]) == connector]
        filed = bool(self.d.devices[did].get("source")) or any(i["_pins"] for i in mine)
        if not filed:
            self.say("no-board", "There is no file for the board %s, so the pins of %s are not known." % (board, connector), end)
        elif not found:
            self.say("no-connector", "%s has no connector %s%s" % (board, connector, meant(connector, [str(i.get("ref")) for i in mine]) or ".")
                     + ("" if not mine else " It has %s." % _join(sorted((str(i.get("ref") or i["id"]) for i in mine), key=_natural), 12)), end)
        elif len(found) > 1:
            self.say("no-connector", "%s has %d connectors called %s, and the list does not say which." % (board, len(found), connector), end)
        elif not found[0]["_pins"]:
            self.say("no-connector", "%s of %s has no pins that are known." % (connector, board), end)
        else:
            out.update(interface=found[0]["id"], plug=self.library.plugs.get(found[0]["id"], ""), _itf=found[0],
                       pins=[{"pin": p["pin"], "net": str(p.get("net") or ""), "state": p["state"]} for p in part_of(found[0])["pins"]])
        return out

    def name(self, end: str) -> str:
        return "%s of %s" % (self.ends[end]["connector"], self.ends[end]["board"])

    # ---- the boards ----
    def fitted(self) -> None:
        for end in ENDS:
            itf = self.ends[end]["_itf"]
            if itf is not None and dnp_state(itf.get("dnp")) in ("yes", "conflict"):
                self.say("not-fitted", "%s is %s." % (self.name(end), dnp_words(itf.get("dnp"))), end)

    def nets(self) -> None:
        """Which pin goes to which, by ``pins`` of the list or else by the nets' names."""
        a, b = (self.ends[end]["_itf"] for end in ENDS)
        if a is None or b is None or self.row.get("from") == self.row.get("to"):
            return
        pa, pb = part_of(a), part_of(b)
        net = {end: {p["pin"]: str(p.get("net") or "") for p in part["pins"]} for end, part in zip(ENDS, (pa, pb))}
        chosen = str(self.settled.get("pins") or "")
        if chosen or self.row.get("pins") not in (None, ""):
            self._given(net, pa, pb, chosen)
            return
        texts = [json.dumps([{k: p[k] for k in ("pin", "state", "net", "type") if k in p} for p in part["pins"]]) for part in (pa, pb)]
        got = _proposed(*texts)
        self.wires = [dict({"from": p["a"], "to": p["b"], "net": p["net"], "basis": p["basis"]}, **({"other": p["other"]} if "other" in p else {}))
                      for p in got["pairs"]]
        unclear = {end: {n["net"] for u in got["unclear"] for n in u[side]} for end, side in zip(ENDS, "ab")}
        for u in got["unclear"]:
            self.say("names-open", "More than one way fits: %s with %s (%s)." % (
                *("%s at %s" % (_join(n["net"] for n in u[side]), self.name(end)) for end, side in zip(ENDS, "ab")), u["basis"]))
        for end, part, side in zip(ENDS, (pa, pb), "ab"):
            wired = {net[end][p[side]] for p in got["pairs"]}
            for p in part["pins"]:
                if p["state"] == "conflict":
                    self.say("names-open", "The files of %s disagree about the net on pin %s of %s." % (self.ends[end]["board"], p["pin"], self.ends[end]["connector"]), end)
                elif p["state"] in ("net", "unnamed") and p["net"] not in wired:
                    it = next((x for x in self.left[end] if x["net"] == p["net"]), None)
                    if it is None:
                        self.left[end].append({"net": p["net"], "pins": [p["pin"]]})
                    else:
                        it["pins"].append(p["pin"])
        over = {end: [x["net"] for x in self.left[end] if x["net"].rsplit("/", 1)[-1] not in unclear[end]] for end in ENDS}
        if over["from"] and over["to"]:
            self.say("names-open", "Nets are left over at both ends, and may belong together: %s at %s, %s at %s." % (
                _join(over["from"], 6), self.name("from"), _join(over["to"], 6), self.name("to")))
        elif not self.wires and not got["unclear"]:
            self.say("names-open", "No net of %s goes with one of %s." % (self.name("from"), self.name("to")))

    def _given(self, net: dict, pa: dict, pb: dict, chosen: str) -> None:
        """The pins as the list has them, or as they were ``chosen`` here."""
        said, why = pairs(chosen or str(self.row["pins"]))
        code = "names-open" if chosen else "bad-line"
        if why:                                         # reasons() of the row says so
            if chosen:
                self.say(code, "%s%s." % (why[0].upper(), why[1:]))
            return
        if chosen and self.row.get("pins") not in (None, "", chosen):
            self.notes.append("The list says %s for the pins: %s was chosen here." % (self.row["pins"], chosen))
        if said == "straight":
            said = [[p["pin"], p["pin"]] for p in pa["pins"] if p["pin"] in net["to"]]
            if not said:
                self.say(code, "Straight joins no pin: %s and %s have none of one number." % (self.name("from"), self.name("to")))
        gone = {end: [p[i] for p in said if p[i] not in net[end]] for i, end in enumerate(ENDS)}
        for end in ENDS:
            if gone[end]:
                self.say(code, "%s has no pin %s, which %s. It has %s." % (
                    self.name(end), _join(gone[end], 6), "was chosen for it" if chosen else "the list names", _join(net[end], 12)), end)
        said = [p for p in said if p[0] in net["from"] and p[1] in net["to"]]
        self.wires = [dict({"from": x, "to": y, "net": net["from"][x] or net["to"][y], "basis": "as chosen here" if chosen else "as the list says"},
                           **({"other": net["to"][y]} if net["from"][x] and net["to"][y] and net["from"][x].upper() != net["to"][y].upper() else {})) for x, y in said]
        for i, (end, part) in enumerate(zip(ENDS, (pa, pb))):
            on = {p[i] for p in said}
            nets: dict = {}
            for p in part["pins"]:
                if p["pin"] not in on and p["state"] in ("net", "unnamed"):
                    nets.setdefault(p["net"], []).append(p["pin"])
                elif p["pin"] in on and p["state"] == "nc":
                    self.notes.append("Pin %s of %s is marked not connected on the board." % (p["pin"], self.name(end)))
            self.left[end] = [{"net": n, "pins": ps} for n, ps in nets.items()]

    def taken(self, used: dict) -> None:
        """Whether a pin has a wire already: of the harness, or of a line above this one."""
        for end in ENDS:
            iid, there = self.ends[end]["interface"], []
            for w in self.wires:
                who = used.get((iid, w[end]))
                if who:
                    there.append((w[end], who))
            if there:
                self.say("pin-taken", "%s of %s already %s: %s." % (
                    "Pin " + there[0][0] if len(there) == 1 else "Pins " + _join([p for p, _ in there], 8), self.name(end),
                    "has a wire" if len(there) == 1 else "have wires", _join(dict.fromkeys(who for _, who in there), 6)), end)
        for end in ENDS:
            for w in self.wires:
                used.setdefault((self.ends[end]["interface"], w[end]), "the line %s" % (self.row.get("id") or "above"))

    def plugged(self, used: dict) -> None:
        """Whether the plug that is on a board connector already, or that a line above this one puts there, can take these
        wires too. A finished cable comes with its plugs on: it shares none."""
        finished = self.row.get("kind") == "finished"
        for end in ENDS:
            it = self.ends[end]
            who, whole = used.get((it["interface"], None), ("", False)) if it["interface"] else ("", False)
            lacks = [w[end] for w in self.wires if w[end] not in self.library.cavities[it["interface"]]] if it["plug"] else []
            if who and whole:
                self.say("pin-taken", "The plug on %s is on a finished cable, %s, so no wire can be put in it." % (self.name(end), who), end)
            elif who and finished:
                self.say("pin-taken", "%s has a plug already, for %s, and a finished cable comes with plugs of its own." % (self.name(end), who), end)
            elif lacks:
                self.say("pin-taken", "The plug on %s, %s, has no cavity that is known to meet pin %s." % (self.name(end), it["plug"], _join(lacks, 8)), end)
        for end in ENDS:
            if self.ends[end]["interface"]:
                used.setdefault((self.ends[end]["interface"], None), ("the line %s" % (self.row.get("id") or "above"), finished))

    # ---- the housings ----
    def _chosen(self, end: str, sid: str) -> list:
        """The housing chosen for an end, or none, with the reason why it cannot be."""
        style, n = self.library.known.get(sid), electrical_count(part_of(self.ends[end]["_itf"]))
        has = max(int(_num(style.get("pincount")) or 0), len(style.get("pins") or [])) if style else 0
        if style is None:
            self.say("no-housing", "The connector model chosen for %s, %s, is not in the library." % (self.name(end), sid), end)
        elif has != n:
            self.say("no-housing", "%s, chosen for %s, has %d pin%s, and it needs %d." % (_model(style), self.name(end), has, "" if has == 1 else "s", n), end)
        return [style] if style and has == n else []

    def _named(self, sid: str) -> str:
        return _model(self.library.known.get(sid) or {"id": sid})

    def housed(self, picked: dict) -> None:
        """The housing at each end. ``picked``: those a person chose, by board connector, ``{interface: (line, style)}``: one
        connector takes one plug, so that what was chosen for a line is so for every other line there."""
        for end in ENDS:
            it, own = self.ends[end], str(self.settled.get(end) or "")
            if it["_itf"] is None:
                continue
            who, sid = picked.get(it["interface"], ("", "")) if self.row.get("kind") != "finished" else ("", own)
            if it["plug"]:                              # one that is there already is shared
                there = str(self.d.connectors[it["plug"]].get("style") or "")
                if own and own != there and there in self.library.known:
                    self.say("several-housings", "%s was chosen for %s, and the plug that is there, %s, is %s." % (
                        self._named(own), self.name(end), it["plug"], self._named(there)), end)
                style = self.library.known.get(there)
                if style is None:
                    self.say("no-housing", "The plug on %s is in the harness already, as %s, and has no connector model: choose it there." % (self.name(end), it["plug"]), end)
                    continue
                found = mate = [style]
            else:
                mate = found = self.library.mates(part_of(it["_itf"]))
                if own and sid != own:
                    self.say("several-housings", "%s was chosen for %s here, and %s for the line %s. One connector takes one plug." % (
                        self._named(own), self.name(end), self._named(sid), who), end)
                elif sid and not own:
                    self.notes.append("%s has the plug that was chosen for the line %s." % (self.name(end), who))
                sid = own or sid
                if sid:
                    found = self._chosen(end, sid)
                    mate = mate + [s for s in found if all(s["id"] != m["id"] for m in mate)]
            it["_found"] = found
            if len(found) > 1 and self.row.get("kind") == "coax" and self.row.get("type"):     # of those that mate, the ones made for it
                found = [s for s in found if takes(s, self.row["type"])] or found
                it["_found"], mate = found, found + [s for s in mate if s not in found]
            it["housings"] = [{"style": str(s["id"]), "model": _model(s)} for s in mate]
            if len(found) == 1:
                it["housing"] = str(found[0]["id"])
            elif not found and sid:
                pass                                    # _chosen says why
            elif not found:
                n = electrical_count(part_of(it["_itf"]))
                self.say("no-housing", "No connector model is known to mate %s (%s), with %d pin%s." % (
                    self.name(end), it["_itf"].get("part") or str(it["_itf"].get("footprint") or "no part number").split(":")[-1], n, "" if n == 1 else "s"), end)
            else:
                self.say("several-housings", "%d connector models mate %s: %s." % (len(found), self.name(end), _join([_model(s) for s in found], 6)), end)

    def kind(self) -> None:
        kind = self.row.get("kind") or ""
        if kind == "twisted" and self.ends["from"]["_itf"] and self.ends["to"]["_itf"] and len(self.wires) == 1:
            self.say("kind-differs", "The list says twisted, and only one wire goes between %s and %s." % (self.name("from"), self.name("to")))
        if not self.library.there or kind == "finished" or "kind" in self.unread:
            return
        for end in ENDS:
            found = self.ends[end]["_found"]
            rf = [is_rf(s) for s in found]
            if kind == "coax" and found and not any(rf):
                self.say("kind-differs", "The list says coax, and %s is no connector for coaxial cable." % self.name(end), end)
            elif kind != "coax" and found and all(rf):
                self.say("kind-differs", "%s is a connector for coaxial cable, and the list %s." % (
                    self.name(end), "says %s" % kind if kind else "gives no kind"), end)
            elif found and all(s.get("prebuilt") for s in found):
                self.say("kind-differs", "%s, for %s, only comes on a finished cable, and the list %s." % (
                    _model(found[0]), self.name(end), "says %s" % kind if kind else "gives no kind"), end)

    def crimped(self) -> None:
        kind, row = self.row.get("kind") or "", self.row
        ends = [(end, self.ends[end]["_found"][0]) for end in ENDS if len(self.ends[end]["_found"]) == 1]
        if kind == "finished" or any(s.get("prebuilt") for _, s in ends):       # they come with their ends on
            return
        ends = [(end, s) for end, s in ends if not terminals.soldered(s)]
        if not ends:
            return
        if kind == "coax":
            for end, style in ends:
                ok = takes(style, row.get("type")) if is_rf(style) and row.get("type") else None
                if is_rf(style) and not ok:
                    self.say("no-terminal", "The type of the coax is not given, so it cannot be said whether %s takes it." % _model(style) if not row.get("type")
                             else "%s, for %s, is %s %s." % (_model(style), self.name(end), "not made for" if ok is False else "not known to be made for", row["type"]), end)
            return
        area, od, what = wire_area(row), insulation(self.held, row), size(row)
        if not what:
            if "gauge" in self.unread:                      # reasons() of the row says so
                return
            self.say("no-terminal", "The size of the wires is not given, so no terminal can be said to take them.", missing="gauge")
            return
        for end, style in ends:
            all_ = self.library.terminals(style)
            fit = [t for t in all_ if not terminals.refuses(t, area, [], True)]
            if not all_:
                self.say("no-terminal", "No terminal is known for %s, the housing for %s." % (_model(style), self.name(end)), end)
            elif not fit:
                self.say("no-terminal", "No terminal of %s, the housing for %s, takes %s." % (_model(style), self.name(end), what), end)
            elif od is None and all(t["od"] for t in fit):
                self.say("insulation-missing", "The diameter over the insulation of the %s wire is not given. A terminal of %s takes %s mm." % (
                    what, _model(style), _join(sorted({"%g to %g" % t["od"] for t in fit}))), end, size=what)
            elif od is not None and all(terminals.refuses(t, area, [od], True) for t in fit):
                self.say("no-terminal", "No terminal of %s, the housing for %s, takes %s with %g mm over the insulation: they take %s mm." % (
                    _model(style), self.name(end), what, od, _join(sorted({"%g to %g" % t["od"] for t in fit if t["od"]}))), end)

    def told(self) -> dict:
        row, order = self.row, {c: i for i, c in enumerate(CODES)}
        self.reasons.sort(key=lambda r: order[r["code"]])
        lacks = [k for k, has in (("kind", row.get("kind")), ("length", row.get("length_mm")),
                                  ("gauge", size(row) or row.get("kind") in ("coax", "finished")),
                                  ("type", row.get("type") or row.get("kind") not in ("coax", "finished"))) if not has and k not in self.unread]
        return {"id": str(row.get("id") or ""), "from": str(row.get("from") or ""), "to": str(row.get("to") or ""), "kind": str(row.get("kind") or ""),
                "state": WAITS if self.reasons else CERTAIN if self.library.there else OPEN, "reasons": self.reasons,
                "ends": {end: {k: v for k, v in it.items() if k[0] != "_"} for end, it in self.ends.items()},
                "wires": self.wires, "left": self.left, "not_given": lacks, "notes": self.notes,
                "settled": {k: str(self.settled[k]) for k in ("pins", *ENDS) if self.settled.get(k)}}


# ---- all of them -------------------------------------------------------------------------------------------

def _wired(design, bought) -> dict:
    """The board pins the harness has wires on, ``{(interface, pin): "W1"}``, and by ``(interface, None)`` the plugs that are in
    use: which it is, and whether it is on a finished cable. ``bought``: connectors on one that the design does not say yet."""
    on: dict = {}
    for w in design.wires:
        for e in (w["_from"], w["_to"]):
            if e["connector"]:
                on.setdefault((e["connector"], str(e["pin"])), w["id"])
    out = {(b["interface"], bp): on[(b["connector"], hp)] for b in design.bindings for bp, hp in b["_pins"].items() if (b["connector"], hp) in on}
    busy, whole = {cid for cid, _pin in on}, {e for f in design.finished.values() for e in f["ends"]} | set(bought)
    for b in design.bindings:
        cid = b["connector"]
        if cid in busy or cid in whole:
            style = design.styles.get(str(design.connectors[cid].get("style"))) or {}
            out[(b["interface"], None)] = (cid, cid in whole or bool(style.get("prebuilt")))
    return out


def judge(design, doc: dict, styles=None, bought=()) -> list:
    """Each line of a design's list, in its order: ``{id, from, to, kind, state, reasons, ends, wires, left, not_given,
    notes, settled}``. ``state`` is ``certain``, ``waits``, ``open`` (as far as can be said without a library of housings) or
    ``made``. ``reasons`` are all there are, ``{code, message, end}``, ``end`` being ``from``, ``to`` or "" for both.
    ``ends`` are the board connectors, with the ``plug`` the harness has there already or the ``housing`` each would take;
    ``wires`` the pins that would be joined;
    ``left`` the nets no wire takes; ``not_given`` what the list leaves out. ``bought``: connectors that are to be on a
    finished cable, which the design does not have yet."""
    held, listed = doc.get("connections"), rows(doc)
    library, used = _Library(design, styles), _wired(design, bought)
    ids = [str(r.get("id")) for r in listed if r.get("id") not in (None, "")]
    many = {i for i in ids if ids.count(i) > 1} if len(set(ids)) < len(ids) else set()
    out, all_, picked = [], [_Line(design, held, row, library) for row in listed], {}
    for line in all_:
        for end in ENDS if not is_made(line.row) and line.row.get("kind") != "finished" else ():     # one on a finished cable is not shared
            if line.settled.get(end) and line.ends[end]["interface"]:
                picked.setdefault(line.ends[end]["interface"], (str(line.row.get("id") or ""), str(line.settled[end])))
    for row, line in zip(listed, all_):
        if is_made(row):
            line.reasons = []
            out.append(dict(line.told(), state=MADE))
            continue
        for message in reasons(row):
            line.say("bad-line", message)
        if str(row.get("id")) in many:
            line.say("bad-line", "The id %s is in the list %d times." % (row["id"], ids.count(str(row["id"]))))
        line.fitted()
        line.nets()
        line.taken(used)
        line.plugged(used)
        if library.there:
            line.housed(picked)
        line.kind()
        if library.there:
            line.crimped()
        out.append(line.told())
    return out


def block(design, doc: dict) -> dict | None:
    """What a report says of the list: ``{lines, made, not_made}``, or None for a design without one. Only what the
    design itself shows is said: for the housings there is no library to look in."""
    if not isinstance(doc.get("connections"), dict):
        return None
    all_ = judge(design, doc)
    keep = ("id", "from", "to", "state", "reasons")
    made = sum(1 for x in all_ if x["state"] == MADE)
    return {"lines": [{k: x[k] for k in keep} for x in all_], "made": made, "not_made": len(all_) - made}
