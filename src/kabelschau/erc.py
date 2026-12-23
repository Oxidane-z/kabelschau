"""Electrical rules on what is declared about each pin: what it is, the voltages it puts on a net or
takes, its supply domain, how it drives, the differential pair it is half of, its pull-up and its
logic levels.

A person declares these, each optional, on a board pin (``devices[].interfaces[].pins[]``) or, for a
harness connector that mates no board, on a pin of the connector (``connectors[].electrical``):

``role``      ``supply-out`` (gives a supply), ``supply-in`` (takes one), ``ground``, ``output``,
              ``input``, ``bidirectional``, ``passive`` (only passes the net on) or ``nc`` (not to be
              connected)
``volts``     ``[min, max]``, or one number for both: for a ``supply-out``, an ``output`` and a
              push-pull ``bidirectional`` pin, the voltages it puts on the net; for a ``supply-in``, an
              ``input`` and a ``bidirectional`` pin, the voltages it is rated for. An open-drain
              ``output`` puts no high on the net: where a pull-up says what the net goes up to, these are
              what it may be pulled up to, and until then the most the net is taken to reach
``domain``    the supply domain the pin belongs to, such as ``3V3`` or ``VBAT``
``drive``     how an ``output`` or ``bidirectional`` pin drives: ``push-pull``, ``open-drain`` (an open
              collector too) or ``tri-state``
``pair``, ``polarity``   the differential pair the pin is half of, and which half: ``P`` or ``N``
``pull_up``   the pull-up its board has on the net at the pin: ``{volts, domain}``, what it pulls up to
              (either or both), or ``true`` where there is one and that is not known
``voh``, ``vol``   the lowest level an ``output`` or ``bidirectional`` pin drives as a high, and the
              highest it drives as a low, in volts, as its datasheet gives them
``vih``, ``vil``   the level an ``input`` or ``bidirectional`` pin reads as a high from, and as a low up to

What KiCad says is kept as it said it and named as such in every finding. Only one thing from it counts
as a declaration: a pin whose type has ``no_connect`` (the schematic marks it not to be connected).
Its net names and other pin types are hints, which checks.py reads.

The rules look at each net of the harness, the pins its wires and splices join, and at the nets a
board carries on: two pins of one board on one net of it are joined by its copper (graph.py,
``copper``), so a net goes on through the board from one connector to another. Nets of the same name on
two boards, or on two boards of one design, are never joined by name. Each finding is about two pins of
a net (or one, for what is declared against what its board says) and names both, and every wire, mate
and board on the way between them:

``nc-wired``          block   a wire joins a pin that is not to be connected
``supply-to-ground``  block   a supply pin (out or in) and a ground
``supply-conflict``   block   two supplies of different domains, or of voltages that do not overlap
``over-voltage``      block   a pin, or its pull-up, can put more on the net than another is rated for
``under-voltage``     block   a pin can put less on the net than another is rated for
``drive-conflict``    block   a push-pull output and another pin that drives the net (an output or a
                              bidirectional pin, push-pull or open-drain, a supply or a ground)
``pair-polarity``     block   the P of a pair joined to an N
``domain-mismatch``   review  two pins of different supply domains (or a pull-up to another domain than a
                              pin's), where no voltages are declared to decide it
``declared-vs-board`` review  what is declared about a pin is not what its board says (a pin on a net
                              the board names +3V3 declared anything but a supply, one on GND anything
                              but a ground, a pin KiCad marks no_connect declared otherwise, a
                              supply's voltages that leave out its net's)
``no-pull-up``        review  only open-drain pins drive the net, and no pin on it is declared to have a
                              pull-up
``pull-up-conflict``  review  two pull-ups to voltages that do not overlap, or to different domains
``logic-high``        review  an output's high (``voh``; on an open-drain net, what its pull-up pulls up
                              to) is below the level another pin reads as a high (``vih``)
``logic-low``         review  an output's low (``vol``) is above the level another reads as a low (``vil``)

``block`` is for what is wrong whatever a person says of it: a part is over its rating, or two parts
fight. The last four are for review because a person may know what the design does not hold: a pull-up
on a part it does not list, resistors that let two rails meet, or a load lighter than the one a
datasheet gives its levels at. Where a pull-up is over what a pin is rated for, that is ``over-voltage``.

Two pins of one board that its copper alone joins are not compared: that is the board's own design. Of
two findings of one rule where one's way holds the other's, only the shorter is given, so that a wire
crossed on one board is not found again from every board its ground runs on to; a finding for review is
left out so only where what it found is the same, so that confirming one never hides another.

Where a rule cannot be decided for want of what is declared, the net is not verified: :func:`verdicts`
says what each net still needs, there or on the nets its boards carry it on to, and a net is ``verified``
only when every rule could be decided and none found anything. The logic levels are optional: until a
pin on the net declares one, ``logic-high`` or ``logic-low`` is not checked, does not hold the net back,
and is named as ``unchecked``; once one does, the net needs the rest. Nothing here is stored: it is
worked out from the design each time it is checked.
"""
from __future__ import annotations

