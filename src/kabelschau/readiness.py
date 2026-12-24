"""What an export of a design still lacks, to be said before it is made: ``report()["readiness"]``.

Four answers beside each other. Each is judged where it is judged for everything else, and only brought together here:

* whether the design may be made, and how many problems are in the way (``Design.release``, ``Issue.blocks``)
* the nets that the electrical rules could not decide on (``checks.states``)
* the rows of the bill of materials that cannot be ordered yet (``missing`` of ``Design.bom``), and where what each lacks is given
* the review of the design (``standing.settle``)

Only the first holds anything back. A row without a part number is no problem of the design: it is in no finding, and the
release does not ask for it.
"""
from __future__ import annotations

from . import erc, quote
from .problems import need


def readiness(design, made: dict) -> dict:
    """``{may_be_made, in_the_way, nets, to_order, review}``, as report.schema.json describes it. ``made`` is what
    ``Design.report()`` has worked out by then."""
    agreed, seen = quote.agreed(design), made["release"]["reviewed"]
    return {
        "may_be_made": made["release"]["formal"],
        "in_the_way": sum(i["blocks"] for i in made["issues"]),
        "nets": {"total": len(made["nets"]), "checked": erc.applies(design),
                 "undecided": [name for name, s in design.erc.items() if s["state"] == "not-enough-data"]},
        "to_order": {"rows": len(made["bom"]), "lacking": [
            {"find": r["find"], "kind": r["kind"], "item": r["item"], "confirmed": agreed(r),
             "lacks": [{"what": quote.lacks(r, k), "needs": _GIVEN[k](design, r)} for k in r["missing"]]} for r in made["bom"] if r.get("missing")]},
        "review": seen["state"] if seen else "none",
    }


def _part(design, r: dict) -> list:
    """Where the part number of a row is given: on everything the row is made of, as it is one row only while they have
    one number. That of a housing is its model's."""
    if r["finished"]:
        return _finished(design, r, "part")
    if r["kind"] == "connector":
        model = {c: str(design.connectors[c].get("style") or "") for c in r["refs"]}
        return [need(*n) for n in dict.fromkeys(("style", s, "part") if s in design.styles else ("connector", c, "style") for c, s in model.items())]
    if r["kind"] == "part":                 # one the design lists itself has no id
        return [need("part", p["_at"], "part") for p in design.parts if not str(p.get("part") or "").strip()
                and (str(p["item"]), str(p.get("maker") or "").strip(), str(p.get("unit") or "pcs")) == (r["item"], r["maker"], r["unit"])]
    kind, field = {"wire": ("wire", "part"), "cable": ("cable", "part"), "covering": ("segment", "covering_part")}.get(r["kind"], ("", ""))
    return [need(kind, i, field) for i in r["refs"]] if kind else []


def _length(design, r: dict) -> list:
    """Where a length is given: of a finished cable, the one it is ordered in; of what is bought by the length, that of
    each run it lies in that has none. Nothing for a wire that no run leads to: that is an error of its own."""
    if r["finished"]:
        return _finished(design, r, "length_mm")
    if r["kind"] == "covering":
        on = set(r["refs"])
    else:
        ways = [design.route(w) or [] for w in design.wires if (w.get("cable") if r["kind"] == "cable" else w["id"]) in r["refs"]]
        on = {s["id"] for way in ways for s in way}
    return [need("segment", s["id"], "length_mm") for s in design.segments if s["id"] in on and s["length_mm"] is None]


def _finished(design, r: dict, field: str) -> list:
    """One that the design does not describe is known by the model of its connectors alone, and has no place for this
    yet: it is said to be a finished cable on its first connector."""
    out = []
    for a in design.assemblies():
        if set(a["ends"]) <= set(r["refs"]) and (field != "length_mm" or a["given_mm"] is None):
            out.append(need("finished_cable", a["id"], field) if a["id"] else need("connector", a["connectors"][0], "finished_cable"))
    return out


_GIVEN = {"part": _part, "length": _length}
