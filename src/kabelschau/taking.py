"""A list of connections and its boards taken into a design: the rows kept in its section ``connections``, and each board
the list names recorded with all its connectors and their pins, used or not (docs/harnesses-from-a-list.md).

What of the list is certain and what waits is worked out from the design by lines.py, each time it is asked for. The
certain lines are made into cables only where that is asked for (making.py), and what a person settled of one that waits
is kept with its row.

    take(doc, spec, boards, styles, data)     the design with the list and its boards, and what the lines are then
    read(...)                                 the same without the design: a look at what taking it would give
    compare(...)                              that, and what has changed for the lines something is made of (remaking.py)
    change(...)                               the design with those of the changes that were chosen, as far as it is not for the editor
"""
from __future__ import annotations

import copy

from . import connections, lines, making, remaking
from .boards import _natural
from .cells import DASH, gauge, issue, key
from .design import Design
from .formats import format_version
from .kicad import _files, _free, _id, _snapshot, combine
from .kicad import compare as compare_boards
from .making import FIELDS, Refused
from .names import join as _join
from .values import _number


# ---- the choices ---------------------------------------------------------------------------------------------

def _called(board: dict) -> str:
    """The file a board is known by: that of the board, not of a netlist beside it."""
    return str((board.get("source") or {}).get("file") or board.get("name") or "")


def _stems(board: dict) -> set:
    """What a board is called, to compare with a name in the list: its files without their ending, its name and title."""
    said = {f.rsplit("/", 1)[-1].rsplit("\\", 1)[-1].rsplit(".", 1)[0] for f in _files(board)} | {str(board.get(k) or "") for k in ("name", "title")}
    return {key(s) for s in said} - {""}


def _insulation(given) -> dict:
    """``{"28 AWG": 0.95 or None}`` of what was given for each size of wire; None takes it away."""
    out = {}
    if not isinstance(given or {}, dict):
        raise Refused("bad-choice", "The diameters over the insulation are given by size of the wire, such as 28 AWG: 0.95.")
    for text, od in (given or {}).items():
        size, why = gauge(str(text))
        if why or not (od is None or (_number(od) and od <= connections.MAX_OD_MM)):
            raise Refused("bad-choice", "%s: %s is no size of a wire with a diameter over its insulation in mm." % (text, od))
        out[connections.size(size)] = od
    return out


def _tie(name: str, given, boards: list, devices: dict):
    """What a name in the list was said to be: ``("board", board)``, ``("device", id)``, or ``("", None)`` for no file."""
    if given in (None, ""):
        return "", None
    if isinstance(given, dict) and str(given.get("device") or "") in devices:
        return "device", str(given["device"])
    if isinstance(given, str):
        found = [b for b in boards if given in _files(b) | {_called(b)}]
        if len(found) == 1:
            return "board", found[0]
        if found:
            raise Refused("bad-choice", "%d of the files are called %s: give them names of their own." % (len(found), given))
    raise Refused("bad-choice", "%s is to be %s, which is neither a file that was given nor a board of the design." % (
        name, given.get("device") if isinstance(given, dict) else given))


# ---- the rows ------------------------------------------------------------------------------------------------

def _said(row: dict) -> dict:
    return {k: row[k] for k in FIELDS if row.get(k) not in (None, "", {})}


def _settle(rows: list, given, made: dict | None) -> None:
    """Puts what a person settled into the rows: ``{"K08": {pins, from, to}}``, each of them where it is given, and None
    for a line where nothing is to be settled any more. For a line that is made it goes into ``made``: it is for the comparison,
    and there is none without it."""
    if not isinstance(given or {}, dict):
        raise Refused("bad-choice", "What is settled is given by the id of the line.")
    for rid, said in (given or {}).items():
        mine = [r for r in rows if str(r.get("id") or "") == str(rid)]
        if len(mine) != 1:
            raise Refused("bad-choice", "The list has %s, so nothing can be settled of it." % ("no line %s" % rid if not mine else "%d lines %s" % (len(mine), rid)))
        if connections.is_made(mine[0]) and made is None:
            raise Refused("line-made", "%s is made already: change its cable in the harness." % rid)
        if said is not None and (not isinstance(said, dict) or set(said) - set(connections.SETTLED) or any(v is not None and not isinstance(v, str) for v in said.values())):
            raise Refused("bad-choice", "What is settled of %s are its pins, such as 1-4, 2-3, and the connector model at each end, by its id." % rid)
        said = {k: said[k].strip() for k in connections.SETTLED if (said or {}).get(k) and said[k].strip()}
        why = connections.pairs(said["pins"])[1] if "pins" in said else ""
        if why:
            raise Refused("bad-choice", "%s: %s." % (rid, why))
        if connections.is_made(mine[0]):
            made[str(rid)] = said
            continue
        mine[0].pop("settled", None)
        if said:
            mine[0]["settled"] = said


