"""Wires twisted together.

``wires[].twist`` names the group a wire is twisted in: loose wires, or cores of one cable, so that a cable may hold
several pairs. ``twists: [{id, pitch_mm, pair}]`` has what else is known of a group: ``pitch_mm``, the length of one full
turn (the lay), and ``pair``, that its two wires are a differential pair. A group with neither needs no entry there.
A cable whose cores are all twisted together, or that is one pair, says so itself (``twisted``, ``pair``).

Loose wires that are twisted are cut longer than their run (:func:`take_up`). What the rules find (:func:`findings`) is
about the way the wires of a group take, and about the differential pairs, however these are known (:func:`pairs`).
"""
from __future__ import annotations

from math import pi, sin, sqrt

from .checks import _model_name
from .coax import is_coax
from .erc import _evidence, circuits, POLARITIES
from .findings import finding, PAIR_LENGTH, PAIR_NOT_TWISTED, TWIST_APART
from .names import base, half, join
from .problems import need
from .values import _fmt_len, _num, _number


def of(w: dict) -> str:
    """The id of the group a wire is twisted in, "" for none."""
    return str("" if w.get("twist") is None else w["twist"]).strip()


def _cable(design, w: dict) -> str:
    """The cable of ``cables`` a wire is a core of, "" for a loose one (which may name the run it was listed with)."""
    name = str(w.get("cable") or "")
    return name if name in design.cables else ""


def parse(design, raw: list) -> dict:
    """``{id: {id, pitch_mm, pair, wires, ods}}`` of every group, in the order the wires name them. ``pitch_mm`` is None where it
    is not given, and so is each diameter over the insulation in ``ods``: an estimate would not do. An entry of ``twists`` that no wire names is reported and left out."""
    said: dict = {}
    for it in raw:
        tid = str(it.get("id") or "").strip()
        if not tid:
            design._issue("error", "missing-id", "twists", "a twist has no id")
        elif tid in said:
            design._issue("error", "duplicate-id", tid, "duplicate twist id")
        else:
            said[tid] = it
    out: dict = {}
    for w in design.wires:
        tid = of(w)
        if not tid:
            continue
        if tid not in out:
            it = said.get(tid, {})
            out[tid] = {"id": tid, "pitch_mm": _pitch(design, tid, it.get("pitch_mm")), "pair": bool(it.get("pair")), "wires": [], "ods": []}
        out[tid]["wires"].append(w["id"])
        out[tid]["ods"].append(_number(w.get("od_mm")))
    for tid in said:
        if tid not in out:
            design._issue("warning", "idle-twist", tid, "no wire is in this twist")
    return out


def _pitch(design, tid: str, v) -> float | None:
    if v in (None, ""):
        return None
    if not _num(v):
        design._issue("error", "bad-twist", tid, "pitch_mm is the length of one turn, a number above 0 (found %r)" % (v,),
                      [need("twist", tid, "pitch_mm")])
        return None
    return float(v)


def check(design) -> None:
    """Whether the wires of each group can be twisted together at all."""
    by_id = {w["id"]: w for w in design.wires}
    for tid, t in design.twists.items():
        wires = [by_id[i] for i in t["wires"]]
        cables = {_cable(design, w) for w in wires}
        if len(wires) < 2:
            design._issue("warning", "idle-twist", tid, "only %s is in this twist: it takes two wires" % wires[0]["id"])
        elif len(cables) > 1:
            design._issue("error", "bad-twist", tid, "%s are not in one cable, so they cannot be twisted together" % join(t["wires"], 8))
        elif t["pair"] and len(wires) != 2:
            design._issue("error", "bad-twist", tid, "it is a differential pair and has %d wires (%s): a pair has two"
                          % (len(wires), join(t["wires"], 8)))