from itertools import combinations

from .graph import _adjacency, _joined, _tree, _walk, _way, core, path
from .names import fingerprint as _fingerprint, join as _join, net_role, source as _source

ATTRIBUTES = ("role", "volts", "domain", "drive", "pair", "polarity", "pull_up", "voh", "vol", "vih", "vil")
ROLES = ("supply-out", "supply-in", "ground", "output", "input", "bidirectional", "passive", "nc")
DRIVES = ("push-pull", "open-drain", "tri-state")
POLARITIES = ("P", "N")
LEVELS = ("voh", "vol", "vih", "vil")

BLOCK, REVIEW = "block", "review"
RULES = {"nc-wired": BLOCK, "supply-to-ground": BLOCK, "supply-conflict": BLOCK, "over-voltage": BLOCK,
         "under-voltage": BLOCK, "drive-conflict": BLOCK, "pair-polarity": BLOCK, "domain-mismatch": REVIEW,
         "declared-vs-board": REVIEW, "no-pull-up": REVIEW, "pull-up-conflict": REVIEW, "logic-high": REVIEW,
         "logic-low": REVIEW}

_SUPPLIES = ("supply-out", "supply-in")
_TAKERS = ("supply-in", "input", "bidirectional")            # are rated for what the net carries
_SIGNALS = ("output", "input", "bidirectional")
_DRIVEN = ("push-pull", "open-drain")


def _level(e: dict) -> bool:
    """A pin that puts its own voltages on the net: a supply, an output, or a bidirectional pin that
    drives push-pull. (An open-drain bus takes its level from its pull-ups, which are read apart.)"""
    return e["role"] in ("supply-out", "output") or (e["role"] == "bidirectional" and e["drive"] == "push-pull")


def _takes(e: dict) -> bool:
    """A pin rated for what a pull-up puts on the net: a taker, or an open-drain output, which puts no
    high of its own on it."""
    return e["role"] in _TAKERS or (e["role"] == "output" and e["drive"] == "open-drain")


def _number(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and abs(v) <= 1e300 else None


def _span(v):
    """``(min, max)`` of voltages written as a number or ``[min, max]``, or None if they are neither."""
    nums = [_number(x) for x in (v if isinstance(v, list) else [v])]
    return (nums[0], nums[-1]) if len(nums) in (1, 2) and None not in nums and nums[0] <= nums[-1] else None


def read(record) -> tuple:
    """``(declared, problems)``: what a pin record declares, each value checked (a value that is not one
    the rules know is left out, and said why in ``problems``). ``volts`` comes back as ``(min, max)``, and
    ``pull_up`` as ``{volts, domain}`` with None for what is not known."""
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
        if _span(v):
            out["volts"] = _span(v)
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
    pull = rec.get("pull_up")
    if pull is True:
        out["pull_up"] = {"volts": None, "domain": None}
    elif isinstance(pull, dict) and pull:
        volts, dom = pull.get("volts"), str(pull.get("domain") or "").strip()
        if volts not in (None, "", []) and not _span(volts):
            problems.append("the volts of pull_up must be a number or [min, max] with min not above max (found %r)" % (volts,))
        elif volts in (None, "", []) and not dom:
            problems.append("pull_up needs the volts or the domain it pulls up to, or true where that is not known")
        else:
            out["pull_up"] = {"volts": None if volts in (None, "", []) else _span(volts), "domain": dom or None}
    elif pull not in (None, "", {}, False):
        problems.append("pull_up must be what it pulls up to, such as {volts: 3.3} or {domain: 3V3}, or true (found %r)" % (pull,))
    for k in LEVELS:
        v = rec.get(k)
        if v not in (None, ""):
            if _number(v) is None:
                problems.append("%s must be a number of volts (found %r)" % (k, v))
            else:
                out[k] = _number(v)
    for low, high in (("vol", "voh"), ("vil", "vih")):
        if low in out and high in out and out[low] > out[high]:
            problems.append("%s, %s, is above %s, %s" % (low, _v(out.pop(low)), high, _v(out.pop(high))))
    return out, problems


def declared(record) -> bool:
    """Whether a pin record declares anything the rules read."""
    return isinstance(record, dict) and any(record.get(k) not in (None, "", [], {}) for k in ATTRIBUTES)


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
    text, role, role_from, volts, domain, drive, pair, polarity, pull_up, voh, vol, vih, vil, record,
    net, type, wires, shields, on, copper}``. ``role_from`` is ``declared`` or, for a pin KiCad marks
    no_connect, ``board``; ``role`` is None when neither says. ``shields`` are the shields terminated on
    the pin at one end only (``W1.s``). ``on`` is the net of the harness it is on, None for a pin nothing
    ends on, and ``copper`` the ``(device, net)`` whose copper joins it to other pins, None if none does."""
    loose = loose_pins(design)
    copper = {k: (c["device"], c["net"]) for c in g["copper"] for k in c["nodes"]}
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
             "shields": list(n.get("shields") or []), "on": n["net"], "copper": copper.get(n["id"]),
             "pull_up": attrs.get("pull_up")}
        e.update({k: attrs.get(k) for k in LEVELS})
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


def _pull(e: dict) -> str:
    """What a pin's pull-up pulls up to: ``a pull-up to 3.2 to 3.4 V``."""
    p = e["pull_up"]
    to = _range(p["volts"]) if p["volts"] else "domain %s" % p["domain"] if p["domain"] else ""
    return "a pull-up to %s" % to if to else "a pull-up"


