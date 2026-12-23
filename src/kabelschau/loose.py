"""Wire ends that go to no pin, declared in ``loose_ends``: left free, or soldered to something. There is
one kind of them, told apart by what is said of each.

``{id, at, finish, strip_mm, goes_to}``. A wire names it as its end by its ``id``, as it names a splice.
It is declared, so that an end that is missing or misspelt is never taken for one. ``at`` is the
connector or node it hangs at, which gives its run a length; several may hang at one node, as the
cores at the end of a cable do, and each is a conductor of its own: they are not joined. ``finish``
is what is done to it (:data:`FINISHES`), ``strip_mm`` the length of conductor bared, and ``goes_to``
what it is joined to outside the harness, in words (``cell 1 +``). Each is left out where it is not
known, and shown as not given: nothing is worked out for it. Two wires soldered to one pad are two
ends with the same ``goes_to``: the harness does not join them, the pad does.

A loose end takes no terminal, seal or housing. A continuity tester reaches it by hand, by its id.
"""
from __future__ import annotations

FINISHES = ("cut", "stripped", "tinned", "soldered", "insulated")
COVERED = ("cut", "insulated")          # no conductor is bared: it has no strip length, and nothing to touch
NOT_GIVEN = "not given"


def parse(design, raw: list, taken: dict) -> dict:
    """``{id: loose end}`` of the section, as the design records it. What is wrong with one is an
    issue; the field at fault is then not given, so that the wire on it is still followed."""
    from .design import _num
    from .problems import need
    out = {}
    for it in raw:
        lid = design._claim_id(it, "loose_ends", taken)
        if lid is None:
            continue
        at, finish, strip = it.get("at"), it.get("finish"), it.get("strip_mm")
        if at is None or str(at) not in design.nodes:
            design._issue("error", "unknown-node", lid,
                          "a loose end must be 'at' an existing node or connector (found %r)" % at, [need("loose_end", lid, "at")])
            continue
        finish = None if finish in (None, "") else str(finish)
        if finish is not None and finish not in FINISHES:
            design._issue("error", "bad-loose-end", lid, "finish must be one of %s, or left out where it is not known "
                          "(found %r)" % (", ".join(FINISHES), finish))
            finish = None
        if strip not in (None, "") and _num(strip) is None:
            design._issue("error", "bad-loose-end", lid, "strip_mm must be a non-negative number (found %r)" % (strip,))
        elif finish in COVERED and strip not in (None, "", 0):
            design._issue("error", "bad-loose-end", lid, "it is %s, so no conductor is bared, but its strip_mm is %g"
                          % (finish, strip))
        out[lid] = dict(it, id=lid, at=str(at), finish=finish, strip_mm=None if strip in (None, "") else _num(strip),
                        goes_to=str(it.get("goes_to") or ""))
    return out


def check(design) -> None:
    """A loose end is the end of one wire (or of one cable's shield): two would be joined there, which
    is a splice, and with none it says nothing."""
    on: dict = {lid: [] for lid in design.loose_ends}
    for owner, _side, ep in design._held():
        if ep.get("loose"):
            on[ep["loose"]].append(owner["id"])
    for lid, ids in on.items():
        if not ids:
            design._issue("warning", "idle-loose-end", lid, "no wire ends on this loose end")
        elif len(ids) > 1:
            design._issue("error", "bad-loose-end", lid, "%s and %s end on it: a loose end is one wire's own. Join them "
                          "at a splice, or give each its own loose end" % (", ".join(ids[:-1]), ids[-1]))


def cells(end) -> dict:
    """What the wire ends table says of a loose end: its ``finish`` is ``not given`` where the design
    does not say, never left blank as it is for an end in a pin."""
    return {"finish": end["finish"] or NOT_GIVEN, "goes_to": end["goes_to"]}


def probe(end: dict) -> str:
    """How a tester reaches a loose end: by hand, with what is known of the conductor there."""
    from .design import _fmt_len
    known = [end["finish"] or "finish not given"]
    if end["finish"] in COVERED:
        known.append("no bare conductor to touch")
    elif end["strip_mm"] is not None:
        known.append("%s mm bare" % _fmt_len(end["strip_mm"]))
    if end["goes_to"]:
        known.append("goes to %s" % end["goes_to"])
    return "%s by hand: %s" % (end["id"], ", ".join(known))
