"""The crimp terminal in each pin: which one goes in, and whether it takes the wire there.

A connector model lists the terminals its housing takes, each with the wire it is for: ``awg``, a size or the range
of them, and ``od_mm: [from, to]``, the diameters over the insulation (``[0, to]`` where the maker gives only the
largest). A pin gets the one that takes its wire, or the one a wire names itself (``from_terminal``). Both are held
against the same figures (:func:`refuses`). What is not known, of the wire or of the terminal, is never a reason
against it: it is said to be unknown. A connector with solder cups takes none (:func:`soldered`), and lacks none.
"""
from __future__ import annotations

import re

from .coax import is_centre
from .findings import finding, TERMINAL_CHOICE, TERMINAL_CONFLICT, TERMINAL_MISFIT, TERMINAL_UNLISTED
from .graph import core
from .names import join
from .problems import Issue, need
from .values import _fmt_len, _num, _number, _size, meant, wire_area, wire_area_mm2, wire_gauge, wire_od

SLACK_MM = 0.001        # figures are given in hundredths: only the noise of binary numbers
_CUPS = re.compile(r"\bsolder[ -]?cups?\b", re.I)


def soldered(style: dict) -> bool:
    """True of a connector whose wires are soldered into cups of its own: no terminal is missing there. A model has no
    field that says so. Its name or its family does ("solder cup"), and it lists no terminal."""
    return not (style.get("terminals") or style.get("terminal")) and any(
        _CUPS.search(str(style.get(k) or "")) for k in ("model", "family"))


def parse(design, style: dict, sid: str) -> list:
    """A model's terminals as ``[{part, lo, hi, od, strip_mm, seal, maker}]``. ``lo``..``hi`` is the range of AWG
    numbers the terminal takes and ``od`` that of diameters, each None for any. The short form, one ``terminal`` for
    the whole model, is a single entry for any wire."""
    raw, out = style.get("terminals"), []
    if raw is None:
        if style.get("terminal") in (None, ""):
            return []
        return [{"part": str(style["terminal"]), "lo": None, "hi": None, "od": None,
                 "strip_mm": _num(style.get("strip_mm")), "seal": str(style.get("seal") or ""),
                 "maker": str(style.get("maker") or "")}]
    if not isinstance(raw, list):
        design._issue("error", "bad-terminal", sid, "'terminals' must be a list")
        return out
    for i, t in enumerate(raw):
        def bad(message, needs=(), where="%s terminals[%d]" % (sid, i)):
            design._issue("error", "bad-terminal", where, message, needs)

        if not isinstance(t, dict) or t.get("part") in (None, ""):
            bad("a terminal needs a 'part' number", [need("style", sid, "terminals")])
            continue
        awg, od = t.get("awg"), t.get("od_mm")
        sizes = awg if isinstance(awg, list) else [] if awg is None else [awg]
        if len(sizes) > 2 or any(_num(a) is None for a in sizes):
            bad("awg must be one size or [from, to] (found %r)" % (awg,))
            continue
        if od is not None and not (isinstance(od, list) and len(od) == 2 and all(_num(x) is not None for x in od) and od[0] <= od[1] and od[1] > 0):
            bad("od_mm must be [from, to], the diameters over the insulation it takes in mm, or [0, to] where only the "
                "largest is known (found %r)" % (od,))
            continue
        if t.get("strip_mm") is not None and _num(t.get("strip_mm")) is None:
            bad("strip_mm must be a non-negative number (found %r)" % t.get("strip_mm"))
            continue
        out.append({"part": str(t["part"]), "lo": min(sizes) if sizes else None, "hi": max(sizes) if sizes else None,
                    "od": None if od is None else (float(od[0]), float(od[1])), "strip_mm": _num(t.get("strip_mm")),
                    "seal": str(t.get("seal") or style.get("seal") or ""),
                    "maker": str(t.get("maker") or style.get("maker") or "")})
    return out


def refuses(t: dict, area, ods: list, alone: bool) -> list:
    """Why a terminal does not take what is in its pin: ``gauge``, ``diameter``, both or nothing. ``area`` is the
    cross-section of the thickest conductor there and ``ods`` the diameters given, each None or left out where not
    known. Two wires in one terminal fill it together, so only a wire ``alone`` in it can be too thin."""
    out = []
    # one for AWG lo..hi takes a wire whose cross-section lies between theirs, so a wire sized in mm² is matched too
    if t["lo"] is not None and area is not None and not wire_area_mm2(t["hi"]) * 0.999 <= area <= wire_area_mm2(t["lo"]) * 1.001:
        out.append("gauge")
    if t["od"] and ods and (max(ods) > t["od"][1] + SLACK_MM or (alone and ods[0] < t["od"][0] - SLACK_MM)):
        out.append("diameter")
    return out