def _wanted(given, found: list) -> list:
    """The places of the lines to make: ``True`` for all that are certain, or a list of ids."""
    if given in (None, False):
        return []
    if given is True:
        return [i for i, x in enumerate(found) if x["state"] == lines.CERTAIN]
    if not isinstance(given, list):
        raise Refused("bad-choice", "What to make is true for every line that is certain, or a list of ids.")
    at = {x["id"]: i for i, x in enumerate(found) if x["id"]}
    out = []
    for rid in dict.fromkeys(str(x) for x in given):
        if rid not in at:
            raise Refused("bad-choice", "The list has no line %s." % rid)
        line = found[at[rid]]
        if line["state"] == lines.MADE:
            raise Refused("line-made", "%s is made already." % rid)
        if line["state"] != lines.CERTAIN:
            raise Refused("line-waits", "%s waits, so it cannot be made yet. %s" % (rid, line["reasons"][0]["message"]))
        out.append(at[rid])
    return sorted(out)


def _merge(held: list, fresh: list, remove, lapsed: list, again: dict) -> list:
    """The rows of a design (``held``) with those of a list read again (``fresh``, as connections.read gives them):
    ``[(row, change, line)]``. A row is known again by its id; one the list no longer has stays until ``remove`` names it.
    A row something was made of is left as it is. ``change`` is ``new``, ``changed``, ``same``, ``gone`` or ``kept`` (made,
    and the list says something else now), ``line`` the line of the file, 0 for a row that is not in it. ``lapsed`` gets the
    ids of rows whose ends or pins are others now, so that what was settled of them went, and ``again`` what the list says now of
    those something was made of, by their id."""
    old: dict = {}
    for r in held:
        old.setdefault(str(r.get("id") or ""), []).append(r)
    out, seen = [], set()
    for it in fresh:
        r, line = it["row"], it["line"]
        rid = str(r.get("id") or "")
        before = old.get(rid, []) if rid else []
        if any(connections.is_made(b) for b in before):         # made of the list as it was: another step brings it up to date
            again.setdefault(rid, []).append(r)
            out += [(b, "same" if _said(b) == _said(r) else "kept", line) for b in before if rid not in seen]
        else:
            b = before[0] if len(before) == 1 and rid not in seen else {}
            if b.get("settled") and any(b.get(k) != r.get(k) for k in ("from", "to", "pins")):      # it was said of other ends
                b = {k: v for k, v in b.items() if k != "settled"}
                lapsed.append(rid)
            out.append((dict(r, **{k: v for k, v in b.items() if k not in FIELDS}),
                        "new" if not before else "same" if any(_said(x) == _said(r) for x in before) else "changed", line))
        seen.add(rid)
    for r in held:
        rid = str(r.get("id") or "")
        made = connections.is_made(r)
        if (rid and rid in seen) or (not made and (not rid or rid in remove)):      # one without an id cannot be known again
            continue
        out.append((r, "gone", 0))
    return out


# ---- the boards ----------------------------------------------------------------------------------------------

