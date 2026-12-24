"""The rules a design is judged by before it is made: what each net of a harness is given as, and whether
that agrees; what the harness plugs into; and what its wires still lack.

A net of the harness (the pins and splices its wires and mates join) is given names by the board pins it
meets (each pin's net, as the design recorded it), by the connector models (``signals``, or the names of
the pins) at pins that meet no board pin, and by the ``signal`` of each of its wires. The names are read
by names.py. Where two of them are not ordinarily one net, the net is reported:

* ``power-conflict`` (severity ``block``, an error): one is a ground and another a supply, or two are
  supplies of different known voltages. Only fixing the wiring clears it.
* ``net-mismatch`` (severity ``review``, a warning): the names differ in any other way, two transmit
  lines (or receive lines, and nothing that transmits) are joined, or a pin the net meets is on no net,
  not connected, or on nets the board's files disagree on.
* ``signal-conflict`` (review): only the signals of its wires differ.

What needs no one's word is not asked about: supplies of one voltage under two names, one ground and
another, a transmit line to a receive line, and names that differ only by a prefix for the bus or board
(names.alike). Two connectors mated as a whole, with no word on which pin meets which, are reported where
their pins could only meet wrongly (``power-conflict``) or would by number (``net-mismatch``).

Names are hints, but they are always read. What a person declares about the pins (erc.py) lifts a
conflict of names only where it refutes it: both pins are declared grounds, or both supplies whose
voltages are given and overlap. ``passive``, a signal's role, or a supply without volts says nothing
against a name.

What the harness plugs into is checked in mating.py, what a finding is and what follows from it is in findings.py.

A segment installed at a tighter bend than it may be (calc.py) is a finding too: ``bend-radius`` (block)
below a least radius that is given, ``bend-estimate`` (review) below one that is only estimated.

And what is still to be given before the wires can be cut and bought (:func:`unfinished`): ``no-length``
(review) for a run with no length that wires pass through, ``incomplete-wire`` (review) for the wires
with no gauge or no colour, or in a coax of no type, one finding for all that lack the same. A cable bought finished whose length
is not that of its run, or is not given, is found by bought.py: ``finished-short`` (block),
``finished-length`` and ``incomplete-finished`` (review).

The findings are read off the design's connectivity graph (graph.py), the one the system view draws: which board pin
each wire end meets, and which pins and splices make a net.
"""
from __future__ import annotations

import re

from . import erc
from .coax import is_centre
from .findings import BENDS, BLOCK, finding, INCOMPLETE_WIRE, MAKING, NET_MISMATCH, NO_LENGTH, POWER_CONFLICT, RULES, SIGNAL_CONFLICT
from .graph import core
from .mating import board_connectors
from .names import alike, base as _base, direction, fingerprint as _fingerprint, join as _join, key as _key, known, made_up, \
    net_role, places as _places, source as _source

_POWER = {"ground": "ground", "supply-out": "supply", "supply-in": "supply"}      # the roles that say what a net carries
_MODEL = ("connector", "unbound")            # names a pin has from what it is plugged into, not from its net


def _graph(design) -> tuple:
    """The design's connectivity graph (graph.core), and its nodes by id."""
    g = core(design)
    return g, {n["id"]: n for n in g["nodes"]}


def board_pin(design, at: str, nodes: dict = None):
    """The board pin a harness pin meets, along its connector's binding, or None: ``{at, device,
    interface, ref, pin, record, source, sources}``, ``record`` being the pin as the design recorded
    it (``net``, or ``nc``, or ``nets`` where the board's files disagree, and ``type``). Read off the
    design's connectivity graph (``nodes``, its nodes by id, if they are at hand). The harness pin is
    its cavity (``Design.cavity``), as the graph's nodes are: ``J1.01``, ``J1.1`` and, where the housing
    names pin 1 ``T``, ``J1.T`` all meet the same board pin."""
    if not isinstance(at, str):
        return None
    nodes = nodes if nodes is not None else _graph(design)[1]
    node = nodes.get(at)
    if node is None and "." in at:
        cid, pin = at.rsplit(".", 1)
        if cid in design.connectors and design.cavity(cid, pin):
            node = nodes.get("%s.%s" % (cid, design.cavity(cid, pin)))
    if node is None or node["board_pin"] is None:
        return None
    itf = design.interfaces[node["interface"]]
    dev = design.devices.get(node["device"]) or {}
    bp = str(node["board_pin"].get("pin"))
    return {"at": at, "device": node["device"], "interface": itf["id"], "ref": str(itf.get("ref") or itf["id"]),
            "pin": bp, "record": itf["_pins"][bp], "source": dict(dev.get("source") or {}),
            "sources": [dict(s) for s in dev.get("sources") or [] if isinstance(s, dict)]}