def _says(e: dict, pull: bool = False) -> str:
    """What is declared about a pin, in a few words, its pull-up only where that is what the finding is about."""
    if e["role"] is None:
        return _pull(e) if e["pull_up"] and pull else "nothing declared"
    words = ["marked no_connect by KiCad" if e["role_from"] == "board" else e["role"]]
    if e["drive"] and e["role"] in ("output", "bidirectional"):
        words.append(e["drive"])
    if e["volts"]:
        words.append(_range(e["volts"]))
    if e["domain"]:
        words.append("domain %s" % e["domain"])
    if e["pair"]:
        words.append("%s of pair %s" % (e["polarity"], e["pair"]))
    if e["pull_up"] and pull:
        words.append(_pull(e))
    return ", ".join(words)


def _near(a: dict, b: dict) -> bool:
    """Whether the harness itself joins two pins: they are on one net of it."""
    return a["on"] is not None and a["on"] == b["on"]


def _met(a: dict, b: dict) -> bool:
    """Whether two pins of a circuit are compared: joined by the harness, or by way of a board. Not two
    pins that one board's own copper alone joins, and not a pin that is not to be connected, which is
    judged on the net it is on."""
    return _near(a, b) or ("nc" not in (a["role"], b["role"]) and (a["copper"] is None or a["copper"] != b["copper"]))


def _pairs(xs: list, one, other=None):
    """Each two pins compared of which ``one`` holds for one and ``other`` (or ``one`` again) for the other,
    in the order of ``xs``. Only those are gone through: a ground may join hundreds of pins."""
    left = [i for i, x in enumerate(xs) if one(x)]
    right = [i for i, x in enumerate(xs) if other(x)] if other else left
    for i, j in sorted({(min(i, j), max(i, j)) for i in left for j in right if i != j}):
        if _met(xs[i], xs[j]):
            yield xs[i], xs[j]


def _drives(e: dict) -> bool:
    return e["role"] in ("output", "bidirectional")


