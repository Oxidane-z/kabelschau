"""Convert a version-1 cable list (point-to-point cables) into a version-2 design document.

A point-to-point cable is the simplest branching harness: two connector nodes joined by one
segment, with every conductor a pin-to-pin wire. Connectors shared by several cables (same
``cref``) become nodes with several segments.
"""
from __future__ import annotations

import math
import re

from . import model
from .formats import format_version

_SEGMENT_KEYS = ("type", "twisted", "coax", "status")
_COAX = ("coax", "rf")              # types that say a cable is a coax, and not which


def _safe_id(s: str) -> str:
    return re.sub(r"[.\s]+", "_", str(s)) or "X"


def _size(*values) -> dict:
    """``{awg: 28}`` or ``{mm2: 0.5}`` from the first of ``values`` given: a number, or text such as
    ``28 AWG``. Any other text stays as it is in ``awg``, where the checks report it."""
    v = next((v for v in values if v not in (None, "")), None)
    if not isinstance(v, str):
        return {} if v is None else {"awg": v}
    n = re.fullmatch(r"\s*(?:awg)?\s*([0-9.]+)\s*(awg|mm2|mm²)?\s*", v, re.I)
    try:
        number = float(n.group(1)) if n else None
    except ValueError:
        number = None
    if number is None:
        return {"awg": v}
    return {"mm2" if (n.group(2) or "").lower().startswith("mm") else "awg": int(number) if number.is_integer() else number}


def _is_coax(cable: dict) -> bool:
    """Whether the list says that a cable is a coax: ``coax: true``, or a type that is one. The old drawing (render.is_coax)
    also takes a cable for one by the names of its connectors. That only chooses a picture, so nothing is made of it here."""
    if cable.get("coax") is not None:
        return bool(cable["coax"])
    t = str(cable.get("type") or "").strip().lower()
    return "coax" in t or t in _COAX + ("rg178", "rg316", "rg174")


def _twists(cable: dict, wires: list) -> list:
    """The groups of wires twisted together, each a list of places in ``wires``, as the old drawing twists them
    (render.twist_groups): with ``twisted: true`` pairs in pin order, else the wires that name one ``twist`` and the pairs of
    pins that ``twisted`` lists."""
    said, pins = cable.get("twisted"), [w["from_pin"] for w in wires]
    if said is True:
        order = sorted(range(len(pins)), key=lambda i: int(pins[i]) if pins[i].isdigit() else 1 << 30)
        return [order[i:i + 2] for i in range(0, len(order) - 1, 2)]
    named: dict = {}
    for i, raw in enumerate(cable.get("wires") or []):
        if raw.get("twist") not in (None, "", False):
            named.setdefault(str(raw["twist"]), []).append(i)
    listed = [[str(p) for p in pair] for pair in said if isinstance(pair, list)] if isinstance(said, list) else []
    listed = [[i for i, p in enumerate(pins) if p in pair] for pair in listed]
    found, used = [], set()
    for group in [*named.values(), *listed]:
        if len(group) > 1 and not used & set(group):
            found.append(group)
            used |= set(group)
    return found