def _board_name(found: dict) -> tuple:
    """``(evidence, identity, text)`` for a board pin: what its record says, the key two names must
    share to be the same, and how to name it in a message."""
    rec = found["record"]
    ev = {"basis": "board", "at": found["at"], "device": found["device"], "interface": found["interface"],
          "ref": found["ref"], "pin": found["pin"], "type": str(rec.get("type") or ""),
          "file": str(found["source"].get("file") or ""), "version": str(found["source"].get("version") or "")}
    if rec.get("nc"):
        ev.update(name="", net="", role="unknown", volts=None, why="marked not connected on the board")
        return ev, ("nc", found["at"]), "a pin marked not connected"
    if rec.get("nets"):
        nets = [str(n) for n in rec["nets"]]
        ev.update(name="", net="", nets=nets, role="unknown", volts=None, why="the board's files disagree")
        return ev, ("nets", found["at"]), "a pin the board's files disagree on (%s)" % ", ".join(nets)
    net = str(rec.get("net") or "")
    ev.update(name=_base(net), net=net, **net_role(net, rec.get("type"), rec.get("auto")))
    if not net:
        return ev, ("none", found["at"]), "a pin on no net"
    if made_up(net, rec.get("auto")):
        return ev, ("auto", found["device"], net), net                      # the same only on the same board
    return ev, ("name", _key(net)), _base(net)


def check(design) -> list:
    """The findings of every rule, net by net in the order of ``design.nets()``: those of the names
    (above), and those of what is declared (erc.py); then those about connectors mated as a whole, about
    each bound board connector (:func:`board_connectors`) and about what the wires lack
    (:func:`unfinished`). Each is ``{rule, severity, level, code, where, message, wires, refs, endpoints,
    evidence, fingerprint}``; a finding about a net has the ``net`` too, ``where`` its first wire (or
    pin, where it has no wire), ``endpoints`` the pins it is about and ``evidence`` what each says and
    where that came from, and a finding of erc.py the ``path`` between its two pins, and
    ``nets`` where a board carries it on from one net to another. A net's names are read on the harness
    alone: only what is declared is followed through a board."""
    g, nodes = _graph(design)
    ends = erc.ends(design, g)
    signal = {e["id"]: e["signal"] for e in g["edges"]}
    places = _places(design)
    given = {}                                  # the names of each net, by the net's name
    out = []
    for net in g["nets"]:
        declared = erc.check(design, g, net, [ends[k] for k in net["nodes"] if k in ends])
        given[net["name"]] = _given(design, net, nodes, ends, signal)
        found = _names(design, net, given[net["name"]], ends, places, declared)
        out += ([] if found is None else [found]) + declared
    return out + _mated_whole(design, nodes, given, places) + board_connectors(design) + unfinished(design)


def states(design) -> dict:
    """``{net: {state, rules, missing, unchecked, through}}`` for each net of the graph, once the findings
    are settled with the confirmations: ``state`` is ``error`` (a block finding on the net), ``review`` (a
    review finding no one has confirmed), ``not-enough-data`` (nothing found, but a rule could not be
    decided for want of what is declared: ``missing`` says what), ``confirmed`` (every finding confirmed)
    or ``verified`` (every rule decided, nothing found). A finding about a board connector rather than a
    net (:func:`board_connectors`) counts on each net whose wires it names, or that has a pin of the
    connector, and one whose way goes through a board on every net on its way (``nets``); what a wire lacks
    (``MAKING``) and how a segment is bent say nothing about a net, and are left out. ``rules`` are the
    rules of the findings left on it.
    ``unchecked`` are the optional rules nothing on the net asks for, which hold no state back, and
    ``through`` the boards that carry the net on to others (:func:`erc.verdicts`). Empty for a design with
    no board and nothing declared, which these rules do not apply to."""
    if not design.bindings and not erc.applies(design):
        return {}
    about = {n["name"]: set(n["wires"]) | {p.rsplit(".", 1)[0] for p in n["pins"]} for n in core(design)["nets"]}
    out = {}
    for net, said in erc.verdicts(design).items():
        needs = said["missing"]
        mine = [r for r in design.risks if r["rule"] not in MAKING and r["rule"] not in BENDS and (
            net in (r.get("nets") or [r.get("net")]) or (r.get("net") is None and about[net] & set([r["where"]] + r["wires"])))]
        left = [r for r in mine if not r.get("confirmed")]
        state = ("error" if any(r["severity"] == BLOCK for r in left) else "review" if left
                 else "not-enough-data" if needs else "confirmed" if mine else "verified")
        rules = []
        for r in left:
            if r["rule"] not in rules:
                rules.append(r["rule"])
        out[net] = dict(said, state=state, rules=rules)
    return out