def rows(design) -> list:
    """One row for each group: ``[{twist, wires, pair, pitch_mm, cable, take_up_percent}]``, the last None where it is not known."""
    cable, out = {w["id"]: _cable(design, w) for w in design.wires}, []         # one named after a run is a loose wire
    for t in design.twists.values():
        more = take_up(design, t)
        out.append({"twist": t["id"], "wires": list(t["wires"]), "pair": t["pair"], "pitch_mm": t["pitch_mm"], "cable": cable[t["wires"][0]],
                    "take_up_percent": None if more is None else _fmt_len(round((more - 1) * 100, 3))})
    return out


# ---- what the turns take up ----------------------------------------------------------------------------

def take_up(design, t: dict) -> float | None:
    """How many times as long as its run each wire of a group is: ``sqrt(1 + (pi * d / pitch)^2)``. In one turn a wire goes
    once round a circle of the diameter ``d`` while it goes on by the pitch. Unrolled, that is the long side of a right
    triangle whose other two are ``pi * d`` and the pitch.

    ``d`` is the circle the centres of the wires run on: of two that touch, one diameter over the insulation; of ``n``
    that lie touching in a ring, ``od / sin(pi / n)``, which is the same for two. ``od`` is the mean of the group, so that
    both wires of a pair get the same. 1 for the cores of a cable, which is cut whole. None where it is not known: the pitch
    or a diameter is not given."""
    kinds = {design.wire_classes()[i] for i in t["wires"]}
    if "loose" not in kinds:
        return 1.0
    if len(kinds) > 1 or len(t["wires"]) < 2 or t["pitch_mm"] is None or None in t["ods"]:
        return None
    n = len(t["ods"])
    return sqrt(1 + (pi * (sum(t["ods"]) / n) / sin(pi / n) / t["pitch_mm"]) ** 2)


def laid(design, w: dict, run: float) -> float:
    """The length of a wire along a ``run``, with what its turns take up where that is known."""
    t = design.twists.get(of(w))
    return run * ((take_up(design, t) if t else None) or 1)


# ---- the differential pairs ----------------------------------------------------------------------------

def _said(design) -> tuple:
    """What makes a wire half of a pair: ``(declared, named)``, each ``{wire id: {(which pair, which half): evidence}}``. What
    is declared about a pin (``pair``, ``polarity``: erc.py) and what a wire, a board or a connector model calls a net holds
    for every wire on that net. The signal of the wire itself comes first."""
    declared, named = {}, {}
    signal = {w["id"]: str(w.get("signal") or "").strip() for w in design.wires}
    for c in circuits(design):
        on: dict = {}
        for e in c["pins"]:
            on.setdefault(e["on"], []).append(e)
        for net in c["nets"]:
            pins, says, own = on.get(net["name"], []), {}, {}
            for e in pins:
                if e["polarity"]:
                    which = ("declared", e["device"], e["device"] or e["ref"], e["pair"]), POLARITIES.index(e["polarity"])
                    for w in net["wires"]:
                        declared.setdefault(w, {}).setdefault(which, dict(_evidence(design, e), basis="declared"))
            if any(e["role"] in ("supply-out", "supply-in", "ground", "nc") for e in pins):
                continue                            # whatever it is called
            for w in net["wires"]:
                which = half(signal[w])
                if which:
                    own[w] = {which: {"basis": "signal", "wire": w, "name": base(signal[w]), "net": signal[w]}}
                    says.setdefault(which, own[w][which])
            for e in pins:
                name = e["net"] if e["interface"] is not None else _model_name(design, e["ref"], e["pin"])
                which = None if (e["record"] or {}).get("auto") else half(name)
                if which and e["interface"] is not None:
                    ev = _evidence(design, e)
                    says.setdefault(which, dict({k: ev[k] for k in ("at", "device", "interface", "ref", "pin", "type", "net", "file", "version")},
                                                basis="board", name=base(name)))
                elif which:
                    says.setdefault(which, {"basis": "connector", "at": e["at"], "connector": e["ref"], "pin": e["pin"], "name": base(name), "net": name})
            for w in net["wires"] if says else ():
                named[w] = {**own.get(w, {}), **{k: v for k, v in says.items() if k not in own.get(w, {})}}
    return declared, named


