"""What a person declares about each pin, for electrical rules: what it is, the voltages it puts on a
net or takes, its supply domain, how it drives, and the differential pair it is half of.

A person declares these, each optional, on a board pin (``devices[].interfaces[].pins[]``) or, for a
harness connector that mates no board, on a pin of the connector (``connectors[].electrical``):

``role``      ``supply-out`` (gives a supply), ``supply-in`` (takes one), ``ground``, ``output``,
              ``input``, ``bidirectional``, ``passive`` (only passes the net on) or ``nc`` (not to be
              connected)
``volts``     ``[min, max]``, or one number for both: for a ``supply-out``, an ``output`` and a
              push-pull ``bidirectional`` pin, the voltages it puts on the net; for a ``supply-in``, an
              ``input`` and a ``bidirectional`` pin, the voltages it is rated for
``domain``    the supply domain the pin belongs to, such as ``3V3`` or ``VBAT``
``drive``     how an ``output`` or ``bidirectional`` pin drives: ``push-pull``, ``open-drain`` or
              ``tri-state``
``pair``, ``polarity``   the differential pair the pin is half of, and which half: ``P`` or ``N``

What KiCad says is kept as it said it. Only one thing from it counts as a declaration: a pin whose type
has ``no_connect`` (the schematic marks it not to be connected). A value that is not one of these is
left out and said (``problems``).
"""
from __future__ import annotations

ATTRIBUTES = ("role", "volts", "domain", "drive", "pair", "polarity")
ROLES = ("supply-out", "supply-in", "ground", "output", "input", "bidirectional", "passive", "nc")
DRIVES = ("push-pull", "open-drain", "tri-state")
POLARITIES = ("P", "N")


def _number(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def read(record) -> tuple:
    """``(declared, problems)``: what a pin record declares, each value checked (a value that is not one
    the rules know is left out, and said why in ``problems``). ``volts`` comes back as ``(min, max)``."""
    rec = record if isinstance(record, dict) else {}
    out, problems = {}, []
    role = str(rec.get("role") or "").strip().lower()
    if role:
        if role in ROLES:
            out["role"] = role
        else:
            problems.append("role %r is not one of %s" % (rec.get("role"), ", ".join(ROLES)))
    v = rec.get("volts")
    if v not in (None, "", []):
        pair = v if isinstance(v, list) else [v]
        nums = [_number(x) for x in pair]
        if len(nums) in (1, 2) and None not in nums and nums[0] <= nums[-1]:
            out["volts"] = (nums[0], nums[-1])
        else:
            problems.append("volts must be a number or [min, max] with min not above max (found %r)" % (v,))
    domain = str(rec.get("domain") or "").strip()
    if domain:
        out["domain"] = domain
    drive = str(rec.get("drive") or "").strip().lower()
    if drive:
        if drive in DRIVES:
            out["drive"] = drive
        else:
            problems.append("drive %r is not one of %s" % (rec.get("drive"), ", ".join(DRIVES)))
    pair, polarity = str(rec.get("pair") or "").strip(), str(rec.get("polarity") or "").strip().upper()
    if pair or polarity:
        if not pair:
            problems.append("polarity %s needs the pair it is half of (pair)" % polarity)
        elif polarity not in POLARITIES:
            problems.append("pair %s needs its polarity, P or N (found %r)" % (pair, rec.get("polarity")))
        else:
            out.update(pair=pair, polarity=polarity)
    return out, problems


def declared(record) -> bool:
    """Whether a pin record declares anything the rules read."""
    return isinstance(record, dict) and any(record.get(k) not in (None, "", []) for k in ATTRIBUTES)


def _kicad_nc(record) -> bool:
    return isinstance(record, dict) and "no_connect" in str(record.get("type") or "")


def declares_nc(record) -> bool:
    """Whether a pin is declared not to be connected: by a person (``role: nc``), or by KiCad's pin type."""
    return read(record)[0].get("role") == "nc" or (not read(record)[0].get("role") and _kicad_nc(record))


def loose_pins(design) -> dict:
    """``{(connector, cavity): record}``: what is declared about the pins of harness connectors."""
    out = {}
    for cid, c in design.connectors.items():
        rows = c.get("electrical")
        for p in rows if isinstance(rows, list) else []:
            if isinstance(p, dict) and p.get("pin") not in (None, ""):
                out.setdefault((cid, design.cavity(cid, p["pin"])), p)
    return out


def problems(design) -> list:
    """``[(where, message)]``: each declared value the rules cannot read, on a board pin or a connector pin."""
    out = []
    for iid, itf in design.interfaces.items():
        for key, rec in itf["_pins"].items():
            for p in read(rec)[1]:
                out.append((iid, "pin %s of %s: %s; it is left out of the electrical rules" % (key, itf.get("ref") or iid, p)))
    for (cid, pin), rec in loose_pins(design).items():
        for p in read(rec)[1]:
            out.append((cid, "pin %s of %s: %s; it is left out of the electrical rules" % (pin, cid, p)))
    for cid, c in design.connectors.items():
        rows = c.get("electrical")
        if rows is not None and not isinstance(rows, list):
            out.append((cid, "electrical must be a list of pins, such as [{pin: 1, role: ground}]"))
    return out
