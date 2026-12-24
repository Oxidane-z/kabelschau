"""What the engine says of a design: every check of it, brought together in one place, and the report that has it all.

    judge(design, doc)     what the rules find, what a person confirmed of it, and where the design stands
    report(design)         everything that is worked out from it, as plain data

The rules are each where what they judge is (findings.py says where), the calculations in calc.py, the graph in graph.py.
This module is above them all and below the design, which it is handed: design.py imports it, and it imports no design.
"""
from __future__ import annotations

from . import bought, calc, checks, coax, connections, findings, lines, names, problems, progress, quote, readiness, standing, terminals, twist
from .problems import Issue, need


def judge(design, doc: dict) -> None:
    """The last step of reading a design (``doc``, as written): its findings, with the confirmations and the review that
    are matched with them, and what each problem needs."""
    design.risks = (checks.check(design) + calc.bend_findings(design) + bought.findings(design) + terminals.findings(design)
                    + coax.findings(design) + twist.findings(design))
    design.confirmations = findings.settle(design, doc.get("confirmations"))
    design.erc = checks.states(design)
    for it in design.risks:
        if not it.get("confirmed"):             # a confirmed one is listed by release(), not as a problem
            design.issues.append(Issue(it["level"], it["code"], it["where"], it["message"], item=it))
    for c in design.confirmations:
        where = c["wires"][0] if c["wires"] else "confirmations[%d]" % c["index"]
        if c["state"] == "bad":
            design._issue("warning", "bad-confirmation", where, "a confirmation needs a rule, a fingerprint, who "
                          "confirmed it (by) and why; confirmations[%d] is ignored: %s" % (c["index"], c["reason"]),
                          [need("confirmation", "confirmations[%d]" % c["index"], k) for k in findings._NEEDED if not c[k]])
        elif c["state"] == "void":
            design.issues.append(Issue("warning", "confirmation-void", where, "The confirmation of %s (%s) by %s no "
                                       "longer holds: %s." % (names.join(c["wires"], 8) or "a finding about no wire", c["rule"],
                                                              c["by"], c["reason"]),
                                       item={"rule": c["rule"], "wires": c["wires"], "refs": c["wires"],
                                             "fingerprint": c["fingerprint"]}))
    design.fingerprint = standing.fingerprint(doc)
    design.review = seen = standing.settle(design, doc.get("review"))
    if seen and seen["state"] == standing.BAD:
        design._issue("warning", "bad-review", "review", "A review needs who made it (by), why, and what it was of "
                      "(fingerprint and rules); this one is ignored: %s." % seen["reason"],
                      [need("review", "", k) for k in ("by", "why", "fingerprint", "rules") if not seen[k]])
    elif seen and seen["state"] == standing.VOID:
        design._issue("warning", "review-void", "review", "The review by %s%s no longer holds: %s."
                      % (seen["by"], " (%s)" % seen["date"] if seen["date"] else "", seen["reason"]))
    design.parent = standing.origin(doc.get("parent"))
    if design.parent is None and doc.get("parent"):
        design._issue("warning", "bad-parent", "parent", "parent names the release a design was made from: its revision "
                      "and the checksum of its source or package. This one does not say which release that is.",
                      [need("parent", "", k) for k in ("revision", "source_sha256")
                      if not (isinstance(doc["parent"], dict) and doc["parent"].get(k))])
    design.listed = doc if "connections" in doc else {}
    for where, message in connections.problems(doc):
        design._issue("warning", "bad-connections", where, message[0].upper() + message[1:] + ". It is kept as it is, and not read.")
    design.issues = problems.settle(design)


def report(design) -> dict:
    """``Design.report()``: everything derived, as plain JSON-serialisable data (what an editor needs to show)."""
    out = {
        "issues": [i.row() for i in design.issues],
        "release": design.release(),
        "nets": design.nets(),
        "routes": {w["id"]: (None if design.route(w) is None else [s["id"] for s in design.route(w)])
                   for w in design.wires},
        "segment_load": design.segment_load(),
        "double_crimps": design.double_crimps(),
        "cut_list": design.cut_list(),
        "prebuilt_wires": design.prebuilt_wires(),
        "cut_summary": design.cut_summary(),
        "segments": design.segment_info(),
        "coverings": design.coverings(),
        "cables": design.cable_list(),
        "cut_cables": design.cut_cables(),
        "twists": twist.rows(design),
        "bom": design.bom(),
        "test_table": design.test_table(),
        "isolation": design.isolation(),
        "ends": design.ends(),
        "plugs": design.plugs(),
        "labels": design.labels(),
        "system": design.system(),
        "calculations": calc.calculations(design),
        "build": progress.build(design.segments),
    }
    out["missing_for_quote"] = quote.missing(design, out)
    out["readiness"] = readiness.readiness(design, out)
    listed = lines.block(design, design.listed)
    if listed is not None:                  # only of a design that keeps a list of connections
        out["connections"] = listed
    return out
