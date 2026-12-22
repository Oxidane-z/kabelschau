"""Electrical rules: what each net of a harness is given as, and whether that agrees.

A net of the harness (the pins and splices its wires join) that meets a board pin is given names by
the board, one for each board pin it meets (that pin's net, as the design recorded it), and by the
harness, the ``signal`` of each of its wires. Where these are not all one name, the net is reported:

* ``power-conflict`` (severity ``block``, an error): one name is a ground and another a supply, or
  two are supplies of different known voltages. Only fixing the wiring clears it.
* ``net-mismatch`` (severity ``review``, a warning): the names differ in any other way, or a pin it
  meets is on no net, not connected, or on nets the board's files disagree on.

Nothing here is stored. The findings are worked out from ``devices``, ``bindings`` and ``wires``
each time a design is checked, so they follow every change to any of them. Each says where each
name came from (``evidence``) and has a ``fingerprint`` of exactly what was found.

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

POWER_CONFLICT, NET_MISMATCH = "power-conflict", "net-mismatch"
BLOCK, REVIEW = "block", "review"
RULES = {POWER_CONFLICT: BLOCK, NET_MISMATCH: REVIEW}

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


def board_pin(design, at: str):
    """The board pin a harness pin meets, along its connector's binding, or None: ``{at, device,
    interface, ref, pin, record, source, sources}``, ``record`` being the pin as the design recorded
    it (``net``, or ``nc``, or ``nets`` where the board's files disagree, and ``type``)."""
    if not isinstance(at, str) or "." not in at:
        return None
    cid, pin = at.rsplit(".", 1)
    b = next((b for b in design.bindings if b["connector"] == cid), None)
    bp = b["_harness"].get(pin) if b else None
    if bp is None:
        return None
    itf = design.interfaces[b["interface"]]
    dev = design.devices.get(itf["_device"]) or {}
    return {"at": at, "device": itf["_device"], "interface": itf["id"], "ref": str(itf.get("ref") or itf["id"]),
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
    """The findings of every rule above, net by net in the order of ``design.nets()``. Each is
    ``{rule, severity, level, code, where, message, wires, refs, endpoints, evidence, fingerprint}``:
    ``where`` the net's first wire, ``endpoints`` the board pins it meets, ``evidence`` each name it
    is given and where that came from."""
    if not design.bindings:
        return []
    out = []
    by_id = {w["id"]: w for w in design.wires}
    for net in design.nets():
        ends, evidence, groups = [], [], {}
        for at in net["pins"]:
            found = board_pin(design, at)
            if found is None:
                continue
            ev, key, text = _board_name(found)
            wires = [w for w in net["wires"] if at in (by_id[w]["_from"]["key"], by_id[w]["_to"]["key"])]
            ends.append({k: found[k] for k in ("at", "device", "interface", "ref", "pin")})
            ends[-1]["wires"] = wires
            evidence.append(ev)
            groups.setdefault(key, {"text": text, "from": []})["from"].append(
                "%s %s pin %s" % (found["device"], found["ref"], found["pin"]))
        if not ends:
            continue
        for wid in net["wires"]:
            sig = str(by_id[wid].get("signal") or "").strip()
            if sig:
                evidence.append(dict({"basis": "signal", "wire": wid, "name": _base(sig), "net": sig}, **net_role(sig)))
                groups.setdefault(("name", _base(sig).upper().lstrip("+")), {"text": _base(sig), "from": []})[
                    "from"].append("signal of %s" % wid)
        if len(groups) < 2:
            continue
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
        who = "%s joins" % wires[0] if len(wires) == 1 else "The net of %s joins" % _join(wires)
        message = "%s %s: %s. %s" % (who, head, _join(["%s (%s)" % (g["text"], "; ".join(g["from"]))
                                                       for g in groups.values()]),
                                     "Fix the wiring: this cannot be confirmed." if rule == POWER_CONFLICT
                                     else "Confirm it if it is right, or fix the wiring.")
        subject = {"rule": rule, "wires": sorted(wires),
                   "ends": [dict(ev, ref=None, file=None, version=None, why=None,
                                 source=_source(design, ev["device"])) for ev in evidence if ev["basis"] == "board"],
                   "signals": [[e["wire"], e["net"]] for e in evidence if e["basis"] == "signal"]}
        out.append({"rule": rule, "severity": RULES[rule], "level": "error" if RULES[rule] == BLOCK else "warning",
                    "code": rule, "where": wires[0], "message": message, "wires": wires,
                    "refs": wires + [e["at"] for e in ends], "endpoints": ends, "evidence": evidence,
                    "fingerprint": _fingerprint(subject)})
    return out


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
            it.update(state="void", reason="a %s cannot be confirmed: fix the wiring" % it["rule"].replace("-", " "))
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
    return _join([r["where"] for r in items])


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
            todo.append("fix the wiring of %s (%s, which cannot be confirmed)"
                        % (_where([r for r in blocking if r["rule"] == rule]), rule))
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