def _given(design, net: dict, nodes: dict, ends: dict, signal: dict) -> list:
    """Each name a net is given, pins first: ``{at, wire, basis, name, key, text, from, role, volts, said,
    evidence}``. ``basis`` is ``board`` (the net of the board pin it meets), ``connector`` (what the
    connector's model says a pin that meets no board pin is, where that says anything), ``unbound`` (a pin
    not bound, which can only meet a ground or a supply), ``declared`` (a pin declared a ground or a supply,
    with no name) or ``signal`` (of a wire). ``said`` is the pin as erc.ends has it, where a person
    declared its role; two names of one ``key`` are the same name."""
    out = []

    def add(at, basis, name, key, text, role, evidence, wire=None, place=None):
        end = ends.get(at) or {}
        said = end if end.get("role_from") == "declared" else None
        out.append({"at": at, "wire": wire, "basis": basis, "name": name, "key": key, "text": text, "role": role["role"],
                    "volts": role["volts"], "said": said, "from": place or end["text"], "evidence": evidence})

    for at in net["pins"]:
        found = board_pin(design, at, nodes)
        if found is not None:
            ev, key, text = _board_name(found)
            add(at, "board", ev["name"], key, text, ev, ev)
            continue
        end = ends.get(at)
        if end is None:
            continue
        basis, name = "connector", _model_name(design, end["ref"], end["pin"])
        meets = _only_meets(design, end["ref"])
        if meets:
            basis, name = "unbound", meets
        if name and known(name):
            role = net_role(name)
            add(at, basis, name, ("name", _key(name)), _base(name), role,
                dict({"basis": basis, "at": at, "connector": end["ref"], "pin": end["pin"], "name": _base(name), "net": name}, **role))
        elif end["role_from"] == "declared" and end["role"] in _POWER:
            role = {"role": "unknown", "volts": None}
            add(at, "declared", "", ("declared", at), "a pin with no name", role,
                {"basis": "declared", "at": at, "connector": end["ref"], "pin": end["pin"], "name": "", "role": end["role"]})
    for wid in net["wires"]:
        sig = str(signal[wid] or "").strip()
        if sig:
            role = net_role(sig)
            add(None, "signal", sig, ("name", _key(sig)), _base(sig), role,
                dict({"basis": "signal", "wire": wid, "name": _base(sig), "net": sig}, **role), wid, "signal of %s" % wid)
    return out


def _model_name(design, connector: str, pin: str) -> str:
    """What a connector's model says one of its pins is: its ``signals``, else the name of the pin."""
    c = design.connectors.get(connector) or {}
    signals = (design.styles.get(str(c.get("style"))) or {}).get("signals")
    n = (design.cavities(connector, pin) or [0])[0]
    said = signals[n - 1] if isinstance(signals, list) and 0 < n <= len(signals) else None
    return str(said).strip() if said not in (None, "") else pin


def _only_meets(design, connector: str) -> str:
    """For the pins of a bound connector that no board pin is bound to: the net they meet on the board
    where it can only be one ground or supply, as every board pin left over is it, and the design lists a
    board pin for each cavity. "" where that is not so."""
    b = next((b for b in design.bindings if b["connector"] == connector), None)
    if b is None:
        return ""
    pins = design.interfaces[b["interface"]]["_pins"]
    left = [rec for bp, rec in pins.items() if bp not in b["_pins"]]
    said = {(r["role"], r["volts"]) for r in (net_role(rec.get("net"), auto=rec.get("auto")) for rec in left)}
    sure = len(said) == 1 and next(iter(said))[0] in ("ground", "supply") and 0 < design.pincount(connector) <= len(pins)
    return str(left[0]["net"]) if sure else ""


