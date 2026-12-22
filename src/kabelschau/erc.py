"""Electrical rules on what is declared about each pin: what it is, the voltages it puts on a net or
takes, its supply domain, how it drives, and the differential pair it is half of.

A person declares these, each optional, on a board pin (``devices[].interfaces[].pins[]``) or, for a
harness connector that mates no board, on a pin of the connector (``connectors[].electrical``):

``role``      ``supply-out`` (gives a supply), ``supply-in`` (takes one), ``ground``, ``output``,
              ``input``, ``bidirectional``, ``passive`` (only passes the net on) or ``nc`` (not to be
              connected)
``volts``     ``[min, max]``, or one number for both: for a ``supply-out``, an ``output`` and a
              push-pull ``bidirectional`` pin, the voltages it puts on the net; for a ``supply-in``, an
              ``input`` and a ``bidirectional`` pin, the voltages it is rated for
``domain``    the supply domain the pin belongs to, such as ``3V3`` or ``VBAT``
``drive``     how an ``output`` or ``bidirectional`` pin drives: ``push-pull``, ``open-drain`` or
              ``tri-state``
``pair``, ``polarity``   the differential pair the pin is half of, and which half: ``P`` or ``N``

What KiCad says is kept as it said it and named as such in every finding. Only one thing from it counts
as a declaration: a pin whose type has ``no_connect`` (the schematic marks it not to be connected).
Its net names and other pin types are hints (rules.py reads names where pins are not declared).

The rules look at each net of the harness, the pins its wires and splices join. Nets of the same name
on two boards are never joined by name. Each finding is about two pins of a net (or one, for what is
declared against what its board says) and names both, and every wire on the way between them:

``nc-wired``          block   a wire joins a pin that is not to be connected
``supply-to-ground``  block   a supply pin (out or in) and a ground
``supply-conflict``   block   two supplies of different domains, or of voltages that do not overlap
``over-voltage``      block   a pin can put more on the net than another is rated for
``under-voltage``     block   a pin can put less on the net than another is rated for
``drive-conflict``    block   a push-pull output and another pin that drives the net (an output or a
                              bidirectional pin, push-pull or open-drain, a supply or a ground)
``pair-polarity``     block   the P of a pair joined to an N
``domain-mismatch``   review  two pins of different supply domains, where no voltages are declared to
                              decide it
``declared-vs-board`` review  what is declared about a pin is not what its board says (a ground
                              declared on a net the board names +3V3, a pin KiCad marks no_connect
                              declared otherwise, a supply's voltages that leave out its net's)

Where a rule cannot be decided for want of what is declared, the net is not verified: :func:`gaps` says
what each net still needs, and a net is ``verified`` only when every rule could be decided and none
found anything. Nothing here is stored: it is worked out from the design each time it is checked.
"""
from __future__ import annotations

ATTRIBUTES = ("role", "volts", "domain", "drive", "pair", "polarity")
ROLES = ("supply-out", "supply-in", "ground", "output", "input", "bidirectional", "passive", "nc")
DRIVES = ("push-pull", "open-drain", "tri-state")
POLARITIES = ("P", "N")

BLOCK, REVIEW = "block", "review"
RULES = {"nc-wired": BLOCK, "supply-to-ground": BLOCK, "supply-conflict": BLOCK, "over-voltage": BLOCK,
         "under-voltage": BLOCK, "drive-conflict": BLOCK, "pair-polarity": BLOCK, "domain-mismatch": REVIEW,
         "declared-vs-board": REVIEW}

_SUPPLIES = ("supply-out", "supply-in")
_TAKERS = ("supply-in", "input", "bidirectional")            # are rated for what the net carries
_SIGNALS = ("output", "input", "bidirectional")
_DRIVEN = ("push-pull", "open-drain")


def _level(e: dict) -> bool:
    """A pin that puts its own voltages on the net: a supply, an output, or a bidirectional pin that
    drives push-pull. (An open-drain bus takes its level from pull-ups, which are not declared.)"""
    return e["role"] in ("supply-out", "output") or (e["role"] == "bidirectional" and e["drive"] == "push-pull")


