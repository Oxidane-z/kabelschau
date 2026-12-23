"""What a harness plugs into: whether the board connector is fitted, whether its pins changed, whether every wire meets a
pin of it, and whether the housing is known to mate it.

Worked out from each bound board connector (an interface and its binding) as the design records it. What a board says of
a connector is read in boards.py; that wires join the right nets is not judged here but in checks.py.
"""
from __future__ import annotations

from .boards import _board_count, _said, dnp_state, dnp_words, mates
from .findings import DNP_CONFLICT, DNP_WIRED, finding, MATING_UNVERIFIED, PIN_TYPE_CHANGED, UNBOUND_PIN
from .names import join as _join, source as _source


def mating(design, connector: str, itf: dict) -> dict:
    """``{state, why}``: whether harness connector ``connector`` is known to mate the board connector
    ``itf`` (an interface as the design records it, or as a board has it now). ``mates`` when its
    housing has the board connector's pins and lists, among what it mates, the board's part number or
    a part its footprint names (boards.mates); ``unverified`` otherwise, ``why`` saying what is missing
    or does not match. Nothing else is guessed: a housing the library says nothing about is not taken
    to mate."""
    c = design.connectors.get(connector) or {}
    style = design.styles.get(str(c.get("style"))) if c.get("style") not in (None, "") else None
    model = str((style or {}).get("model") or (style or {}).get("id") or c.get("model") or connector)
    ref = str(itf.get("ref") or itf.get("id"))
    pins = list(itf["_pins"]) if isinstance(itf.get("_pins"), dict) else [
        p.get("pin") for p in itf.get("pins") or [] if isinstance(p, dict) and p.get("pin") not in (None, "")]
    need, have = _board_count(pins), design.pincount(connector)
    board = {"part": str(itf.get("part") or ""), "footprint": str(itf.get("footprint") or "")}
    shown = board["part"] or board["footprint"].split(":")[-1]
    if style is None:
        why = "no housing is chosen for it" + (" (%s stands in)" % c["model"] if c.get("model") else "")
    elif need and have and need != have:
        why = "its housing, %s, has %d pins; %s has %d" % (model, have, ref, need)
    elif not style.get("mates"):
        why = "its housing, %s, does not say what it mates" % model
    elif not shown:
        why = "the board does not record the part number or the footprint of %s" % ref
    else:
        basis, _score = mates(style, board)
        if basis:
            return {"state": "mates", "why": "its housing, %s, %s" % (model, basis)}
        why = "its housing, %s, mates %s; %s is %s" % (model, style["mates"], ref, shown)
    return {"state": "unverified", "why": why}


def _on(design, connector: str) -> list:
    """The wires with an end on the harness connector, in the design's order."""
    return [w["id"] for w in design.wires if connector in (w["_from"].get("connector"), w["_to"].get("connector"))]


