"""Electrical rules: what each net of a harness is given as, and whether that agrees.

A net of the harness (the pins and splices its wires join) that meets a board pin is given names by
the board, one for each board pin it meets (that pin's net, as the design recorded it), and by the
harness, the ``signal`` of each of its wires. Where these are not all one name, the net is reported:

* ``power-conflict`` (severity ``block``, an error): one name is a ground and another a supply, or
  two are supplies of different known voltages. Only fixing the wiring clears it.
* ``net-mismatch`` (severity ``review``, a warning): the names differ in any other way, or a pin it
  meets is on no net, not connected, or on nets the board's files disagree on.

Each board connector a harness connector is bound to is checked too (:func:`board_connectors`):
``dnp-wired`` (block) where wires end on one the board does not fit, ``dnp-conflict`` (review) where
the board's files disagree on that, ``pin-type-changed`` (review) for a wired pin whose function or
type changed on a revised board, and ``mating-unverified`` (review) where nothing shows that the
harness connector's housing mates it.

A segment installed at a tighter bend than it may be (calc.py) is a finding too: ``bend-radius`` (block)
below a least radius that is given, ``bend-estimate`` (review) below one that is only estimated.

Names are hints. Where every pin of a net has a declared role (erc.py: what a person declared about
the pin, or a pin KiCad marks no_connect), its names are not read: the rules of erc.py, on what is
declared, judge the net instead, and a net whose names differ but whose pins are declared to agree
passes.

Nothing here is stored. The findings are worked out from ``devices``, ``bindings`` and ``wires``
each time a design is checked, so they follow every change to any of them. They are read off the
design's connectivity graph (system.py), the one the system view draws: which board pin each wire end
meets, and which pins and splices make a net. Each says where each name came from (``evidence``) and
has a ``fingerprint`` of exactly what was found.

What a design keeps is a person's confirmation of a review finding (``confirmations``: who, why,
and the fingerprint of what they confirmed). It holds only while the checks find exactly that
again; once the wiring, the boards or the names change, it is void and reported as such. A
``block`` finding cannot be confirmed. :func:`release` says whether the design may be made.

A name's role (:func:`net_role`) is read conservatively, from usual KiCad names and the pin's type;
docs/format-v2.md lists the names.
"""
from __future__ import annotations

import hashlib
import json
import re

from . import erc

POWER_CONFLICT, NET_MISMATCH = "power-conflict", "net-mismatch"
BLOCK, REVIEW = "block", "review"
RULES = dict({POWER_CONFLICT: BLOCK, NET_MISMATCH: REVIEW}, **erc.RULES)
BEND_RADIUS, BEND_ESTIMATE = "bend-radius", "bend-estimate"      # of a segment, worked out in calc.py
BENDS = {BEND_RADIUS: BLOCK, BEND_ESTIMATE: REVIEW}
RULES.update(BENDS)

_GROUNDS = {"GND", "GNDA", "GNDD", "GNDPWR", "GNDREF", "AGND", "DGND", "PGND", "SGND", "VSS", "VSSA", "VSSD", "0V"}
_RAILS = {"VCC", "VCCA", "VCCD", "VCCIO", "VCCQ", "VDD", "VDDA", "VDDD", "VDDIO", "VDDQ", "VEE", "VPP", "VBAT",
          "VBATT", "VBUS", "VSYS", "VIN", "VMOT", "BAT", "BATT"}
# a part of a name after "_" that makes it a signal about a rail rather than the rail: +3V3_EN, GND_SENSE
_SIGNAL_WORDS = {"EN", "ENA", "ENABLE", "SENSE", "SNS", "FB", "PG", "PGOOD", "GOOD", "OK", "MON", "MEAS", "DIV",
                 "ADC", "FAULT", "FLT", "CTRL", "CTL", "DET", "DETECT", "STAT", "STATUS", "ALERT", "INT", "IRQ",
                 "RST", "RESET", "REF", "SW", "SEL", "PWM", "SIG", "N"}
_VOLTS = re.compile(r"^([+-]?)(\d+)(?:[.,](\d+))?V(\d*)([A-Z]{0,2})$")     # +3V3, 3.3V, -12V, 1V8, +5VA
_SIGNAL_TYPES = {"input", "output", "bidirectional", "tri_state", "open_collector", "open_emitter"}
_POWER_TYPES = {"power_in", "power_out"}


def _base(net: str) -> str:
    """A net's name without the sheet path KiCad puts before a local label (as kicad.base_name)."""
    return net.rsplit("/", 1)[-1] if net else ""


