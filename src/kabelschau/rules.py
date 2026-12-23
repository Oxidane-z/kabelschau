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

Each board connector a harness connector is bound to is checked too (:func:`board_connectors`):
``dnp-wired`` (block) where wires end on one the board does not fit, ``dnp-conflict`` (review) where
the board's files disagree on that, ``pin-type-changed`` (review) for a wired pin whose function or
type changed on a revised board, ``unbound-pin`` (review) where wires end on a pin that meets no board
pin, and ``mating-unverified`` (review) where nothing shows that the harness connector's housing mates it.

A segment installed at a tighter bend than it may be (calc.py) is a finding too: ``bend-radius`` (block)
below a least radius that is given, ``bend-estimate`` (review) below one that is only estimated.

And what is still to be given before the wires can be cut and bought (:func:`unfinished`): ``no-length``
(review) for a run with no length that wires pass through, ``incomplete-wire`` (review) for the wires
with no gauge or no colour, one finding for all that lack the same. A cable bought finished whose length
is not that of its run, or is not given, is found by bought.py: ``finished-short`` (block),
``finished-length`` and ``incomplete-finished`` (review).

Nothing here is stored. The findings are worked out from the design each time it is checked, so they
follow every change to it. They are read off the design's connectivity graph (system.py), the one the
system view draws: which board pin each wire end meets, and which pins and splices make a net. Each says
where each name came from (``evidence``) and has a ``fingerprint`` of exactly what was found. A finding
may be about no wire at all (two connectors mated pin to pin): its ``wires`` are then empty, and
``where`` names a pin or a connector.

