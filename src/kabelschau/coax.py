"""Coaxial cables: one centre conductor in a shield that is part of the line, not only a cover.

A design says that a cable is one with ``kind: coax``. Its one wire is the centre conductor, which has no gauge and no
colour to give: the cable's ``type`` or part number says what it is. The shield is the outer conductor. At a connector for
such a cable it is on the shell by itself, so nothing says so; anywhere else it is terminated like any other shield.

What is known of the common types is in ``coax.json``, which the editor reads too. A type that is not in it is no error:
what cannot be held against anything is said to be not checked.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from .findings import COAX_CONNECTOR, COAX_IMPEDANCE, COAX_JOINT, COAX_SHIELD, COAX_SHORTED, finding, NOT_COAX
from .names import join
from .problems import need
from .values import _count, _fmt_len, _number, meant

KIND = "coax"
CATEGORY = "RF coaxial"             # of a connector model whose shell is the outer conductor
CABLES = json.loads(Path(__file__).with_name("coax.json").read_text(encoding="utf-8"))["cables"]


def is_coax(spec) -> bool:
    """Whether a cable of ``cables`` is a coaxial one."""
    return str((spec or {}).get("kind") or "").strip().lower() == KIND


def is_rf(style) -> bool:
    """Whether a connector model is one for coaxial cable: its shell is the outer conductor, and is no pin of it."""
    return str((style or {}).get("category") or "").strip() == CATEGORY


def _name(text) -> str:
    """A name as it is compared: "rg-316 /u" is RG316/U, 0.085 in is .085", "1,13 mm" is 1.13MM."""
    name = re.sub(r"(\d),(\d)", r"\1.\2", re.sub(r"[\s_-]", "", str(text or "")).upper())
    return re.sub(r"^0?(\.\d+)(?:\"|''|\u201d|\u2033|INCH|IN)$", r'\1"', name)


_KNOWN = {_name(n): c for c in CABLES for n in (c["type"], *c.get("also", ()))}
_TYPES = {c["type"] for c in CABLES}
_OR = re.compile(r";|,(?!\d)|/(?![A-Za-z]\b)")         # RG174/RG316, but not RG174/U


def known(name) -> dict | None:
    """What ``coax.json`` has of a type of cable, by any of its names, or None."""
    return _KNOWN.get(_name(name))


def same_type(a, b) -> bool:
    """Whether two names are of one type of cable."""
    return _name(a) == _name(b) or (known(a) is not None and known(a) is known(b))


def _stands_for(name) -> str:
    """The type a name is of when it is held against what a connector takes. The letter of RG58A/U is the revision of its
    specification: a connector for RG58 is for all of them. Their figures differ, so ``known`` does not say so."""
    name = _name(name)
    rg = re.match(r"(RG\d+)[A-C]?(?:/?U)?$", name)
    row = _KNOWN.get(name) or (_KNOWN.get(rg[1]) if rg else None)
    return row["type"] if row else name


def _made_for(style) -> set:
    """The types a connector model lists: text with alternatives, or several of them. What is in brackets is another
    name of the cable, as in RG405 (.085"), or belongs to its name, as in RG316 (double braid)."""
    given = (style or {}).get("cables") or []
    texts = [re.sub(r"\(([^()]*)\)", lambda m: "/" + m[1] if all(known(n) for n in _OR.split(m[1])) else m[1], str(text))
             for text in (given if isinstance(given, list) else [given])]
    return {_stands_for(n) for text in texts for n in _OR.split(text) if n.strip()}


def takes(style, name) -> bool | None:
    """Whether a connector model is made for a type of cable. None where that cannot be said: the model does not say
    which it takes, or a name on either side is not known and so may be another one of the same cable."""
    listed, asked = _made_for(style), _stands_for(name)
    if asked in listed:
        return True
    return False if listed and listed | {asked} <= _TYPES else None


# ---- a coax in a design --------------------------------------------------------------------------------