def _evaluate(mine: list) -> tuple:
    """``(found, gaps, unchecked)`` for the pins of one circuit (:func:`circuits`): ``found`` as
    ``[{rule, pins, why, covers}]``, ``pins`` the one, two or (``no-pull-up``) more pins it is about and
    ``covers`` what is declared about them that this finding rests on besides what every one does;
    ``gaps`` as ``[(end, what it needs)]``; ``unchecked`` the optional rules that apply and that nothing
    declared asks for. A board pin that nothing ends on counts for what is declared about it, and needs
    nothing."""
    found, gaps, asked = [], [], set()

    def add(rule, a, b=None, why="", covers=()):
        found.append({"rule": rule, "pins": [a] if b is None else [a, b], "why": why, "covers": covers})

    def need(e, what):
        if e["on"] is not None and (e["at"], what) not in asked:
            asked.add((e["at"], what))
            gaps.append((e, what))

    for e in mine:
        if e["role"] is None:
            need(e, "a role")
    known = [e for e in mine if e["role"]]

    # a pin that is not to be connected, with a wire on it: joined to every other pin of its net
    for e in known:
        if e["role"] == "nc" and not any(x is not e and _near(x, e) for x in mine):
            add("nc-wired", e)
    for a, b in _pairs(mine, lambda e: e["role"] == "nc", lambda e: True):
        add("nc-wired", a if a["role"] == "nc" else b, b if a["role"] == "nc" else a)

    # a board that takes a supply in on one connector and gives it on to another passes it on: what it calls
    # the supply is not a second one, so its name alone is no conflict with what feeds it
    fed = {e["copper"] for e in known if e["role"] == "supply-in" and e["copper"]}

    for a, b in _pairs(known, lambda e: e["role"] in _SUPPLIES, lambda e: e["role"] in ("ground", "supply-out")):
        if "ground" in (a["role"], b["role"]):
            add("supply-to-ground", a if a["role"] != "ground" else b, b if a["role"] != "ground" else a)
        elif a["role"] == b["role"]:                                   # two that give one
            named = a["domain"] and b["domain"]
            told = _near(a, b) or not {a["copper"], b["copper"]} & fed      # whether their domains say anything
            if a["volts"] and b["volts"] and _apart(a["volts"], b["volts"]):
                add("supply-conflict", a, b, "%s and %s" % (_range(a["volts"]), _range(b["volts"])))
            elif told and named and a["domain"] != b["domain"]:
                add("supply-conflict", a, b, "domains %s and %s" % (a["domain"], b["domain"]))
            elif not named and (a["copper"] is None or a["copper"] != b["copper"]):
                # two of one voltage may still be two that fight; two pins on one net of a board are one supply
                for e in (a, b):
                    if not e["domain"] and (told or not e["volts"]):
                        need(e, "its domain" if told else "its voltages")

    # what one pin puts on the net, against what another is rated for. What an open-drain pin says stands for
    # the net's level only until a pull-up says it: a 5 V tolerant one on a 3.3 V pull-up puts 3.3 V on it
    pulls = [e for e in mine if e["pull_up"] and e["role"] != "nc"]
    pulled = any(p["pull_up"]["volts"] or p["pull_up"]["domain"] for p in pulls)

    def level(e):
        return _level(e) and not (pulled and e["role"] == "output" and e["drive"] == "open-drain")
    decided, over = set(), set()
    takers = [e for e in known if e["role"] in _TAKERS]
    for s in known:
        for r in takers if level(s) else ():
            if s is r or not _met(s, r):
                continue
            if s["volts"] and r["volts"]:
                decided.add(frozenset((s["at"], r["at"])))
                if s["volts"][1] > r["volts"][1]:
                    over.add((s["at"], r["at"]))
                    add("over-voltage", s, r, "up to %s on a pin rated at most %s" % (_v(s["volts"][1]), _v(r["volts"][1])))
                elif s["volts"][0] < r["volts"][0]:
                    add("under-voltage", s, r, "as low as %s on a pin rated at least %s"
                        % (_v(s["volts"][0]), _v(r["volts"][0])))
            elif not (s["domain"] and r["domain"]):
                for e in (s, r):
                    if not e["volts"]:
                        need(e, "its voltages")
    # two supply domains on one net, where no voltages decide whether they agree. By way of a board, only
    # against what gives the level: two boards fed from a third each name the supply as they do
    several = len({e["domain"] for e in known if e["domain"]}) > 1
    for a, b in _pairs(known, lambda e: e["domain"]) if several else ():
        if a["domain"] != b["domain"] and frozenset((a["at"], b["at"])) not in decided \
                and not a["role"] == b["role"] == "supply-out" and (_near(a, b) or level(a) or level(b)):
            add("domain-mismatch", a, b, "domains %s and %s" % (a["domain"], b["domain"]))

    # what a pull-up pulls the net up to, against what another pin is rated for, by the same judgement
    for p in pulls:
        up = p["pull_up"]
        for r in known:
            if r is p or not _takes(r) or not _met(p, r) or (p["at"], r["at"]) in over:
                continue
            if up["volts"] and r["volts"]:
                if up["volts"][1] > r["volts"][1]:
                    add("over-voltage", p, r, "its pull-up gives up to %s, on a pin rated at most %s"
                        % (_v(up["volts"][1]), _v(r["volts"][1])), ("pull_up",))
            elif up["domain"] and r["domain"]:
                if up["domain"] != r["domain"]:
                    add("domain-mismatch", p, r, "a pull-up to domain %s and domain %s" % (up["domain"], r["domain"]), ("pull_up",))
            else:
                if not up["volts"]:
                    need(p, "the voltage of its pull-up")
                if not r["volts"]:
                    need(r, "its voltages")
    for a, b in _pairs(pulls, lambda e: True):
        x, y = a["pull_up"], b["pull_up"]
        if x["volts"] and y["volts"]:
            if _apart(x["volts"], y["volts"]):
                add("pull-up-conflict", a, b, "%s and %s" % (_range(x["volts"]), _range(y["volts"])), ("pull_up",))
        elif x["domain"] and y["domain"]:
            if x["domain"] != y["domain"]:
                add("pull-up-conflict", a, b, "domains %s and %s" % (x["domain"], y["domain"]), ("pull_up",))
        else:
            for e in (a, b):
                if not e["pull_up"]["volts"]:
                    need(e, "the voltage of its pull-up")

    # who drives the net: a push-pull output fights any other pin that drives it
    def fixed(e):
        return e["role"] == "output" and e["drive"] == "push-pull"

    def drives(e):
        return e["role"] in ("supply-out", "ground") or (_drives(e) and e["drive"] in _DRIVEN)
    for a, b in _pairs(known, fixed, drives):
        add("drive-conflict", a if fixed(a) else b, b if fixed(a) else a)
    drivers = [e for e in known if _drives(e) or e["role"] in ("supply-out", "ground")]
    for e in known:
        if _drives(e) and not e["drive"] and any(x is not e and _met(x, e) for x in drivers) \
                and (e["role"] == "output" or any(fixed(x) and _met(x, e) for x in known)):
            need(e, "its drive")

    # who drives it high: open-drain pins alone only ever pull it low
    drains = [e for e in known if _drives(e) and e["drive"] == "open-drain"]
    if drains and not pulls and sum(e["on"] is not None for e in mine) > 1 \
            and all(e["role"] in ("input", "passive") or (_drives(e) and e["drive"] in (None, "open-drain")) for e in known):
        for e in known:
            if _drives(e) and not e["drive"]:
                need(e, "its drive")
        if all((e["role"] and (e["drive"] or not _drives(e))) or e["on"] is None for e in mine):
            found.append({"rule": "no-pull-up", "pins": drains, "why": "", "covers": ()})

    # the halves of a differential pair
    halves = [e for e in known if e["polarity"]]
    for a, b in _pairs(halves, lambda e: e["polarity"] == "P", lambda e: e["polarity"] == "N"):
        p, n = (a, b) if a["polarity"] == "P" else (b, a)
        add("pair-polarity", p, n)
    if halves:
        for e in known:
            if e["role"] in _SIGNALS and not e["polarity"]:
                need(e, "its pair and polarity")

    # the logic levels: what a pin drives as a high and as a low, against what another reads as one. An
    # open-drain pin drives no high: the pull-up gives it
    signals = [e for e in known if e["role"] in _SIGNALS]
    gives = {"logic-high": [(e, e["voh"], "its high level (voh)", ("voh", "vih")) for e in signals
                            if _drives(e) and e["drive"] != "open-drain"]
             + [(p, p["pull_up"]["volts"] and p["pull_up"]["volts"][0], "the voltage of its pull-up", ("pull_up", "vih"))
                for p in pulls if drains],
             "logic-low": [(e, e["vol"], "its low level (vol)", ("vol", "vil")) for e in signals if _drives(e)]}
    unchecked = []
    for rule, own, takes, what in (("logic-high", "voh", "vih", "the level it reads as a high (vih)"),
                                   ("logic-low", "vol", "vil", "the level it reads as a low (vil)")):
        pairs = [(s, r) for s in gives[rule] for r in signals if r["role"] != "output" and r is not s[0] and _met(s[0], r)]
        if pairs and all(e[own] is None and e[takes] is None for e in signals):
            unchecked.append(rule)
            continue
        for (s, level, lacks, covers), r in pairs:
            if level is None:
                need(s, lacks)
            if r[takes] is None:
                need(r, what)
            if level is None or r[takes] is None:
                continue
            if rule == "logic-high" and level < r[takes]:
                add(rule, s, r, "%s a high of at least %s, and the other reads a high only from %s"
                    % ("its pull-up gives" if "pull_up" in covers else "it drives", _v(level), _v(r[takes])), covers)
            elif rule == "logic-low" and level > r[takes]:
                add(rule, s, r, "it drives a low of up to %s, and the other reads a low only up to %s"
                    % (_v(level), _v(r[takes])), covers)

    # what is declared about a pin against what its board says
    for e in known:
        if e["role_from"] != "declared" or e["interface"] is None or e["on"] is None:
            continue
        if _kicad_nc(e["record"]) and e["role"] != "nc":
            add("declared-vs-board", e, why="KiCad marks it no_connect (%s)" % e["type"])
            continue
        name = net_role(e["net"], "", (e["record"] or {}).get("auto"))
        if name["role"] == "ground" and e["role"] != "ground":
            add("declared-vs-board", e, why="the board names its net %s" % e["net"])
        elif name["role"] == "supply" and e["role"] not in _SUPPLIES + ("nc",):
            add("declared-vs-board", e, why="the board names its net %s" % e["net"])
        elif (name["role"] == "supply" and name["volts"] is not None and e["role"] in _SUPPLIES and e["volts"]
              and not e["volts"][0] <= name["volts"] <= e["volts"][1]):
            add("declared-vs-board", e, why="the board names its net %s" % e["net"])
    return found, gaps, unchecked