What a design keeps is a person's confirmation of a review finding (``confirmations``: who, why,
and the fingerprint of what they confirmed). It holds only while the checks find exactly that
again; once the wiring, the boards, the names or what is declared about the pins change, it is void
and reported as such. A ``block`` finding cannot be confirmed. :func:`release` says whether the design
may be made.
"""
from __future__ import annotations

import re

from . import erc
from .names import alike, base as _base, direction, fingerprint as _fingerprint, join as _join, key as _key, known, made_up, \
    net_role, places as _places, source as _source

POWER_CONFLICT, NET_MISMATCH, SIGNAL_CONFLICT = "power-conflict", "net-mismatch", "signal-conflict"
NO_LENGTH, INCOMPLETE_WIRE = "no-length", "incomplete-wire"
BLOCK, REVIEW = "block", "review"
RULES = dict({POWER_CONFLICT: BLOCK, NET_MISMATCH: REVIEW, SIGNAL_CONFLICT: REVIEW, NO_LENGTH: REVIEW,
              INCOMPLETE_WIRE: REVIEW}, **erc.RULES)
FINISHED_LENGTH, FINISHED_SHORT, INCOMPLETE_FINISHED = "finished-length", "finished-short", "incomplete-finished"     # bought.py
RULES.update({FINISHED_LENGTH: REVIEW, FINISHED_SHORT: BLOCK, INCOMPLETE_FINISHED: REVIEW})
TERMINAL_CHOICE, TERMINAL_MISFIT, TERMINAL_UNLISTED, TERMINAL_CONFLICT = TERMINALS = (
    "terminal-choice", "terminal-misfit", "terminal-not-listed", "terminal-conflict")                                 # terminals.py
RULES.update({rule: REVIEW for rule in TERMINALS})
# about cutting and buying the wires, not about what they join
MAKING = (NO_LENGTH, INCOMPLETE_WIRE, FINISHED_LENGTH, FINISHED_SHORT, INCOMPLETE_FINISHED) + TERMINALS
BEND_RADIUS, BEND_ESTIMATE = "bend-radius", "bend-estimate"      # of a segment, worked out in calc.py
BENDS = {BEND_RADIUS: BLOCK, BEND_ESTIMATE: REVIEW}
RULES.update(BENDS)
_POWER = {"ground": "ground", "supply-out": "supply", "supply-in": "supply"}      # the roles that say what a net carries
_MODEL = ("connector", "unbound")            # names a pin has from what it is plugged into, not from its net


def _graph(design) -> tuple:
    """The design's connectivity graph (system.core), and its nodes by id."""
    from .system import core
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
    from .system import core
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
        out.append(_finding(rule, m["from"], message, wires, [m["from"], m["to"]] + wires + ats,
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
    as well, but not its colour: one number may come in several."""
    cable = design.cables.get(str(w.get("cable"))) or {}
    core, part = w.get("core"), str(cable.get("part") or "").strip()
    if design._bought_made(w) or (cable and core == "s"):
        return ()
    empty = lambda *keys: all(w.get(k) in (None, "") for k in keys)                       # noqa: E731
    own = not cable and str(w.get("part") or "").strip()
    gauge = empty("awg", "mm2") and (by_gauge or not (part or own or _SIZE.search(str(cable.get("type") or ""))))
    colour = empty("color") and not part and not (cable and core not in (None, ""))
    return (("gauge",) if gauge else ()) + (("colour",) if colour else ())


def unfinished(design) -> list:
    """The findings about what a design still lacks before its wires can be cut and bought, each for a
    person to give, or to confirm with a reason ("cut to fit on the vehicle"):

    * ``no-length`` (review): a run with no length, with the wires that pass through it.
    * ``incomplete-wire`` (review): the wires with no gauge, no colour, or neither: one finding for all that
      lack the same, in each system network (a split then keeps its confirmation)."""
    out = []
    for sid, wires in lengths_needed(design).items():
        seg = next(s for s in design.segments if s["id"] == sid)
        message = ("%s has no length (length_mm): how long to make %s, which %s through it, is not known. Give its length, "
                   "or confirm how it is settled." % (sid, _join(wires, 8), "runs" if len(wires) == 1 else "run"))
        ev = {"basis": "segment", "segment": sid, "between": list(seg["between"])}
        out.append(_finding(NO_LENGTH, sid, message, wires, [sid] + wires, [ev], dict(ev, wires=sorted(wires))))
    from .system import core
    network = {e["id"]: e["network"] or "" for e in core(design)["edges"]}
    choose = {w for t in design.pin_terminals().values() if t["problem"] == "unknown" for w in t["wires"]}
    groups = {}
    for w in design.wires:
        lacks = _missing(design, w, w["id"] in choose)
        if lacks:
            groups.setdefault((network[w["id"]], lacks), []).append(w)
    for (_network, lacks), ws in groups.items():
        wires, one = [w["id"] for w in ws], len(ws) == 1
        what = " and ".join({"gauge": "no gauge (awg or mm2)", "colour": "no colour"}[k] for k in lacks)
        message = "%s %s %s: %s cannot be cut or bought as %s. Give %s, or confirm why not." % (
            _join(wires, 8), "has" if one else "have", what, "it" if one else "they", "it is" if one else "they are",
            "it" if len(lacks) == 1 else "them")
        out.append(_finding(INCOMPLETE_WIRE, wires[0], message, wires, list(wires),
                            [{"basis": "wires", "missing": list(lacks)}],
                            {"missing": list(lacks), "wires": sorted(
                                [w["id"], w["_from"]["key"], w["_to"]["key"], str(w.get("signal") or ""), str(w.get("cable") or "")]
                                for w in ws)}))
    return out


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


def confirm(doc: dict, fingerprint: str, by: str, why: str, date: str = None) -> dict:
    """``{document, issues}``: ``doc`` with a person's confirmation of the one review finding whose
    fingerprint is given, as a new document (``doc`` is left as it was); one already there for it is
    replaced. Refused, with no document: ``bad-confirmation`` without who (``by``) or why,
    ``no-such-finding`` when the checks find nothing with that fingerprint now, ``cannot-confirm``
    for a ``block`` finding, which only fixing the wiring clears."""
    import copy
    from .design import Design

    def refuse(code, message):
        return {"document": None, "issues": [{"level": "error", "code": code, "where": "", "message": message, "refs": []}]}
    by, why = str(by or "").strip(), str(why or "").strip()
    if not by or not why:
        return refuse("bad-confirmation", "Say who confirms it, and why.")
    found = next((r for r in Design(doc).risks if r["fingerprint"] == fingerprint), None)
    if found is None:
        return refuse("no-such-finding", "The checks find nothing with the fingerprint %s now: check the design again." % fingerprint)
    if found["severity"] == BLOCK:
        return refuse("cannot-confirm", found["message"])
    out = copy.deepcopy(doc)
    entry = {"rule": found["rule"], "wires": list(found["wires"]), "fingerprint": fingerprint, "by": by, "why": why}
    if date:
        entry["date"] = str(date)
    kept = [c for c in out.get("confirmations") or [] if not (isinstance(c, dict) and c.get("fingerprint") == fingerprint)]
    out["confirmations"] = kept + [entry]
    return {"document": out, "issues": []}


# ---- what the harness plugs into: fitted or not, pins changed, mating --------------------------------
#
# Worked out from each bound board connector (an interface and its binding) as the design records it,
# like the rules above, and kept apart from them so that rules about nets can be added on their own.

DNP_WIRED, DNP_CONFLICT, PIN_TYPE_CHANGED, MATING_UNVERIFIED = "dnp-wired", "dnp-conflict", "pin-type-changed", "mating-unverified"
UNBOUND_PIN = "unbound-pin"
RULES.update({DNP_WIRED: BLOCK, DNP_CONFLICT: REVIEW, PIN_TYPE_CHANGED: REVIEW, MATING_UNVERIFIED: REVIEW, UNBOUND_PIN: REVIEW})


def dnp_state(value) -> str:
    """Whether a board connector is fitted, from its ``dnp`` as a design records it: ``{file format:
    true or false}``, each file read saying whether the part is not fitted (DNP). ``yes`` (not
    fitted), ``no`` (fitted), ``conflict`` (the files disagree) or ``unknown`` (nothing recorded, or
    no file could say). ``true`` or ``false`` alone, as a person may write it, is taken as said."""
    if isinstance(value, bool):
        return "yes" if value else "no"
    said = {v for v in value.values() if isinstance(v, bool)} if isinstance(value, dict) else set()
    if not said:
        return "unknown"
    return "conflict" if len(said) > 1 else "yes" if True in said else "no"


def _said(value) -> str:
    """What each file said: ``kicad-pcb: not fitted, kicad-netlist: fitted``."""
    said = value.items() if isinstance(value, dict) else ()
    return ", ".join("%s: %s" % (k, "not fitted" if v else "fitted") for k, v in said if isinstance(v, bool))


def dnp_words(value) -> str:
    """A board connector's ``dnp`` for a person: ``not fitted, as kicad-pcb says``."""
    state = dnp_state(value)
    said = [k for k, v in value.items() if isinstance(v, bool)] if isinstance(value, dict) else []
    if state == "conflict":
        return "fitted or not: the files disagree (%s)" % _said(value)
    if state == "unknown":
        return "not recorded"
    word = "not fitted" if state == "yes" else "fitted"
    return "%s, as %s %s" % (word, _join(said), "say" if len(said) > 1 else "says") if said else word


def _board_count(pins) -> int:
    """The pins a mating housing needs (as kicad.electrical_count): up to the highest pin number when
    every pin is numbered, otherwise one for each pin."""
    pins = [str(p) for p in pins]
    return max(int(p) for p in pins) if pins and all(re.fullmatch(r"[0-9]{1,9}", p) for p in pins) else len(pins)


def mating(design, connector: str, itf: dict) -> dict:
    """``{state, why}``: whether harness connector ``connector`` is known to mate the board connector
    ``itf`` (an interface as the design records it, or as a board has it now). ``mates`` when its
    housing has the board connector's pins and lists, among what it mates, the board's part number or
    a part its footprint names (kicad.mates); ``unverified`` otherwise, ``why`` saying what is missing
    or does not match. Nothing else is guessed: a housing the library says nothing about is not taken
    to mate."""
    from .kicad import mates
    c = design.connectors.get(connector) or {}
    style = design.styles.get(str(c.get("style"))) if c.get("style") not in (None, "") else None
    model = str((style or {}).get("model") or (style or {}).get("id") or c.get("model") or connector)
    ref = str(itf.get("ref") or itf.get("id"))
    pins = list(itf["_pins"]) if isinstance(itf.get("_pins"), dict) else [
        p.get("pin") for p in itf.get("pins") or [] if isinstance(p, dict) and p.get("pin") not in (None, "")]
    need, have = _board_count(pins), design.pincount(connector)
    board = {"part": str(itf.get("part") or ""), "footprint": str(itf.get("footprint") or "")}
    shown = board["part"] or board["footprint"].split(":")[-1]
    if style is None:
        why = "no housing is chosen for it" + (" (%s stands in)" % c["model"] if c.get("model") else "")
    elif need and have and need != have:
        why = "its housing, %s, has %d pins; %s has %d" % (model, have, ref, need)
    elif not style.get("mates"):
        why = "its housing, %s, does not say what it mates" % model
    elif not shown:
        why = "the board does not record the part number or the footprint of %s" % ref
    else:
        basis, _score = mates(style, board)
        if basis:
            return {"state": "mates", "why": "its housing, %s, %s" % (model, basis)}
        why = "its housing, %s, mates %s; %s is %s" % (model, style["mates"], ref, shown)
    return {"state": "unverified", "why": why}


def _on(design, connector: str) -> list:
    """The wires with an end on the harness connector, in the design's order."""
    return [w["id"] for w in design.wires if connector in (w["_from"].get("connector"), w["_to"].get("connector"))]


def _finding(rule: str, where: str, message: str, wires: list, refs: list, evidence: list, subject: dict) -> dict:
    return {"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
            "code": rule, "where": where, "message": message, "wires": wires, "refs": refs, "endpoints": [],
            "evidence": evidence, "fingerprint": _fingerprint(dict(subject, rule=rule))}


def board_connectors(design) -> list:
    """The findings about each bound board connector, binding by binding:

    * ``dnp-wired`` (block): wires end on a harness connector whose board connector the board does not
      fit (DNP). Only taking the wires off it, or a board that fits it, clears it.
    * ``dnp-conflict`` (review): the board's files disagree on whether it is fitted, and wires end on it.
    * ``pin-type-changed`` (review): a wired board pin whose function or type the design took from a
      revised board (its record keeps what it ``was``).
    * ``unbound-pin`` (review): wires end on pins of the harness connector that meet no pin of the board
      connector, as far as the binding says: what they meet, if anything, is not known.
    * ``mating-unverified`` (review): nothing shows that the harness connector's housing mates the board
      connector (see :func:`mating`). Its fingerprint holds the housing, the board's part number,
      footprint and pins, and the binding: changing any of them voids a confirmation.

    What is mated with the harness connector, with no wire, is on it as a wire end is. A board connector
    not fitted that nothing meets is only noted (Design: ``dnp-unwired``)."""
    out = []
    by_id, mated = {w["id"]: w for w in design.wires}, design.mated()
    for b in design.bindings:
        itf = design.interfaces[b["interface"]]
        dev, cid, ref = itf["_device"], b["connector"], str(itf.get("ref") or itf["id"])
        on = _on(design, cid)
        # a shield terminated on it is held there as a wire end is (format 4: cables[].shield_ends)
        shields = sorted((e["ref"] for e in design.shield_ends if (e["_to"] or {}).get("connector") == cid))
        mates = ["%s-%s" % (m["from"], m["to"]) for m in design.mates if cid in (m["from"], m["to"])]
        place = "%s of %s" % (ref, dev)
        state = dnp_state(itf.get("dnp"))
        if (on or shields or mates) and state in ("yes", "conflict"):
            held = on + ["the shield %s" % s for s in shields] + ["the mate %s" % m for m in mates]
            ends = "%s %s on it" % (_join(held), "ends" if len(held) == 1 else "end")
            if state == "yes":
                rule, message = DNP_WIRED, ("%s plugs into %s, which the board does not fit (DNP: %s), and %s. Take %s "
                                            "off it, or fit it on the board: this cannot be confirmed."
                                            % (cid, place, dnp_words(itf.get("dnp")), ends,
                                               "the wires" if held == on else "them" if len(held) > 1 else
                                               "the shield" if shields else "the mate"))
            else:
                rule, message = DNP_CONFLICT, ("%s plugs into %s, and the board's files disagree on whether it is fitted "
                                               "(%s); %s. Confirm it is fitted, or fix the board's files."
                                               % (cid, place, _said(itf.get("dnp")), ends))
            ev = {"basis": "fitting", "device": dev, "interface": itf["id"], "ref": ref, "connector": cid,
                  "dnp": dict(itf["dnp"]) if isinstance(itf.get("dnp"), dict) else itf.get("dnp")}
            subject = dict(ev, ref=None, wires=sorted(on), source=_source(design, dev))
            if shields:                     # only then, so that no confirmation made before shield ends is voided
                subject["shields"] = shields
            elif not on:
                subject["mates"] = mates
            out.append(_finding(rule, cid, message, on, [cid] + on + shields, [ev], subject))
        for bp, cav in b["_pins"].items():
            rec, at = itf["_pins"][bp], "%s.%s" % (cid, cav)
            was = rec.get("was") if isinstance(rec.get("was"), dict) else {}
            wires = [w for w in on if at in (by_id[w]["_from"].get("key"), by_id[w]["_to"].get("key"))]
            held = wires or ["the mate %s=%s" % (at, mated[at])] if wires or at in mated else []
            said = ["%s %s, was %s" % (k, rec.get(k) or "none", was.get(k) or "none") for k in ("function", "type")
                    if k in was and str(was.get(k) or "") != str(rec.get(k) or "")]
            if not said or not held:
                continue
            message = ("%s %s pin %s of %s, whose %s a revised board changed: %s. Confirm the harness still fits it, "
                       "or fix the wiring." % (_join(held).replace("the", "The", 1) if not wires else _join(wires),
                                               "meets" if len(held) == 1 else "meet", bp, place,
                                               _join([w.split()[0] for w in said]), "; ".join(said)))
            ev = {"basis": "pin", "at": at, "device": dev, "interface": itf["id"], "ref": ref, "pin": bp,
                  "function": str(rec.get("function") or ""), "type": str(rec.get("type") or ""),
                  "was": {k: str(was.get(k) or "") for k in ("function", "type") if k in was}}
            out.append(_finding(PIN_TYPE_CHANGED, wires[0] if wires else at, message, wires, wires + [at], [ev],
                                dict(ev, ref=None, wires=sorted(wires), source=_source(design, dev))))
        loose = [(owner["id"], ep) for owner, _side, ep in design._held()
                 if ep.get("connector") == cid and str(ep["pin"]) not in b["_harness"]]
        if loose:
            wires, ats = [w for w in on if any(w == i for i, _ep in loose)], sorted({ep["key"] for _i, ep in loose})
            held = wires + ["the shield %s" % i for i, _ep in loose if i not in by_id]
            left = ["%s (%s)" % (bp, rec.get("net") or "no net") for bp, rec in itf["_pins"].items() if bp not in b["_pins"]]
            message = "%s %s on %s, which %s no pin of board connector %s%s. Bind %s, or confirm that %s." % (
                _join(held, 8) if wires else _join(held, 8).capitalize(), "ends" if len(held) == 1 else "end", _join(ats, 8),
                "meets" if len(ats) == 1 else "meet", place, "; pins of it with no harness pin: %s" % _join(left, 8) if left else "",
                "it" if len(ats) == 1 else "them", "it meets nothing" if len(ats) == 1 else "they meet nothing")
            ev = {"basis": "unbound", "connector": cid, "pins": ats, "device": dev, "interface": itf["id"], "ref": ref}
            out.append(_finding(UNBOUND_PIN, wires[0] if wires else loose[0][0], message, wires, wires + ats, [ev],
                                dict(ev, ref=None, on=sorted([i, ep["key"]] for i, ep in loose), binding=sorted(b["_pins"].items()),
                                     board=sorted((bp, str(rec.get("net") or "")) for bp, rec in itf["_pins"].items()))))
        verdict = mating(design, cid, itf)
        if verdict["state"] != "mates":
            c = design.connectors.get(cid) or {}
            style = design.styles.get(str(c.get("style"))) or {}
            housing = ({k: style.get(k) for k in ("id", "model", "maker", "part", "mates", "pincount")} if style
                       else {"model": c.get("model"), "pincount": c.get("pincount")})
            message = "%s is not known to mate %s: %s. Confirm it does, or choose a housing that mates it." % (
                cid, place, verdict["why"])
            ev = {"basis": "mating", "connector": cid, "housing": housing, "device": dev, "interface": itf["id"],
                  "ref": ref, "part": str(itf.get("part") or ""), "footprint": str(itf.get("footprint") or ""),
                  "pins": _board_count(itf["_pins"]), "why": verdict["why"]}
            out.append(_finding(MATING_UNVERIFIED, cid, message, on, [cid] + on, [ev],
                                dict(ev, ref=None, why=None, binding=sorted(b["_pins"].items()))))
    return out