def _places(w: dict) -> frozenset:
    return frozenset((w["_from"]["node"], w["_to"]["node"]))


def pairs(design) -> list:
    """Every two wires that are a differential pair, ``[(wire, wire, evidence)]`` in the order of the file, a wire in one at
    most. First what the design says: a group or a cable of two with ``pair``, which needs no evidence. Then what is declared
    about the pins, then the names, both of wires that run between the same two places. Of several with the same names,
    those twisted together are the pair, else they are taken as they come."""
    free, out = {w["id"]: w for w in design.wires if w.get("core") != "s"}, []

    def found(a, b, evidence=()):
        del free[a["id"]], free[b["id"]]
        out.append((a, b, list(evidence)))

    held = [t["wires"] for t in design.twists.values() if t["pair"]]
    held += [[w["id"] for w in free.values() if _cable(design, w) == cid] for cid, spec in design.cables.items() if spec.get("pair")]
    for ids in held:
        if len(ids) == 2 and ids[0] in free and ids[1] in free:
            found(free[ids[0]], free[ids[1]])
    for said in _said(design):
        groups: dict = {}
        for w in free.values():
            for (pair, side), evidence in said.get(w["id"], {}).items():
                groups.setdefault((_places(w), pair), ([], []))[side].append((w, evidence))
        for one, other in groups.values():
            for twisted in (True, False):
                for a, x in one:
                    b, y = next(((b, y) for b, y in other if b["id"] in free and b is not a and (not twisted or _together(design, a, b))), (None, None))
                    if b and a["id"] in free:
                        found(a, b, (x, y))
    at = {w["id"]: n for n, w in enumerate(design.wires)}
    out = [(a, b, ev) if at[a["id"]] < at[b["id"]] else (b, a, ev[::-1]) for a, b, ev in out]
    return sorted(out, key=lambda p: at[p[0]["id"]])


def _together(design, a: dict, b: dict) -> bool:
    """Whether two wires are twisted with each other: in one group, or in one cable that says so of its cores. Of a cable with
    more than two of them, the groups in it say which are, where they say anything of these two."""
    cable = _cable(design, a)
    if of(a) and of(a) == of(b):
        return True
    if not cable or cable != _cable(design, b) or not (design.cables[cable].get("twisted") or design.cables[cable].get("pair")):
        return False
    return of(a) == of(b) or sum(_cable(design, w) == cable and w.get("core") != "s" for w in design.wires) <= 2


# ---- the rules -----------------------------------------------------------------------------------------

def findings(design) -> list:
    """What the rules find of the twisted wires and of the differential pairs, each for a person to settle or to confirm:

    * ``twist-apart``: the wires of one group take different ways. Of the cores of one cable ``cable-split`` says it.
    * ``pair-length``: the two wires of a pair are cut to different lengths, by what the cut list shows.
    * ``pair-not-twisted``: two wires that are declared or named as a pair are not twisted together.

    What is inside a finished cable is as it is bought, so its pairs are left out."""
    out = [_apart(design, t) for t in design.twists.values()]
    kinds = design.wire_classes()
    for a, b, evidence in pairs(design):
        if "inside" not in (kinds[a["id"]], kinds[b["id"]]):
            out += [_length(design, a, b, evidence), _not_twisted(design, a, b, evidence)]
    return [r for r in out if r]


def _way(design, w: dict):
    """The chain of segments a wire takes, the same from either end (as for ``cable-split``); None without a route."""
    path = design.route(w)
    ids = None if path is None else tuple(s["id"] for s in path)
    return ids and min(ids, ids[::-1])