def _voltage(word: str):
    m = _VOLTS.match(word)
    if not m or (m.group(3) and m.group(4)) or m.group(5) in _SIGNAL_WORDS:
        return None
    v = float("%s.%s" % (m.group(2), m.group(3) or m.group(4) or "0"))
    return -v if m.group(1) == "-" else v


def _read(name: str):
    """``(role, volts)`` of a net's name alone."""
    words = name.upper().split("_")
    stem, rest = words[0], words[1:]
    if any(w in _SIGNAL_WORDS for w in rest):
        return "other", None
    if stem in _GROUNDS or stem.lstrip("+") in _GROUNDS:
        return "ground", None
    volts = _voltage(stem)
    if volts is not None:
        return "supply", volts
    if stem.strip("+-") in _RAILS:
        return "supply", next((v for v in map(_voltage, rest) if v is not None), None)
    return "other", None


def _volts_text(v) -> str:
    return "%s V" % (int(v) if float(v).is_integer() else v)


def net_role(name, pin_type="") -> dict:
    """``{role, volts, why}``: ``ground``, ``supply`` (with its voltage where the name gives one),
    ``other`` (a name not read as either) or ``unknown`` (no name to read, a name KiCad made up from
    a pin, or a name and a pin type that disagree)."""
    name, kind = str(name or "").strip(), str(pin_type or "").strip().lower()
    if not name:
        return {"role": "unknown", "volts": None, "why": "no net"}
    if name.startswith(("Net-(", "unconnected-(")):
        return {"role": "unknown", "volts": None, "why": "a name KiCad made from a pin, not one a person gave"}
    role, volts = _read(_base(name))
    if kind == "no_connect":
        return {"role": "unknown", "volts": None, "why": "the board says the pin is not to be connected"}
    if role in ("ground", "supply") and kind in _SIGNAL_TYPES:
        return {"role": "unknown", "volts": None, "why": "named like a %s, but the board says the pin is %s"
                % (role, kind)}
    if role == "other" and kind in _POWER_TYPES:
        return {"role": "unknown", "volts": None, "why": "the board says the pin is %s, and its name is not read as "
                "a ground or a supply" % kind}
    why = {"ground": "named like a ground", "other": "a name not read as a ground or a supply",
           "supply": "named like a %s supply" % _volts_text(volts) if volts is not None else "named like a supply"}
    return {"role": role, "volts": volts, "why": why[role]}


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
    ev.update(name=_base(net), net=net, **net_role(net, rec.get("type")))
    if not net:
        return ev, ("none", found["at"]), "a pin on no net"
    if net.startswith(("Net-(", "unconnected-(")):
        return ev, ("auto", found["device"], net), net                      # the same only on the same board
    return ev, ("name", _base(net).upper().lstrip("+")), _base(net)


