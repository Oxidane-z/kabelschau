"""What a finding of the rules is, and what follows from it: the rules there are, how each weighs, a person's confirmation
of a finding, and whether the design may be made.

A rule is ``block`` (an error: only a change to the design clears it) or ``review`` (a warning a person may confirm with a
reason). The rules themselves are where what they judge is: checks.py (names and what is still to be given), erc.py (what is
declared), mating.py (what a harness plugs into), calc.py (bends), bought.py (finished cables), terminals.py,
coax.py and twist.py.

Nothing here is stored. The findings are worked out from the design each time it is checked, so they
follow every change to it. Each says where what it rests on came from (``evidence``) and has a ``fingerprint`` of
exactly what was found. A finding may be about no wire at all (two connectors mated pin to pin): its ``wires`` are
then empty, and ``where`` names a pin or a connector.

What a design keeps is a person's confirmation of a review finding (``confirmations``: who, why,
and the fingerprint of what they confirmed). It holds only while the checks find exactly that
again; once the wiring, the boards, the names or what is declared about the pins change, it is void
and reported as such. A ``block`` finding cannot be confirmed. :func:`release` says whether the design
may be made.
"""
from __future__ import annotations

from .erc import BLOCK, REVIEW, RULES as _DECLARED
from .names import fingerprint as _fingerprint, join as _join

POWER_CONFLICT, NET_MISMATCH, SIGNAL_CONFLICT = "power-conflict", "net-mismatch", "signal-conflict"
NO_LENGTH, INCOMPLETE_WIRE = "no-length", "incomplete-wire"
RULES = dict({POWER_CONFLICT: BLOCK, NET_MISMATCH: REVIEW, SIGNAL_CONFLICT: REVIEW, NO_LENGTH: REVIEW,
              INCOMPLETE_WIRE: REVIEW}, **_DECLARED)            # those of erc.py
FINISHED_LENGTH, FINISHED_SHORT, INCOMPLETE_FINISHED = "finished-length", "finished-short", "incomplete-finished"     # bought.py
RULES.update({FINISHED_LENGTH: REVIEW, FINISHED_SHORT: BLOCK, INCOMPLETE_FINISHED: REVIEW})
TERMINAL_CHOICE, TERMINAL_MISFIT, TERMINAL_UNLISTED, TERMINAL_CONFLICT = TERMINALS = (
    "terminal-choice", "terminal-misfit", "terminal-not-listed", "terminal-conflict")                                 # terminals.py
RULES.update({rule: REVIEW for rule in TERMINALS})
COAX_SHORTED, COAX_CONNECTOR, COAX_IMPEDANCE, COAX_JOINT, COAX_SHIELD, NOT_COAX = COAXIAL = (
    "coax-shorted", "coax-connector", "coax-impedance", "coax-joint", "coax-shield", "not-coax")                       # coax.py
RULES.update({rule: BLOCK if rule == COAX_SHORTED else REVIEW for rule in COAXIAL})
TWIST_APART, PAIR_LENGTH, PAIR_NOT_TWISTED = TWISTED = ("twist-apart", "pair-length", "pair-not-twisted")              # twist.py
RULES.update({rule: REVIEW for rule in TWISTED})
# about cutting and buying the wires, not about what they join
MAKING = (NO_LENGTH, INCOMPLETE_WIRE, FINISHED_LENGTH, FINISHED_SHORT, INCOMPLETE_FINISHED) + TERMINALS + COAXIAL + TWISTED
BEND_RADIUS, BEND_ESTIMATE = "bend-radius", "bend-estimate"      # of a segment, worked out in calc.py
BENDS = {BEND_RADIUS: BLOCK, BEND_ESTIMATE: REVIEW}
RULES.update(BENDS)
DNP_WIRED, DNP_CONFLICT, PIN_TYPE_CHANGED, MATING_UNVERIFIED = "dnp-wired", "dnp-conflict", "pin-type-changed", "mating-unverified"
UNBOUND_PIN = "unbound-pin"                                      # these five in mating.py
RULES.update({DNP_WIRED: BLOCK, DNP_CONFLICT: REVIEW, PIN_TYPE_CHANGED: REVIEW, MATING_UNVERIFIED: REVIEW, UNBOUND_PIN: REVIEW})


def finding(rule: str, where: str, message: str, wires: list, refs: list, evidence: list, subject: dict) -> dict:
    """A finding that is not about a net. ``subject`` is what its fingerprint is of."""
    return {"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
            "code": rule, "where": where, "message": message, "wires": wires, "refs": refs, "endpoints": [],
            "evidence": evidence, "fingerprint": _fingerprint(dict(subject, rule=rule))}


_NEEDED = ("rule", "fingerprint", "by", "why")