class _Recorder:
    """Puts boards into the document that is being made."""

    def __init__(self, doc: dict, styles):
        self.doc, self.styles = doc, styles
        self.devices = {str(d["id"]): d for d in doc.get("devices") or [] if isinstance(d, dict) and d.get("id") not in (None, "")}
        self.bound = {str(b.get("interface")) for b in doc.get("bindings") or [] if isinstance(b, dict)}
        self.ids = {str(i.get("id")) for d in self.devices for i in self.held(d)}

    def held(self, did: str) -> list:
        return [i for i in self.devices[did].get("interfaces") or [] if isinstance(i, dict)]

    def filed(self, did: str) -> bool:
        return bool(self.devices[did].get("source")) or any(i.get("pins") for i in self.held(did))

    def new(self, name: str) -> str:
        did = _free(_id(name, "BOARD"), self.devices)
        dev = {"id": did} if did == name else {"id": did, "name": name}
        self.doc.setdefault("devices", []).append(dev)
        self.devices[did] = dev
        return did

    def _iid(self, did: str, ref: str) -> str:
        iid = _free(_id("%s-%s" % (did, ref), "IF"), self.ids)
        self.ids.add(iid)
        return iid

    def _put(self, did: str, interfaces: list) -> None:
        dev = self.devices[did]
        dev.pop("interfaces", None)                     # last in the file
        dev["interfaces"] = interfaces

    def name_only(self, did: str, refs: list) -> None:
        """A board without a file: the connectors the list names, with nothing known of their pins."""
        keep = [i for i in self.held(did) if str(i.get("id")) in self.bound or i.get("pins") or str(i.get("ref")) in refs]
        self._put(did, keep)
        for ref in refs:
            if all(str(i.get("ref")) != ref for i in keep):
                keep.append({"id": self._iid(did, ref), "ref": ref})

    def record(self, did: str, board: dict, refs: list) -> int:
        """All connectors of a board, and any other part the list names: how many were not recorded with their pins yet."""
        before = self.held(did)
        out = [i for i in before if i.get("pins") or str(i.get("id")) in self.bound]
        there, n = [str(i.get("ref")) for i in out], 0
        self._put(did, out)
        for part in sorted((p for p in board["parts"] if p.get("pins") and (p.get("connector") or p["ref"] in refs)), key=lambda p: _natural(p["ref"])):
            if part["ref"] in there:
                continue
            was = next((str(i["id"]) for i in before if str(i.get("ref")) == part["ref"] and i.get("id") and i not in out), None)
            out.append(_snapshot(part, was if was and all(str(i.get("id")) != was for i in out) else self._iid(did, part["ref"]), board))
            n += 1
        dev = self.devices[did]
        if not dev.get("source"):
            interfaces = dev.pop("interfaces")
            dev["source"] = dict(board.get("source") or {})
            if board.get("sources"):
                dev["sources"] = [dict(s) for s in board["sources"]]
            dev["interfaces"] = interfaces
        return n

    def forget(self, dids) -> list:
        """Boards that are only known by a name the list no longer has: they go, and it is said which."""
        gone = [d for d in dids if d in self.devices and not self.filed(d) and all(str(i.get("id")) not in self.bound for i in self.held(d))]
        self.doc["devices"] = [d for d in self.doc.get("devices") or [] if not (isinstance(d, dict) and str(d.get("id")) in gone)]
        for d in gone:
            del self.devices[d]
        return gone

    def differ(self, ties: list) -> set:
        """Which boards the design has recorded are not as their files, ``[(id, board)]``, have them now. Taking the
        differences is Update from boards."""
        ties = [(did, board) for did, board in ties if did and self.filed(did)]
        if not ties:
            return set()
        boards = list({id(b): b for _, b in ties}.values())
        at = {did: next(i for i, b in enumerate(boards) if b is board) for did, board in ties}
        found = compare_boards(self.doc, boards, {"devices": {d: at.get(d) for d in self.devices}}, self.styles)
        return {c["device"] for c in found["changes"]} | {i["device"] for i in found["interfaces"] if i["status"] == "choose"}


def _named(rows: list) -> dict:
    """The boards rows name, each with the connectors they name on it."""
    out: dict = {}
    for r in rows:
        for end in lines.ENDS:
            board, ref = connections.split_end(r.get(end))
            if board:
                refs = out.setdefault(board, [])
                if ref and ref not in refs:
                    refs.append(ref)
    return out