def _span(volts):
    return None if volts is None else (volts, volts)


def _carries(item: dict) -> tuple:
    """``(role, volts)`` a name's pin is taken to carry: what a person declared, where that is a ground or
    a supply, else what the name says. ``volts`` is ``(min, max)`` or None."""
    said = item["said"] or {"role": None, "volts": None}
    role = _POWER.get(said["role"])
    return (role or item["role"]), None if role == "ground" else (said["volts"] if role else None) or _span(item["volts"])


def _apart(x, y) -> bool:
    """Whether two ranges of volts have nothing in common. False where one is not known."""
    return bool(x and y and (x[1] < y[0] or y[1] < x[0]))


def _refuted(a: dict, b: dict) -> bool:
    """Whether what is declared refutes that two names conflict: both pins are declared grounds, or both
    supplies whose voltages are given and overlap. A wire's signal has no pin to declare: it is refuted by
    such a pin, unless it says the other of a ground and a supply, or another voltage."""
    pins = [x for x in (a, b) if x["basis"] != "signal"]
    for x in pins:
        role = _POWER.get((x["said"] or {}).get("role"))
        if not role or (role == "supply" and not x["said"]["volts"]):
            return False
    (ra, va), (rb, vb) = _carries(a), _carries(b)
    if len(pins) == 1 and not {ra, rb} <= {"ground", "supply"}:
        return True
    return bool(pins) and ra == rb and not _apart(va, vb)


def _verdict(a: dict, b: dict, places) -> str:
    """Two names of one net: ``power`` where one is a ground and the other a supply, or they are supplies
    of different voltages; ``differ`` where a person has to say they are one net; "" where they are."""
    if _refuted(a, b):
        return ""
    (ra, va), (rb, vb) = _carries(a), _carries(b)
    if {a["role"], b["role"]} == {"ground", "supply"} or (
            a["role"] == b["role"] == "supply" and _apart(_span(a["volts"]), _span(b["volts"]))):
        return "power"
    both = all(_POWER.get((x["said"] or {}).get("role")) for x in (a, b))          # erc.py judges two declared pins
    if not both and ({ra, rb} == {"ground", "supply"} or (ra == rb == "supply" and _apart(va, vb))):
        return "power"
    if a["key"] == b["key"] or a["role"] == b["role"] == "ground" or "declared" in (a["basis"], b["basis"]):
        return ""
    model = [x for x in (a, b) if x["basis"] in _MODEL]
    if a["role"] == b["role"] == "supply":
        # a rail that gives no voltage is a question; but a connector model's VCC is whatever its harness supplies
        return "" if (va and vb) or any(_carries(x)[1] is None for x in model) else "differ"
    if model and not (known(a["name"]) and known(b["name"])):
        return ""                               # a pin its model calls SDA says nothing about a signal called DATA
    if a["role"] == b["role"] == "other" and alike(a["name"], b["name"], places):
        return ""
    return "differ"


def _one_way(items: list) -> list:
    """The pins of a net whose names are all transmit lines, or all receive lines with nothing that
    transmits: two or more, on different nets of the boards. A wire's signal is no pin."""
    lines = {"TX": {}, "RX": {}}
    for it in items:
        way = direction(it["name"]) if it["basis"] in ("board", "connector") and it["role"] == "other" else ""
        # a pin declared passive, or the other way round, only carries the line on: a hub names both its ends UART_TX
        if way and (it["said"] or {}).get("role") not in ("passive", "input" if way == "TX" else "output"):
            lines[way].setdefault((it["evidence"].get("device") or it["at"], it["key"]), it)
    tx, rx = list(lines["TX"].values()), list(lines["RX"].values())
    return tx if len(tx) > 1 else rx if len(rx) > 1 and not tx else []