def _apart(a: tuple, b: tuple) -> bool:
    return a[1] < b[0] or b[1] < a[0]


def circuits(design) -> list:
    """The nets of the harness as the rules look at them, each with those a board carries it on to, in
    the order of the graph: ``[{nets, pins, boards, found, gaps, unchecked}]``, ``pins`` as :func:`ends`
    gives them, net by net and then the board pins on the way that nothing ends on and that declare
    something, ``boards`` those that join two or more of the nets, ``{device, net, nets}``, and the rest from
    :func:`_evaluate`. Worked out once for a design and kept with it, as its graph is."""
    out = getattr(design, "_circuits", None)
    if out is not None:
        return out
    g = core(design)
    every = ends(design, g)
    root = {n["name"]: n["name"] for n in g["nets"]}

    def find(x):
        while root[x] != x:
            root[x] = root[root[x]]
            x = root[x]
        return x
    for c in g["copper"]:
        on = [every[k]["on"] for k in c["nodes"] if every[k]["on"] is not None]
        for name in on[1:]:
            root[find(name)] = find(on[0])
    groups: dict = {}
    for n in g["nets"]:
        c = groups.setdefault(find(n["name"]), {"nets": [], "pins": [], "boards": []})
        c["nets"].append(n)
        c["pins"] += [every[k] for k in n["nodes"] if k in every]
    for c in g["copper"]:
        on = [every[k]["on"] for k in c["nodes"] if every[k]["on"] is not None]
        if on:
            mine = groups[find(on[0])]
            mine["pins"] += [every[k] for k in c["nodes"] if every[k]["on"] is None and (every[k]["role"] or every[k]["pull_up"])]
            if len(set(on)) > 1:
                mine["boards"].append({"device": c["device"], "net": c["net"], "nets": sorted(set(on), key=on.index)})
    out = list(groups.values())
    for c in out:
        c["found"], c["gaps"], c["unchecked"] = _evaluate(c["pins"])
    design._circuits = out
    return out


