"""Wires twisted together.

``wires[].twist`` names the group a wire is twisted in: loose wires, or cores of one cable, so that a cable may hold
several pairs. ``twists: [{id, pitch_mm, pair}]`` has what else is known of a group: ``pitch_mm``, the length of one full
turn (the lay), and ``pair``, that its two wires are a differential pair. A group with neither needs no entry there.
A cable whose cores are all twisted together, or that is one pair, says so itself (``twisted``, ``pair``).
"""
from __future__ import annotations

from .names import join
from .problems import need
from .values import _num


def parse(design, raw: list) -> dict:
    """``{id: {id, pitch_mm, pair, wires}}`` of every group, in the order the wires name them. ``pitch_mm`` is None where it is
    not given. An entry of ``twists`` that no wire names is reported and left out."""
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
        tid = str("" if w.get("twist") is None else w["twist"]).strip()
        if not tid:
            continue
        if tid not in out:
            it = said.get(tid, {})
            out[tid] = {"id": tid, "pitch_mm": _pitch(design, tid, it.get("pitch_mm")), "pair": bool(it.get("pair")), "wires": []}
        out[tid]["wires"].append(w["id"])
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
        cables = {str(w.get("cable") or "") if str(w.get("cable") or "") in design.cables else "" for w in wires}
        if len(wires) < 2:
            design._issue("warning", "idle-twist", tid, "only %s is in this twist: it takes two wires" % wires[0]["id"])
        elif len(cables) > 1:
            design._issue("error", "bad-twist", tid, "%s are not in one cable, so they cannot be twisted together" % join(t["wires"], 8))
        elif t["pair"] and len(wires) != 2:
            design._issue("error", "bad-twist", tid, "it is a differential pair and has %d wires (%s): a pair has two"
                          % (len(wires), join(t["wires"], 8)))


def rows(design) -> list:
    """One row for each group: ``[{twist, wires, pair, pitch_mm, cable}]``."""
    of = {w["id"]: c if (c := str(w.get("cable") or "")) in design.cables else "" for w in design.wires}      # else it names a run: loose wires
    return [{"twist": t["id"], "wires": list(t["wires"]), "pair": t["pair"], "pitch_mm": t["pitch_mm"], "cable": of[t["wires"][0]]}
            for t in design.twists.values()]


def findings(design) -> list:
    """What the rules find of the twisted wires and of the differential pairs."""
    return []