def _fingerprint(subject: dict) -> str:
    text = json.dumps(subject, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _join(words: list) -> str:
    return words[0] if len(words) == 1 else "%s and %s" % (", ".join(words[:-1]), words[-1])


def check(design) -> list:
    """The findings of every rule, net by net in the order of ``design.nets()``: those of the names
    (above) where a net has a pin with no declared role, and those of what is declared (erc.py); then
    those about each bound board connector (:func:`board_connectors`). Each is ``{rule, severity,
    level, code, where, message, wires, refs, endpoints, evidence, fingerprint}``; a finding about a
    net has the ``net`` too, ``where`` its first wire (its first pin, where it has none), ``endpoints``
    the pins it is about and ``evidence`` what each says and where that came from, and a finding of
    erc.py the ``path`` between its two pins, and ``nets`` where a board carries it on from one net to
    another. A net's names are read on the harness alone: only what is declared is followed through a board."""
    if not design.bindings and not erc.applies(design):
        return []
    g, nodes = _graph(design)
    ends = erc.ends(design, g)
    signal = {e["id"]: e["signal"] for e in g["edges"]}
    out = []
    for net in g["nets"]:
        mine = [ends[k] for k in net["nodes"] if k in ends]
        if design.bindings and not all(e["role"] for e in mine):
            found = _names(design, net, nodes, signal)
            if found is not None:
                out.append(found)
        out += erc.check(design, g, net, mine)
    return out + board_connectors(design)


def states(design) -> dict:
    """``{net: {state, rules, missing, unchecked, through}}`` for each net of the graph, once the findings
    are settled with the confirmations: ``state`` is ``error`` (a block finding on the net), ``review`` (a
    review finding no one has confirmed), ``not-enough-data`` (nothing found, but a rule could not be
    decided for want of what is declared: ``missing`` says what), ``confirmed`` (every finding confirmed)
    or ``verified`` (every rule decided, nothing found). A finding about a board connector rather than a
    net (:func:`board_connectors`) counts on each net whose wires it names, and one whose way goes through
    a board on every net on its way (``nets``); how a segment is bent says nothing about a net, and is
    left out. ``rules`` are the rules of the findings left on it.
    ``unchecked`` are the optional rules nothing on the net asks for, which hold no state back, and
    ``through`` the boards that carry the net on to others (:func:`erc.verdicts`). Empty for a design with
    no board and nothing declared, which these rules do not apply to."""
    if not design.bindings and not erc.applies(design):
        return {}
    from .system import core
    wires = {n["name"]: set(n["wires"]) for n in core(design)["nets"]}
    out = {}
    for net, said in erc.verdicts(design).items():
        needs = said["missing"]
        mine = [r for r in design.risks if net in (r.get("nets") or [r.get("net")])
                or (r.get("net") is None and r["rule"] not in BENDS and wires[net] & set(r.get("wires") or ()))]
        left = [r for r in mine if not r.get("confirmed")]
        state = ("error" if any(r["severity"] == BLOCK for r in left) else "review" if left
                 else "not-enough-data" if needs else "confirmed" if mine else "verified")
        rules = []
        for r in left:
            if r["rule"] not in rules:
                rules.append(r["rule"])
        out[net] = dict(said, state=state, rules=rules)
    return out


def _names(design, net: dict, nodes: dict, signal: dict):
    """The finding of the names a net is given (power-conflict or net-mismatch), or None."""
    ends, evidence, groups = [], [], {}
    for at in net["pins"]:
        found = board_pin(design, at, nodes)
        if found is None:
            continue
        ev, key, text = _board_name(found)
        ends.append({k: found[k] for k in ("at", "device", "interface", "ref", "pin")})
        ends[-1]["wires"] = list(nodes[at]["wires"])
        evidence.append(ev)
        groups.setdefault(key, {"text": text, "from": []})["from"].append(
            "%s %s pin %s" % (found["device"], found["ref"], found["pin"]))
    if not ends:
        return None
    for wid in net["wires"]:
        sig = str(signal[wid] or "").strip()
        if sig:
            evidence.append(dict({"basis": "signal", "wire": wid, "name": _base(sig), "net": sig}, **net_role(sig)))
            groups.setdefault(("name", _base(sig).upper().lstrip("+")), {"text": _base(sig), "from": []})[
                "from"].append("signal of %s" % wid)
    if len(groups) < 2:
        return None
    roles = {e["role"] for e in evidence}
    volts = {e["volts"] for e in evidence if e["role"] == "supply" and e["volts"] is not None}
    if "ground" in roles and "supply" in roles:
        rule, head = POWER_CONFLICT, "a ground and a supply"
    elif len(volts) > 1:
        rule, head = POWER_CONFLICT, "two different supplies"
    else:
        rule = NET_MISMATCH
        head = "nets with different names" if all(k[0] == "name" for k in groups) else "nets that do not match"
    wires = list(net["wires"])
    held = wires or ["mate %s" % m for m in net["mates"]]           # boards mated with no wire between them
    who = "%s joins" % held[0] if len(held) == 1 else "The net of %s joins" % _join(held)
    message = "%s %s: %s. %s" % (who, head, _join(["%s (%s)" % (g["text"], "; ".join(g["from"]))
                                                   for g in groups.values()]),
                                 "Fix the wiring: this cannot be confirmed." if rule == POWER_CONFLICT
                                 else "Confirm it if it is right, or fix the wiring.")
    subject = {"rule": rule, "wires": sorted(wires),
               "ends": [dict(ev, ref=None, file=None, version=None, why=None,
                             source=_source(design, ev["device"])) for ev in evidence if ev["basis"] == "board"],
               "signals": [[e["wire"], e["net"]] for e in evidence if e["basis"] == "signal"]}
    return {"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
            "code": rule, "where": wires[0] if wires else ends[0]["at"], "message": message, "wires": wires,
            "refs": wires + [e["at"] for e in ends], "endpoints": ends, "evidence": evidence,
            "fingerprint": _fingerprint(subject), "net": net["name"]}


def _source(design, device: str) -> list:
    """The files a board was read from, as the design records them, less the program that wrote them
    (saving a board again with a newer KiCad changes no pin)."""
    dev = design.devices.get(device) or {}
    files = [dev.get("source")] + list(dev.get("sources") or [])
    return [{k: v for k, v in f.items() if k != "tool"} for f in files if isinstance(f, dict)]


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
                                                                                     "bend" if it["rule"] in BENDS else "wiring"))
        elif it["rule"] not in RULES:
            it.update(state="void", reason="there is no rule %s" % it["rule"])
        elif found is None:
            it.update(state="void", reason="the checks no longer find what was confirmed (the wiring, the boards or "
                                           "the names have changed since): check it again, then confirm it again or "
                                           "remove this confirmation")
        else:
            it.update(state="confirmed", reason="")
            found["confirmed"] = {k: it[k] for k in ("by", "why", "date")}
        out.append(it)
    return out