def _words(held: list) -> str:
    return "%s %s" % (_join(held), "joins" if len(held) == 1 else "join")


def _message(f: dict, held: list, through: bool = False) -> str:
    rule, pins, why = f["rule"], f["pins"], f["why"]

    def _pin(e):
        return "%s (%s)" % (e["text"], _says(e, "pull_up" in f["covers"]))
    a, b = pins[0], pins[1] if len(pins) > 1 else None
    if rule == "no-pull-up":
        return ("%s only pins that pull the net low and never drive it high, %s, and no pin on it is declared to have a "
                "pull-up. Confirm it if something the design does not hold pulls it up, or declare the pull-up on the pin "
                "that has it (pull_up)." % (_words(held), _join([_pin(e) for e in pins])))
    via = _words(held)
    fix = " Fix the wiring: this cannot be confirmed." if RULES[rule] == BLOCK else \
        " Confirm it if it is right, or fix the wiring." if rule != "declared-vs-board" else \
        " Confirm it if it is right, or correct what is declared."
    if rule == "nc-wired":
        whose = "KiCad marks it no_connect" if a["role_from"] == "board" else "declared nc"
        if b is None:
            return "%s is not to be connected (%s), but %s is on it.%s" % (a["text"], whose, _join(held), fix)
        return "%s %s, which is not to be connected (%s), to %s.%s" % (via, a["text"], whose, _pin(b), fix)
    if rule == "supply-to-ground":
        return "%s a supply and a ground: %s and %s.%s" % (via, _pin(a), _pin(b), fix)
    if rule == "supply-conflict":
        return "%s two supplies (%s): %s and %s.%s" % (via, why, _pin(a), _pin(b), fix)
    if rule in ("over-voltage", "under-voltage", "logic-high", "logic-low"):
        return "%s %s to %s: %s.%s" % (via, _pin(a), _pin(b), why, fix)
    if rule == "pull-up-conflict":
        return "%s two pull-ups to different voltages (%s): %s and %s.%s" % (via, why, _pin(a), _pin(b), fix)
    if rule == "drive-conflict":
        return "%s %s, which drives the net push-pull, to %s, which drives it too.%s%s" % (
            via, _pin(a), _pin(b), " A pin that only passes on what its board carries is passive." if through else "", fix)
    if rule == "pair-polarity":
        return "%s the P half of a pair to the N half: %s and %s. The pair is swapped.%s" % (via, _pin(a), _pin(b), fix)
    if rule == "domain-mismatch":
        return "%s pins of two supply domains (%s), with no voltages declared to say they agree: %s and %s.%s" % (
            via, why, _pin(a), _pin(b), fix)
    return "%s is declared %s, but %s.%s" % (a["text"], _says(a), why, fix)