def _names(design, net: dict, items: list, ends: dict, places, declared: list):
    """The finding of the names a net is given (power-conflict, net-mismatch or signal-conflict), or None.
    ``declared`` are the findings of erc.py on the net: two pins it blocks are not reported again."""
    said = {frozenset(e["at"] for e in r["endpoints"]) for r in declared if r["rule"] in (
        "supply-to-ground", "supply-conflict", "over-voltage", "under-voltage")}
    pins = [i for i in items if i["at"]]
    named = {i["key"] for i in pins}
    apart = []                                  # the pairs of names that conflict, and how
    each = pins + [i for i in items if not i["at"] and i["key"] not in named]     # a signal named as a pin is that pin's name
    for n, a in enumerate(each):
        for b in each[n + 1:]:
            v = _verdict(a, b, places)
            if v and not (v == "power" and frozenset((a["at"], b["at"])) in said) and not (
                    a["basis"] == b["basis"] == "signal" and _all_agree(net, ends, (a, b))):
                apart.append((v, a, b))
    one_way = _one_way(items)
    if not apart and not one_way:
        return None
    power = [(a, b) for v, a, b in apart if v == "power"]
    if power:
        rule = POWER_CONFLICT
        head = "a ground and a supply" if any({_carries(a)[0], _carries(b)[0]} == {"ground", "supply"}
                                              or {a["role"], b["role"]} == {"ground", "supply"} for a, b in power) \
            else "two different supplies"
        tail = "Fix the wiring: this cannot be confirmed."
    else:
        rule = NET_MISMATCH if one_way or any(x["at"] for _v, a, b in apart for x in (a, b)) else SIGNAL_CONFLICT
        head = "nets with different names" if all(i["key"][0] == "name" for i in items) else "nets that do not match"
        tail = "Confirm it if it is right, or fix the wiring."
        if apart and all(a["role"] == b["role"] == "supply" for _v, a, b in apart):
            head, tail = "supplies whose names do not say they have one voltage", \
                "Confirm that they have, or fix the wiring."
        elif not apart:
            way = direction(one_way[0]["name"])
            head = "%s %s lines%s" % ("two" if len(one_way) == 2 else len(one_way), "transmit" if way == "TX" else "receive",
                                      "" if way == "TX" else " and none that transmits")
    wires, mates = list(net["wires"]), list(net["mates"])
    held = wires + ["the mate %s" % m for m in mates]
    who = "%s joins" % (held[0][:1].upper() + held[0][1:]) if len(held) == 1 else "The net of %s joins" % _join(held, 8)
    message = "%s %s: %s. %s" % (who, head, _listed(items), tail)
    points = [dict({k: ends[i["at"]][k] for k in ("at", "device", "interface", "ref", "pin")}, wires=list(ends[i["at"]]["wires"]))
              for i in pins if i["at"] in ends]
    evidence = [i["evidence"] for i in items]
    subject = {"rule": rule, "wires": sorted(wires),
               "ends": [dict(ev, ref=None, file=None, version=None, why=None,
                             source=_source(design, ev["device"])) for ev in evidence if ev["basis"] == "board"],
               "signals": [[e["wire"], e["net"]] for e in evidence if e["basis"] == "signal"]}
    # each only where there is any, so that a confirmation made before the rules read it still holds
    subject.update({k: v for k, v in (
        ("pins", [[e["at"], e["basis"], e["name"]] for e in evidence if e["basis"] not in ("board", "signal")]),
        ("declared", [[at, said] for at in net["pins"] for said in [_declared(ends.get(at))] if said]),
        ("mates", [] if wires else sorted(mates))) if v})
    return {"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
            "code": rule, "where": (wires or net["pins"])[0], "message": message, "wires": wires,
            "refs": wires + [p["at"] for p in points], "endpoints": points, "evidence": evidence,
            "fingerprint": _fingerprint(subject), "net": net["name"]}


def _declared(end) -> dict:
    """What a person declared about a pin (erc.ends), each value the rules can read."""
    return {k: end[k] for k in erc.ATTRIBUTES if end[k] is not None and (k != "role" or end["role_from"] == "declared")} if end else {}


def _all_agree(net: dict, ends: dict, signals) -> bool:
    """Whether every pin of a net is declared, and what is declared refutes that these signals conflict."""
    pins = [{"basis": "pin", "role": "unknown", "volts": None, "said": ends[at] if ends[at]["role_from"] == "declared" else None}
            for at in net["pins"] if at in ends]
    return bool(pins) and all(_refuted(p, q) for n, p in enumerate(pins) for q in pins[n + 1:] + list(signals))