def at_pins(design) -> dict:
    """``Design.pin_terminals``."""
    per, out = {}, {}
    for w, side, ep in design._held():
        if ep["connector"]:
            per.setdefault(ep["key"], []).append((w, side))
    for key, ends in per.items():
        cid = key.rsplit(".", 1)[0]
        style = design.styles.get(str(design.connectors[cid].get("style"))) or {}
        if design._prebuilt(cid) is not None:
            continue
        offered, alone = style.get("_terminals") or [], len(ends) == 1
        gauges = [float(w["awg"]) for w, _ in ends if _size(w.get("awg")) is not None]
        areas = [wire_area(w) for w, _ in ends]
        thick = max((a for a in areas if a is not None), default=None)      # by cross-section
        given = [(w["id"], _number(w.get("od_mm"))) for w, _ in ends]
        ods = [od for _, od in given if od is not None]
        seal = str(style.get("seal") or "")          # the housing's, whatever terminal goes in with it
        named = {w["id"]: str(w[side + "_terminal"]).strip() for w, side in ends if w.get(side + "_terminal") not in (None, "")}
        row = {"part": "", "seal": seal, "strip_mm": None, "maker": "", "problem": "", "wires": [w["id"] for w, _ in ends],
               "awg": min(gauges) if gauges else None,       # the thickest wire in the pin, by AWG
               "offered": [t["part"] for t in offered], "od_mm": max(ods) if ods else None,
               # a shield has no insulation of its own that could be asked for, and that of a coax's centre conductor no one gives
               "no_od": [i for (i, od), (w, _) in zip(given, ends) if od is None and w.get("core") != "s" and not is_centre(design, w)],
               "sizes": [[w["id"], wire_gauge(w), od] for (w, _), (_i, od) in zip(ends, given)],
               "named": named, "choice": [], "refuses": [], "takes": None, "soldered": soldered(style) and not named}
        pick = None
        if named:
            want = next(iter(named.values()))
            same = [t for t in offered if t["part"].strip() == want]
            pick = next((t for t in same if not refuses(t, thick, ods, alone)), None) or next(iter(same), None) or \
                {"part": want, "lo": None, "hi": None, "od": None, "strip_mm": None, "seal": seal, "maker": ""}
            row["refuses"] = refuses(pick, thick, ods, alone) if same else ["list"] if offered else []
        elif offered:
            sized = [t for t in offered if (t["lo"] is None or thick is not None) and "gauge" not in refuses(t, thick, ods, alone)]
            fits = [t for t in sized if not refuses(t, thick, ods, alone)]
            if fits:
                pick, open_ = fits[0], list(dict.fromkeys(t["part"] for t in fits))
                row["choice"] = open_ if len(open_) > 1 else []
            else:
                row["problem"] = "diameter" if sized else "unknown" if thick is None else "gauge"
                if thick is not None:
                    row["mm2"] = round(thick, 3)
        if pick:
            row.update(part=pick["part"], seal=pick["seal"], strip_mm=pick["strip_mm"], maker=pick["maker"],
                       takes={"awg": None if pick["lo"] is None else [pick["lo"], pick["hi"]], "od_mm": pick["od"] and list(pick["od"])})
            if len(ends) > 1 and pick["lo"] is not None and all(a is not None for a in areas):
                row["area"], row["limit"] = sum(areas), wire_area_mm2(pick["lo"])
                if row["area"] > row["limit"] * 1.001:
                    row["problem"] = "area"
        out[key] = row
    return out


# ---- in words -------------------------------------------------------------------------------------------

def _text(v) -> str:
    return "%g" % round(float(v), 3)


def _awg(r) -> str:
    return "AWG %s" % _text(r[0]) if r[0] == r[1] else "AWG %s to %s" % (_text(r[0]), _text(r[1]))


def _od(r) -> str:
    return "%s mm" % _text(r[0]) if r[0] == r[1] else "%s to %s mm" % (_text(r[0]), _text(r[1])) if r[0] else "at most %s mm" % _text(r[1])


def _listed(design, pin: str) -> list:
    style = design.styles.get(str(design.connectors[pin.rsplit(".", 1)[0]].get("style"))) or {}
    return style.get("_terminals") or []


def _names_it(wires: dict, pin: str, i: str) -> dict:
    """Where the terminal of conductor ``i`` at a pin is named: at that end of the wire, or of the cable's shield."""
    if i not in wires:
        return need("cable", i.rpartition(".")[0], "shield_ends")
    return need("wire", i, "from_terminal" if wires[i]["_from"]["key"] == pin else "to_terminal")


