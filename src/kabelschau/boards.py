"""What is known of a board's connectors, whichever program the board was read from: which part it is, which net each of
its pins is on, whether it is fitted, and which housings mate it. kicad.py and altium.py read a board into this form, and
the rules (checks.py, mating.py) and the graph (graph.py) judge a harness by it.
"""
from __future__ import annotations

import re

from .names import join as _join, net_role
from .problems import issue as _issue

_REF_CONNECTOR = re.compile(r"(?:J|P|X|CN|CON|XS|XP|XJ|JK)\d", re.I)
_PART_FIELDS = ("mpn", "manufacturerpartnumber", "mfrpartnumber", "mfrpn", "mfrno", "partnumber", "pn")
_MAKER_FIELDS = ("manufacturer", "mfr", "manufacturername", "maker", "mfg")


def _natural(pin: str):
    return [(0, int(t), "") if t.isdigit() else (1, 0, t) for t in re.findall(r"\d+|\D+", pin)] or [(2, 0, "")]


def _field(props: dict, names: tuple) -> str:
    for k, v in props.items():
        if re.sub(r"[^a-z]", "", k.lower()) in names and str(v).strip() not in ("", "~"):
            return str(v).strip()
    return ""


def _summary(board) -> dict:
    parts = board["parts"] if board else []
    return {"parts": len(parts), "connectors": sum(1 for p in parts if p["connector"]),
            "nets": len({q.get("net") for p in parts for q in p["pins"] if q.get("net")})}


def _pins(pads: dict, counts: dict, ref: str, issues: list, auto=()) -> list:
    """``pads``: pin number -> [(net or None, function, type)]. One pin per number. ``auto`` are nets the
    board's program named itself, besides those that KiCad's own names show."""
    out = []
    for num in sorted(pads, key=_natural):
        entries = pads[num]
        nets = sorted({n for n, _, _ in entries if n})
        function = next((f for _, f, _ in entries if f), "")
        ptype = next((t for _, _, t in entries if t), "")
        pin: dict = {"pin": num}
        if len(nets) > 1:
            pin.update(state="conflict", conflict=[{"net": n, "source": "pad"} for n in nets])
            issues.append(_issue("pad-net-conflict", "Pads %s of %s are on different nets: %s." % (num, ref, ", ".join(nets)),
                                 ref, refs=[ref]))
        elif not nets:
            pin["state"] = "nc" if "no_connect" in ptype else "none"
        elif nets[0].startswith("unconnected-(") or "no_connect" in ptype:
            pin["state"] = "nc"
        else:
            pin["state"] = "unnamed" if nets[0].startswith("Net-(") or nets[0] in auto else "net"
            pin["net"] = nets[0]
            if counts.get(nets[0], 0) <= 1:
                pin["alone"] = True                    # the net reaches nothing else on this board
        if function:
            pin["function"] = function
        if ptype:
            pin["type"] = ptype
        out.append(pin)
    return out


def pin_state(p) -> str:
    """What is known of a pin as a design records it: ``net``, one a person named, which says the same thing wherever it
    lands; ``unnamed``, a net the board's program named; ``nc``, marked not connected; ``conflict``, its files
    disagree; ``none``."""
    if not p:
        return "none"
    if p.get("nc") or p.get("nets"):
        return "nc" if p.get("nc") else "conflict"
    if not p.get("net"):
        return "none"
    return "unnamed" if p.get("auto") or str(p["net"]).startswith(("Net-(", "unconnected-(")) else "net"


# ---- the pads of its shell -------------------------------------------------------------------------------

_CHASSIS = re.compile(r"(?:CHASSIS|CHGND|SHIELD|SHLD|SHELL|EARTH|PE(?![A-Z]))", re.I)


def idle(nets) -> bool:
    """Every net is none, a ground or the chassis: what a tab or a shell is soldered to."""
    return all(not n or net_role(n)["role"] == "ground" or _CHASSIS.match(n) for n in nets)


def contact_numbers(pads, shell):
    """The numbers of a connector's contacts, where they are 1 to n without a gap and every other pad has the name of one
    of its shell (``shell``, a pattern: each program's libraries have their own names); else None, for then nobody can
    say which pads are contacts."""
    numbers = sorted(int(p) for p in pads if re.fullmatch(r"[1-9]\d{0,3}", p))
    if numbers != list(range(1, len(numbers) + 1)) or not all(shell.match(p) for p in pads if not re.fullmatch(r"[1-9]\d{0,3}", p)):
        return None
    return numbers


