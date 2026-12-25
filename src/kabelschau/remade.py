"""One cable that was made of a line, against the line and the boards as they are now (docs/harnesses-from-a-list.md,
sections 6 and 7). remaking.py puts all of them together.

There are three of every value: **made**, what was made of the line last (its record ``made``, and what its row said then),
**design**, what is there now, and **list**, what the list and the boards want now. Where only the list changed, the change is
``offered``; where only the design did, a person did it, and it stays (``differs``). Both to the same is nothing to decide,
and brings the record up to date. Both to different values is ``asked``. What cannot be done yet ``waits``, and says why.
A cell that is empty is no word: nothing is compared with it.

Nothing that is there is changed here. A change that is taken brings its row and its record up to date, and says what is to
be done to the design as an edit, which the editor does with the functions its commands have (web/src/remade.ts).
"""
from __future__ import annotations

import re

from . import lines, twist, wiretypes
from .boards import _natural
from .coax import is_coax
from .cells import key
from .connections import insulation, pairs, reasons, size
from .making import FIELDS, recognise, signal
from .names import base, join as _join
from .values import _fmt_len, _num, _number

OFFERED, ASKED, DIFFERS, WAITS = "offered", "asked", "differs", "waits"
ENDS = lines.ENDS
WIRED = ("loose", "twisted")            # the kinds that are wires: one becomes the other by twisting them
WHOLE = ("gone", "remade", "cable-out")          # what is about the whole cable, so that nothing else of it matters
PLACES = ("moved", "named", "wire-new", "wire-gone", "wire-out", "pins")       # what is about where the wires go
# What a wire says that no list does, so that a person said it.
OWN = ("extra_mm", "from_terminal", "to_terminal", "maker", "part", "note")
# And of a connector and a run everything but these, which making.py and the drawing give them.
MADE = ("id", "style", "pos", "exit", "rot", "between", "length_mm", "fold")


def _same(a, b) -> bool:
    a, b = _num(a), _num(b)
    return a == b if a is None or b is None else abs(a - b) < 1e-6


def _mm(v) -> str:
    return "" if _num(v) is None else "%s mm" % _fmt_len(float(v))


def _sorted(ids) -> list:
    return sorted(ids, key=_natural)


def _turned(row: dict) -> dict:
    """The row said from its other end."""
    out = dict(row, **{"from": row["to"], "to": row["from"]})
    said = pairs(str(row["pins"]))[0] if row.get("pins") not in (None, "") else None
    return dict(out, pins=", ".join("%s-%s" % (b, a) for a, b in said)) if isinstance(said, list) else out


