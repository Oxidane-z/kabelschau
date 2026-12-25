"""Everything that was made of a list of connections against the list and the boards as they are now: what is to be made
again (docs/harnesses-from-a-list.md, section 7). One cable is for remade.py.

``Again`` finds the changes of all lines. ``carry_out`` does those that were chosen: it brings the rows and their records up
to date, and gives what is to be done to the design as ``edits``, which the editor does (web/src/remade.ts). A new
cable, also one that replaces another, is made by making.py after that, when there is room for it.
"""
from __future__ import annotations

import copy
import hashlib
import json

from . import lines
from .boards import _natural, cavities
from .connections import is_made, reasons, rows, split_end
from .kicad import _id
from .making import FIELDS, Refused, _Maker
from .names import join as _join
from .remade import ASKED, DIFFERS, ENDS, OFFERED, PLACES, WAITS, WHOLE, Cable

TAKE, KEEP = "take", "keep"


def renamed(held: list, fresh: list) -> list:
    """Lines whose id only is another now, ``[{id, was}]``: a new id with the two ends of one made line that is gone, where
    there is one of each. Nobody takes that for granted: a person says so."""
    ends = lambda r: frozenset(str(r.get(e) or "").casefold() for e in ENDS)       # noqa: E731
    known, now = {str(r.get("id") or "") for r in held}, {str(r.get("id") or "") for r in fresh}
    gone = [r for r in held if is_made(r) and str(r.get("id") or "") not in now | {""}]
    new = [r for r in fresh if str(r.get("id") or "") not in known | {""}]
    count = lambda all_, r: sum(1 for x in all_ if ends(x) == ends(r))              # noqa: E731
    return [{"id": str(n["id"]), "was": str(g["id"])} for n in new for g in gone if ends(n) == ends(g) and count(new, n) == 1 == count(gone, g)]


def rename(held: list, fresh: list, given) -> None:
    """Gives lines that are made the id they have in the list now, ``{"K11": "K05"}``: the new one, and what it was."""
    if not isinstance(given or {}, dict):
        raise Refused("bad-choice", "renamed says for the new id of a line which one it was.")
    known, now = {str(r.get("id") or "") for r in held}, {str(r.get("id") or "") for r in fresh}
    for new, was in (given or {}).items():
        mine = [r for r in held if str(r.get("id") or "") == str(was) and is_made(r)]
        if len(mine) != 1 or str(was) in now or str(new) in known or str(new) not in now:
            raise Refused("bad-choice", "%s cannot be what %s is called now: the one is to be new in the list, and the other made and gone from it." % (new, was))
        mine[0]["id"] = str(new)
        known.add(str(new))