def _boards(rec: _Recorder, held: dict, rows: list, boards: list, ties: dict) -> list:
    """Records each board the rows name, and says what became of it."""
    named = _named(rows)
    for name in ties:
        if name not in named:
            raise Refused("bad-choice", "The list names no board %s." % name)
    out, ids = [], held.setdefault("boards", {})
    tied = {name: _tie(name, ties.get(name), boards, rec.devices) for name in named}
    known = {name: lines.device_of(rec, held, name) for name in named}
    differ = rec.differ([(known[name], given) for name, (what, given) in tied.items() if what == "board"])
    for name in sorted(named, key=_natural):
        refs, did, (what, given) = sorted(named[name], key=_natural), known[name], tied[name]
        alike = [_called(b) for b in boards if key(name) in _stems(b)]
        said = {"name": name, "device": "", "file": "", "proposed": alike[0] if len(alike) == 1 else "", "state": "no-file", "connectors": 0, "message": ""}
        if what == "device":
            did = given
        elif not did:
            did = rec.new(name)
        if what == "board":
            if did in differ:
                said.update(state="differs", message="%s is not as the design recorded %s. It stays as it is: take the differences with "
                                                     "Update from boards, then read the list again." % (_called(given), did))
            else:
                was, n = rec.filed(did), rec.record(did, given, refs)
                said.update(state="known" if was and not n else "added" if was else "new", message="" if not was or not n else
                            "%d more connector%s of it %s recorded." % (n, "" if n == 1 else "s", "is" if n == 1 else "are"))
        elif rec.filed(did):
            said["state"] = "known"
        else:
            rec.name_only(did, refs)
            said["message"] = "No file is given for it, so its pins are not known and its lines wait."
        said.update(device=did, connectors=len(rec.held(did)), file=str((rec.devices[did].get("source") or {}).get("file") or ""))
        if lines.device_of(rec, {}, name) == did:
            ids.pop(name, None)
        else:
            ids[name] = did
        out.append(said)
    for name in [n for n in ids if n not in named]:         # tied for lines that are gone
        del ids[name]
    return out


# ---- all of it -----------------------------------------------------------------------------------------------

def _start(doc, spec) -> tuple:
    if not isinstance(doc, dict) or not isinstance(spec, dict):
        raise Refused("bad-choice", "Give the design, and what is known of the list.")
    faults = Design(doc).faults
    if faults:
        raise Refused("design-errors", "The design has %d error%s: put %s right first. The first is: %s" % (
            len(faults), "" if len(faults) == 1 else "s", "it" if len(faults) == 1 else "them", faults[0].message))
    bad = [m for w, m in connections.problems(doc) if w == "connections"]
    if bad:
        raise Refused("bad-connections", "The list the design has cannot be read: %s." % bad[0])
    ties, remove = spec.get("ties") or {}, spec.get("remove") or []
    if not isinstance(ties, dict) or not isinstance(remove, list):
        raise Refused("bad-choice", "ties says for each board of the list which file it is, and remove is a list of ids.")
    return {str(k): v for k, v in ties.items()}, {str(r) for r in remove}


def _checked(new: dict) -> Design:
    new["kabelschau"] = format_version(new)
    design = Design(new)
    if design.faults:
        raise Refused("invalid-result", "Taking the list would leave the design failing its checks: %s Please report this." % design.faults[0].message)
    return design


def _listed(judged: list, rows: list) -> list:
    """The lines, with what each is against the list before, and its line in the file."""
    return [dict(line, change=change, line=n) for line, (_row, change, n) in zip(judged, rows)]


def _against(doc: dict, spec: dict, boards, styles, data, new: dict, out: dict, said: dict, settled: dict):
    """The comparison of what is made with the list, put into ``out``."""
    again = remaking.Again(Design(new), new["connections"], doc.get("connections"), styles, said, settled, [x for x in out["lines"] if x["state"] != lines.MADE])
    asked = {k: v for k, v in spec.items() if k not in ("make", "choose", "token", "last")}
    files = [{"name": b.get("name"), "title": b.get("title"), "sources": [b.get("source"), *(b.get("sources") or [])]} for b in boards]
    at = {x["id"]: {k: x[k] for k in ("change", "line")} for x in out["lines"]}
    out.update(changes=again.told(), open=[dict(x, **at[x["id"]]) for x in again.open], token=again.token(doc, asked, data, files, out["lines"]))
    return again