def _size_of(w: dict) -> dict:
    """The size of a wire as a need: ``awg``, or ``mm2`` where that is what it is written in."""
    return need("wire", w["id"], "awg" if w.get("mm2") in (None, "") else "mm2")


def _alike(design, pin: str, figure: float) -> str:
    """What pins have in common whose housing takes no wire of this size, or of this diameter: that is one question for
    all such wires, not one for each."""
    return "none of %s for %s" % (design.connectors[pin.rsplit(".", 1)[0]].get("style"), figure)


def _undecided(design, wires: dict, pin: str, t: dict) -> list:
    """What a pin needs whose terminal cannot be chosen: the size of each wire in it. A shield has none to give, nor has the
    centre conductor of a coax (checks.unfinished asks for neither): of these alone, the terminal is to be named."""
    sized = [_size_of(wires[i]) for i in t["wires"] if i in wires and wires[i].get("core") != "s" and not is_centre(design, wires[i])]
    return sized or [_names_it(wires, pin, t["wires"][0])]


def check(design) -> None:
    """What of the terminals is an error or a warning whoever looks at it: no terminal takes the wire, or none can be
    chosen as its size is not given; too much wire for one; and, once for each terminal, the wires of which it is not
    known whether their insulation fits."""
    wires, open_ = {w["id"]: w for w in design.wires}, {}
    for key, t in design.pin_terminals().items():
        if t["problem"] == "gauge":
            areas = {i: wire_area(wires[i]) or 0 for i in t["wires"] if i in wires}
            size = "AWG %s" % _fmt_len(t["awg"]) if t["awg"] is not None else "%s mm²" % _fmt_len(t["mm2"])
            design._issue("error", "no-terminal-for-gauge", key, "none of the connector's terminals takes %s (%s)"
                          % (size, ", ".join(t["offered"])), [_size_of(wires[i]) for i in areas if areas[i] == max(areas.values())], _alike(design, key, t["mm2"]))
        elif t["problem"] == "diameter":
            design._issue("error", "no-terminal-for-diameter", key, "none of the connector's terminals takes insulation of %s mm (%s)"
                          % (_text(t["od_mm"]), "; ".join("%s: %s" % (x["part"], _od(x["od"])) for x in _listed(design, key) if x["od"])),
                          [need("wire", i, "od_mm") for i, _g, od in t["sizes"] if od == t["od_mm"]], _alike(design, key, t["od_mm"]))
        elif t["problem"] == "unknown":
            design._issue("warning", "terminal-needs-gauge", key,
                          "the connector has several terminals, chosen by wire size, and " + (
                              "the centre conductor of a coax has no gauge to choose by: name the terminal for it"
                              if any(i in wires and is_centre(design, wires[i]) for i in t["wires"]) else
                              "the wire has no awg or mm2 to choose by"), _undecided(design, wires, key, t))
        elif t["problem"] == "area":
            design._issue("warning", "double-crimp-area", key,
                          "%d wires of %s mm2 together exceed what terminal %s takes (%s mm2)"
                          % (len(t["wires"]), round(t["area"], 3), t["part"], round(t["limit"], 3)))
        if t["takes"] and t["takes"]["od_mm"] and t["no_od"] and not t["choice"] and "diameter" not in t["refuses"]:
            open_.setdefault((t["part"], tuple(t["takes"]["od_mm"])), {}).update(dict.fromkeys(i for i in t["no_od"] if i in wires))
    for (part, takes), ids in open_.items():
        # a rule of thumb is no verdict on a wire, but a reason to measure it
        far = {wire_gauge(wires[i]): wire_od(wires[i]) for i in ids if wire_gauge(wires[i]) and not takes[0] <= wire_od(wires[i]) <= takes[1]}
        hint = " Measure it: a usual wire of %s is about %s mm." % (next(iter(far)), _text(next(iter(far.values())))) if far else ""
        one = len(ids) == 1
        design.issues.append(Issue(
            "warning", "terminal-diameter-unknown", next(iter(ids)), "Terminal %s takes insulation of %s, and that of %s is not given (od_mm), so "
            "whether %s is not checked.%s" % (part, _od(takes), join(list(ids), 8), "it fits" if one else "they fit", hint),
            item={"wires": list(ids), "refs": list(ids)}, needs=[need("wire", i, "od_mm") for i in ids]))