def settle(design, raw) -> list:
    """Match the design's ``confirmations`` (``raw``, as written) with what the rules found now. A
    review finding with a confirmation of its rule and fingerprint gets ``confirmed: {by, why,
    date}``. Returns each confirmation as ``{index, rule, wires, fingerprint, by, why, date, state,
    reason}``: ``state`` ``confirmed``, ``void`` (it confirms nothing found now, and ``reason`` says
    why) or ``bad`` (it lacks one of rule, fingerprint, by and why, and is ignored)."""
    out = []
    for i, c in enumerate(raw if isinstance(raw, list) else []):
        if not isinstance(c, dict):
            continue
        wires = c.get("wires") if isinstance(c.get("wires"), list) else [c["wires"]] if c.get("wires") else []
        it = {"index": i, "rule": str(c.get("rule") or ""), "wires": [str(w) for w in wires],
              "fingerprint": str(c.get("fingerprint") or ""), "by": str(c.get("by") or "").strip(),
              "why": str(c.get("why") or "").strip(), "date": str(c.get("date") or "")}
        missing = [k for k in _NEEDED if not it[k]]
        found = next((r for r in design.risks if r["rule"] == it["rule"] and r["fingerprint"] == it["fingerprint"]), None)
        if missing:
            it.update(state="bad", reason="it has no %s" % " and no ".join(missing))
        elif RULES.get(it["rule"]) == BLOCK:
            it.update(state="void", reason="a %s cannot be confirmed: fix the %s" % (it["rule"].replace("-", " "),
                                                                                     "bend" if it["rule"] in BENDS else
                                                                                     "cable or its run" if it["rule"] == FINISHED_SHORT else "wiring"))
        elif it["rule"] not in RULES:
            it.update(state="void", reason="there is no rule %s" % it["rule"])
        elif found is None:
            it.update(state="void", reason="the checks no longer find what was confirmed (the wiring, the boards, the "
                                           "names or what is declared have changed since, or it needs no confirming): "
                                           "check it again, then confirm it again or remove this confirmation")
        else:
            it.update(state="confirmed", reason="")
            found["confirmed"] = {k: it[k] for k in ("by", "why", "date")}
        out.append(it)
    return out


def _where(items) -> str:
    """The wires to look at: every wire on a finding's path where it has one (erc.py), or that lacks the
    same (incomplete-wire), the pins of one about terminals, else its wire; what it is about, for a finding with no wire."""
    out = []
    for r in items:
        for w in (r.get("path") or {}).get("wires") or (r["wires"] if r["rule"] == INCOMPLETE_WIRE else
                                                                    r["evidence"][0]["pins"] if r["rule"] in TERMINALS else []) or [r["where"]]:
            if w not in out:
                out.append(w)
    return _join(out, 8)


def release(design) -> dict:
    """``{formal, faults, blocking, review, confirmed, void, summary, message}``: whether the design
    may be made (``formal``: no error in the design itself, no ``block`` finding, and no ``review``
    finding left unconfirmed), what stands in the way, the review findings confirmed and the
    confirmations void. ``summary`` is short, for a stamp ("2 to fix, 1 to confirm"); ``message`` a
    sentence for a person, "" when the design may be made."""
    faults = len(design.faults)
    blocking = [r for r in design.risks if r["severity"] == BLOCK]
    review = [r for r in design.risks if r["severity"] == REVIEW and not r.get("confirmed")]
    summary, todo = [], []
    if faults:
        summary.append("%d error%s" % (faults, "" if faults == 1 else "s"))
        todo.append("fix the %d error%s in the design" % (faults, "" if faults == 1 else "s"))
    if blocking:
        summary.append("%d to fix" % len(blocking))
        for rule in sorted({r["rule"] for r in blocking}):
            todo.append("fix the %s of %s (%s, which cannot be confirmed)"
                        % ("bend" if rule in BENDS else "wiring", _where([r for r in blocking if r["rule"] == rule]), rule))
    if review:
        summary.append("%d to confirm" % len(review))
        for rule in sorted({r["rule"] for r in review}):
            todo.append("confirm or fix %s (%s)" % (_where([r for r in review if r["rule"] == rule]), rule))
    keep = ("rule", "severity", "where", "wires", "message", "fingerprint")
    return {"formal": not todo, "faults": faults,
            "blocking": [{k: r[k] for k in keep} for r in blocking],
            "review": [{k: r[k] for k in keep} for r in review],
            "confirmed": [dict({k: r[k] for k in keep}, confirmed=r["confirmed"]) for r in design.risks if r.get("confirmed")],
            "void": [{k: c[k] for k in ("index", "rule", "wires", "fingerprint", "by", "why", "date", "reason")}
                     for c in design.confirmations if c["state"] == "void"],
            "summary": ", ".join(summary),
            "message": "Not for manufacture: %s." % "; ".join(todo) if todo else ""}
