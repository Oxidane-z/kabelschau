"""What fits two board connectors: the housings of a library that mate one, and the wires between two, by the names of
their nets. Both are suggestions, each with its basis; whichever program the board was read from.

    housings(part, styles)    wire-side housings that mate a board connector, best first
    propose_wires(a, b)       pins of two board connectors whose nets have one name, or belong together by rules
"""
from __future__ import annotations

import re

from .boards import _natural, electrical_count, mates
from .names import base as base_name, fitting, net_role


def housings(part: dict, styles: list, limit: int = 6) -> list:
    """Wire-side housings in ``styles`` that mate a board connector, best first, each with the
    reasons: ``{style, model, maker, part, pincount, basis, score}``. A housing is offered only
    when its pin count fits and a series it mates is the board's part number or is named in the
    board's footprint. The board connector itself is not a harness part and is not offered."""
    n = electrical_count(part)
    pitch = re.search(r"_P(\d+(?:\.\d+)?)mm", part.get("footprint") or "")
    out = []
    for s in styles if isinstance(styles, list) else []:
        if not isinstance(s, dict) or not s.get("mates") or s.get("pincount") != n:
            continue
        why, score = mates(s, part)
        if not why:
            continue
        basis = [why, "%d pins" % n]
        if pitch and s.get("pitch_mm") and abs(float(pitch.group(1)) - float(s["pitch_mm"])) < 1e-6:
            basis.append("pitch %s mm" % pitch.group(1))
            score += 0.5
        out.append({"style": s.get("id"), "model": s.get("model", ""), "maker": s.get("maker", ""),
                    "part": s.get("part", ""), "pincount": n, "basis": basis, "score": score})
    out.sort(key=lambda c: (-c["score"], str(c["model"])))
    return out[:limit]


def propose_wires(a: dict, b: dict) -> dict:
    """``{pairs, unclear, unmatched}``: pins of connector ``a`` and of connector ``b`` whose nets have the same
    name (after the sheet path, ignoring case), then those whose nets belong together by rules
    (``names.fitting``): a transmit line and a receive line, supplies of one voltage, grounds, and a signal
    named with and without its bus. Such a pair has ``other``, the name on ``b``, and its ``basis`` says
    that the names differ. Several pins on one net pair up in pin order. ``unclear`` lists nets that fit each
    other in more than one way, ``{a: [{net, pins}], b: [{net, pins}], basis}``: they are never chosen between.
    A pin not connected, on no net, or on a net no person named is never paired. These are suggestions:
    a name says nothing certain about voltage, direction or what the other board expects."""
    def by_net(part):
        nets: dict = {}
        for p in part["pins"]:
            if p.get("state") == "net" and base_name(p["net"]):
                nets.setdefault(base_name(p["net"]).upper(), []).append(p)
        return nets

    def roles(nets, theirs):
        out = []
        for k, pins in nets.items():
            read = [net_role(p["net"], p.get("type")) for p in pins]
            one = read[0] if all(r["role"] == read[0]["role"] for r in read) else {"role": "unknown", "volts": None}
            out.append({"name": base_name(pins[0]["net"]), "role": one["role"], "volts": one["volts"], "settled": k in theirs,
                        "wire": any(p.get("wire") for p in pins)})
        return out
    na, nb = by_net(a), by_net(b)
    pairs = []

    def pair(mine, theirs, basis, **more):
        for x, y in zip(mine, theirs):
            pairs.append({"a": x["pin"], "b": y["pin"], "net": base_name(x["net"]), **more, "basis": basis if len(mine) == len(theirs) == 1
                          else "%s, in pin order (%d and %d pins on it)" % (basis, len(mine), len(theirs))})
    for key in na.keys() & nb.keys():
        pair(na[key], nb[key], "same net name")
    fits, open_ = fitting(roles(na, nb), roles(nb, na))
    pins_a, pins_b = list(na.values()), list(nb.values())
    for i, j, why in fits:
        pair(pins_a[i], pins_b[j], "not the same name: " + why, other=base_name(pins_b[j][0]["net"]))
    listed = lambda nets, places: [{"net": base_name(nets[i][0]["net"]), "pins": [p["pin"] for p in nets[i]]} for i in places]  # noqa: E731
    paired_a, paired_b = {p["a"] for p in pairs}, {p["b"] for p in pairs}
    pairs.sort(key=lambda p: _natural(p["a"]))
    return {"pairs": pairs, "unclear": [{"a": listed(pins_a, i), "b": listed(pins_b, j), "basis": why} for i, j, why in open_],
            "unmatched": {"a": [p["pin"] for p in a["pins"] if p["pin"] not in paired_a],
                          "b": [p["pin"] for p in b["pins"] if p["pin"] not in paired_b]}}
