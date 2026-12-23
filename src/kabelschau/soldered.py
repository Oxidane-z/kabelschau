"""One-pin connectors that stand for a wire soldered to something, written as what they are.

Before a wire could end in no connector (``loose_ends``), one soldered to a cell or an antenna was drawn
as a connector with one pin, which the bill of materials then counts as a housing to buy. Nothing in the
file tells such a one from a ring terminal or a test clip, so nothing is changed by itself:
:func:`candidates` lists the one-pin connectors for a person to choose from, and :func:`convert`
rewrites those chosen. A connector that says something a soldered end cannot is not offered for change,
with the reason.

A converted connector becomes a branch node with its id, so every run, route and length stays as it was,
and each wire on it ends on a loose end of its own there: ``CELL.1`` is ``CELL-1``, soldered, and goes to
what the connector's label said.
"""
from __future__ import annotations

import copy
import re

_SAYS = re.compile(r"solder", re.I)
_BOUGHT = (("part", "it has a part number"), ("terminal", "its model has a terminal"), ("terminals", "its model has terminals"),
           ("seal", "its model has a seal"), ("plug", "its model has a cavity plug"), ("prebuilt", "it comes on a finished cable"),
           ("signals", "its model names the signal of its pin"), ("pins", "its model names its pin"))


def _given(v) -> bool:
    return v not in (None, "", [], {}, False)


def _refs(doc: dict, cid: str) -> list:
    """Where a wire or a shield end of the file names a pin of the connector: ``[(mapping, field)]``."""
    on = lambda v: isinstance(v, str) and v.rpartition(".")[0] == cid                          # noqa: E731
    found = [(w, side) for w in doc.get("wires") or [] for side in ("from", "to") if on(w.get(side))]
    return found + [(e, "to") for c in doc.get("cables") or [] for e in c.get("shield_ends") or [] if on(e.get("to"))]


def _blocked(design, doc: dict, cid: str, held: list) -> str:
    """Why a connector cannot become a soldered end without losing something it says, or ""."""
    c = design.connectors[cid]
    style = design.styles.get(str(c.get("style"))) or {}
    why = next((words for key, words in _BOUGHT if _given(style.get(key))), "")
    if any(b["connector"] == cid for b in design.bindings):
        why = "it plugs into a board"
    elif any(cid in (m["from"], m["to"]) for m in design.mates):
        why = "it is mated to another connector"
    elif _given(c.get("electrical")):
        why = "what its pin carries is declared (electrical)"
    elif any(_given(w.get("shield_terminal" if side == "shield" else side + "_terminal")) for w, side, _ep in held):
        why = "a terminal is chosen for a wire on it"
    elif len(held) > 1 and any(p.rpartition(".")[0] == cid for ld in design.loads for p in ld["supply"] + ld["return"]):
        why = "a load runs through it, and it has several wires"
    elif len(held) != len(_refs(doc, cid)):
        why = "a wire on it has an error"
    return why


def candidates(doc: dict) -> list:
    """The connectors of a design with one pin and a wire on it, which may be soldered ends: ``[{connector,
    label, model, wires, says_solder, blocked}]``. ``says_solder`` where its label or model speaks of
    solder; ``blocked`` says why it cannot be converted, "" where it can. Those that say so come first."""
    from .design import Design
    design = Design(doc)
    held: dict = {}
    for w, side, ep in design._held():
        if ep["connector"]:
            held.setdefault(ep["connector"], []).append((w, side, ep))
    out = []
    for cid, c in design.connectors.items():
        if design.pincount(cid) != 1 or cid not in held:
            continue
        style = design.styles.get(str(c.get("style"))) or {}
        said = " ".join(str(x) for x in (c.get("label"), c.get("model"), style.get("model"), style.get("category"), style.get("note")) if x)
        out.append({"connector": cid, "label": str(c.get("label") or ""), "model": str(style.get("model") or c.get("model") or ""),
                    "wires": [w["id"] for w, _side, _ep in held[cid]], "says_solder": bool(_SAYS.search(said)),
                    "blocked": _blocked(design, doc, cid, held[cid])})
    return sorted(out, key=lambda r: (bool(r["blocked"]), not r["says_solder"]))