def is_centre(design, w: dict) -> bool:
    """Whether a wire is the centre conductor of a coax, which has no gauge, no colour and no insulation of a wire to give."""
    return w.get("core") != "s" and is_coax(design.cables.get(str(w.get("cable") or "")))


def lines(design) -> list:
    """Each coax with one centre conductor, ``[{id, spec, wire, outer, inside, ends, drains}]``: ``wire`` is that
    conductor, ``outer`` its shield where that is a wire, or None, and ``inside`` whether it comes in a finished cable.
    ``ends`` are the two ends of the centre conductor, ``{key, node, splice, connector, style}``, ``style`` the model of
    a connector for coax and None at any other end. ``drains`` are the ends of the shield that the design writes,
    ``{key, node, loose, settled}``, ``settled`` where it is said what becomes of that end. One with two centre conductors
    is left out: :func:`check` says so, and nothing follows from it."""
    out = []
    for cid, spec in design.cables.items():
        mine = [w for w in design.wires if str(w.get("cable") or "") == cid] if is_coax(spec) else []
        inner, outer = [w for w in mine if w.get("core") != "s"], [w for w in mine if w.get("core") == "s"]
        if len(inner) != 1:
            continue
        drains = [(ep, ep["node"], False) for w in outer for ep in (w["_from"], w["_to"])] or [
            (e["_to"], e["at"], e["insulated"]) for e in design.shield_ends if e["cable"] == cid]
        out.append({"id": cid, "spec": spec, "wire": inner[0], "outer": outer[0] if outer else None,
                    "inside": design._bought_made(inner[0]), "ends": [_end(design, inner[0][side]) for side in ("_from", "_to")],
                    "drains": [_drain(design, *d) for d in drains]})
    return out


def _end(design, ep: dict) -> dict:
    style = design.styles.get(str((design.connectors.get(ep["connector"]) or {}).get("style")))
    return {"key": ep["key"], "node": ep["node"], "splice": ep["splice"], "connector": ep["connector"], "style": style if is_rf(style) else None}


def _drain(design, ep, node: str, insulated: bool) -> dict:
    """An end of a shield. On a loose end it is settled by what is said of that: how it is finished, or what it goes to."""
    loose = design.loose_ends.get((ep or {}).get("loose"))
    return {"key": ep["key"] if ep else None, "node": node, "loose": loose["id"] if loose else None,
            "settled": insulated or (bool(loose["finish"] or loose["goes_to"]) if loose else ep is not None)}


def shells(line: dict) -> list:
    """The connectors of a coax whose shell its shield is on."""
    return list(dict.fromkeys(e["connector"] for e in line["ends"] if e["style"]))


def _listed(style: dict) -> list:
    """The cables a model says it is for, as a list however they are written."""
    said = style.get("cables")
    return [str(x) for x in (said if isinstance(said, list) else [said]) if x not in (None, "")]


def _fits(style: dict, name) -> bool | None:
    return takes(dict(style, cables=_listed(style)), name)


def _type(spec: dict) -> str:
    return str(spec.get("type") or "").strip()


def _ohm(it: dict):
    v = _number(it.get("impedance_ohm"))
    return None if v is None else _fmt_len(v)


def _housing(style: dict) -> str:
    return str(style.get("part") or style.get("model") or style.get("id"))


def _said(line: dict) -> dict:
    """What a finding has as evidence of a coax."""
    return {"basis": "coax", "cable": line["id"], "type": _type(line["spec"]), "impedance_ohm": _ohm(line["spec"])}


def _fitted(end: dict) -> dict:
    """And of a connector on it."""
    return {"basis": "coax", "connector": end["connector"], "housing": _housing(end["style"]), "cables": _listed(end["style"]),
            "impedance_ohm": _ohm(end["style"])}


# ---- what the rules find -------------------------------------------------------------------------------

