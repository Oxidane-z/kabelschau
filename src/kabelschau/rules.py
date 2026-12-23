"""The rules of a design for whoever asks from outside it: the editor, the command line, another program.

    confirm(doc, fingerprint, by, why, date)    a person's confirmation of one review finding, in a design
    check(design)                               what the rules find of its nets and its board connectors (checks.py)
    board_pin(design, "J1.1")                   the board pin a harness pin meets (checks.py)
    mating(design, connector, interface)        whether a housing is known to mate a board connector (mating.py)
    dnp_state(value)                            whether a board connector is fitted (boards.py)
    net_role(name, pin_type)                    what a net's name says it carries (names.py)
    RULES, MAKING                               the rules there are and how each weighs (findings.py)

The rules are worked out below the design, which is checked by them as it is made (report.py). This module is above it:
to confirm what the checks find in a document is to check it first.
"""
from __future__ import annotations

import copy

from .boards import dnp_state              # noqa: F401  asked for here, worked out there: so are the next four
from .checks import board_pin, check       # noqa: F401
from .design import Design
from .findings import BLOCK, MAKING, RULES      # noqa: F401
from .mating import mating                 # noqa: F401
from .names import net_role                # noqa: F401
from .problems import refused


def confirm(doc: dict, fingerprint: str, by: str, why: str, date: str = None) -> dict:
    """``{document, issues}``: ``doc`` with a person's confirmation of the one review finding whose
    fingerprint is given, as a new document (``doc`` is left as it was); one already there for it is
    replaced. Refused, with no document: ``bad-confirmation`` without who (``by``) or why,
    ``no-such-finding`` when the checks find nothing with that fingerprint now, ``cannot-confirm``
    for a ``block`` finding, which only fixing the wiring clears."""
    by, why = str(by or "").strip(), str(why or "").strip()
    if not by or not why:
        return refused("bad-confirmation", "Say who confirms it, and why.")
    found = next((r for r in Design(doc).risks if r["fingerprint"] == fingerprint), None)
    if found is None:
        return refused("no-such-finding", "The checks find nothing with the fingerprint %s now: check the design again." % fingerprint)
    if found["severity"] == BLOCK:
        return refused("cannot-confirm", found["message"])
    out = copy.deepcopy(doc)
    entry = {"rule": found["rule"], "wires": list(found["wires"]), "fingerprint": fingerprint, "by": by, "why": why}
    if date:
        entry["date"] = str(date)
    kept = [c for c in out.get("confirmations") or [] if not (isinstance(c, dict) and c.get("fingerprint") == fingerprint)]
    out["confirmations"] = kept + [entry]
    return {"document": out, "issues": []}