def board_connectors(design) -> list:
    """The findings about each bound board connector, binding by binding:

    * ``dnp-wired`` (block): wires end on a harness connector whose board connector the board does not
      fit (DNP). Only taking the wires off it, or a board that fits it, clears it.
    * ``dnp-conflict`` (review): the board's files disagree on whether it is fitted, and wires end on it.
    * ``pin-type-changed`` (review): a wired board pin whose function or type the design took from a
      revised board (its record keeps what it ``was``).
    * ``unbound-pin`` (review): wires end on pins of the harness connector that meet no pin of the board
      connector, as far as the binding says: what they meet, if anything, is not known.
    * ``mating-unverified`` (review): nothing shows that the harness connector's housing mates the board
      connector (see :func:`mating`). Its fingerprint holds the housing, the board's part number,
      footprint and pins, and the binding: changing any of them voids a confirmation.

    What is mated with the harness connector, with no wire, is on it as a wire end is. A board connector
    not fitted that nothing meets is only noted (Design: ``dnp-unwired``)."""
    out = []
    by_id, mated = {w["id"]: w for w in design.wires}, design.mated()
    for b in design.bindings:
        itf = design.interfaces[b["interface"]]
        dev, cid, ref = itf["_device"], b["connector"], str(itf.get("ref") or itf["id"])
        on = _on(design, cid)
        # a shield terminated on it is held there as a wire end is (format 4: cables[].shield_ends)
        shields = sorted((e["ref"] for e in design.shield_ends if (e["_to"] or {}).get("connector") == cid))
        mates = ["%s-%s" % (m["from"], m["to"]) for m in design.mates if cid in (m["from"], m["to"])]
        place = "%s of %s" % (ref, dev)
        state = dnp_state(itf.get("dnp"))
        if (on or shields or mates) and state in ("yes", "conflict"):
            held = on + ["the shield %s" % s for s in shields] + ["the mate %s" % m for m in mates]
            ends = "%s %s on it" % (_join(held), "ends" if len(held) == 1 else "end")
            if state == "yes":
                rule, message = DNP_WIRED, ("%s plugs into %s, which the board does not fit (DNP: %s), and %s. Take %s "
                                            "off it, or fit it on the board: this cannot be confirmed."
                                            % (cid, place, dnp_words(itf.get("dnp")), ends,
                                               "the wires" if held == on else "them" if len(held) > 1 else
                                               "the shield" if shields else "the mate"))
            else:
                rule, message = DNP_CONFLICT, ("%s plugs into %s, and the board's files disagree on whether it is fitted "
                                               "(%s); %s. Confirm it is fitted, or fix the board's files."
                                               % (cid, place, _said(itf.get("dnp")), ends))
            ev = {"basis": "fitting", "device": dev, "interface": itf["id"], "ref": ref, "connector": cid,
                  "dnp": dict(itf["dnp"]) if isinstance(itf.get("dnp"), dict) else itf.get("dnp")}
            subject = dict(ev, ref=None, wires=sorted(on), source=_source(design, dev))
            if shields:                     # only then, so that no confirmation made before shield ends is voided
                subject["shields"] = shields
            elif not on:
                subject["mates"] = mates
            out.append(finding(rule, cid, message, on, [cid] + on + shields, [ev], subject))
        for bp, cav in b["_pins"].items():
            rec, at = itf["_pins"][bp], "%s.%s" % (cid, cav)
            was = rec.get("was") if isinstance(rec.get("was"), dict) else {}
            wires = [w for w in on if at in (by_id[w]["_from"].get("key"), by_id[w]["_to"].get("key"))]
            held = wires or ["the mate %s=%s" % (at, mated[at])] if wires or at in mated else []
            said = ["%s %s, was %s" % (k, rec.get(k) or "none", was.get(k) or "none") for k in ("function", "type")
                    if k in was and str(was.get(k) or "") != str(rec.get(k) or "")]
            if not said or not held:
                continue
            message = ("%s %s pin %s of %s, whose %s a revised board changed: %s. Confirm the harness still fits it, "
                       "or fix the wiring." % (_join(held).replace("the", "The", 1) if not wires else _join(wires),
                                               "meets" if len(held) == 1 else "meet", bp, place,
                                               _join([w.split()[0] for w in said]), "; ".join(said)))
            ev = {"basis": "pin", "at": at, "device": dev, "interface": itf["id"], "ref": ref, "pin": bp,
                  "function": str(rec.get("function") or ""), "type": str(rec.get("type") or ""),
                  "was": {k: str(was.get(k) or "") for k in ("function", "type") if k in was}}
            out.append(finding(PIN_TYPE_CHANGED, wires[0] if wires else at, message, wires, wires + [at], [ev],
                                dict(ev, ref=None, wires=sorted(wires), source=_source(design, dev))))
        loose = [(owner["id"], ep) for owner, _side, ep in design._held()
                 if ep.get("connector") == cid and str(ep["pin"]) not in b["_harness"]]
        if loose:
            wires, ats = [w for w in on if any(w == i for i, _ep in loose)], sorted({ep["key"] for _i, ep in loose})
            held = wires + ["the shield %s" % i for i, _ep in loose if i not in by_id]
            left = ["%s (%s)" % (bp, rec.get("net") or "no net") for bp, rec in itf["_pins"].items() if bp not in b["_pins"]]
            message = "%s %s on %s, which %s no pin of board connector %s%s. Bind %s, or confirm that %s." % (
                _join(held, 8) if wires else _join(held, 8).capitalize(), "ends" if len(held) == 1 else "end", _join(ats, 8),
                "meets" if len(ats) == 1 else "meet", place, "; pins of it with no harness pin: %s" % _join(left, 8) if left else "",
                "it" if len(ats) == 1 else "them", "it meets nothing" if len(ats) == 1 else "they meet nothing")
            ev = {"basis": "unbound", "connector": cid, "pins": ats, "device": dev, "interface": itf["id"], "ref": ref}
            out.append(finding(UNBOUND_PIN, wires[0] if wires else loose[0][0], message, wires, wires + ats, [ev],
                                dict(ev, ref=None, on=sorted([i, ep["key"]] for i, ep in loose), binding=sorted(b["_pins"].items()),
                                     board=sorted((bp, str(rec.get("net") or "")) for bp, rec in itf["_pins"].items()))))
        verdict = mating(design, cid, itf)
        if verdict["state"] != "mates":
            c = design.connectors.get(cid) or {}
            style = design.styles.get(str(c.get("style"))) or {}
            housing = ({k: style.get(k) for k in ("id", "model", "maker", "part", "mates", "pincount")} if style
                       else {"model": c.get("model"), "pincount": c.get("pincount")})
            message = "%s is not known to mate %s: %s. Confirm it does, or choose a housing that mates it." % (
                cid, place, verdict["why"])
            ev = {"basis": "mating", "connector": cid, "housing": housing, "device": dev, "interface": itf["id"],
                  "ref": ref, "part": str(itf.get("part") or ""), "footprint": str(itf.get("footprint") or ""),
                  "pins": _board_count(itf["_pins"]), "why": verdict["why"]}
            out.append(finding(MATING_UNVERIFIED, cid, message, on, [cid] + on, [ev],
                                dict(ev, ref=None, why=None, binding=sorted(b["_pins"].items()))))
    return out