def _listed(items: list) -> str:
    """Each name once, with every place it comes from: ``GND (fc J7 pin 1) and +3V3 (signal of W1)``."""
    groups = {}
    for i in items:
        role = _carries(i)[0]
        groups.setdefault(i["key"], (i["text"], []))[1].append(
            i["from"] + (", declared %s" % i["said"]["role"] if i["said"] and role != i["role"] else ""))
    return _join(["%s (%s)" % (text, "; ".join(places)) for text, places in groups.values()])


def _mated_whole(design, nodes: dict, given: dict, places) -> list:
    """The findings about connectors mated as a whole: which pin meets which is not given, so nothing is
    joined, but the names of their nets may already say that it cannot be right. ``power-conflict``
    where a pin of one would join a ground and a supply, or two voltages, whichever pin of the other it
    meets; ``net-mismatch`` where pins of one number do not agree."""
    out = []

    def side(cid):
        pins = design.pin_names(cid) or [n["pin"] for n in nodes.values() if n["connector"] == cid]
        rows = []
        for pin in pins:
            at = "%s.%s" % (cid, pin)
            node, name = nodes.get(at), _model_name(design, cid, pin)
            items = given.get(node["net"], []) if node and node["net"] else []
            if not items and known(name):
                role = net_role(name)
                items = [dict(role, at=at, wire=None, basis="connector", name=name, key=("name", _key(name)), text=_base(name),
                              said=None, evidence={}, **{"from": "%s pin %s" % (cid, pin)})]
            rows.append((at, items))
        return rows

    def worst(p, q):
        """How two pins would conflict, and the two names that do."""
        found = [(v, a, b) for a in p[1] for b in q[1] for v in [_verdict(a, b, places)] if v]
        return next((f for f in found if f[0] == "power"), found[0] if found else None)

    for m in design.mates:
        if m["kind"] != "connector":
            continue
        a, b = side(m["from"]), side(m["to"])
        sure = next(((p, other[0]) for one, other in ((a, b), (b, a)) for p in one
                     if other and all((worst(p, q) or ("",))[0] == "power" for q in other)), None)
        pairs = [((p, q), worst(p, q)) for p, q in ([sure] if sure else zip(a, b)) if worst(p, q)]
        if not pairs:
            continue
        rule = POWER_CONFLICT if sure else NET_MISMATCH
        shown = _join(["%s with %s (%s with %s)" % (x["text"], y["text"], p[0], q[0]) for (p, q), (_v, x, y) in pairs], 6)
        message = ("%s and %s are mated as a whole, and whichever pins meet, a supply is joined to a ground or to another "
                   "voltage: %s. Fix the wiring: this cannot be confirmed." if sure else
                   "%s and %s are mated as a whole, which does not say which pin meets which; by number, these would not "
                   "match: %s. List the pins of the mate (pins: {1: 1}), or confirm that the right ones meet.") % (
                       m["from"], m["to"], shown)
        ats = [at for (p, q), _f in pairs for at in (p[0], q[0])]
        wires = []
        for at in ats:
            wires += [w for w in (nodes[at]["wires"] if at in nodes else []) if w not in wires]
        out.append(finding(rule, m["from"], message, wires, [m["from"], m["to"]] + wires + ats,
                            [x["evidence"] or {"basis": "connector", "at": x["at"], "name": x["name"]}
                             for _p, (_v, x, y) in pairs for x in (x, y)],
                            {"mate": [m["from"], m["to"]], "pairs": [[p[0], x["name"], q[0], y["name"]]
                                                                     for (p, q), (_v, x, y) in pairs]}))
    return out


# ---- what is still to be given before the wires can be cut and bought ----------------------------------

_SIZE = re.compile(r"\d\s*AWG|AWG\s*#?\d|\d\s*mm(?:2|\u00b2)", re.IGNORECASE)      # a size in a cable's type: 2-core 26 AWG


def lengths_needed(design) -> dict:
    """``{segment: [wire, ...]}``: each run with no length given, with the wires that pass through it. A
    pre-built assembly is ordered to a length too, unless its cable has a part number, which fixes it, or
    the design says which length is ordered (``finished_cables``)."""
    load = design.segment_load()
    fixed = {w["id"] for w in design.wires if design._bought_made(w)
             and str((design.cables.get(str(w.get("cable"))) or {}).get("part") or "").strip()}
    fixed |= {w for a in design.assemblies() if a["given_mm"] is not None for w in a["wires"]}
    need = {sid: [w for w in load[sid] if w not in fixed] for sid in design.unmeasured}
    return {sid: wires for sid, wires in need.items() if wires}