def findings(design) -> list:
    """What the rules find of the terminals, each for a person to settle or to confirm with a reason: one finding for
    all pins of a connector model, in each system network, with the same doubt.

    * ``terminal-conflict``: the wires in one pin name different terminals.
    * ``terminal-not-listed``: a wire names one its housing does not list.
    * ``terminal-misfit``: a wire names one that does not take its gauge, or its insulation.
    * ``terminal-choice``: several in the list take the wire, and nothing says which."""
    network, groups = {c["id"]: c["network"] or "" for c in core(design)["connectors"]}, {}
    for pin, t in design.pin_terminals().items():
        cid = pin.rsplit(".", 1)[0]
        for rule, what in ((TERMINAL_CONFLICT, pin if len(set(t["named"].values())) > 1 else None),
                           (TERMINAL_UNLISTED, t["part"] if "list" in t["refuses"] else None),
                           (TERMINAL_MISFIT, (t["part"], tuple(t["refuses"])) if t["refuses"] and "list" not in t["refuses"] else None),
                           (TERMINAL_CHOICE, (tuple(t["choice"]), bool(t["no_od"])) if t["choice"] else None)):
            if what:
                groups.setdefault((rule, network[cid], str(design.connectors[cid].get("style")), what), []).append((pin, t))
    out, real = [], {w["id"]: w for w in design.wires}
    for (rule, _network, sid, _what), at in groups.items():
        style, (pin, t) = design.styles.get(sid) or {}, at[0]
        housing, part, pins = str(style.get("part") or style.get("model") or sid), t["part"], [p for p, _ in at]
        sizes = [s for _, r in at for s in r["sizes"]]
        there = join(pins, 8)
        # a terminal named that does not fit is to be named anew, by the wires that name it
        needs = [_names_it(real, p, i) for p, r in at for i, name in r["named"].items() if name == part.strip() or rule == TERMINAL_CONFLICT]
        subject = {"housing": housing, "terminal": part, "takes": t["takes"], "pins": sorted([p, sorted(r["sizes"], key=str)] for p, r in at)}
        if rule == TERMINAL_CONFLICT:
            subject["named"] = sorted(t["named"].items())
            by_part: dict = {}
            for wire, name in t["named"].items():
                by_part.setdefault(name, []).append(wire)
            message = "A pin takes one terminal, and the wires in %s name different ones: %s. The lists have %s. Name the same for each, or " \
                "confirm that it is that one." % (pin, join(["%s (%s)" % (name, ", ".join(ws)) for name, ws in by_part.items()]), part)
        elif rule == TERMINAL_UNLISTED:
            subject["listed"] = sorted(t["offered"])
            message = "%s, named for %s, is not a terminal that %s lists (%s)%s Correct it, add it to the connector model, or confirm why it " \
                "is right." % (part, there, housing, ", ".join(dict.fromkeys(t["offered"])), meant(part, t["offered"]) or ".")
        elif rule == TERMINAL_MISFIT:
            subject["refuses"] = t["refuses"]
            said = []
            if "gauge" in t["refuses"]:
                said.append("is for %s, and the wire there is %s" % (_awg(t["takes"]["awg"]), join(list(dict.fromkeys(g for _, g, _o in sizes if g)))))
            if "diameter" in t["refuses"]:
                said.append("takes insulation of %s, and that of the wire there is %s" % (
                    _od(t["takes"]["od_mm"]), join(["%s mm" % _text(o) for o in dict.fromkeys(o for _, _g, o in sizes if o is not None)])))
            message = "%s, named for %s, %s. Name one that fits, or confirm why it holds." % (part, there, "; it ".join(said))
        else:
            subject["choice"] = t["choice"]
            mine = [x for x in _listed(design, pin) if x["part"] in t["choice"]]
            helps = t["no_od"] and len({x["od"] for x in mine}) > 1
            lacking = list(dict.fromkeys(i for _, r in at for i in r["no_od"]))
            needs = [need("wire", i, "od_mm") for i in lacking] if helps else [_names_it(real, p, r["wires"][0]) for p, r in at]
            gauges = list(dict.fromkeys(g for _, g, _o in sizes if g))
            message = "%s %s take the wire at %s%s, and nothing says which it is. %s, or confirm that it is the first, %s, which the " \
                "lists have." % (join(["%s%s" % (x["part"], " (%s)" % _od(x["od"]) if x["od"] else "") for x in mine]),
                                 "both" if len(t["choice"]) == 2 else "all", there, ", " + join(gauges) if gauges else "",
                                 "Give the insulation diameter (od_mm) of %s, or name the terminal" % join(lacking, 8)
                                 if helps else "Name the terminal", part)
        wires = [w for w in dict.fromkeys(w for _, r in at for w in r["wires"]) if w in real]
        found = finding(rule, pin, message, wires, pins + wires, [{"basis": "terminal", "pins": pins, "terminal": part, "housing": housing}],
                               subject)
        out.append(dict(found, needs=needs))
    return out
