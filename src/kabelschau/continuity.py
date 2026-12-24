"""What to check with a tester once the harness is made: what must be joined, and what must not be."""
from __future__ import annotations

from . import loose


def test_table(design) -> list:
    """What to check with a continuity tester: ``[{net, from, to, expect, probe}]``. Each net is one
    chain of ``continuity`` checks from its first pin to each of its others; every numbered pin
    with no wire is listed as ``open``. A shield terminated at one end only is ``open`` from the
    pin it is on: nothing at the cable's other end is joined to it. A loose end is a test point
    too, named by its id: it has no pin for the tester to plug into, so ``probe`` says how it is
    reached (by hand) and what is known of the conductor there; it is "" where both ends are pins."""
    rows, reach = [], lambda *points: _reach(design, *points)
    for net in design.nets():
        pins = net["pins"] + net["loose"]
        for other in pins[1:]:
            rows.append({"net": net["name"], "from": pins[0], "to": other, "expect": "continuity",
                         "probe": reach(pins[0], other)})
        if len(pins) == 1:
            rows.append({"net": net["name"], "from": pins[0], "to": "", "expect": "open", "probe": reach(pins[0])})
    populated = design.populated()
    for cid in design.connectors:
        for pin in design.pin_names(cid):
            if pin not in populated[cid]:
                rows.append({"net": "", "from": "%s.%s" % (cid, pin), "to": "", "expect": "open", "probe": ""})
    return rows


def isolation(design) -> list:
    """What must not be joined, from the same nets as ``test_table`` and with its columns: one
    ``isolated`` row for each net of several pins or loose ends. Its first pin must show no continuity to any
    pin of another net. As ``test_table`` proves each net joined through that pin, one row does for
    all of the net's pins; a net of one pin and an empty cavity are its ``open`` rows. So the pins
    of the isolated and open rows, each against all the others, are every check there is to make,
    and no pair needs a row. Connectors mated as a whole are tested apart: what meets what is not
    given."""
    points = [(n["name"], n["pins"] + n["loose"]) for n in design.nets()]
    return [{"net": net, "from": at[0], "to": "", "expect": "isolated", "probe": _reach(design, at[0])}
            for net, at in points if len(at) > 1]


def _reach(design, *points) -> str:
    """How the loose ends among these points of a test are reached (``loose.probe``)."""
    return "; ".join(loose.probe(design.loose_ends[p]) for p in points if p in design.loose_ends)
