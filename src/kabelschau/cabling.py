"""The cables the wires of a design run in: what each is bought as, how long it is cut, and what does not add up."""
from __future__ import annotations

from .coax import is_coax, same_type
from .problems import need
from .values import _count, _fmt_len, _num, _number, _size, meant, spec_text


def cable_list(design) -> list:
    """One row per cable that has wires: ``[{cable, type, shield, twisted, wires, length_mm,
    cut_mm}]``. A cable is cut once, to its longest wire."""
    groups: dict = {}
    for w in design.wires:
        if w.get("cable") not in (None, ""):
            groups.setdefault(str(w["cable"]), []).append(w)
    rows = []
    for cid, ws in groups.items():
        spec = design.cables.get(cid, {})
        lengths, cuts = [design.wire_length(w) for w in ws], [design.cut_length(w) for w in ws]
        known = None not in lengths
        rows.append({
            "cable": cid, "kind": "coax" if is_coax(spec) else "", "type": str(spec.get("type") or ""),
            "impedance_ohm": _number(spec.get("impedance_ohm")) if is_coax(spec) else None,
            "shield": bool(spec.get("shield")), "twisted": bool(spec.get("twisted")),
            "wires": [w["id"] for w in ws],
            "length_mm": _fmt_len(max(lengths)) if known else None,
            "cut_mm": _fmt_len(max(cuts)) if known else None,
        })
    return rows


def cable_spec(design, cid: str) -> dict:
    """What a cable is bought as: ``{type, cores, sizes, shield, twisted, pair}``. ``cores`` is the
    cable's own count when it gives one, else the number of its wires but the shield (or its highest
    core number, if more); ``sizes`` the sizes of those wires, each once and sorted, as ``(unit,
    number)`` with unit "awg" or "mm2", and ``("", 0.0)`` for a wire with neither. Cables of equal
    specs are the same thing to buy. What a cable gives for the calculations (its resistance, mass,
    diameter and least bend radius: calc.py) describes it and is not part of its spec. A coax is its type and impedance,
    ``coax`` and ``impedance_ohm`` besides, whatever size is written of its one wire."""
    spec = design.cables.get(cid) or {}
    if is_coax(spec):
        return {"type": str(spec.get("type") or "").strip(), "cores": 1, "sizes": [], "shield": True, "twisted": False, "pair": False,
                "coax": True, "impedance_ohm": _number(spec.get("impedance_ohm"))}
    cores = [w for w in design.wires if str(w.get("cable")) == cid and w.get("core") != "s"]
    numbers = [w["core"] for w in cores if isinstance(w.get("core"), int) and not isinstance(w["core"], bool)]
    n = _count(spec.get("cores")) or max([len(cores)] + numbers)
    sizes = set()
    for w in cores:
        a, m = _size(w.get("awg")), _size(w.get("mm2"))
        sizes.add(("awg", float(a)) if a is not None else ("mm2", float(m)) if m is not None else ("", 0.0))
    return {"type": str(spec.get("type") or "").strip(), "cores": n, "sizes": sorted(sizes),
            "shield": bool(spec.get("shield")), "twisted": bool(spec.get("twisted")), "pair": bool(spec.get("pair"))}


def item(design, cid: str) -> tuple:
    """``(name, note, key)`` of a cable in the bill of materials. Rows of one name and ``key`` add up: cables of one type that
    differ in size, cores, shield or twist do not. One with a part number goes by that (see :func:`check`), and has no key."""
    spec, want = design.cables[cid], cable_spec(design, cid)
    by_number, text = str(spec.get("part") or "").strip(), spec_text(want)
    if want.get("coax"):                    # one without a type or a number is no one knows what: it is a row of its own
        return text if by_number or want["type"] else "coax %s" % cid, "", None if by_number else ("coax", want["impedance_ohm"])
    name = str(spec.get("type") or "cable %s" % cid)
    return name, "" if text in name else text, None if by_number else (
        want["cores"], tuple(want["sizes"]), want["shield"], want["twisted"], want["pair"])


def _apart(a: dict, b: dict) -> bool:
    """Whether two specs, one of them a coax, cannot be one part number. What one of them does not say is no contradiction."""
    return a.get("coax") != b.get("coax") or bool(a["type"] and b["type"] and not same_type(a["type"], b["type"])) \
        or None not in (a["impedance_ohm"], b["impedance_ohm"]) and a["impedance_ohm"] != b["impedance_ohm"]


def check(design) -> None:
    """What each wire's ``cable`` names, a cable's count of cores against the wires in it, and one
    part number bought as one spec. A name is a cable of ``cables``, or a run: loose wires named
    after the run they were listed with, as a converted cable list has them."""
    runs, unknown = {s["id"] for s in design.segments}, {}
    for w in design.wires:
        name = str(w.get("cable") or "")
        if name and name not in design.cables and name not in runs:
            unknown.setdefault(name, []).append(w["id"])
    for name, ids in unknown.items():
        design._issue("error", "unknown-cable", ids[0], "%s in cable %r, which is neither one of the design's cables nor "
                    "a run, so it would not be bought%s" % (
                        "wire %s is" % ids[0] if len(ids) == 1 else "wires %s are" % ", ".join(ids), name,
                        meant(name, [*design.cables, *sorted(runs)]) or ": describe it in cables, by its type or part number"))
    for cid, spec in design.cables.items():
        n = spec.get("cores")
        if n is None:
            continue
        if _count(n) is None:
            design._issue("error", "bad-core", cid, "cores is the number of cores of cable %s, a whole number "
                        "from 1 (found %r)" % (cid, n))
            continue
        if is_coax(spec):                   # it has one, and coax.py says so of any other
            continue
        inside = [w for w in design.wires if str(w.get("cable")) == cid and w.get("core") != "s"]
        over = [w for w in inside if isinstance(w.get("core"), int) and w["core"] > n]
        for w in over:
            design._issue("error", "bad-core", w["id"], "cable %s has %d cores; there is no core %s" % (cid, n, w["core"]))
        if not over and len(inside) > n:
            design._issue("error", "bad-core", cid, "cable %s has %d cores, and %d wires are in it" % (cid, n, len(inside)))
    by_part: dict = {}
    for cid, spec in design.cables.items():
        part = str(spec.get("part") or "").strip()
        if not part or not any(str(w.get("cable")) == cid for w in design.wires):
            continue
        key = (str(spec.get("maker") or "").strip(), part)
        if key not in by_part:
            by_part[key] = cid
            continue
        first = by_part[key]
        a, b = design.cable_spec(first), design.cable_spec(cid)
        # a count of cores not given is the wires in the cable: the part may have more
        na, nb = (_count(design.cables[x].get("cores")) for x in (first, cid))
        cores = a["cores"] != b["cores"] if na and nb else (na or b["cores"]) < b["cores"] or (nb or a["cores"]) < a["cores"]
        if _apart(a, b) if a.get("coax") or b.get("coax") else cores or any(a[k] != b[k] for k in ("sizes", "shield", "twisted", "pair")):
            design._issue("error", "cable-spec-conflict", cid, "cable %s is bought as %s, as cable %s is, but is %s, "
                        "not %s" % (cid, " ".join(x for x in key if x), first, spec_text(b), spec_text(a)))