def findings(design) -> list:
    """What the rules find of the coaxial cables.

    * ``coax-shorted`` (block): the centre conductor and the shield of one are on one net.
    * ``coax-connector``: a connector on it is made for other cables. One finding for each.
    * ``coax-impedance``: the impedance given of it and of a connector on it, or of the coax it goes on in, differ.
    * ``coax-joint``: centre conductors end in a splice. One finding for the joint.
    * ``coax-shield``: at an end where no connector takes it, nothing is said of where its shield goes.
    * ``not-coax``: a wire that is in no coax is on a connector for one.

    What comes in a finished cable is fitted and terminated by its maker, so of that only the short and the impedance count."""
    all_ = lines(design)
    return (_shorted(design, all_) + [f for line in all_ for f in _connectors(line)] + _impedances(all_) + _joints(design, all_)
            + [f for line in all_ for f in _open_shields(line)] + _not_coax(design))


def net_of(nets: list, line: dict) -> tuple:
    """The nets the centre conductor and the shield of a coax are on, each None where it is on none."""
    outer = line["outer"]["id"] if line["outer"] else None
    return (next((n for n in nets if line["wire"]["id"] in n["wires"]), None),
            next((n for n in nets if line["id"] in n["shields"] or (outer and outer in n["wires"])), None))


def _shorted(design, all_: list) -> list:
    out, nets = [], design.nets() if all_ else []
    for line in all_:
        centre, shield = net_of(nets, line)
        if centre is None or centre is not shield:
            continue
        ends, drains = [e["key"] for e in line["ends"]], [d["key"] for d in line["drains"] if d["key"]]
        both = [k for k in ends if k in drains]
        points = both or centre["pins"] + centre["splices"]
        message = "The centre conductor and the shield of coax %s are joined %s: the signal goes to its own shield. Fix the wiring: " \
            "this cannot be confirmed." % (line["id"], "at " + join(both) if both else "through the net of %s" % join(points, 8))
        wires = [w["id"] for w in (line["wire"], line["outer"]) if w]
        out.append(finding(COAX_SHORTED, line["id"], message, wires, [line["id"]] + wires + points, [dict(_said(line), pins=points)],
                           {"cable": line["id"], "centre": sorted(ends), "shield": sorted(drains)}))
    return out


def _connectors(line: dict) -> list:
    """The connectors on a coax that are not made for its type."""
    out, name = [], _type(line["spec"])
    for end in {e["connector"]: e for e in line["ends"] if e["style"]}.values() if not line["inside"] else ():
        if _fits(end["style"], name) is not False:
            continue
        made_for = join(_listed(end["style"]), 8)
        message = "%s (%s) is made for %s, and coax %s on it is %s. Choose a connector for that cable, or confirm why it holds." % (
            end["connector"], _housing(end["style"]), made_for, line["id"], name)
        out.append(finding(COAX_CONNECTOR, line["id"], message, [line["wire"]["id"]], [line["id"], end["connector"], line["wire"]["id"]],
                           [_said(line), _fitted(end)],
                           {"cable": line["id"], "type": (known(name) or {}).get("type", _name(name)), "connector": end["connector"], "housing": _housing(end["style"]),
                            "cables": sorted({_name(x) for text in _listed(end["style"]) for x in text.split("/")})}))
    return out