def _missing(design, w: dict, by_gauge: bool) -> tuple:
    """What a wire lacks before it can be cut and bought: ``gauge``, ``colour``. Nothing, for a wire
    inside a pre-built assembly or the shield of a cable; and not what the cable it is a core of gives:
    both, by its part number; its gauge, by a type that names one (``by_gauge``: unless a terminal is to be
    chosen by it); its colour, by the number of the core. The part number of a loose wire gives its gauge
    as well, but not its colour: one number may come in several. The centre conductor of a coax has none of these to
    give: what it lacks is the ``type`` of its cable, where that has no part number either."""
    cable = design.cables.get(str(w.get("cable"))) or {}
    core, part = w.get("core"), str(cable.get("part") or "").strip()
    if design._bought_made(w) or (cable and core == "s"):
        return ()
    if is_centre(design, w):
        return () if part or str(cable.get("type") or "").strip() else ("type",)
    empty = lambda *keys: all(w.get(k) in (None, "") for k in keys)                       # noqa: E731
    own = not cable and str(w.get("part") or "").strip()
    gauge = empty("awg", "mm2") and (by_gauge or not (part or own or _SIZE.search(str(cable.get("type") or ""))))
    colour = empty("color") and not part and not (cable and core not in (None, ""))
    return (("gauge",) if gauge else ()) + (("colour",) if colour else ())


def unfinished(design) -> list:
    """The findings about what a design still lacks before its wires can be cut and bought, each for a
    person to give, or to confirm with a reason ("cut to fit on the vehicle"):

    * ``no-length`` (review): a run with no length, with the wires that pass through it.
    * ``incomplete-wire`` (review): the wires with no gauge, no colour, or neither, and those in a coax with no type: one
      finding for all that lack the same, in each system network (a split then keeps its confirmation)."""
    out = []
    for sid, wires in lengths_needed(design).items():
        seg = next(s for s in design.segments if s["id"] == sid)
        message = ("%s has no length (length_mm): how long to make %s, which %s through it, is not known. Give its length, "
                   "or confirm how it is settled." % (sid, _join(wires, 8), "runs" if len(wires) == 1 else "run"))
        ev = {"basis": "segment", "segment": sid, "between": list(seg["between"])}
        out.append(finding(NO_LENGTH, sid, message, wires, [sid] + wires, [ev], dict(ev, wires=sorted(wires))))
    network = {e["id"]: e["network"] or "" for e in core(design)["edges"]}
    choose = {w for t in design.pin_terminals().values() if t["problem"] == "unknown" for w in t["wires"]}
    groups = {}
    for w in design.wires:
        lacks = _missing(design, w, w["id"] in choose)
        if lacks:
            groups.setdefault((network[w["id"]], lacks), []).append(w)
    for (_network, lacks), ws in groups.items():
        wires, one = [w["id"] for w in ws], len(ws) == 1
        what = " and ".join({"gauge": "no gauge (awg or mm2)", "colour": "no colour", "type": "no type"}[k] for k in lacks)
        message = "%s %s %s: %s cannot be cut or bought as %s. Give %s, or confirm why not." % (
            _join(wires, 8), "has" if one else "have", what, "it" if one else "they", "it is" if one else "they are",
            "it" if len(lacks) == 1 else "them")
        cables = list(dict.fromkeys(str(w["cable"]) for w in ws)) if lacks == ("type",) else []
        if cables:
            message = "Coax %s %s no type and no part number: which cable to buy is not known. Give %s, or confirm why not." % (
                _join(cables, 8), "has" if len(cables) == 1 else "have", "its type" if len(cables) == 1 else "their types")
        out.append(finding(INCOMPLETE_WIRE, wires[0], message, wires, wires + cables,
                            [{"basis": "wires", "missing": list(lacks)}],
                            {"missing": list(lacks), "wires": sorted(
                                [w["id"], w["_from"]["key"], w["_to"]["key"], str(w.get("signal") or ""), str(w.get("cable") or "")]
                                for w in ws)}))
    return out