class Again:
    """Every line that is made, against the design and the list. ``held``: the section ``connections`` as it is to be, ``was`` as
    it was. ``said``: for each made line the rows the list has with its id. ``settled``: what a person settles of them now.
    ``new``: the lines (lines.judge) that are not made yet, for the pins they want."""

    def __init__(self, design, held: dict, was, styles, said: dict, settled: dict, new=()):
        self.d, self.held, self.was = design, held, was
        self.library = lines._Library(design, styles)
        self.wires, self.runs = {w["id"]: w for w in design.wires}, {s["id"]: s for s in design.segments}
        self.bound = {b["connector"]: b for b in design.bindings}
        self.ways = {w["id"]: [s["id"] for s in design.route(w) or []] for w in design.wires}
        self.load, self.used = {}, {}                   # the wires through each run, and at each connector
        for w in design.wires:
            for r in self.ways[w["id"]]:
                self.load.setdefault(r, set()).add(w["id"])
            for e in (w["_from"], w["_to"]):
                self.used.setdefault(e["node"], set()).add(w["id"])
        made = [r for r in rows({"connections": held}) if is_made(r)]
        self.recorded = {str(w.get("id")) for r in made for w in r["made"]["wires"]}
        self.labelled = {x["_target"][1]["id"] for x in design.label_defs}
        self.kept = {m[k] for m in design.mates for k in ("from", "to")}            # a plug that something is plugged on stays
        self.maker, self.led = None, False
        self.edits, self.dropped, self.anew = [], [], []
        self.cables = []
        for row in made:
            now = said.get(str(row.get("id") or ""), [])
            if len(now) == 1:
                now = [self._settled(row, now[0], settled)]
            self.cables.append(Cable(self, row, now))
        self.changes = [c for cable in self.cables for c in cable.changes]
        self._crowded([w for line in new for w in self._places(line)])
        self.open = [cable.open for cable in self.cables if cable.open]
        self.sizes = set().union(*(cable.sizes for cable in self.cables)) if self.cables else set()

    def _settled(self, row: dict, now: dict, settled: dict) -> dict:
        """A row of the list with what a person settled of it: now, or before, where that was said of the same ends and pins."""
        rid, now = str(row.get("id") or ""), {k: now[k] for k in FIELDS if k in now}
        held = settled[rid] if rid in settled else row.get("settled") if all(row.get(k) == now.get(k) for k in ("from", "to", "pins")) else None
        return dict(now, settled=held) if held else now

    # ---- what a cable asks for ----
    def resolve(self, text) -> str:
        """The recorded board connector an end of a row names, or ""."""
        board, ref = split_end(text)
        did = lines.device_of(self.d, self.held, board) if board and ref else ""
        found = [i["id"] for i in self.library.recorded.get(did, []) if str(i.get("ref") or i["id"]) == ref] if did else []
        return found[0] if len(found) == 1 else ""

    def named(self, interface: str) -> tuple:
        """The name a plug on this board connector gets, and the label of one that has another name."""
        itf = self.d.interfaces.get(interface) or {}
        at = (itf.get("_device"), itf.get("ref") or itf.get("id"))
        return _id("%s-%s" % at, "IF"), "for %s.%s" % at

    def pins(self, interface: str) -> dict:
        return (self.d.interfaces.get(interface) or {}).get("_pins") or {}

    def end(self, interface: str, plug: str) -> dict:
        """One end of a cable: its plug, the board connector it is on, and which pin of the plug meets which of the board."""
        bound = self.bound.get(plug)
        pins = bound["_pins"] if bound and bound["interface"] == interface else cavities([str(p) for p in self.pins(interface)])[0]
        return {"plug": plug, "interface": interface, "pins": {str(k): str(v) for k, v in pins.items()}}

    def judged(self, cable, row: dict, without=()):
        """What a row would be made into, if the cable were not there, nor the connectors ``without``."""
        d, library = copy.copy(self.d), copy.copy(self.library)
        d.wires = [w for w in self.d.wires if w["id"] not in cable.own]
        d.bindings = [b for b in self.d.bindings if b["connector"] not in without]
        d.finished = {i: f for i, f in self.d.finished.items() if not (len(cable.plugs) == 2 and set(f["ends"]) >= cable.plugs)}
        library.plugs, library.cavities = {b["interface"]: b["connector"] for b in d.bindings}, {b["interface"]: b["_pins"] for b in d.bindings}
        line = lines._Line(d, self.held, row, library)
        for message in reasons(row):
            line.say("bad-line", message)
        used = lines._wired(d, ())
        line.fitted()
        line.nets()
        line.taken(used)
        line.plugged(used)
        line.housed({})
        line.kind()
        line.crimped()
        return line

    # ---- two wires on one pin ----
    def _places(self, line: dict) -> list:
        """``(what, (harness pin, harness pin))`` of the wires a certain line is to have."""
        ends = [self.end(line["ends"][e]["interface"], line["ends"][e]["plug"]) for e in ENDS]
        return [("the line %s" % line["id"], tuple("%s.%s" % (e["plug"] or "+" + e["interface"], e["pins"].get(w[k], w[k])) for e, k in zip(ends, ENDS)))
                for w in line["wires"]] if line["state"] == lines.CERTAIN else []

    def crowd(self, chosen: list, new=()) -> dict:
        """``{harness pin: [who, ...]}`` where two wires would be on one pin that were not both there before."""
        at = {w["id"]: (w["_from"]["key"], w["_to"]["key"]) for w in self.d.wires}
        before: dict = {}
        for w, keys in at.items():
            for k in set(keys):
                before.setdefault(k, set()).add(w)
        for c in chosen:
            at.update(c["_to"])
        on: dict = {}
        for w, keys in [*at.items(), *new]:
            for k in dict.fromkeys(keys or ()):
                on.setdefault(k, []).append(w)
        return {k: ws for k, ws in on.items() if len(ws) > 1 and not set(ws) <= before.get(k, set())}

    def _crowded(self, new: list) -> None:
        """A change that would put a wire on a pin that has one is not offered. It waits where the pin stays taken, whatever
        else is chosen, and is asked where another choice makes room."""
        brings = lambda c, crowd: next(((k, [w for w in ws if w not in c["_to"]]) for k, ws in crowd.items() if set(ws) & set(c["_to"]) and k in {x for keys in c["_to"].values() for x in keys or ()}), None)       # noqa: E731
        for among, state in (((OFFERED, ASKED), WAITS), ((OFFERED,), ASKED)):
            while True:
                crowd = self.crowd([c for c in self.changes if c["_take"] and c["state"] in among], new)
                hit = next(((c, brings(c, crowd)) for c in self.changes if c["_take"] and c["state"] in among and brings(c, crowd)), None)
                if hit is None:
                    break
                (c, (pin, others)) = hit
                self._stand_back(c, state, pin, others, state == ASKED)
        shown = [c for c in self.changes if c["state"] == DIFFERS and c["_take"]]       # one that is only shown can be chosen too
        base = [c for c in self.changes if c["_take"] and c["state"] in (OFFERED, ASKED)]
        together = self.crowd([*base, *shown], new)     # and two that were swapped by hand, both at once
        for c in shown:
            hit = brings(c, self.crowd([*base, c], new))
            if hit:
                self._stand_back(c, DIFFERS, *hit, not brings(c, together))

    def _stand_back(self, c: dict, state: str, pin: str, others: list, possible: bool) -> None:
        who = [str(w).lstrip("+") for w in others]
        c["message"] = ("%s Pin %s would have %s on it too." % (c["message"], pin.lstrip("+"), _join(who, 6) or "another wire of it")).strip()
        c["state"] = state
        if not possible:
            c["_take"] = None

    # ---- what is said of them ----
    def told(self) -> list:
        return [dict({k: v for k, v in c.items() if k[0] != "_"}, options=options(c)) for c in self.changes]

    def token(self, *seen) -> str:
        """A name for one comparison: the design, the list, the boards and what was found. Two share it only if all of it is the same."""
        text = json.dumps([*seen, self.told(), self.open], sort_keys=True, ensure_ascii=False, default=str)
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    # ---- doing them ----
    def chosen(self, given) -> dict:
        """``{id: "take" or "keep"}`` of the choices. ``True`` is everything that is offered."""
        if given is True:
            return {c["id"]: TAKE for c in self.changes if c["state"] == OFFERED}
        if not isinstance(given, dict):
            raise Refused("bad-choice", "What is chosen is given by the id of the change: take or keep. true takes all that is offered.")
        by_id = {c["id"]: c for c in self.changes}
        for cid, do in given.items():
            if cid not in by_id:
                raise Refused("bad-choice", "There is no change %s." % cid)
            if do not in options(by_id[cid]):
                c = by_id[cid]
                raise Refused("line-waits" if c["state"] == WAITS else "bad-choice", "%s waits: %s" % (cid, c["message"]) if c["state"] == WAITS else
                              "%s cannot be %s: it can be %s." % (cid, do, _join(options(c)) or "looked at only"))
        return dict(given)

    def carry_out(self, doc: dict, chosen: dict, styles, last) -> None:
        """Does the ``chosen``. ``doc`` is the design ``held`` is of: its rows are changed, and a connector that a cable is to go to
        is put into it. What else is to be done is in ``edits``, in this order."""
        take = [c for c in self.changes if chosen.get(c["id"]) == TAKE]
        led, over = ({c["line"] for c in take if c["what"] in whats} for whats in (("ends",), WHOLE))
        take = [c for c in take if c["line"] not in led or c["what"] not in PLACES]     # its wires go where the list has them with it
        crowd = self.crowd(take)
        if crowd:
            pin, who = next(iter(crowd.items()))
            raise Refused("pin-taken", "Pin %s would have %s on it. Take the other change too, or neither." % (pin.lstrip("+"), _join([str(w).lstrip("+") for w in who], 6)))
        self.maker = _Maker(doc, styles, last)
        for cable in self.cables:
            if cable.rid in over:
                next(c for c in cable.changes if c["what"] in WHOLE)["_take"]()
                continue
            for group, do in cable.quiet:
                if not group or cable.rid not in led:
                    do()
            for c in cable.changes:
                if any(c is x for x in take):
                    c["_take"]()
                elif chosen.get(c["id"]) == KEEP:
                    c["_keep"]()
            open_ = [c for c in cable.changes if c["what"] in (*PLACES, *WHOLE, "cells", "ends") and chosen.get(c["id"]) is None]
            if cable.rid not in led and not open_:
                cable.places_said()
        held = doc["connections"]
        held["rows"] = [r for r in held["rows"] if all(r is not d for d in self.dropped)]


def options(c: dict) -> list:
    return ([TAKE] if c["_take"] else []) + ([KEEP] if c["_keep"] and c["state"] == ASKED else [])
