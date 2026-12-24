"""What a value of a design is read as, and how it is written for a person: a number, a count of pins, a length, a colour,
the size of a wire. Every module that reads a field reads it by these, so this one imports none of them.
"""
from __future__ import annotations

import difflib
import re


def _num(v):
    """A non-negative number, or None. Infinity, not-a-number and an integer past any float are none."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= 1e300:
        return None
    return float(v)


def _number(v, zero: bool = False):
    """A number above 0 (or from 0), or None. One too large for the sums (1e999) is not one."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not v <= 1e300:
        return None
    return float(v) if v > 0 or (zero and v == 0) else None


MAX_PINS = 10000                        # more is a mistake in the file, and every cavity is counted through
_NUMBER = re.compile(r"[0-9]+")         # a cavity number; str.isdigit() also takes ² and other digits int() refuses


def _count(v):
    """A whole number from 1, or None."""
    return v if isinstance(v, int) and not isinstance(v, bool) and v >= 1 else None


def _pin_count(v):
    """A number of pins, also as JSON or another program may give it (``4.0``, ``"4"``), or None."""
    if isinstance(v, float) and v.is_integer() or isinstance(v, str) and _NUMBER.fullmatch(v.strip()):
        v = int(v)
    return v if _count(v) and v <= MAX_PINS else None


_LOOKALIKE = str.maketrans("lio", "110", " _-")


def meant(name, known) -> str:
    """The end of a message on a ``name`` that names nothing: ``; did you mean 'C1'?`` where one of
    ``known`` is close to it, or the same but for what the eye confuses (Cl for C1, case, ``-`` for ``_``)."""
    plain = lambda x: str(x).lower().translate(_LOOKALIKE)          # noqa: E731
    near = [k for k in known if plain(k) == plain(name)] or difflib.get_close_matches(str(name), list(known), n=1, cutoff=0.75)
    return "; did you mean %r?" % near[0] if near else ""


def _fmt_len(v: float) -> float | int:
    return int(v) if float(v).is_integer() else round(v, 3)


# Typical outside diameter of an insulated hook-up wire, in mm, by AWG. An ESTIMATE for sizing
# bundles: real wire varies with insulation type, so treat the derived diameters as a guide.
_WIRE_OD_MM = {32: 0.6, 30: 0.8, 28: 0.9, 26: 1.0, 24: 1.2, 22: 1.4, 20: 1.6, 18: 2.0, 16: 2.4,
               14: 2.9, 12: 3.6, 10: 4.5}
_DEFAULT_OD_MM = 1.0        # a wire with no (or an unlisted) AWG
BEND_FACTOR = 6             # minimum bend radius = this many bundle diameters (rule of thumb)


# colour codes (DIN 47100 / IEC 60757 and the further ones the drawings know)
COLOR_CODES = ("BK", "WH", "GY", "PK", "RD", "OG", "YE", "GN", "TQ", "BU", "VT", "BN",
               "OL", "LB", "BG", "IV", "SL", "CU", "SN", "SR", "GD")


def _known_color(color) -> bool:
    """A hex colour, or one or more codes: RD, or RD/WH or RD:WH for a stripe."""
    c = str(color).strip()
    if c.startswith("#"):
        return True
    parts = [p for p in c.replace(":", "/").replace("-", "/").split("/") if p]
    return bool(parts) and all(p.upper() in COLOR_CODES for p in parts)


def wire_area_mm2(awg) -> float | None:
    """Conductor cross-section of an AWG size in mm2, or None if `awg` is not a number."""
    try:
        n = float(awg)
    except (TypeError, ValueError, OverflowError):
        return None
    return None if n != n else 0.012668 * 92 ** ((36 - max(-150.0, min(n, 1000.0))) / 19.5)     # a mistyped size stays finite


def _size(v) -> float | None:
    return None if isinstance(v, bool) else _num(v)


def wire_gauge(w: dict) -> str:
    """A wire's size as text, for reading: ``AWG 24``, ``0.5 mm²``, or "" if it has neither. The
    numbers themselves are in the rows' ``awg`` and ``mm2``."""
    if _size(w.get("awg")) is not None:
        return "AWG %s" % _fmt_len(float(w["awg"]))
    if _size(w.get("mm2")) is not None:
        return "%s mm²" % _fmt_len(float(w["mm2"]))
    return ""


def wire_type(w: dict) -> str:
    """What kind of wire it is, as UL1061, "" where the design does not say."""
    return str(w.get("type") or "").strip()


def gauge_cells(w: dict) -> dict:
    """``{awg, mm2, gauge}`` for a row: the two sizes as numbers (None where not given) and the text."""
    a, m = _size(w.get("awg")), _size(w.get("mm2"))
    return {"awg": None if a is None else _fmt_len(a), "mm2": None if m is None else _fmt_len(m),
            "gauge": wire_gauge(w)}


def size_text(size) -> str:
    """A size as ``(unit, number)`` (see ``Design.cable_spec``) as text: ``24 AWG``, ``0.5 mm²`` or ``no size``."""
    unit, v = size
    return "%s AWG" % _fmt_len(v) if unit == "awg" else "%s mm²" % _fmt_len(v) if unit == "mm2" else "no size"


def spec_text(spec: dict) -> str:
    """A cable's spec (``Design.cable_spec``) as text: ``2 x 24 AWG, shielded``, or ``3 cores: 22 AWG,
    24 AWG`` where its wires differ in size. A coax is its type and impedance, ``RG316, 50 Ω``: that it has one core and a
    shield need not be said."""
    if spec.get("coax"):
        return ", ".join([spec["type"] or "coax"] + (["%s Ω" % _fmt_len(spec["impedance_ohm"])] if spec["impedance_ohm"] else []))
    n, sizes = spec["cores"], spec["sizes"]
    if len(sizes) == 1 and sizes[0][0]:
        head = "%d x %s" % (n, size_text(sizes[0]))
    else:
        head = "%d core%s" % (n, "" if n == 1 else "s") + (": " + ", ".join(map(size_text, sizes))
                                                           if any(s[0] for s in sizes) else "")
    return ", ".join([head] + [word for word, on in (("shielded", spec["shield"]), ("twisted", spec["twisted"]),
                                                    ("pair", spec["pair"])) if on])


def wire_area(w: dict) -> float | None:
    """A wire's conductor cross-section in mm2: its ``mm2`` if given, else from its AWG."""
    m = w.get("mm2")
    if _num(m) is not None and not isinstance(m, bool) and float(m) > 0:
        return float(m)
    return wire_area_mm2(w.get("awg"))


def wire_od_mm(awg) -> float:
    try:
        return _WIRE_OD_MM.get(int(float(awg)), _DEFAULT_OD_MM)
    except (TypeError, ValueError, OverflowError):
        return _DEFAULT_OD_MM


def wire_od(w: dict) -> float:
    """Estimated outside diameter of a wire in mm: by its AWG where the table lists it, else from its
    conductor's cross-section (0.4 mm + 1.56 x the conductor's diameter, which matches the table
    within 0.1 mm), else 1 mm."""
    a = _size(w.get("awg"))
    if a is not None and float(a).is_integer() and int(a) in _WIRE_OD_MM:
        return _WIRE_OD_MM[int(a)]
    area = wire_area(w)
    if area:
        return round(0.4 + 1.56 * (4 * area / 3.141592653589793) ** 0.5, 2)
    return _DEFAULT_OD_MM