def _number(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def read(record) -> tuple:
    """``(declared, problems)``: what a pin record declares, each value checked (a value that is not one
    the rules know is left out, and said why in ``problems``). ``volts`` comes back as ``(min, max)``."""
    rec = record if isinstance(record, dict) else {}
    out, problems = {}, []
    role = str(rec.get("role") or "").strip().lower()
    if role:
        if role in ROLES:
            out["role"] = role
        else:
            problems.append("role %r is not one of %s" % (rec.get("role"), ", ".join(ROLES)))
    v = rec.get("volts")
    if v not in (None, "", []):
        pair = v if isinstance(v, list) else [v]
        nums = [_number(x) for x in pair]
        if len(nums) in (1, 2) and None not in nums and nums[0] <= nums[-1]:
            out["volts"] = (nums[0], nums[-1])
        else:
            problems.append("volts must be a number or [min, max] with min not above max (found %r)" % (v,))
    domain = str(rec.get("domain") or "").strip()
    if domain:
        out["domain"] = domain
    drive = str(rec.get("drive") or "").strip().lower()
    if drive:
        if drive in DRIVES:
            out["drive"] = drive
        else:
            problems.append("drive %r is not one of %s" % (rec.get("drive"), ", ".join(DRIVES)))
    pair, polarity = str(rec.get("pair") or "").strip(), str(rec.get("polarity") or "").strip().upper()
    if pair or polarity:
        if not pair:
            problems.append("polarity %s needs the pair it is half of (pair)" % polarity)
        elif polarity not in POLARITIES:
            problems.append("pair %s needs its polarity, P or N (found %r)" % (pair, rec.get("polarity")))
        else:
            out.update(pair=pair, polarity=polarity)
    return out, problems


def declared(record) -> bool:
    """Whether a pin record declares anything the rules read."""
    return isinstance(record, dict) and any(record.get(k) not in (None, "", []) for k in ATTRIBUTES)


def _kicad_nc(record) -> bool:
    return isinstance(record, dict) and "no_connect" in str(record.get("type") or "")


def declares_nc(record) -> bool:
    """Whether a pin is declared not to be connected: by a person (``role: nc``), or by KiCad's pin type."""
    return read(record)[0].get("role") == "nc" or (not read(record)[0].get("role") and _kicad_nc(record))


def loose_pins(design) -> dict:
    """``{(connector, cavity): record}``: what is declared about the pins of harness connectors."""
    out = {}
    for cid, c in design.connectors.items():
        rows = c.get("electrical")
        for p in rows if isinstance(rows, list) else []:
            if isinstance(p, dict) and p.get("pin") not in (None, ""):
                out.setdefault((cid, design.cavity(cid, p["pin"])), p)
    return out


def problems(design) -> list:
    """``[(where, message)]``: each declared value the rules cannot read, on a board pin or a connector pin."""
    out = []
    for iid, itf in design.interfaces.items():
        for key, rec in itf["_pins"].items():
            for p in read(rec)[1]:
                out.append((iid, "pin %s of %s: %s; it is left out of the electrical rules" % (key, itf.get("ref") or iid, p)))
    for (cid, pin), rec in loose_pins(design).items():
        for p in read(rec)[1]:
            out.append((cid, "pin %s of %s: %s; it is left out of the electrical rules" % (pin, cid, p)))
    for cid, c in design.connectors.items():
        rows = c.get("electrical")
        if rows is not None and not isinstance(rows, list):
            out.append((cid, "electrical must be a list of pins, such as [{pin: 1, role: ground}]"))
    return out


def applies(design) -> bool:
    """Whether the design has anything for these rules to read: a board, or a declared connector pin."""
    return bool(design.bindings) or any(declared(r) for r in loose_pins(design).values())


def ends(design, g: dict) -> dict:
    """Every pin node of the graph as the rules read it, by its id: ``{at, device, interface, ref, pin,
    text, role, role_from, volts, domain, drive, pair, polarity, record, net, type, wires, shields}``.
    ``role_from`` is ``declared`` or, for a pin KiCad marks no_connect, ``board``; ``role`` is None when
    neither says. ``shields`` are the shields terminated on the pin at one end only (``W1.s``)."""
    loose = loose_pins(design)
    out = {}
    for n in g["nodes"]:
        if n["kind"] != "pin":
            continue
        if n["board_pin"] is not None:
            itf = design.interfaces[n["interface"]]
            rec, ref, pin = n["board_pin"], str(itf.get("ref") or itf["id"]), str(n["board_pin"].get("pin"))
            text = "%s %s pin %s" % (n["device"], ref, pin)
        else:
            rec, ref, pin = loose.get((n["connector"], n["pin"])), n["connector"], n["pin"]
            text = "%s pin %s" % (n["connector"], pin)
        attrs = read(rec)[0]
        e = {"at": n["id"], "device": n["device"], "interface": n["interface"], "ref": ref, "pin": pin, "text": text,
             "role": attrs.get("role"), "role_from": "declared" if attrs.get("role") else None,
             "volts": attrs.get("volts"), "domain": attrs.get("domain"), "drive": attrs.get("drive"),
             "pair": attrs.get("pair"), "polarity": attrs.get("polarity"), "record": rec, "net": n["board_net"],
             "type": str((rec or {}).get("type") or "") if n["board_pin"] is not None else "", "wires": list(n["wires"]),
             "shields": list(n.get("shields") or [])}
        if e["role"] is None and n["board_pin"] is not None and _kicad_nc(rec):
            e.update(role="nc", role_from="board")
        out[n["id"]] = e
    return out


# ---- the rules, net by net --------------------------------------------------------------------------

def _v(x: float) -> str:
    return "%g V" % x


def _range(volts) -> str:
    lo, hi = volts
    return _v(lo) if lo == hi else "%g to %g V" % (lo, hi)


def _says(e: dict) -> str:
    """What is declared about a pin, in a few words."""
    if e["role"] is None:
        return "nothing declared"
    words = ["marked no_connect by KiCad" if e["role_from"] == "board" else e["role"]]
    if e["drive"] and e["role"] in ("output", "bidirectional"):
        words.append(e["drive"])
    if e["volts"]:
        words.append(_range(e["volts"]))
    if e["domain"]:
        words.append("domain %s" % e["domain"])
    if e["pair"]:
        words.append("%s of pair %s" % (e["polarity"], e["pair"]))
    return ", ".join(words)


def _pin(e: dict) -> str:
    return "%s (%s)" % (e["text"], _says(e))


def _pairs(xs: list):
    for i, a in enumerate(xs):
        for b in xs[i + 1:]:
            yield a, b


def _evaluate(net: dict, mine: list) -> tuple:
    """``(found, gaps)`` for one net: ``found`` as ``[(rule, a, b, why)]``, ``b`` None for a finding about
    one pin; ``gaps`` as ``[(end, what it needs)]``."""
    found, gaps = [], []

    def need(e, what):
        if (e["at"], what) not in {(x["at"], w) for x, w in gaps}:
            gaps.append((e, what))

    for e in mine:
        if e["role"] is None:
            need(e, "a role")
    known = [e for e in mine if e["role"]]

    # a pin that is not to be connected, with a wire on it: joined to every other pin of the net
    for e in known:
        if e["role"] == "nc" and len(mine) == 1:
            found.append(("nc-wired", e, None, ""))
    for a, b in _pairs(mine):
        if a["role"] == "nc" or b["role"] == "nc":
            found.append(("nc-wired", a if a["role"] == "nc" else b, b if a["role"] == "nc" else a, ""))

    for a, b in _pairs(known):
        roles = {a["role"], b["role"]}
        if "ground" in roles and roles & set(_SUPPLIES):
            found.append(("supply-to-ground", a if a["role"] != "ground" else b, b if a["role"] != "ground" else a, ""))
        if a["role"] == b["role"] == "supply-out":
            why = ""
            if a["volts"] and b["volts"] and (a["volts"][1] < b["volts"][0] or b["volts"][1] < a["volts"][0]):
                why = "%s and %s" % (_range(a["volts"]), _range(b["volts"]))
            elif a["domain"] and b["domain"] and a["domain"] != b["domain"]:
                why = "domains %s and %s" % (a["domain"], b["domain"])
            if why:
                found.append(("supply-conflict", a, b, why))
            elif not (a["volts"] and b["volts"]) and not (a["domain"] and b["domain"]):
                for e in (a, b):
                    if not e["volts"] and not e["domain"]:
                        need(e, "its voltages or domain")

    # what one pin puts on the net, against what another is rated for
    decided = set()
    for s in known:
        for r in known:
            if s is r or not _level(s) or r["role"] not in _TAKERS:
                continue
            if s["volts"] and r["volts"]:
                decided.add(frozenset((s["at"], r["at"])))
                if s["volts"][1] > r["volts"][1]:
                    found.append(("over-voltage", s, r, "up to %s on a pin rated at most %s"
                                  % (_v(s["volts"][1]), _v(r["volts"][1]))))
                elif s["volts"][0] < r["volts"][0]:
                    found.append(("under-voltage", s, r, "as low as %s on a pin rated at least %s"
                                  % (_v(s["volts"][0]), _v(r["volts"][0]))))
            elif not (s["domain"] and r["domain"]):
                for e in (s, r):
                    if not e["volts"]:
                        need(e, "its voltages")
    # two supply domains on one net, where no voltages decide whether they agree
    for a, b in _pairs(known):
        if a["domain"] and b["domain"] and a["domain"] != b["domain"] and frozenset((a["at"], b["at"])) not in decided \
                and not a["role"] == b["role"] == "supply-out":
            found.append(("domain-mismatch", a, b, "domains %s and %s" % (a["domain"], b["domain"])))

    # who drives the net: a push-pull output fights any other pin that drives it
    def fixed(e):
        return e["role"] == "output" and e["drive"] == "push-pull"

    def drives(e):
        return e["role"] in ("supply-out", "ground") or (e["role"] in ("output", "bidirectional") and e["drive"] in _DRIVEN)
    for a, b in _pairs(known):
        if fixed(a) and drives(b) or fixed(b) and drives(a):
            found.append(("drive-conflict", a if fixed(a) else b, b if fixed(a) else a, ""))
    drivers = [e for e in known if e["role"] in ("output", "bidirectional", "supply-out", "ground")]
    for e in known:
        if e["role"] in ("output", "bidirectional") and not e["drive"] and len(drivers) > 1 \
                and (e["role"] == "output" or any(fixed(x) for x in known)):
            need(e, "its drive")

    # the halves of a differential pair
    halves = [e for e in known if e["polarity"]]
    for a, b in _pairs(halves):
        if a["polarity"] != b["polarity"]:
            p, n = (a, b) if a["polarity"] == "P" else (b, a)
            found.append(("pair-polarity", p, n, ""))
    if halves:
        for e in known:
            if e["role"] in _SIGNALS and not e["polarity"]:
                need(e, "its pair and polarity")

    # what is declared about a pin against what its board says
    from .rules import net_role
    for e in known:
        if e["role_from"] != "declared" or e["interface"] is None:
            continue
        if _kicad_nc(e["record"]) and e["role"] != "nc":
            found.append(("declared-vs-board", e, None, "KiCad marks it no_connect (%s)" % e["type"]))
            continue
        name = net_role(e["net"], "")
        if name["role"] == "ground" and e["role"] not in ("ground", "passive"):
            found.append(("declared-vs-board", e, None, "the board names its net %s" % e["net"]))
        elif name["role"] == "supply" and e["role"] == "ground":
            found.append(("declared-vs-board", e, None, "the board names its net %s" % e["net"]))
        elif (name["role"] == "supply" and name["volts"] is not None and e["role"] in _SUPPLIES and e["volts"]
              and not e["volts"][0] <= name["volts"] <= e["volts"][1]):
            found.append(("declared-vs-board", e, None, "the board names its net %s" % e["net"]))
    return found, gaps


def _words(wires: list) -> str:
    from .rules import _join
    return "%s %s" % (_join(wires), "joins" if len(wires) == 1 else "join")


def _message(rule: str, a: dict, b, why: str, wires: list) -> str:
    from .rules import _join
    via = _words(wires)
    fix = " Fix the wiring: this cannot be confirmed." if RULES[rule] == BLOCK else \
        " Confirm it if it is right, or fix the wiring." if rule != "declared-vs-board" else \
        " Confirm it if it is right, or correct what is declared."
    if rule == "nc-wired":
        whose = "KiCad marks it no_connect" if a["role_from"] == "board" else "declared nc"
        if b is None:
            return "%s is not to be connected (%s), but %s is on it.%s" % (a["text"], whose, _join(wires), fix)
        return "%s %s, which is not to be connected (%s), to %s.%s" % (via, a["text"], whose, _pin(b), fix)
    if rule == "supply-to-ground":
        return "%s a supply and a ground: %s and %s.%s" % (via, _pin(a), _pin(b), fix)
    if rule == "supply-conflict":
        return "%s two supplies (%s): %s and %s.%s" % (via, why, _pin(a), _pin(b), fix)
    if rule in ("over-voltage", "under-voltage"):
        return "%s %s to %s: %s.%s" % (via, _pin(a), _pin(b), why, fix)
    if rule == "drive-conflict":
        return "%s %s, which drives the net push-pull, to %s, which drives it too.%s" % (via, _pin(a), _pin(b), fix)
    if rule == "pair-polarity":
        return "%s the P half of a pair to the N half: %s and %s. The pair is swapped.%s" % (via, _pin(a), _pin(b), fix)
    if rule == "domain-mismatch":
        return "%s pins of two supply domains (%s), with no voltages declared to say they agree: %s and %s.%s" % (
            via, why, _pin(a), _pin(b), fix)
    return "%s is declared %s, but %s.%s" % (a["text"], _says(a), why, fix)


def _evidence(design, e: dict) -> dict:
    """What is known about a pin and where it came from: the person's declaration, and what the board
    said (its net and pin type, with the file and version it was read from)."""
    from .rules import _source
    ev = {"basis": e["role_from"] or "none", "at": e["at"], "device": e["device"], "interface": e["interface"],
          "ref": e["ref"], "pin": e["pin"], "role": e["role"], "volts": list(e["volts"]) if e["volts"] else None,
          "domain": e["domain"], "drive": e["drive"], "pair": e["pair"], "polarity": e["polarity"]}
    if e["interface"] is not None:
        src = (_source(design, e["device"]) or [{}])[0]
        ev.update(net=e["net"] or "", type=e["type"], file=str(src.get("file") or ""), version=str(src.get("version") or ""))
    return ev


def check(design, g: dict, net: dict, mine: list) -> list:
    """The findings of the rules above on one net of the graph ``g``, in the shape rules.check gives
    every finding: ``{rule, severity, level, code, where, message, wires, refs, endpoints, evidence,
    fingerprint, net, path}``. ``path`` is ``{from, to, nodes, wires}``: the pins (and splices) and the
    wires between the two pins, which are the finding's ``wires``; and ``mates``, the pins mated with no
    wire on the way (``P.1=S.2``), where there are any. A mate carries a pin's net on as a wire does."""
    from .rules import _fingerprint, _source
    from .system import path
    out = []
    for rule, a, b, why in _evaluate(net, mine)[0]:
        if b is not None:
            way = path(g, a["at"], b["at"])
            wires = way["wires"]
        else:
            way = {"from": a["at"], "to": a["at"], "nodes": [a["at"]], "wires": list(a["wires"])}
            wires = way["wires"]
        pins = [a] if b is None else [a, b]
        mates = list(way.get("mates") or [])
        # what the message names as joining the two pins, or as on the one: wires, mates, shield ends
        held = wires + ["mate %s" % m for m in mates] if b is not None else \
            wires + ["shield %s" % s for s in a.get("shields") or []]
        subject = {"rule": rule, "wires": sorted(wires),
                   "ends": [dict(_evidence(design, e), ref=None, file=None, version=None,
                                 source=_source(design, e["device"]) if e["device"] else None) for e in pins]}
        if mates:
            subject["mates"] = sorted(mates)
        out.append({"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
                    "code": rule, "where": wires[0] if wires else a["at"], "message": _message(rule, a, b, why, held),
                    "wires": wires, "refs": wires + [e["at"] for e in pins],
                    "endpoints": [dict({k: e[k] for k in ("at", "device", "interface", "ref", "pin")}, wires=e["wires"])
                                  for e in pins],
                    "evidence": [_evidence(design, e) for e in pins], "fingerprint": _fingerprint(subject),
                    "net": net["name"], "path": dict({k: way[k] for k in ("from", "to", "nodes", "wires")},
                                                     **({"mates": mates} if mates else {}))})
    return out


def gaps(design) -> dict:
    """``{net: [{at, pin, needs}]}``: for each net of the graph, what is still to be declared before
    every rule can be decided on it (``pin`` names the pin, ``needs`` what it lacks). Empty for a net
    every rule could decide."""
    from .system import core
    g = core(design)
    every = ends(design, g)
    out = {}
    for net in g["nets"]:
        missing = _evaluate(net, [every[k] for k in net["nodes"] if k in every])[1]
        out[net["name"]] = [{"at": e["at"], "pin": e["text"], "needs": what} for e, what in missing]
    return out