_EXTRA = ("pull_up",) + LEVELS          # what is declared that only the rules on it rest on


def _evidence(design, e: dict) -> dict:
    """What is known about a pin and where it came from: the person's declaration, and what the board
    said (its net and pin type, with the file and version it was read from)."""
    ev = {"basis": e["role_from"] or "none", "at": e["at"], "device": e["device"], "interface": e["interface"],
          "ref": e["ref"], "pin": e["pin"], "role": e["role"], "volts": list(e["volts"]) if e["volts"] else None,
          "domain": e["domain"], "drive": e["drive"], "pair": e["pair"], "polarity": e["polarity"]}
    if e["interface"] is not None:
        src = (_source(design, e["device"]) or [{}])[0]
        ev.update(net=e["net"] or "", type=e["type"], file=str(src.get("file") or ""), version=str(src.get("version") or ""))
    if e["pull_up"]:
        volts = e["pull_up"]["volts"]
        ev["pull_up"] = {"volts": list(volts) if volts else None, "domain": e["pull_up"]["domain"]}
    ev.update({k: e[k] for k in LEVELS if e[k] is not None})
    return ev


def check(design, g: dict, net: dict, mine: list) -> list:
    """The findings of the rules above on one net of the graph ``g`` (``mine``, its pins), in the shape
    checks.check gives every finding: ``{rule, severity, level, code, where, message, wires, refs,
    endpoints, evidence, fingerprint, net, path}``. ``path`` is ``{from, to, nodes, wires}``: the pins
    (and splices) and the wires between the two pins, which are the finding's ``wires``; ``mates``, the
    pins mated with no wire on the way (``P.1=S.2``), where there are any; and ``boards``, each board the
    way goes through, ``{device, net, from, to}``. A mate carries a pin's net on as a wire does. A
    finding whose way goes through a board has ``nets`` too, every net of the harness on its way; it is
    listed under the first. ``no-pull-up`` is about a whole net: it has its wires and no ``path``.

    The fingerprint covers the rule, the wires, mates and boards on the way, and each pin's evidence,
    with a pull-up and logic levels only for the rules that read them: declaring one voids no
    confirmation of another rule."""
    return _findings(design, g)[net["name"]]


def _findings(design, g: dict) -> dict:
    """``{net: [finding]}`` of :func:`check` for every net, worked out once for a design and kept with it."""
    if getattr(design, "_found", None) is not None:
        return design._found
    out = {n["name"]: [] for n in g["nets"]}
    mate = {e["id"] for e in g["edges"] if e["kind"] == "mate"}
    adj, copper, trees = None, _joined(g), {}
    for c in circuits(design):
        far, held = [], {}                      # through a board; and the pairs each rule has found
        said = lambda f: held.setdefault((f["rule"], "" if RULES[f["rule"]] == BLOCK else " ".join(sorted(f["why"].split()))), set())   # noqa: E731
        for f in c["found"]:
            a, b = f["pins"][0], f["pins"][1] if len(f["pins"]) == 2 else None
            if f["rule"] == "no-pull-up":
                out[c["nets"][0]["name"]].append(_finding(design, f, {
                    "nodes": [], "wires": [w for n in c["nets"] for w in n["wires"]],
                    "mates": [m for n in c["nets"] for m in n["mates"]],
                    "boards": [{k: b[k] for k in ("device", "net")} for b in c["boards"]]}, c["nets"]))
            elif b is None:
                out[a["on"]].append(_finding(design, f, {"nodes": [a["at"]], "wires": list(a["wires"]), "mates": [], "boards": []}))
            elif _near(a, b):
                said(f).add(frozenset((a["at"], b["at"])))
                out[a["on"]].append(_finding(design, f, dict(path(g, a["at"], b["at"]), boards=[])))
            else:
                adj = adj if adj is not None else _adjacency(g)
                if a["at"] not in trees:
                    trees[a["at"]] = _tree(adj, a["at"], copper)
                far.append((f, _way(*_walk(trees[a["at"]], b["at"]), mate)))
        on = {e["at"]: e["on"] for e in c["pins"]}
        for f, way in sorted(far, key=lambda x: len(x[1]["nodes"])):
            if any(frozenset(two) in said(f) for two in combinations(way["nodes"], 2)):
                continue                        # a shorter way of the same finding is on this one
            said(f).add(frozenset(e["at"] for e in f["pins"]))
            names = []
            for k in way["nodes"]:
                if on.get(k) is not None and on[k] not in names:
                    names.append(on[k])
            out[names[0]].append(_finding(design, f, way, [n for x in names for n in c["nets"] if n["name"] == x]))
    design._found = out
    return out


