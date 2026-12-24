"""What to check with a tester once the harness is made: what must be joined, and what must not be.

The shell of a connector for coaxial cable is no pin of it, but the shield of the coax ends on it, so it is a point to test
too: ``J1.shell``. No tester plugs into it, so like a loose end it is reached by hand (``probe``). Only what the coax itself
joins and keeps apart is tested there: shells of different cables may be joined by what the harness plugs into, so nothing is
said of one and another.
"""
from __future__ import annotations

from . import coax, loose

SHELL = "%s.shell"


def _shields(design, nets: list) -> list:
    """Each coax with a connector for one: ``[(coax, its shells, the net of its shield or None, the net of its centre
    conductor)]``. One whose two conductors are joined (``coax-shorted``) is left out: there is nothing to prove."""
    out = []
    for line in coax.lines(design):
        centre, shield = coax.net_of(nets, line)
        if coax.shells(line) and centre is not shield:
            out.append((line, [SHELL % c for c in coax.shells(line)], shield, centre))
    return out


def test_table(design, proving: bool = False) -> list:
    """What to check with a continuity tester: ``[{net, from, to, expect, probe}]``. Each net is one
    chain of ``continuity`` checks from its first pin to each of its others; every numbered pin
    with no wire is listed as ``open``. A shield terminated at one end only is ``open`` from the
    pin it is on: nothing at the cable's other end is joined to it. A loose end is a test point
    too, named by its id: it has no pin for the tester to plug into, so ``probe`` says how it is
    reached (by hand) and what is known of the conductor there; it is "" where both ends are pins. The shield of a coax
    is checked from the shell of its connector to that at its other end, or to the pin it is terminated on there, which
    is then not ``open``. From a splice it goes on to the first pin joined there, if there is one: that proves the splice
    too. ``proving`` adds to these rows the coax's ``wires`` and where its shield ends (``at``), as no way from pin to pin has them."""
    rows, reach, nets = [], lambda *points: _reach(design, *points), design.nets()
    shields = _shields(design, nets)
    for net in nets:
        pins = net["pins"] + net["loose"]
        for other in pins[1:]:
            rows.append({"net": net["name"], "from": pins[0], "to": other, "expect": "continuity",
                         "probe": reach(pins[0], other)})
        if len(pins) == 1 and not any(net is shield for _line, _shells, shield, _centre in shields):
            rows.append({"net": net["name"], "from": pins[0], "to": "", "expect": "open", "probe": reach(pins[0])})
    for line, shells, shield, _centre in shields:
        at = next((d["key"] for d in line["drains"] if d["key"]), None)
        far = ((shield["pins"] + shield["loose"]) if at in design.splices else []) + [at] if at else []
        for other in shells[1:] + far[:1]:
            rows.append(dict({"net": shield["name"] if shield else "%s.s" % line["id"], "from": shells[0], "to": other, "expect": "continuity",
                              "probe": _by_hand(design, shells, shells[0], other)},
                             **({"wires": [w["id"] for w in (line["wire"], line["outer"]) if w], "at": at if other in far else None} if proving else {})))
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
    given. The centre conductor of a coax and its shield are checked against each other, at a connector that has
    the shield on its shell: one end does, as ``test_table`` proves each of them through."""
    nets = design.nets()
    shields = _shields(design, nets)
    points = [(n, n["pins"] + n["loose"]) for n in nets]
    rows = [{"net": net["name"], "from": at[0], "to": "", "expect": "isolated", "probe": _reach(design, at[0])}
            for net, at in points if len(at) > 1 or at and any(net is shield for _line, _shells, shield, _centre in shields)]
    for line, shells, _shield, centre in shields:
        pin = next(e["key"] for e in line["ends"] if e["style"])
        rows.append({"net": centre["name"], "from": pin, "to": shells[0], "expect": "isolated", "probe": _by_hand(design, shells, pin, shells[0])})
    return rows


def _reach(design, *points) -> str:
    """How the loose ends among these points of a test are reached (``loose.probe``)."""
    return "; ".join(loose.probe(design.loose_ends[p]) for p in points if p in design.loose_ends)


def _by_hand(design, shells: list, *points) -> str:
    """The same where shells and splices are among them. A pin may be called ``shell`` too, and is none of these."""
    said = [("%s by hand: the metal shell of the connector" if p in shells else "%s by hand: the joint") % p
            if p in shells or p in design.splices else _reach(design, p) for p in points]
    return "; ".join(x for x in said if x)