def v1_to_v2(doc: dict, styles: list | None = None, name: str = "harness") -> dict:
    """``doc`` is a parsed v1 file (``cables``, optional ``connectors`` and ``styles``); ``styles``
    is an optional separate style library (a list of style dicts) merged over the file's own."""
    doc = doc or {}
    style_list = [s for s in list(doc.get("styles") or []) + list(styles or [])
                  if isinstance(s, dict) and s.get("id")]
    style_by_id = {s["id"]: s for s in style_list}
    conn_defs = {c["id"]: c for c in (doc.get("connectors") or []) if isinstance(c, dict) and c.get("id")}
    cables = list(doc.get("cables") or [])
    groups = {id(c): network for network, members in model.networks(cables).items() for c in members}
    pinout = model.aggregate_pinout(cables, name, conn_defs, style_by_id)

    cid = {c["cref"]: _safe_id(c["cref"]) for c in pinout["connectors"]}
    used_styles: list = []
    connectors = []
    for c in pinout["connectors"]:
        out = {"id": cid[c["cref"]], "label": c["name"]}
        ref = (conn_defs.get(c["cref"]) or {}).get("style_ref")
        if ref in style_by_id:
            out["style"] = ref
            if ref not in used_styles:
                used_styles.append(ref)
            if c["pincount"] > int(style_by_id[ref].get("pincount") or 0):
                out["pincount"] = c["pincount"]      # the cables use more pins than the style declares
        else:
            out["model"] = c["model"]
            out["pincount"] = c["pincount"]
        connectors.append(out)

    segments, wires, specs, twist = [], [], [], 0
    ids = set(cid.values()) | {str(c.get("id", "?")) for c in cables}
    for link in pinout["links"]:
        cable = link["cable"]
        cable_id = str(cable.get("id", "?"))
        seg = {"id": cable_id, "between": [cid[link["from_cref"]], cid[link["to_cref"]]],
               "network": groups[id(cable)]}
        if cable.get("length_mm") is not None:
            seg["length_mm"] = cable["length_mm"]
        for k in _SEGMENT_KEYS:
            if cable.get(k) not in (None, ""):
                seg[k] = cable[k]
        # A v1 direction has no canvas coordinates until the editor lays out the connectors.
        fold = cable.get("fold")
        if (isinstance(fold, list) and len(fold) == 2
                and all(type(v) in (int, float) and math.isfinite(v) for v in fold)):
            seg["fold"] = fold
        elif fold is True:
            seg["fold_hint"] = "auto"
        elif isinstance(fold, str):
            direction = fold.strip().lower()
            if direction in ("up", "above", "top"):
                seg["fold_hint"] = "up"
            elif direction in ("down", "below", "bottom"):
                seg["fold_hint"] = "down"
        segments.append(seg)
        coax, pairs = _is_coax(cable) and len(link["wires"]) == 1, _twists(cable, link["wires"])
        kind, said = str(cable.get("type") or ""), seg.get("twisted")
        if pairs and len(pairs) >= (len(said) if isinstance(said, list) else 1):
            seg.pop("twisted", None)                    # the cable or its wires say it; a pair that is not there stays to be seen
        if coax:
            seg.pop("coax", None)
        if coax or cable.get("shield"):
            # a shield is a cable's: with one it is bought as a cable, not as the loose wires of a run
            spec = {"id": cable_id, **({"kind": "coax"} if coax else {}),
                    **({"type": kind} if kind and not (coax and kind.strip().lower() in _COAX) else {}),
                    **({"shield": True} if cable.get("shield") else {})}
            if [len(p) for p in pairs] == [len(link["wires"])]:
                spec["twisted"], pairs = True, []       # all of its cores together: the cable is twisted
            specs.append(spec)
        named = {}
        for p in pairs:
            twist = next(n for n in range(twist + 1, twist + len(ids) + 2) if "T%d" % n not in ids)
            named.update({i: "T%d" % twist for i in p})
        signal = (cable.get("signal") or "").strip()
        for i, (w, raw) in enumerate(zip(link["wires"], cable.get("wires") or [{}])):
            wire = {"from": "%s.%s" % (cid[link["from_cref"]], w["from_pin"]),
                    "to": "%s.%s" % (cid[link["to_cref"]], w["to_pin"])}
            if w["label"] or signal:
                wire["signal"] = w["label"] or signal
            if w["color"]:
                wire["color"] = w["color"]
            wire.update(_size(raw.get("awg"), raw.get("gauge"), cable.get("awg"), cable.get("gauge")))
            wire["cable"] = cable_id
            # A v1 conductor belongs to this physical run, even if a shorter route exists.
            wire["via"] = [cable_id]
            if i in named:
                wire["twist"] = named[i]
            wires.append(wire)

    out = {
        "kabelschau": 2,
        "name": name,
        "styles": [style_by_id[s] for s in used_styles],
        "connectors": connectors,
        "topology": {"nodes": [], "segments": segments},
        "splices": [],
        **({"cables": specs} if specs else {}),
        "wires": wires,
    }
    return dict(out, kabelschau=format_version(out))
