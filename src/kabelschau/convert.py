"""Convert a version-1 cable list (point-to-point cables) into a version-2 design document.

A point-to-point cable is the simplest branching harness: two connector nodes joined by one
segment, with every conductor a pin-to-pin wire. Connectors shared by several cables (same
``cref``) become nodes with several segments.
"""
from __future__ import annotations

import math
import re

from . import model
from .design import FORMAT_VERSION

_SEGMENT_KEYS = ("type", "twisted", "coax")


def _safe_id(s: str) -> str:
    return re.sub(r"[.\s]+", "_", str(s)) or "X"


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

    segments, wires = [], []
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
        signal = (cable.get("signal") or "").strip()
        for w in link["wires"]:
            wire = {"from": "%s.%s" % (cid[link["from_cref"]], w["from_pin"]),
                    "to": "%s.%s" % (cid[link["to_cref"]], w["to_pin"])}
            if w["label"] or signal:
                wire["signal"] = w["label"] or signal
            if w["color"]:
                wire["color"] = w["color"]
            if cable.get("awg") is not None:
                wire["awg"] = cable["awg"]
            wire["cable"] = cable_id
            # A v1 conductor belongs to this physical run, even if a shorter route exists.
            wire["via"] = [cable_id]
            wires.append(wire)

    return {
        "kabelschau": FORMAT_VERSION,
        "name": name,
        "styles": [style_by_id[s] for s in used_styles],
        "connectors": connectors,
        "topology": {"nodes": [], "segments": segments},
        "splices": [],
        "wires": wires,
    }