def _impedances(all_: list) -> list:
    """The impedance of a coax against that of each connector on it, and of each coax it goes on in through a splice. A
    connector that is made for its type has settled that of the type: RG55 has 53.5 ohm, and goes on connectors of 50."""
    out, given = [], [(line, _ohm(line["spec"])) for line in all_]
    tail = "Part of the signal comes back from there. Use one impedance all along, or confirm why it is right."
    for n, (line, ohm) in enumerate(given):
        if ohm is None:
            continue
        for end in {e["connector"]: e for e in line["ends"] if e["style"]}.values():
            theirs, name = _ohm(end["style"]), _type(line["spec"])
            if theirs not in (None, ohm) and not (_fits(end["style"], name) and ohm == (known(name) or {}).get("impedance_ohm")):
                out.append(finding(COAX_IMPEDANCE, line["id"], "Coax %s has %s Ω, and %s (%s) on it has %s Ω. %s" % (
                    line["id"], ohm, end["connector"], _housing(end["style"]), theirs, tail), [line["wire"]["id"]],
                    [line["id"], end["connector"], line["wire"]["id"]], [_said(line), _fitted(end)],
                    {"cable": line["id"], "connector": end["connector"], "ohm": [float(ohm), float(theirs)]}))
        for other, theirs in given[n + 1:]:
            at = sorted({e["splice"] for e in line["ends"] if e["splice"]} & {e["splice"] for e in other["ends"]})
            if at and theirs not in (None, ohm):
                out.append(finding(COAX_IMPEDANCE, line["id"], "Coax %s has %s Ω, and goes on at %s in %s, which has %s Ω. %s" % (
                    line["id"], ohm, join(at), other["id"], theirs, tail), [line["wire"]["id"], other["wire"]["id"]],
                    [line["id"], other["id"], *at, line["wire"]["id"], other["wire"]["id"]], [_said(line), _said(other)],
                    {"cables": sorted([[line["id"], float(ohm)], [other["id"], float(theirs)]]), "at": at}))
    return out


def _joints(design, all_: list) -> list:
    """The splices a centre conductor ends in. One that comes in a finished cable is not made here."""
    here, at = design._joints_here(), {}
    for line in all_:
        for end in line["ends"]:
            if end["splice"] in here:
                at.setdefault(end["splice"], []).append(line)
    held = {sid: sorted(owner["id"] for owner, _side, ep in design._held() if ep["splice"] == sid) for sid in at}
    out = []
    for sid, on in at.items():
        on = list({line["id"]: line for line in on}.values())
        cables, wires = [line["id"] for line in on], [line["wire"]["id"] for line in on]
        out.append(finding(COAX_JOINT, sid, "The centre conductor%s of coax %s end%s in splice %s: the shield is open there, and the impedance is not "
                           "that of the cable. Run one coax through, join two with connectors, or confirm why a joint is right." % (
                               "" if len(on) == 1 else "s", join(cables, 8), "s" if len(on) == 1 else "", sid), wires, [sid] + cables + wires,
                           [_said(line) for line in on], {"splice": sid, "cables": sorted(cables), "joined": held[sid]}))
    return out


def _open_shields(line: dict) -> list:
    """The ends of a coax where its shield goes nowhere and nothing is said of it. What is written of the ends of its
    shield and cannot be read is an error already (``bad-shield`` and the like), so nothing is said on top of that."""
    raw, drains = line["spec"].get("shield_ends"), line["drains"]
    if line["inside"] or (not line["outer"] and isinstance(raw, list) and len(raw) != len(drains)) or (raw and not isinstance(raw, list)):
        return []
    nodes = [e["node"] for e in line["ends"]]
    apart = [d for d in drains if d["node"] not in nodes]           # on a ring terminal beside the connector, say
    out = []
    for end in line["ends"]:
        mine = next((d for d in drains if d["node"] == end["node"]), None)
        if end["style"]:
            continue
        mine = mine or (apart.pop(0) if apart else None)
        if mine and mine["settled"]:
            continue
        loose = mine["loose"] if mine else None
        found = finding(COAX_SHIELD, line["id"], "At %s the shield of coax %s %s. %s" % (
            end["key"], line["id"], "is on loose end %s, and what is done with it there is not said" % loose if loose else "goes nowhere",
            "Say how it is finished or what it goes to, or confirm why it is left open." if loose else
            "Join it to a pin or a splice, say that it is insulated, or confirm why it is left open." + (
                " If the connector takes it on its shell, its model lacks the category RF coaxial." if end["connector"] else "")), [line["wire"]["id"]],
            [line["id"], end["key"], line["wire"]["id"]] + ([loose] if loose else []), [dict(_said(line), at=end["key"])],
            {"cable": line["id"], "at": end["key"]})
        out.append(dict(found, needs=[need("loose_end", loose, "finish") if loose else need("cable", line["id"], "shield_ends")]))
    return out