def take(doc: dict, spec: dict, boards=(), styles=(), data=None) -> dict:
    """``{list, boards, sizes, lines, gone, made, format, document, issues}``: the design with a list of connections and its
    boards, as a new document; ``doc`` itself is left as it was.

    ``data``: the list, a CSV file or pasted cells; without it the list the design has is looked at again, with the
    boards and sizes given now. ``spec``: ``name`` of its file; ``delimiter``, ``heading`` and ``columns`` where they
    are not to be found out (connections.read); ``ties``, for each board the list names ``"sensor.kicad_pcb"``, a file of
    ``boards``, ``{"device": "fc"}``, a board the design has, or None for one without a file: one file may be several
    boards; ``insulation``, the diameter over the insulation in mm for every wire of a size (``{"28 AWG": 0.95}``), where
    a line does not give its own; ``remove``, the ids of lines the list no longer has that are to go; ``settle``, what a
    person settled of a line that waits (:func:`_settle`); ``make``, the lines to make into cables, ``True`` for all that
    are certain or a list of ids; ``last``, the highest number an id had that is no longer in the design, by its prefix
    (``{"W": 12}``), so that no new item takes it again; ``renamed``, the lines whose id is another now (``{"K11": "K05"}``);
    ``ways``, the runs each wire went through before the harness was changed for the list, which it is to keep.

    ``list`` is how it was read, None where none was given. ``boards`` says of each name ``{name, device, file, proposed,
    state, connectors, message}``: ``state`` is ``new``, ``known``, ``added`` (more of its connectors), ``differs`` or
    ``no-file``, and ``proposed`` a file given that has the same name. ``lines`` are those of lines.judge, each with its
    ``line`` in the file (0 for none) and its ``change``. ``sizes`` are the wire sizes whose insulation is asked for, or
    given for all of them. ``gone`` are the lines the list no longer has, which stay until ``remove`` names them, and
    ``made`` those that were made now."""
    return _take(doc, spec, boards, styles, data)


def compare(doc: dict, spec: dict, boards=(), styles=(), data=None) -> dict:
    """What :func:`read` gives, and what has changed for the lines that are made: ``{changes, renamed, open, token}``.

    ``changes`` are ``{id, line, what, state, made, design, list, wires, message, options}``, ``made``, ``design`` and ``list`` being the
    three values in words; what they are is in remade.py. ``renamed`` are lines that may only have another id now, ``open``
    the lines with a change that waits for something a person settles, and ``token`` names the comparison."""
    return dict(_take(doc, spec, boards, styles, data, compare=True), document=None)


def change(doc: dict, spec: dict, boards=(), styles=(), data=None) -> dict:
    """What :func:`compare` gives, with the design after the changes chosen: ``choose`` of ``spec`` is ``{id: "take" or
    "keep"}``, or ``True`` for all that is offered, and ``token`` that of the comparison they were chosen from. The rows and their
    records are as they are to be then, and ``edits`` is what the editor has to do to the rest of the design. After that the
    lines ``make`` are to be made, with ``ways`` (:func:`take`)."""
    return _take(doc, spec, boards, styles, data, compare=True, change=True)