def _where(items) -> str:
    """The wires to look at: every wire on a finding's path where it has one (erc.py), else its wire."""
    out = []
    for r in items:
        for w in (r.get("path") or {}).get("wires") or [r["where"]]:
            if w not in out:
                out.append(w)
    return _join(out)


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
RULES.update({DNP_WIRED: BLOCK, DNP_CONFLICT: REVIEW, PIN_TYPE_CHANGED: REVIEW, MATING_UNVERIFIED: REVIEW})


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
    return max(int(p) for p in pins) if pins and all(p.isdigit() for p in pins) else len(pins)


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
    * ``mating-unverified`` (review): nothing shows that the harness connector's housing mates the board
      connector (see :func:`mating`). Its fingerprint holds the housing, the board's part number,
      footprint and pins, and the binding: changing any of them voids a confirmation.

    A board connector not fitted that no wire meets is only noted (Design: ``dnp-unwired``)."""
    out = []
    by_id = {w["id"]: w for w in design.wires}
    for b in design.bindings:
        itf = design.interfaces[b["interface"]]
        dev, cid, ref = itf["_device"], b["connector"], str(itf.get("ref") or itf["id"])
        on = _on(design, cid)
        # a shield terminated on it is held there as a wire end is (format 4: cables[].shield_ends)
        shields = sorted((e["ref"] for e in design.shield_ends if (e["_to"] or {}).get("connector") == cid))
        place = "%s of %s" % (ref, dev)
        state = dnp_state(itf.get("dnp"))
        if (on or shields) and state in ("yes", "conflict"):
            held = on + ["the shield %s" % s for s in shields]
            ends = "%s %s on it" % (_join(held), "ends" if len(held) == 1 else "end")
            if state == "yes":
                rule, message = DNP_WIRED, ("%s plugs into %s, which the board does not fit (DNP: %s), and %s. Take %s "
                                            "off it, or fit it on the board: this cannot be confirmed."
                                            % (cid, place, dnp_words(itf.get("dnp")), ends,
                                               "the wires" if not shields else "the shield" if len(held) == 1 else "them"))
            else:
                rule, message = DNP_CONFLICT, ("%s plugs into %s, and the board's files disagree on whether it is fitted "
                                               "(%s); %s. Confirm it is fitted, or fix the board's files."
                                               % (cid, place, _said(itf.get("dnp")), ends))
            ev = {"basis": "fitting", "device": dev, "interface": itf["id"], "ref": ref, "connector": cid,
                  "dnp": dict(itf["dnp"]) if isinstance(itf.get("dnp"), dict) else itf.get("dnp")}
            subject = dict(ev, ref=None, wires=sorted(on), source=_source(design, dev))
            if shields:                     # only then, so that no confirmation made before shield ends is voided
                subject["shields"] = shields
            out.append(_finding(rule, cid, message, on, [cid] + on + shields, [ev], subject))
        for bp, cav in b["_pins"].items():
            rec, at = itf["_pins"][bp], "%s.%s" % (cid, cav)
            was = rec.get("was") if isinstance(rec.get("was"), dict) else {}
            wires = [w for w in on if at in (by_id[w]["_from"].get("key"), by_id[w]["_to"].get("key"))]
            said = ["%s %s, was %s" % (k, rec.get(k) or "none", was.get(k) or "none") for k in ("function", "type")
                    if k in was and str(was.get(k) or "") != str(rec.get(k) or "")]
            if not said or not wires:
                continue
            message = ("%s %s pin %s of %s, whose %s a revised board changed: %s. Confirm the harness still fits it, "
                       "or fix the wiring." % (_join(wires), "meets" if len(wires) == 1 else "meet", bp, place,
                                               _join([w.split()[0] for w in said]), "; ".join(said)))
            ev = {"basis": "pin", "at": at, "device": dev, "interface": itf["id"], "ref": ref, "pin": bp,
                  "function": str(rec.get("function") or ""), "type": str(rec.get("type") or ""),
                  "was": {k: str(was.get(k) or "") for k in ("function", "type") if k in was}}
            out.append(_finding(PIN_TYPE_CHANGED, wires[0], message, wires, wires + [at], [ev],
                                dict(ev, ref=None, wires=sorted(wires), source=_source(design, dev))))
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