def _apart(design, t: dict):
    wires = [w for w in design.wires if w["id"] in t["wires"]]
    names = {str(w.get("cable") or "") for w in wires}
    if len({_cable(design, w) for w in wires}) > 1 or (len(names) == 1 and names != {""}):
        return None                                 # bad-twist and cable-split say it
    ways: dict = {}
    routed = [w for w in wires if design.route(w) is not None]
    for w in routed:
        ways.setdefault(_way(design, w), []).append(w)
    if len(ways) < 2:
        return None
    ids = [w["id"] for w in routed]
    said = ["%s take%s %s" % (join([w["id"] for w in ws], 8), "s" if len(ws) == 1 else "",
                              " > ".join(s["id"] for s in design.route(ws[0])) or "no run") for ws in ways.values()]
    message = "%s are twisted together (%s) and take different ways: %s. Let them take one way (via), take what goes elsewhere out of " \
        "the twist, or confirm it if they only part at their ends." % (join(ids, 8), t["id"], join(said, 6))
    evidence = [{"basis": "twist", "id": t["id"], "wire": w["id"], "route": [s["id"] for s in design.route(w)]} for w in routed]
    return finding(TWIST_APART, ids[0], message, ids, ids, evidence, {"twist": t["id"], "ways": sorted([w["id"], list(_way(design, w))] for w in routed)})


def _who(design, a: dict, b: dict, evidence: list) -> str:
    """The pair, and how it is known: ``CAN_H (W1) and CAN_L (W2) are named as a differential pair``."""
    if not evidence:
        return "%s and %s are a differential pair (%s)" % (a["id"], b["id"], of(a) if of(a) and of(a) == of(b) else "cable %s" % _cable(design, a))
    if evidence[0]["basis"] == "declared":
        return "%s and %s are declared as a differential pair (%s)" % (a["id"], b["id"], evidence[0]["pair"])
    return "%s (%s) and %s (%s) are named as a differential pair" % (evidence[0]["name"], a["id"], evidence[1]["name"], b["id"])


def _length(design, a: dict, b: dict, evidence: list):
    cut = [design.cut_length(w) for w in (a, b)]
    if None in cut:
        return None
    x, y = (_fmt_len(c) for c in cut)
    one = (of(a) and of(a) == of(b)) or str(a.get("cable") or "") == str(b.get("cable") or "") != ""
    if x == y or (one and _way(design, a) != _way(design, b)):         # the second is why, and twist-apart or cable-split says it
        return None
    message = "%s. %s is cut to %s mm and %s to %s mm, %s mm apart. Cut them to one length, or confirm that the difference does no harm." % (
        _who(design, a, b, evidence), a["id"], x, b["id"], y, _fmt_len(round(abs(x - y), 3)))
    ids = [a["id"], b["id"]]
    return finding(PAIR_LENGTH, ids[0], message, ids, ids, evidence + [
        {"basis": "twist", "id": of(w), "wire": w["id"], "cut_mm": c} for w, c in ((a, x), (b, y))], {"cut_mm": sorted([[a["id"], x], [b["id"], y]])})


def _not_twisted(design, a: dict, b: dict, evidence: list):
    cables = [_cable(design, w) for w in (a, b)]
    if not evidence or _together(design, a, b) or len(_places(a)) < 2 or any(is_coax(design.cables.get(c)) for c in cables):
        return None                                 # a link at one connector has no run, and a coax is shielded instead
    but, fix = "are not twisted together", "Twist them with each other, or confirm why not."
    if of(a) or of(b):
        but += ": %s is in %s and %s in %s" % (a["id"], of(a) or "no twist", b["id"], of(b) or "none")
    elif cables[0] and cables[0] == cables[1]:
        but = "nothing says that cable %s has them twisted together" % cables[0]
        fix = "If it has, say so on the cable or give both one twist. Else choose another cable, or confirm why not."
    ids = [a["id"], b["id"]]
    known = sorted([w["id"], e["basis"], e.get("at", ""), e["pair"] + " " + e["polarity"] if e["basis"] == "declared" else e["net"]]
                   for w, e in zip((a, b), evidence))
    return finding(PAIR_NOT_TWISTED, ids[0], "%s, and %s. %s" % (_who(design, a, b, evidence), but, fix), ids, ids, evidence,
                   {"known": known, "between": sorted(_places(a)), "in": sorted([w["id"], of(w), c] for w, c in zip((a, b), cables))})