def _take(doc: dict, spec: dict, boards, styles, data, compare: bool = False, change: bool = False) -> dict:
    out = {"list": None, "boards": [], "sizes": [], "lines": [], "gone": [], "made": [], "format": None, "document": None, "issues": []}
    if compare:
        out.update(changes=[], renamed=[], open=[], token="")
    if change:
        out.update(edits=[], make=[], ways={})
    issues = out["issues"]
    try:
        ties, remove = _start(doc, spec)
        ods = _insulation(spec.get("insulation"))
        got = combine(list(boards or []))
        issues += got["issues"]
        new = copy.deepcopy(doc)
        held = new.get("connections") if isinstance(new.get("connections"), dict) else {}
        odd = [r for r in held.get("rows") or [] if not isinstance(r, dict)]        # kept, though nobody can read them
        before = connections.rows(new)
        for r in before if compare else ():
            if connections.is_made(r):
                r["made"] = making.readable(r["made"])
        rows = [(r, "", 0) for r in before if connections.is_made(r) or str(r.get("id") or "") not in remove]
        said, settled = {}, {}
        for r in before if data is None else ():
            said.setdefault(str(r.get("id") or ""), []).append(r)
        if data is not None:
            read = connections.read(data, spec.get("delimiter") or "", spec.get("heading"), spec.get("columns"))
            out["list"] = {k: read[k] for k in ("encoding", "delimiter", "heading", "columns", "top")}
            issues += read["issues"]
            if any(i["level"] == "error" for i in read["issues"]):
                return out
            fresh, lapsed = [it["row"] for it in read["rows"]], []
            remaking.rename(before, fresh, spec.get("renamed"))
            rows = _merge(before, read["rows"], remove, lapsed, said)
            if compare:
                out["renamed"] = remaking.renamed(before, fresh)
            if lapsed:
                issues.append(issue("settled-lapsed", "The list has other ends or pins for %s now, so what was settled of %s no longer holds." % (
                    _join(lapsed), "it" if len(lapsed) == 1 else "them"), "warning"))
            held["source"] = {"file": str(spec["name"])} if spec.get("name") else {}
        elif not before:
            raise Refused("no-list", "The design has no list of connections yet, and none was given.")
        lost = [r for r in before if str(r.get("id") or "") in remove and connections.is_made(r)]
        if lost:
            issues.append(issue("line-made", "Something is made of %s, so it stays in the list." % _join([str(r["id"]) for r in lost]), "warning"))
        _settle([r for r, _, _ in rows], spec.get("settle"), settled if compare else None)
        sizes = {k: v for k, v in dict(held.get("insulation") or {}, **ods).items() if v is not None}
        held = dict(held, insulation=sizes, boards=dict(held.get("boards") or {}), rows=[r for r, _, _ in rows] + odd)
        rec = _Recorder(new, styles)
        was = {lines.device_of(rec, held, name) for name in _named(before)} - {""}
        out["boards"] = _boards(rec, held, [r for r, _, _ in rows], got["boards"], ties)
        gone = rec.forget(was - {b["device"] for b in out["boards"]})
        if gone:
            issues.append(issue("board-forgotten", "The list no longer names %s, and nothing but the name was known of %s: taken out of the design." % (
                _join(sorted(gone, key=_natural)), "it" if len(gone) == 1 else "them"), "warning"))
        used = {b["file"] for b in out["boards"]} | {str(v) for v in ties.values() if isinstance(v, str)}
        for b in got["boards"]:
            if not used & (_files(b) | {_called(b)}):
                issues.append(issue("board-not-used", "%s is given, and no board of the list is said to be it." % _called(b), "warning"))
        order = ("source", "boards", "insulation", "rows")
        new["connections"] = dict({k: held[k] for k in order if held.get(k) or k == "rows"}, **{k: v for k, v in held.items() if k not in order})
        if spec.get("ways"):
            making.hold(new, spec["ways"])
        design = _checked(new)
        out["lines"] = _listed(lines.judge(design, new, styles), rows)
        again = _against(doc, spec, got["boards"], styles, data, new, out, said, settled) if compare else None
        wanted = _wanted(spec.get("make"), out["lines"]) if change or not compare else []
        if change:
            if spec.get("token") != out["token"]:
                raise Refused("stale-comparison", "The design, the list or the boards are not what was compared, so nothing was changed: compare them again.")
            again.carry_out(new, again.chosen(spec.get("choose")), styles, spec.get("last"))
            out.update(edits=again.edits, make=[out["lines"][i]["id"] for i in wanted] + again.anew, ways=again.ways if again.led else {})
        elif wanted:
            making.make(new, [(rows[i][0], out["lines"][i]) for i in wanted], styles, spec.get("last"))
            out["made"] = [out["lines"][i]["id"] for i in wanted]
            # which connectors are on a finished cable is written by the editor, with the cable (web/src/made.ts)
            bought = {e["connector"] for i in wanted if rows[i][0].get("kind") == "finished" for e in rows[i][0]["made"]["ends"]}
            out["lines"] = _listed(lines.judge(_checked(new), new, styles, bought), rows)
        out["gone"] = [x["id"] for x in out["lines"] if x["change"] == "gone"]
        asked = {r["size"] for x in out["lines"] for r in x["reasons"] if r["code"] == "insulation-missing"} | set(sizes) | (again.sizes if again else set())
        out["sizes"] = [{"size": s, "od_mm": sizes.get(s)} for s in sorted(asked, key=_natural)]
        out.update(document=new, format="kabelschau-%d" % new["kabelschau"])
    except Refused as e:
        issues.append(e.issue)
    return out


def read(doc: dict, spec: dict, boards=(), styles=(), data=None) -> dict:
    """What :func:`take` would give, without the design."""
    return dict(take(doc, spec, boards, styles, data), document=None)