# ---- what mates it ---------------------------------------------------------------------------------------

def _norm(s) -> str:
    return re.sub(r"[^0-9A-Z]", "", str(s or "").upper())


def electrical_count(part: dict) -> int:
    """The pins a mating housing needs: up to the highest pin number when every pin is numbered,
    otherwise one for each pin."""
    pins = [p["pin"] for p in part["pins"]]
    return max(int(p) for p in pins) if pins and all(p.isdigit() for p in pins) else len(pins)


def _series(mates) -> list:
    """The board parts a housing mates, as written in a library: ``503763``, ``SM04B-SRSS-TB (side) /
    BM04B-SRSS-TB (top)``, ``214525 / 505567``. Each as ``(written, normalised)``."""
    out = []
    for alt in re.split(r"/|,|;|\bor\b", re.sub(r"\([^)]*\)", " ", str(mates or ""))):
        n = _norm(alt)
        if len(n) >= 4:
            out.append((alt.strip(), n))
    return out


def mates(style: dict, part: dict) -> tuple:
    """``(basis, score)``: why the housing ``style`` mates the board part ``part`` (``{part, footprint}``),
    from what it lists as mating (``mates``): one of them is the board's part number (score 3) or is
    named in its footprint (score 2). ``("", 0)`` when none is."""
    board_part, footprint = _norm(part.get("part")), _norm(str(part.get("footprint") or "").split(":")[-1])
    basis, score = "", 0.0
    for written, series in _series((style or {}).get("mates")):
        if board_part and board_part.startswith(series):
            return "mates %s, and the board's part is %s" % (written, part["part"]), 3.0
        if series in footprint and not basis:
            basis, score = "mates %s, which the footprint %s names" % (written, str(part["footprint"]).split(":")[-1]), 2.0
    return basis, score


def _board_count(pins) -> int:
    """The pins a mating housing needs (as electrical_count): up to the highest pin number when
    every pin is numbered, otherwise one for each pin."""
    pins = [str(p) for p in pins]
    return max(int(p) for p in pins) if pins and all(re.fullmatch(r"[0-9]{1,9}", p) for p in pins) else len(pins)


def cavities(pins: list) -> tuple:
    """``({board pin: harness pin}, how many)`` of the plug on a board connector with these pins: the same number where every
    pin is numbered, as housings number their cavities as the header does its pins; else the pins in order, from 1."""
    if pins and all(p.isdigit() for p in pins):
        return {p: int(p) for p in pins}, max(int(p) for p in pins)
    return {p: i for i, p in enumerate(sorted(pins, key=_natural), 1)}, len(pins)


# ---- whether it is fitted --------------------------------------------------------------------------------

def dnp_state(value) -> str:
    """Whether a board connector is fitted, from its ``dnp`` as a design records it: ``{file format:
    true or false}``, each file read saying whether the part is not fitted (DNP). ``yes`` (not
    fitted), ``no`` (fitted), ``conflict`` (the files disagree) or ``unknown`` (nothing recorded, or
    no file could say). ``true`` or ``false`` alone, as a person may write it, is taken as said."""
    if isinstance(value, bool):
        return "yes" if value else "no"
    said = {v for v in value.values() if isinstance(v, bool)} if isinstance(value, dict) else set()
    if not said:
        return "unknown"
    return "conflict" if len(said) > 1 else "yes" if True in said else "no"


def _said(value) -> str:
    """What each file said: ``kicad-pcb: not fitted, kicad-netlist: fitted``."""
    said = value.items() if isinstance(value, dict) else ()
    return ", ".join("%s: %s" % (k, "not fitted" if v else "fitted") for k, v in said if isinstance(v, bool))


def dnp_words(value) -> str:
    """A board connector's ``dnp`` for a person: ``not fitted, as kicad-pcb says``."""
    state = dnp_state(value)
    said = [k for k, v in value.items() if isinstance(v, bool)] if isinstance(value, dict) else []
    if state == "conflict":
        return "fitted or not: the files disagree (%s)" % _said(value)
    if state == "unknown":
        return "not recorded"
    word = "not fitted" if state == "yes" else "fitted"
    return "%s, as %s %s" % (word, _join(said), "say" if len(said) > 1 else "says") if said else word