def convert(doc: dict, connectors: list, at: dict = None, accept_loss: bool = False) -> dict:
    """The design with these one-pin connectors written as soldered ends: ``{document, converted, issues}``.
    ``at`` may give the point each is drawn at, ``{connector: [x, y]}``: a connector is placed by its
    corner and a node by its centre, which only the editor knows. ``converted`` is ``[{connector,
    loose_ends}]``. All of them or none: with an error in ``issues``, ``document`` is None. A warning names
    each confirmation that no longer holds, as what it was about ends otherwise now; ``document`` is then
    None too, unless ``accept_loss`` says that they may lapse."""
    from .design import Design
    offered, issues = {r["connector"]: r for r in candidates(doc)}, []
    chosen = [str(c) for c in dict.fromkeys(connectors or [])]
    for cid in chosen:
        why = offered[cid]["blocked"] if cid in offered else "it is not a connector with one pin and a wire on it"
        if why:
            issues.append({"level": "error", "code": "not-soldered", "where": cid, "message": "%s cannot be a soldered end: %s." % (cid, why)})
    if issues:
        return {"document": None, "converted": [], "issues": issues}
    out, converted = copy.deepcopy(doc), []
    was = Design(doc)
    taken = set(was.connectors) | set(was.nodes) | set(was.splices) | set(was.loose_ends)
    for cid in chosen:
        c = next(x for x in out["connectors"] if str(x.get("id")) == cid)
        style, mine, now = was.styles.get(str(c.get("style"))) or {}, [], {}
        for it, field in _refs(out, cid):
            n = len(mine) + 1
            while "%s-%d" % (cid, n) in taken:
                n += 1
            end = {"id": "%s-%d" % (cid, n), "at": cid, "finish": "soldered"}
            if style.get("strip_mm") not in (None, ""):
                end["strip_mm"] = style["strip_mm"]
            end["goes_to"] = str(c.get("label") or cid)
            now[it[field]], it[field] = end["id"], end["id"]
            taken.add(end["id"])
            mine.append(end)
        for ld in out.get("loads") or []:
            for leg in ("supply", "return"):
                if isinstance(ld.get(leg), list):                  # one wire is on it, or it would not be offered
                    ld[leg] = [mine[0]["id"] if str(p).rpartition(".")[0] == cid else p for p in ld[leg]]
        out["connectors"] = [x for x in out["connectors"] if x is not c]
        point = (at or {}).get(cid) or c.get("pos")
        out["topology"] = dict(out.get("topology") or {})
        out["topology"]["nodes"] = list(out["topology"].get("nodes") or []) + [dict({"id": cid}, **({"pos": list(point)} if point else {}))]
        out["loose_ends"] = list(out.get("loose_ends") or []) + mine
        view = (out.get("system_view") or {}).get("connectors")
        if isinstance(view, dict):
            view.pop(cid, None)
        converted.append({"connector": cid, "loose_ends": [e["id"] for e in mine]})
    for a, b in zip(was.confirmations, Design(out).confirmations):
        if a["state"] == "confirmed" and b["state"] != "confirmed":
            issues.append({"level": "warning", "code": "confirmation-void", "where": a["wires"][0] if a["wires"] else "",
                           "message": "The confirmation of %s (%s) by %s no longer holds: a wire it is about ends on a soldered "
                                      "end now." % (", ".join(a["wires"]) or "a finding", a["rule"], a["by"])})
    if issues and accept_loss is not True:
        return {"document": None, "converted": [], "issues": issues}
    return {"document": out, "converted": converted, "issues": issues}