def _not_coax(design) -> list:
    """The wires on a connector for coax that are in none. A cable without a kind is read as before there was one: with a
    shield and one core in it, it was the way to write a coax."""
    out = []
    for w in design.wires:
        cid = str(w.get("cable") or "")
        spec = design.cables.get(cid) or {}
        if is_coax(spec) or w.get("core") == "s" or design._bought_made(w):
            continue
        ends = [e for e in (_end(design, w["_from"]), _end(design, w["_to"])) if e["style"]]
        if not ends or (spec.get("shield") and _count(spec.get("cores")) in (None, 1)
                        and sum(str(x.get("cable") or "") == cid and x.get("core") != "s" for x in design.wires) == 1):
            continue
        pins = [e["key"] for e in ends]
        message = "%s is on %s, which %s for coaxial cable, and is in none: nothing is joined to the shell%s. Put it in a coax (a cable of kind " \
            "coax), choose another connector, or confirm why it is right." % (
                w["id"], join(pins), "is" if len(ends) == 1 else "are", "" if len(ends) == 1 else "s")
        out.append(finding(NOT_COAX, w["id"], message, [w["id"]], [w["id"]] + pins, [dict(_fitted(e), wire=w["id"], at=e["key"]) for e in ends],
                           {"wire": w["id"], "ends": sorted([e["key"], _housing(e["style"])] for e in ends)}))
    return out


# ---- what cannot be, and what is not checked -------------------------------------------------------------

def check(design) -> None:
    """What is written of a coaxial cable and cannot be so, or cannot be checked."""
    for iid, it in [*design.cables.items(), *design.styles.items()]:
        if it.get("impedance_ohm") not in (None, "") and _number(it["impedance_ohm"]) is None:
            design._issue("error", "bad-figure", iid, "impedance_ohm must be a number above 0, in ohm (found %r)" % (it["impedance_ohm"],))
    for cid, spec in design.cables.items():
        if spec.get("kind") not in (None, "") and not is_coax(spec):
            design._issue("warning", "bad-coax", cid, "kind %r is not known, so %s is taken as a cable like any other%s" % (
                spec["kind"], cid, meant(spec["kind"], [KIND]) or ": the one kind there is a word for is %s" % KIND))
        inner = [w for w in design.wires if str(w.get("cable") or "") == cid and w.get("core") != "s"] if is_coax(spec) else []
        wrong = (["%d wires in it (%s)" % (len(inner), join([w["id"] for w in inner], 8))] if len(inner) > 1 else []) + (
            ["%d cores" % spec["cores"]] if is_coax(spec) and _count(spec.get("cores")) not in (None, 1) else [])
        if wrong:
            design._issue("error", "bad-coax", cid, "a coaxial cable has one centre conductor and its shield, and %s has %s" % (cid, " and ".join(wrong)))
    for line in lines(design):
        name, ends = _type(line["spec"]), {e["connector"]: e["style"] for e in line["ends"] if e["style"]}
        open_ = [c for c, style in ends.items() if _fits(style, name) is None]
        if line["inside"] or not name or not open_:
            continue
        silent = [c for c in open_ if not _listed(ends[c])]
        why = (["%s is not a type that is known here" % name] if known(name) is None else []) + (
            ["the model of %s does not say which cables it takes" % join(silent)] if silent else []) + (
            ["%s is made for %s, and not all of these are types that are known here" % (c, join(_listed(ends[c]), 8)) for c in open_ if c not in silent]
            if known(name) else [])
        design._issue("warning", "coax-unchecked", line["id"], "Whether %s %s made for coax %s is not checked: %s." % (
            join(open_), "is" if len(open_) == 1 else "are", line["id"], ", and ".join(why)),
            [] if known(name) is None else [need("style", sid, "cables") for sid in dict.fromkeys(str(ends[c]["id"]) for c in open_)])