class Cable:
    """A line that is made. ``system``: remaking.Again. ``said``: the rows the list has with its id now, more than one if it is
    there twice, none if it is gone."""

    def __init__(self, system, row: dict, said: list):
        self.s, self.d, self.row = system, system.d, row
        self.rid, self.said, made = str(row.get("id") or ""), dict(said[0]) if said else {}, row["made"]
        self.changes, self.quiet, self.open, self.sizes = [], [], None, set()
        ends = [e if isinstance(e, dict) else {} for e in made.get("ends") or []] + [{}, {}]
        self.here = [self._end(e, row.get(end)) for e, end in zip(ends, ENDS)]
        self.plugs = {e["plug"] for e in self.here if e["plug"]}
        self.wires = [self._wire(w) for w in made.get("wires") or [] if isinstance(w, dict)]
        self.alive = [w for w in self.wires if w["now"]]
        self.own = {w["id"] for w in self.alive}
        self.ways = {tuple(self.s.ways[w["id"]]) for w in self.alive if {w["now"]["_from"]["node"], w["now"]["_to"]["node"]} == {e["plug"] for e in self.here}} - {()}
        if not said:
            self._gone()
        elif len(said) > 1:
            self.add("cells", WAITS, message="The id %s is in the list %d times." % (self.rid, len(said)))
        else:
            self._compare()

    # ---- what is there ----
    def _end(self, end: dict, text) -> dict:
        """The plug of one end, the board connector it is on, the pins of the plug by those of the board, and the model it had."""
        plug = str(end.get("connector") or "")
        bound = self.s.bound.get(plug)
        iid = bound["interface"] if bound else self.s.resolve(text)
        plug = plug if plug in self.d.connectors else self.s.library.plugs.get(iid, "")
        return dict(self.s.end(iid, plug), style=str(end.get("style") or ""))

    def _wire(self, rec: dict) -> dict:
        """A wire of the record: ``was`` the two pins it was on, ``at`` those it is on now, ``turned`` if it runs the other way."""
        wid, (a, b) = str(rec.get("id")), self.here
        now, nets = self.s.wires.get(wid), [str(n or "") for n in rec.get("nets") or []] + ["", ""]
        was = tuple("%s.%s" % (e["plug"], self._cavity(e["plug"], str(rec.get(k) or "").rpartition(".")[2])) for e, k in zip(self.here, ENDS))
        turned = bool(now) and a["plug"] != b["plug"] and (now["_from"]["node"] == b["plug"] or now["_to"]["node"] == a["plug"])
        at = (now["_from"]["key"], now["_to"]["key"])[::-1 if turned else 1] if now else None
        return {"id": wid, "rec": rec, "now": now, "was": was, "at": at, "turned": turned, "nets": (nets[0], nets[1])}

    def _cavity(self, plug: str, pin: str) -> str:
        return self.d.cavity(plug, pin) or pin if plug else pin

    def _board(self, harness_key: str, end: dict) -> str:
        """The pin of the board a harness pin of this end meets, or "" for a pin that is not of its plug."""
        cid, _dot, pin = harness_key.rpartition(".")
        return next((b for b, h in end["pins"].items() if h == pin), "") if cid == end["plug"] else ""

    def _text(self, keys, nets) -> str:
        """Where a wire goes, for a person: ``1-4 SDA`` by the pins of the boards, as the column pins says it."""
        on = [self._board(k, e) for k, e in zip(keys, self.here)]
        net = " to ".join(dict.fromkeys(base(n) for n in nets if n))
        return ("%s %s" % ("-".join(on) if all(on) else "%s to %s" % tuple(keys), net)).strip()

    def _signal(self, nets, keys) -> str:
        """The signal a wire gets that joins two nets, as making.py gives it."""
        pins = [self.s.pins(e["interface"]).get(self._board(k, e)) or {} for k, e in zip(keys, self.here)]
        return signal([dict(p, net=net) for p, net in zip(pins, nets)])

    def _by_hand(self, w: dict) -> list:
        """What a person changed of a wire since it was made, in words. That it is on other pins is said elsewhere."""
        rec, now = w["rec"], w["now"]
        both = (("its colour", rec.get("color"), now.get("color")), ("its size", size(rec), size(now)), ("its signal", self._signal(w["nets"], w["was"]), now.get("signal")))
        said = any(now.get(k) not in (None, "") for k in OWN) or w["id"] in self.s.labelled
        return [what for what, a, b in both if (a or "") != (b or "")] + ["what was written of it"] * said

    def _finished(self) -> list:
        """The finished cables of the design that this one is."""
        return [i for i, f in self.d.finished.items() if len(self.plugs) == 2 and set(f["ends"]) >= self.plugs]

    def _coaxes(self) -> list:
        return list(dict.fromkeys(str(w["now"].get("cable")) for w in self.alive if is_coax(self.d.cables.get(str(w["now"].get("cable") or "")))))

    def _kind(self) -> str:
        """What the cable is now."""
        return "finished" if self._finished() else "coax" if self._coaxes() else "twisted" if any(twist.of(w["now"]) for w in self.alive) else "loose"

    def _run(self) -> dict | None:
        """The run of the cable, where all of it goes straight from the one plug to the other."""
        way = next(iter(self.ways)) if len(self.ways) == 1 else ()
        return self.s.runs[way[0]] if len(way) == 1 else None

    def _alone(self) -> dict:
        """What nothing but this cable uses: its runs, the points between them, and its plugs."""
        runs = {str(r) for r in self.row["made"].get("runs") or [] if str(r) in self.s.runs} | {r for w in self.alive for r in self.s.ways[w["id"]]}
        runs = {r for r in runs if self.s.load.get(r, set()) <= self.own}
        free = lambda n: n not in self.s.kept and {s["id"] for s in self.d.segments if n in s["between"]} <= runs      # noqa: E731
        points = {p for r in runs for p in self.s.runs[r]["between"] if p not in self.d.connectors and p not in self.d.splices and p not in self.d.loose_ends}
        return {"runs": _sorted(runs), "nodes": _sorted(p for p in points if free(p)),
                "connectors": _sorted(p for p in self.plugs if free(p) and self.s.used.get(p, set()) <= self.own)}

    # ---- the changes ----
    def add(self, what: str, state: str, name: str = "", made="", design="", list_="", wires=(), message="", take=None, keep=None, to=None) -> None:
        """One change. ``take`` and ``keep`` do what is to be done for either answer, ``to`` says where wires are then: the two
        harness pins of each, None for one that goes."""
        self.changes.append({"id": ":".join(x for x in (self.rid, what, name) if x), "line": self.rid, "what": what, "state": state, "made": made, "design": design,
                             "list": list_, "wires": list(wires), "message": message, "_take": take, "_keep": keep, "_to": to or {}, "_cable": self})

    def bring(self, *fields) -> None:
        """What the list says now is what the line is made of, from here on."""
        self.row.update({k: self.said[k] for k in fields if self.said.get(k) not in (None, "", {})})

    def edit(self, do: str, **more) -> None:
        self.s.edits.append(dict({"do": do}, **more))

    def _remove(self, wires, runs=(), nodes=(), connectors=()) -> None:
        self.edit("remove", wires=_sorted(wires), runs=list(runs), nodes=list(nodes), connectors=list(connectors))

    def _compare(self) -> None:
        self.quiet.append(("", lambda: self.bring("note")))
        bad = reasons(self.said)
        if bad:
            self.add("cells", WAITS, message=" ".join(bad))
        if not self.alive:
            self._anew("cable-out", DIFFERS, "The cable was taken out here.")
            return
        want, how = self._where()
        now, was, kind = self._kind(), self.row.get("kind") or "loose", self.said.get("kind") or ""
        if kind not in ("", now, was) and not (kind in WIRED and now in WIRED):
            hand = self._hand(self._alone())
            self._anew("remade", ASKED if hand else OFFERED, "The cable goes, and a new one is made.%s" % (" With it goes what was changed here: %s." % _join(hand, 8) if hand else ""), was, now, kind)
            return
        self._twist(kind, was, now)
        self._length()
        if now in WIRED:
            self._look()
        else:
            self._type(now)
        if how:
            self._elsewhere(want, how)
        if how in ("", "board", "hand", "name"):
            self._places()

    def _beside(self) -> list:
        """The wires somebody twisted with those of the cable, which are none of it."""
        return _sorted({i for t in {twist.of(w["now"]) for w in self.alive} for i in self.d.twists.get(t, {}).get("wires", ()) if i not in self.own})

    def _hand(self, alone: dict) -> list:
        """What a person changed of the whole cable, in words. ``alone``: what would go with it."""
        run, now, was = self._run(), self._kind(), self.row.get("kind") or "loose"
        ours = {e["plug"]: "label" for e in self.here if self._label(e) == self.s.named(e["interface"])[1]}
        said = [i for i in alone["connectors"] if set(self.d.connectors[i]) - {*MADE, ours.get(i)}] + [
            r for r in alone["runs"] if r in self.s.labelled or any(v not in (None, "") for k, v in self.s.runs[r].items() if k[0] != "_" and k not in MADE)]
        out = ["%s of %s" % (what.replace("its ", ""), w["id"]) for w in self.alive for what in self._by_hand(w)] + ["the pins of %s" % w["id"] for w in self.alive if w["at"] != w["was"]]
        return out + ["the twist with %s" % i for i in self._beside()] + ["the kind"] * (now != was) + ["the way it is led"] * (run is None) + ["the length"] * bool(run and not _same(run["length_mm"], self.row.get("length_mm"))) + [
            "the model of %s" % e["plug"] for e in self.here if e["plug"] and e["style"] and str(self.d.connectors[e["plug"]].get("style") or "") != e["style"]] + [
            "what was written of %s" % _join(said, 6)] * bool(said)

    def _ends_text(self, row: dict) -> str:
        return "%s to %s" % (row.get("from") or "?", row.get("to") or "?")

    def _gone(self) -> None:
        """The line is not in the list any more: what is of it alone goes, if somebody says so."""
        alone = self._alone()
        what, hand = [*_sorted(self.own), *alone["runs"], *alone["connectors"]], self._hand(alone) if self.alive else []

        def take() -> None:
            self._remove(self.own, **alone)
            self.s.dropped.append(self.row)
        self.add("gone", ASKED, made=self._ends_text(self.row), wires=_sorted(self.own), take=take, to={w: None for w in self.own},
                 message="%s would go%s." % (_join(what, 12), ", and with them what was changed here: %s" % _join(hand, 8) if hand else "") if what else "Nothing of it is in the design any more.")

    def _anew(self, what: str, state: str, message: str, made="", design="", list_="") -> None:
        """The whole cable once more: what there is of it goes, and its line is one that is not made."""
        alone = self._alone()
        if not self.alive:                              # its plugs are taken again
            alone["connectors"] = []
        line = self._judged(self.said, alone["connectors"])

        def take() -> None:
            if self.own or any(alone.values()):
                self._remove(self.own, **alone)
            for k in (*FIELDS[1:], "settled", "made"):
                self.row.pop(k, None)
            self.bring(*FIELDS[1:], "settled")
            self.s.anew.append(self.rid)
        if line.reasons:
            self.open, message = line.told(), "%s It cannot be made yet: %s" % (message, line.reasons[0]["message"])
        self.add(what, WAITS if line.reasons and state != DIFFERS else state, "", made, design, list_, _sorted(self.own), message, None if line.reasons else take,
                 (lambda: self.bring("kind")) if state == ASKED else None, {w: None for w in self.own})

    def _judged(self, row: dict, without=()):
        """What the line would be made into, without what there is of it. A connector it was on keeps the model it has, where
        several would fit."""
        line = self.s.judged(self, row, without)
        more = {}
        for end, here in zip(ENDS, self.here):
            it, sid = line.ends[end], str((self.d.connectors.get(here["plug"]) or {}).get("style") or "")
            if sid and not it["plug"] and not it["housing"] and not line.settled.get(end) and sid in [h["style"] for h in it["housings"]]:
                more[end] = sid
        return self.s.judged(self, dict(row, settled=dict(line.settled, **more)), without) if more else line

    def _twist(self, want: str, was: str, now: str) -> None:
        if want in ("", now):
            self.quiet.append(("", lambda: self.bring("kind")))
            return
        ids = [w["id"] for w in self.alive]
        if not (want in WIRED and now in WIRED):
            self.add("kind", DIFFERS, "", was, now, want, ids)
            return
        pitch, others = any(self.d.twists[t]["pitch_mm"] for t in {twist.of(w["now"]) for w in self.alive} if t in self.d.twists), self._beside()

        def take() -> None:
            self.edit("twist", line=self.rid, wires=ids, on=want == "twisted")
            self.bring("kind")
        self.add("kind", DIFFERS if want == was else OFFERED if now == was and not pitch and not others else ASKED, "", was, now, want, ids,
                 " ".join(["The pitch of its twist was given here, and goes with it."] * pitch + ["%s was twisted with it here." % _join(others)] * bool(others)), take, lambda: self.bring("kind"))

    def _length(self) -> None:
        want, was, run = self.said.get("length_mm"), self.row.get("length_mm"), self._run()
        if want in (None, ""):
            return
        long = [self.d.wire_length(w["now"]) for w in self.alive if tuple(self.s.ways[w["id"]]) in self.ways]
        now = run["length_mm"] if run else None if None in long else max(long, default=None)
        if _same(now, want):
            self.quiet.append(("", lambda: self.bring("length_mm")))
            return

        def take() -> None:
            self.edit("length", run=run["id"], length_mm=want)
            self.bring("length_mm")
        others = _sorted(self.s.load.get(run["id"], set()) - self.own) if run else []
        self.add("length", DIFFERS if _same(want, was) else OFFERED if run and _same(now, was) else ASKED, "", _mm(was), _mm(now), _mm(want), [],
                 "The cable is led over branch points here, so nobody can say which run is of another length now." if not run
                 else "%s %s through this run too." % (_join(others, 6), "goes" if len(others) == 1 else "go") if others else "", take if run else None, lambda: self.bring("length_mm"))

    # ---- what the wires are ----
    def _look(self) -> None:
        """The size, the insulation and the type of the wires, which belong together: one of another size has another insulation."""
        said, row, groups = self.said, self.row, {}
        sized = lambda it: {k: it[k] for k in ("awg", "mm2") if it.get(k) not in (None, "")}       # noqa: E731
        for w in self.alive:
            now, had = w["now"], sized(w["rec"])
            made = {"size": size(had), "type": wiretypes.called(row.get("type")),
                    "od": insulation(self.s.was, dict(had, **{k: row[k] for k in ("od_mm", "type") if k in row}))}
            here = {"size": size(now), "type": str(now.get("type") or ""), "od": _number(now.get("od_mm"))}
            given = sized(said) or sized(now)
            want = {"size": size(given), "type": wiretypes.called(said.get("type")) or here["type"]}
            od = insulation(self.s.held, dict(given, type=want["type"], od_mm=said.get("od_mm")))
            want["od"] = od if od or want["size"] != here["size"] or want["type"] != here["type"] else here["od"]
            differ = [k for k in want if (want[k] or "") != (here[k] or "")]
            if not differ:
                self.quiet.append(("", lambda w=w: self._sized(w)))
                continue
            by_list, by_hand = any((want[k] or "") != (made[k] or "") for k in differ), any((here[k] or "") != (made[k] or "") for k in differ)
            state = DIFFERS if not by_list else ASKED if by_hand else OFFERED
            at = (state, *(x[k] or "" for x in (made, here, want) for k in ("size", "od", "type")))
            groups.setdefault(at, []).append((w, made, here, want, given))
        for n, (at, all_) in enumerate(sorted(groups.items(), key=lambda it: (OFFERED, ASKED, DIFFERS).index(it[0][0]))):
            self._looks(at[0], all_, bool(n))

    def _looks(self, state: str, all_: list, named: bool) -> None:
        """One change of what wires are, for all the wires it is the same of."""
        _w, made, here, want, given = all_[0]
        shown = [k for k in ("size", "od", "type") if len({made[k] or "", here[k] or "", want[k] or ""}) > 1]
        text = lambda x: ", ".join(_mm(x[k]) if k == "od" else x[k] for k in shown if x[k])          # noqa: E731
        look = dict(given, **{k: v for k, v in (("type", want["type"]), ("od_mm", want["od"])) if v})
        why = self._crimped(look) if state != DIFFERS else []
        self.sizes |= {r["size"] for r in why if "size" in r}
        ids = [w["id"] for w, *_ in all_]

        def keep() -> None:
            for w, *_ in all_:
                self._sized(w)

        def take() -> None:
            self.edit("wire", wires=ids, set=dict({"od_mm": None}, **look))
            keep()
        self.add("gauge", WAITS if why else state, "+".join(ids) if named else "", text(made), text(here), text(want), ids,
                 " ".join(dict.fromkeys(r["message"] for r in why)), None if why else take, keep)

    def _sized(self, w: dict) -> None:
        if size(self.said):
            for it in (w["rec"], self.row):
                for k in ("awg", "mm2"):                # in its place, so that nothing looks changed that is not
                    if self.said.get(k) not in (None, ""):
                        it[k] = self.said[k]
                    else:
                        it.pop(k, None)
        self.bring("od_mm", "type")

    def _crimped(self, look: dict) -> list:
        """Why no terminal of the plugs takes such a wire."""
        line = lines._Line(self.d, self.s.held, dict({k: self._here_text(self.row)[k] for k in ENDS}, id=self.rid, kind="loose", **look), self.s.library)
        line.reasons = []
        for end, here in zip(ENDS, self.here):
            style = self.s.library.known.get(str((self.d.connectors.get(here["plug"]) or {}).get("style") or ""))
            line.ends[end]["_found"] = [style] if style else []
        line.crimped()
        return line.reasons

    def _type(self, kind: str) -> None:
        """The type of a coax, or the part a finished cable is."""
        want, was = str(self.said.get("type") or ""), str(self.row.get("type") or "")
        has = {c: str(self.d.cables[c].get("type") or "") for c in self._coaxes()} if kind == "coax" else {i: str(self.d.finished[i].get("part") or "") for i in self._finished()}
        ids = [i for i, x in has.items() if key(x) != key(want)]
        if not want or not ids:
            self.quiet.append(("", lambda: self.bring("type")))
            return

        def take() -> None:
            self.edit("type", kind=kind, cables=ids, type=want)
            self.bring("type")
        hand = any(has[i] and key(has[i]) != key(was) for i in ids)
        self.add("type", DIFFERS if key(want) == key(was) else ASKED if hand else OFFERED, "", was, _join(dict.fromkeys(has[i] for i in ids if has[i])), want,
                 _sorted(self.own), "", take, lambda: self.bring("type"))

    # ---- where its wires go ----
    def _where(self) -> tuple:
        """``([board connector, board connector], how)``: the two ends as the list has them now. ``how`` is "" where they are the
        same, ``name`` where only the board has another name for it now, ``list`` where it names others, ``board`` where the board calls another connector what it named, ``hand``
        where a person put the plug elsewhere, ``both`` where a person did and the list names a third, ``unknown`` where
        one cannot be found."""
        row, here, how = self.row, [e["interface"] for e in self.here], set()
        want = [self.s.resolve(self.said.get(end)) for end in ENDS]
        if all(want) and want != here and want == here[::-1]:
            self.said, want = _turned(self.said), want[::-1]
        for i, end in enumerate(ENDS):
            was, now = row.get(end), self.said.get(end)
            if not now or (not want[i] and now == was):
                want[i] = here[i]                       # no word, or a name the board does not have any more
                how |= {"name"} if now and self._here_text(row)[end] != row.get(end) else set()
            elif not want[i]:
                how.add("unknown")
            elif want[i] != here[i]:
                moved = self.s.resolve(was) not in ("", here[i]) and self._replugged(i, was)
                how.add(("hand" if moved else "board") if now == was else "both" if moved else "list")
            elif now != was:
                self.quiet.append(("", lambda end=end: self.bring(end)))
        return want, next((h for h in ("unknown", "both", "list", "board", "hand", "name") if h in how), "")

    def _replugged(self, i: int, text) -> bool:
        """Whether a person put this plug where it is. Else the board gave the name in the list to another connector. A plug,
        and a board connector, is called by the name the board had for it when it was recorded."""
        iid = self.here[i]["interface"]
        return self.s.resolve(text) == self.here[i]["plug"] or bool(re.fullmatch(re.escape(self.s.named(iid)[0]) + r"(-\d+)?", str(iid)))

    def _label(self, end: dict) -> str:
        return str((self.d.connectors.get(end["plug"]) or {}).get("label") or "")

    def _relabelled(self, old: dict, interface: str) -> tuple:
        """A plug that goes along keeps its name, which says where it was. So it is labelled with where it goes, unless a person
        gave it a label: ``(what the edit has of it, what is said of it)``."""
        has, (name, label) = self._label(old), self.s.named(interface)
        want = "" if old["plug"] == name else label
        ours, keeps = has in ("", self.s.named(old["interface"])[1]), "Its plug keeps its name %s" % old["plug"]
        return {"label": want} if ours and want != has else {}, "" if not want else "%s, and gets the label \"%s\"." % (keeps, want) if ours else "%s and its label." % keeps

    def _here_text(self, row: dict) -> dict:
        """``row`` with its ends where the cable is now, by a name that leads there."""
        out = dict(row)
        for end, here in zip(ENDS, self.here):
            itf = self.d.interfaces.get(here["interface"])
            if itf and self.s.resolve(row.get(end)) != here["interface"]:
                out[end] = "%s.%s" % (itf["_device"], itf.get("ref") or itf["id"])
        return out

    def _wanted(self, line, ends: list) -> list:
        """The wires a line would have: each with its board pins, its harness pins, their nets and what the boards say of them."""
        out = []
        for w in line.wires:
            on = (w["from"], w["to"])
            pins = [self.s.pins(e["interface"]).get(p) or {} for e, p in zip(ends, on)]
            out.append({"on": on, "pins": pins, "nets": tuple(str(p.get("net") or "") for p in pins),
                        "keys": tuple("%s.%s" % (e["plug"] or "+" + e["interface"], e["pins"].get(p, p)) for e, p in zip(ends, on))})
        return out

    def _match(self, wanted: list, ends: list) -> dict:
        """``{index of a wire: what is wanted of it}``."""
        made = [(tuple(self._board(k, e) or k for k, e in zip(w["was"], self.here)), w["nets"]) for w in self.wires]
        found = recognise(made, [(x["on"], x["nets"]) for x in wanted], [a["interface"] == b["interface"] for a, b in zip(ends, self.here)])
        return {i: wanted[j] for i, j in found.items()}

    def _put(self, w: dict, x: dict) -> None:
        """The record of a wire says what the list wants of it now."""
        w["rec"].update({"from": x["keys"][0], "to": x["keys"][1], "nets": list(x["nets"])})

    def _drop(self, w: dict) -> None:
        self.row["made"]["wires"] = [r for r in self.row["made"]["wires"] if r is not w["rec"]]

    def _move(self, w: dict, x: dict) -> None:
        if w["at"] != x["keys"]:
            a, b = x["keys"][::-1 if w["turned"] else 1]
            self.edit("pins", wire=w["id"], **{"from": a, "to": b})
        self._put(w, x)

    def _new(self, x: dict, instead: dict | None = None) -> None:
        """A wire that is not there: with the look of the line, on the way the others of its cable take."""
        like = next((w["now"] for w in self.alive if w["now"].get("_via") and tuple(self.s.ways[w["id"]]) in self.ways), None)
        wire, rec = self.s.maker.wire(x["keys"], x["pins"], self.row, list(like["_via"]) if like else None)
        made = self.row["made"]
        made["wires"] = [rec if r is instead else r for r in made["wires"]] if instead else [*made["wires"], rec]
        self.edit("add", line=self.rid, new=wire)

    def places_said(self) -> None:
        """What the list says of the pins, and what was settled of them, once nothing is open of the wires."""
        for k in ("pins", "settled"):
            if not self.said.get(k):
                self.row.pop(k, None)
        self.bring("pins", "settled")

    def _places(self) -> None:
        """The wires of a cable whose ends are where they were."""
        line = lines._Line(self.d, self.s.held, self._here_text(self.said), self.s.library)
        line.reasons = []
        line.nets()
        wanted, unsure = self._wanted(line, self.here), bool(line.reasons)
        match = self._match(wanted, self.here)
        quiet = lambda do: self.quiet.append(("wires", do))        # noqa: E731
        for i, w in enumerate(self.wires):
            x = match.get(i)
            if x and w["now"]:
                self._pinned(w, x, quiet)
            elif x:
                self.add("wire-out", DIFFERS, w["id"], self._text(w["was"], w["nets"]), "", self._text(x["keys"], x["nets"]), [w["id"]], "",
                         lambda w=w, x=x: self._new(x, w["rec"]), None, {"+" + w["id"]: x["keys"]})
            elif not unsure:
                self._wire_gone(w, quiet)
        for x in wanted:
            if any(x is y for y in match.values()):
                continue
            there = next((w for w in self.d.wires if {w["_from"]["key"], w["_to"]["key"]} == set(x["keys"]) and w["id"] not in self.s.recorded), None)
            if there:                                   # a person has put it in already
                rec = dict({"id": there["id"], "from": x["keys"][0], "to": x["keys"][1], "nets": list(x["nets"])}, **{k: there[k] for k in ("awg", "mm2", "color") if there.get(k) not in (None, "")})
                quiet(lambda rec=rec: self.row["made"]["wires"].append(rec))
                continue
            self.add("wire-new", OFFERED, "-".join(x["on"]), list_=self._text(x["keys"], x["nets"]), take=lambda x=x: self._new(x), to={"+%s:%s" % (self.rid, "-".join(x["on"])): x["keys"]})
        if unsure:
            self.add("pins", WAITS, message=" ".join(dict.fromkeys(r["message"] for r in line.reasons)))
            self.open = line.told()

    def _pinned(self, w: dict, x: dict, quiet) -> None:
        """A wire the list wants too: on the pins it is on, or on others, or by another name."""
        was, now, want, put = w["was"], w["at"], x["keys"], lambda: self._put(w, x)
        if now != want:
            self.add("moved", DIFFERS if was == want else OFFERED if was == now else ASKED, w["id"], *(self._text(k, x["nets"]) for k in (was, now, want)), [w["id"]], "",
                     lambda: self._move(w, x), put, {w["id"]: want})
            return
        made, here, name = self._signal(w["nets"], was), str(w["now"].get("signal") or ""), signal(x["pins"])
        if name in ("", made, here):
            quiet(put)
            return

        def take() -> None:
            self.edit("wire", wires=[w["id"]], set={"signal": name})
            put()
        self.add("named", OFFERED if made == here else ASKED, w["id"], made, here, name, [w["id"]], "", take, put)

    def _wire_gone(self, w: dict, quiet) -> None:
        """A wire nothing wants any more. One a person took out too is only forgotten."""
        if not w["now"]:
            quiet(lambda: self._drop(w))
            return
        hand = self._by_hand(w) + ["its pins"] * (w["at"] != w["was"])

        def take() -> None:
            self._remove([w["id"]])
            self._drop(w)
        self.add("wire-gone", ASKED if hand else OFFERED, w["id"], self._text(w["was"], w["nets"]), self._text(w["at"], w["nets"]), "", [w["id"]],
                 "Changed here: %s." % _join(hand) if hand else "", take, lambda: self._drop(w), {w["id"]: None})

    # ---- another connector ----
    def _elsewhere(self, want: list, how: str) -> None:
        """The cable at another board connector: its plug goes there with all it is, where nothing else is on it, or else its
        wires and its run go to the plug that is there."""
        texts = [self._ends_text(x) for x in (self.row, self._here_text(self.row), self.said)]
        hint = "What was %s is %s on the board now, and another connector has its name. Which of them is the cable for?" % (texts[0], texts[1]) if how == "board" else ""
        if how == "name":
            self.add("ends", DIFFERS, "", *texts, message="The board has another name for it now. Give the file of the board too if the list means another connector.")
            return
        line = self._judged(self.said)
        waits = lambda why: self.add("ends", WAITS, "", *texts, _sorted(self.own), " ".join(x for x in (hint, *why) if x))          # noqa: E731
        if line.reasons:
            self.open = line.told()
            waits(dict.fromkeys(r["message"] for r in line.reasons))
            return
        there, plans = [e if i == e["interface"] else self.s.end(i, self.s.library.plugs.get(i, "")) for i, e in zip(want, self.here)], []
        for i, (old, new) in enumerate(zip(self.here, there)):
            if old["interface"] == new["interface"]:
                continue
            alone = bool(old["plug"]) and self.s.used.get(old["plug"], set()) <= self.own and old["plug"] not in self.s.kept
            runs = _sorted({way[0] if old["plug"] in self.s.runs[way[0]]["between"] else way[-1] for way in self.ways})
            if alone and not new["plug"]:
                new["plug"] = old["plug"]
                plans.append((i, "replace", runs, old, alone))
                continue
            others = _sorted({w for r in runs for w in self.s.load[r]} - self.own)
            if others or not runs:
                waits(["%s %s through its last run too: lead the cable by hand." % (_join(others, 6), "goes" if len(others) == 1 else "go") if others
                       else "None of its wires goes from plug to plug: lead the cable by hand."])
                return
            plans.append((i, "lead", runs, old, alone))
        wanted = self._wanted(line, there)
        match = self._match(wanted, there)
        out = [w for i, w in enumerate(self.wires) if w["now"] and i not in match]
        new = [x for x in wanted if all(x is not y for y in match.values())]
        hand = [w["id"] for i, w in enumerate(self.wires) if i in match and w["now"] and w["at"] != w["was"]]
        fitted = [w["id"] for i, _do, _runs, old, _alone in plans for n, w in enumerate(self.wires) if n in match and w["now"] and str(line.ends[ENDS[i]]["housing"]) != str(
            self.d.connectors[old["plug"]].get("style") or "") and w["now"].get("%s_terminal" % ENDS[1 - i if w["turned"] else i])] if all(p[3]["plug"] for p in plans) else []
        said = [hint, "No place there, and gone then: %s." % _join(["%s %s" % (w["id"], base(next((n for n in w["nets"] if n), ""))) for w in out]) if out else "",
                "New there: %s." % _join(["%s %s" % ("-".join(x["on"]), base(next((n for n in x["nets"] if n), ""))) for x in new]) if new else "",
                *(self._relabelled(old, want[i])[1] for i, do, _runs, old, _alone in plans if do == "replace"),
                "The pins of %s were changed here." % _join(hand) if hand else "", "The terminal chosen here for %s is not for the housing there." % _join(fitted) if fitted else ""]

        def take() -> None:
            if out:
                self._remove([w["id"] for w in out])
            left = []
            for i, do, runs, old, alone in plans:
                sid, rec = str(line.ends[ENDS[i]]["housing"]), dict(self.row["made"]["ends"][i])
                if do == "replace":
                    go = {w["at"][i].rpartition(".")[2]: match[n]["keys"][i].rpartition(".")[2] for n, w in enumerate(self.wires) if n in match and w["now"]}
                    self.edit("replace", connector=old["plug"], style=self.s.maker.model(sid), map=go, interface=want[i], pins=dict(there[i]["pins"]),
                              **self._relabelled(old, want[i])[0])
                    to = old["plug"]
                else:
                    to = self.s.maker.plug({"interface": want[i], "housing": sid})
                    for x in wanted:
                        x["keys"] = tuple("%s.%s" % (to, k.rpartition(".")[2]) if n == i else k for n, k in enumerate(x["keys"]))
                    self.edit("lead", runs=runs, **{"from": old["plug"], "to": to})
                    left += [old["plug"]] * alone
                self.row["made"]["ends"][i] = dict(rec, connector=to, style=sid)
            self.bring(*ENDS)
            self.places_said()
            for i, w in enumerate(self.wires):
                if i not in match:
                    self._drop(w)
                elif w["now"]:
                    self._move(w, match[i])
                else:                                   # one a person took out stays out
                    self._put(w, match[i])
            for x in new:
                self._new(x)
            if left:
                self._remove([], connectors=left)
            self.s.led = True
        to = {w["id"]: match[i]["keys"] if i in match else None for i, w in enumerate(self.wires) if w["now"]}
        to.update({"+%s:%s" % (self.rid, "-".join(x["on"])): x["keys"] for x in new})
        self.add("ends", {"board": ASKED, "both": ASKED, "hand": DIFFERS}.get(how, ASKED if out or hand or fitted else OFFERED), "", *texts, _sorted(self.own), " ".join(x for x in said if x), take,
                 (lambda: self.bring(*ENDS)) if how in ("both", "list") else None, to)