def _finding(design, f: dict, way: dict, nets: list = ()) -> dict:
    """The finding ``f`` of :func:`_evaluate`, found along ``way``, on ``nets`` where there are more than one."""
    rule, pins, wires, mates = f["rule"], f["pins"], way["wires"], way["mates"]
    source = lambda device: _source(design, device) if device else None                    # noqa: E731
    # what the message names as joining the pins, or as on the one: wires, mates, boards, shield ends
    held = wires + ["mate %s" % m for m in mates]
    if way["boards"]:
        at = {n["id"]: n for n in core(design)["nodes"]}
        name = lambda k: "%s pin %s" % (design.interfaces[at[k]["interface"]].get("ref") or at[k]["interface"],            # noqa: E731
                                        at[k]["board_pin"].get("pin"))
        held += ["board %s (its net %s%s)" % (x["device"], x["net"], ", %s to %s" % (name(x["from"]), name(x["to"]))
                                              if "from" in x else "") for x in way["boards"]]
    if len(pins) == 1 and rule != "no-pull-up":
        held = wires + ["shield %s" % s for s in pins[0]["shields"]]
    evidence = [_evidence(design, e) for e in pins]
    subject = {"rule": rule, "wires": sorted(wires),
               "ends": [dict({k: v for k, v in ev.items() if k not in _EXTRA or k in f["covers"]}, ref=None, file=None,
                             version=None, source=source(e["device"])) for e, ev in zip(pins, evidence)]}
    if mates:
        subject["mates"] = sorted(mates)
    if way["boards"]:
        subject["boards"] = [dict(x, source=source(x["device"])) for x in way["boards"]]
    out = {"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
           "code": rule, "where": wires[0] if wires else pins[0]["at"],
           "message": _message(f, held, bool(way["boards"])),
           "wires": wires, "refs": wires + [e["at"] for e in pins],
           "endpoints": [dict({k: e[k] for k in ("at", "device", "interface", "ref", "pin")}, wires=e["wires"]) for e in pins],
           "evidence": evidence, "fingerprint": _fingerprint(subject), "net": nets[0]["name"] if nets else pins[0]["on"]}
    if len(nets) > 1:
        out["nets"] = [n["name"] for n in nets]
    if way["nodes"]:
        out["path"] = dict({"from": pins[0]["at"], "to": pins[-1]["at"], "nodes": way["nodes"], "wires": wires},
                           **{k: way[k] for k in ("mates", "boards") if way[k]})
    return out


def verdicts(design) -> dict:
    """``{net: {missing, unchecked, through}}`` for each net of the graph: ``missing``, what is still to be
    declared before every rule can be decided on it, ``[{at, pin, needs}]`` (``pin`` names the pin,
    ``needs`` what it lacks), empty where every rule could be; a pin on another net, which a board carries
    this one on to, names that ``net``. ``unchecked`` are the optional rules that apply and were not made,
    as no pin declares what they read (``logic-high``, ``logic-low``). ``through`` are the boards that carry the
    net on, ``[{device, net, nets}]``: the board's own net and the other nets of the harness on it."""
    out = {n["name"]: None for n in core(design)["nets"]}                # in the order of the graph
    for c in circuits(design):
        for net in c["nets"]:
            name = net["name"]
            mine = [(e, what) for e, what in c["gaps"] if e["on"] == name]
            rest = [(e, what) for e, what in c["gaps"] if e["on"] != name]
            out[name] = {"missing": [{"at": e["at"], "pin": e["text"], "needs": what} for e, what in mine]
                         + [{"at": e["at"], "pin": e["text"], "needs": what, "net": e["on"]} for e, what in rest],
                         "unchecked": list(c["unchecked"]),
                         "through": [dict(b, nets=[n for n in b["nets"] if n != name]) for b in c["boards"] if name in b["nets"]]}
    return out
