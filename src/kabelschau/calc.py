"""Harness calculations: what a load loses in its wires, what the wires weigh, how thick a run is and how
tightly it may be bent.

Worked out from figures a person gives, from a datasheet or a measurement: on a wire or a cable
``ohm_per_m``, ``g_per_m``, ``od_mm`` and ``min_bend_mm``; on a segment ``bend_radius_mm``, the radius it is
installed at; and ``loads``, each a direct current through known pins. Nothing is stored:

    calculations(design)     every table below, as in ``Design.report()``
    loads(design)            loop resistance, voltage drop and loss of each load
    mass(design)             the mass of the wires and cables, as cut
    bundles(design)          outside diameter and least bend radius of each segment
    bend_findings(design)    segments bent tighter than they may be, as findings of the rules

Every result says which inputs it used and where each came from, what it takes for granted
(``assumes``) and what it would still need (``missing``, ``[{what, of, message}]``). A value that needs
something missing is None: never zero, and never a guess.

**A wire that is a core of a cable.** A cable listed in ``cables`` is one thing, as in the bill of
materials; a wire of a cable that is not listed there is a loose wire. ``ohm_per_m`` is of one
conductor: the wire's own, else its cable's, which is that of each of its cores but not of its shield
(``core: s``). ``g_per_m``, ``od_mm`` and ``min_bend_mm`` on a cable are of the whole cable, jacket and
shield included, and are counted once, however many cores it has; what its cores give is not a
stand-in for them: a cable whose cores alone have a mass has no known mass. Nor is there an estimate for a coax without
``od_mm``: its centre conductor has no size to go by, and is the least of it.

These figures describe what is bought; they are not part of what it is bought as
(``Design.cable_spec``), so giving one never splits or joins a line of the bill of materials. Cables of
one ``maker`` and ``part`` that give different ones contradict each other (``cable-spec-conflict``).
"""
from __future__ import annotations

from . import names
from .coax import is_coax
from .findings import BEND_ESTIMATE, BEND_RADIUS, finding
from .graph import _adjacency, _tree, _walk, core
from .problems import need
from .values import _DEFAULT_OD_MM, _number, BEND_FACTOR, wire_area, wire_gauge, wire_od

FIGURES = {"ohm_per_m": "ohm per metre", "g_per_m": "grams per metre", "od_mm": "mm", "min_bend_mm": "mm"}
UNITS = {"loop_ohm": "ohm", "ohm": "ohm", "drop_v": "V", "loss_w": "W", "amps": "A", "ohm_per_m": "ohm/m", "length_mm": "mm",
         "routed_mm": "mm", "g_per_m": "g/m", "grams": "g", "total_g": "g", "known_g": "g", "diameter_mm": "mm", "od_mm": "mm",
         "min_bend_mm": "mm", "bend_radius_mm": "mm"}
PACKING = 1.2           # a bundle of round wires is this many times the root of the sum of their diameters squared
FILL_PERCENT = 69       # which leaves its circle this full of wire: 1 / 1.2^2
CURRENT = ("supply", "return")


def _tidy(v):
    """A result without the noise of binary arithmetic: 0.16, not 0.16000000000000003."""
    if v is None:
        return None
    v = float("%.9g" % v)
    return int(v) if v.is_integer() else v


def _join(words) -> str:
    return names.join(list(words))


def _need(what: str, of, message: str) -> dict:
    return {"what": what, "of": [of] if isinstance(of, str) else list(of), "message": message}


def _add(missing: list, *needs) -> None:
    missing += [n for i, n in enumerate(needs) if n not in missing and n not in needs[:i]]


def _cable(design, w: dict):
    """The described cable a wire is a core of, or None for a loose wire."""
    cid = str(w.get("cable") or "")
    return cid if cid in design.cables else None


def ohm_per_m(design, w: dict) -> tuple:
    """``(ohm per metre, where it came from)`` of a wire: its own, else its cable's for each core."""
    own = _number(w.get("ohm_per_m"))
    if own is not None:
        return own, "wire %s" % w["id"]
    cid = _cable(design, w)
    theirs = _number(design.cables[cid].get("ohm_per_m")) if cid and w.get("core") != "s" else None
    return (theirs, "cable %s, each core" % cid) if theirs is not None else (None, "")


# ---- reading and checking what is given --------------------------------------------------------

def read_loads(design, raw: list) -> list:
    """The design's ``loads``, each ``{id, supply: [from, to], return: [from, to], amps, contact_ohm}``:
    ``amps`` of direct current come from the source at the first pin of ``supply``, reach the load at
    its second, leave the load at the first pin of ``return`` and are back at the source at its second.
    ``contact_ohm`` is the resistance of one contact, for each contact on the way. Either may be left
    out, and is then not known. A load that names no such four pins is reported and left out."""
    out, seen = [], set()
    for i, it in enumerate(raw, 1):
        lid, ok, ends = str(it.get("id") or "LD%d" % i), True, {}
        if lid in seen:
            design._issue("error", "duplicate-id", lid, "duplicate load id")
            continue
        seen.add(lid)
        for leg in CURRENT:
            pair = it.get(leg)
            if not isinstance(pair, list) or len(pair) != 2:
                design._issue("error", "bad-load", lid, "'%s' of a load is the two pins its current runs between, such "
                              "as [J1.1, J2.1] (found %r)" % (leg, pair), [need("load", lid, leg)])
                ok = False
                continue
            eps = [design._endpoint(p, lid) for p in pair]
            if None in eps:
                ok = False
            elif any(e["splice"] for e in eps) or eps[0]["key"] == eps[1]["key"]:
                design._issue("error", "bad-load", lid, "'%s' of a load runs from one connector pin to another (found %s "
                              "and %s)" % (leg, pair[0], pair[1]))
                ok = False
            else:
                ends[leg] = [e["key"] for e in eps]
        given = {}
        for key, unit in (("amps", "amperes"), ("contact_ohm", "ohm")):
            given[key] = _number(it.get(key), zero=True)
            if given[key] is None and it.get(key) not in (None, ""):
                design._issue("error", "bad-load", lid, "%s must be a number of %s from 0 (found %r)" % (key, unit, it[key]))
        if ok:
            out.append(dict(it, id=lid, **ends, **given))
    return out


def problems(design) -> list:
    """``[(level, code, where, message)]``: figures that are not numbers, cables of one part number
    that give different ones, and loads no current can flow through."""
    out = []
    for it in list(design.wires) + list(design.cables.values()):
        for key, unit in FIGURES.items():
            if it.get(key) not in (None, "") and _number(it[key]) is None:
                out.append(("error", "bad-figure", it["id"], "%s must be a number above 0, in %s (found %r)" % (key, unit, it[key])))
    for s in design.segments:
        if s.get("bend_radius_mm") not in (None, "") and _number(s["bend_radius_mm"], zero=True) is None:
            out.append(("error", "bad-figure", s["id"], "bend_radius_mm must be a number of mm from 0 (found %r)" % (s["bend_radius_mm"],)))
    said: dict = {}
    for cid, spec in design.cables.items():
        part, maker = str(spec.get("part") or "").strip(), str(spec.get("maker") or "").strip()
        for key in FIGURES if part else ():
            v = _number(spec.get(key))
            if v is None:
                continue
            first, was = said.setdefault((maker, part, key), (cid, v))
            if v != was:
                out.append(("error", "cable-spec-conflict", cid, "cable %s is bought as %s, as cable %s is, but gives %s %s, "
                            "not %s" % (cid, " ".join(x for x in (maker, part) if x), first, key, _tidy(v), _tidy(was))))
    for r in loads(design):
        for n in r["missing"]:
            if n["what"] == "path":
                out.append(("warning", "load-path", r["id"], "Nothing can be worked out for load %s: %s." % (r["id"], n["message"])))
    return out


# ---- direct current through known wires --------------------------------------------------------

def _length(design, wires: list) -> tuple:
    """``(cut length, routed length, needs)`` of wires cut to one length: a wire, or the cores of a
    cable. The cut length, allowance included, is what the harness holds: the most its current goes
    through and the most it weighs. A length that works out as nothing is not a length."""
    routes = [design.route(w) for w in wires]
    name = _join(w["id"] for w in wires)
    if None in routes:
        return None, None, [_need("length_mm", [w["id"] for w, r in zip(wires, routes) if r is None], "a route for %s" % name)]
    bare = []
    for r in routes:
        bare += [s["id"] for s in r if s["length_mm"] is None and s["id"] not in bare]
    if bare:
        return None, None, [_need("length_mm", bare, "the length of %s, which %s runs through" % (_join(bare), name))]
    cut = max(design.cut_length(w) for w in wires)
    if not cut:
        return None, None, [_need("length_mm", [w["id"] for w in wires], "a length for %s, which works out as 0 mm" % name)]
    return cut, max(design.wire_length(w) for w in wires), []


def _beyond(adj: dict, start: str, without: str) -> list:
    """The nodes joined to ``start`` by anything but the edge ``without``, ``start`` first."""
    seen, todo = [start], [start]
    while todo:
        for y, eid in adj.get(todo.pop(), []):
            if eid != without and y not in seen:
                seen.append(y)
                todo.append(y)
    return seen


def _ring(adj: dict, edges: dict, eid: str) -> list:
    """The edges that share the current with ``eid`` side by side: those on some loop with it."""
    def looped(e):
        return edges[e]["to"] in _beyond(adj, edges[e]["from"], e)
    found, todo = [eid], [eid]
    while todo:
        e = edges[todo.pop()]
        for k in (e["from"], e["to"]):
            for _y, other in adj[k]:
                if other not in found and looped(other):
                    found.append(other)
                    todo.append(other)
    return [e for e in edges if e in found]


def loads(design) -> list:
    """What each load loses on its way out and back: ``{id, name, state, supply, return, amps, loop_ohm,
    drop_v, loss_w, wires, contacts, contact_ohm, splices, assumes, missing}``.

    The way of each leg is that of the connectivity graph (graph.py), through splices and mated pins.
    The current in a wire is what is drawn beyond it, as the loads say: each other pin or loose end
    there must have a load too (one of 0 A where it draws nothing), else its current is ``missing``, and is not guessed.
    Wires side by side share a current in a way the design does not say, so theirs is missing as well.
    ``wires`` lists each wire used: ``{leg, wire, length_mm, length_is, routed_mm, segments, ohm_per_m,
    ohm_per_m_from, ohm, amps, amps_from}``; ``contacts`` each contact, ``{leg, at, amps}``, which count
    only where the load gives ``contact_ohm``. ``loop_ohm`` is the wires (and contacts) in series,
    ``drop_v`` and ``loss_w`` what the currents in them make of it."""
    if not design.loads:
        return []
    g = core(design)
    adj, nodes, edges = _adjacency(g), {n["id"]: n for n in g["nodes"]}, {e["id"]: e for e in g["edges"]}
    by_id = {w["id"]: w for w in design.wires}
    draws: dict = {}                       # pin -> what each load takes out of its net there; what it puts in is negative
    for ld in design.loads:
        for leg in CURRENT:
            for pin, sign in zip(ld[leg], (-1, 1)):
                draws.setdefault(pin, []).append((ld["id"], None if ld["amps"] is None else sign * ld["amps"]))

    def drawn(places: list, leg: str) -> tuple:
        """``(current taken out at these nodes, the loads that say so, needs)``."""
        total, by, needs = 0.0, [], []
        for k in places:
            if k in draws:
                for lid, a in draws[k]:
                    if a is None:
                        _add(needs, _need("amps", lid, "the current of load %s" % lid))
                    else:
                        total += a
                        by += [lid] if a and lid not in by else []
            elif nodes[k]["kind"] == "loose" or nodes[k]["kind"] == "pin" and not (nodes[k]["mates"] and nodes[k]["wires"]):
                _add(needs, _need("amps", k, "the current %s %s (give it a load, of 0 A if it carries none)"
                                  % ("drawn at" if leg == "supply" else "returned at", k)))
        return total, by, needs

    def one(ld: dict) -> dict:
        missing, wires, contacts, splices, inline, loose = [], [], [], [], [], []
        ohm_known = all_known = True
        ohms = volts = watts = 0.0
        if ld["amps"] is None:
            _add(missing, _need("amps", ld["id"], "the current of load %s" % ld["id"]))
        nets = [nodes[ld[leg][0]]["net"] if ld[leg][0] in nodes else None for leg in CURRENT]
        broken = [_need("path", ld[leg], "no wire joins %s to %s" % tuple(ld[leg])) for leg in CURRENT
                  if _walk(_tree(adj, ld[leg][0]), ld[leg][1])[0] is None]
        if not broken and nets[0] == nets[1]:
            broken = [_need("path", [ld["supply"][0], ld["return"][0]], "its supply and its return are one net, %s" % nets[0])]
        _add(missing, *broken)
        for leg in CURRENT if not broken else ():
            a, b = ld[leg]
            source = a if leg == "supply" else b
            way, steps = _walk(_tree(adj, a), b)
            splices += [k for k in way if nodes[k]["kind"] == "splice"]
            inline += [k for k in _beyond(adj, a, "") if nodes[k]["mates"] and nodes[k]["wires"] and k not in draws]
            here = []
            for i, eid in enumerate(steps):
                far = way[i + 1] if leg == "supply" else way[i]
                beyond = _beyond(adj, far, eid)
                if (way[i] if leg == "supply" else way[i + 1]) in beyond:
                    ring = _ring(adj, edges, eid)
                    _add(missing, _need("amps", ring, "the current in each of %s, which run side by side" % _join(ring)))
                    amps, by, ohm_known = None, [], False
                else:
                    total, by, needs = drawn(beyond, leg)
                    _add(missing, *needs)
                    amps = None if needs else total if leg == "supply" else -total
                if eid not in by_id:                                   # pins mated: a contact, and no wire
                    here.append({"leg": leg, "at": eid, "amps": _tidy(amps)})
                    continue
                w = by_id[eid]
                per_m, whence = ohm_per_m(design, w)
                cut, routed, needs = _length(design, [w])
                if per_m is None:
                    shield = w.get("core") == "s" and _cable(design, w)
                    _add(missing, _need("ohm_per_m", eid, "the resistance per metre (ohm_per_m) of %s%s" % (
                        eid, ", the shield of cable %s: the cable's own figure is for its cores" % shield if shield else "")))
                _add(missing, *needs)
                ohm = None if per_m is None or cut is None else per_m * cut / 1000
                wires.append({"leg": leg, "wire": eid, "length_mm": _tidy(cut), "length_is": "cut", "routed_mm": _tidy(routed),
                              "segments": [s["id"] for s in design.route(w) or []], "ohm_per_m": _tidy(per_m),
                              "ohm_per_m_from": whence, "ohm": _tidy(ohm), "amps": _tidy(amps), "amps_from": by})
                ohm_known, all_known = ohm_known and ohm is not None, all_known and ohm is not None and amps is not None
                if ohm is not None:
                    ohms += ohm
                    if amps is not None:
                        volts += ohm * amps
                        watts += ohm * amps * amps
            for k in (a, b):                                           # and one where each end plugs in, as a loose end does not
                if nodes[k]["kind"] == "loose":
                    loose.append(k)
                    continue
                total, _by, needs = drawn([k] if k != source else [x for x in _beyond(adj, k, "") if x != k], leg)
                if ld["contact_ohm"] is not None:
                    _add(missing, *needs)
                amps = None if needs else abs(total)
                here.insert(0 if k == a else len(here), {"leg": leg, "at": k, "amps": _tidy(amps)})
            contacts += here
        each = ld["contact_ohm"]
        if each is not None:
            all_known = all_known and all(c["amps"] is not None for c in contacts)
            for c in contacts if all_known else ():
                volts += each * c["amps"]
                watts += each * c["amps"] ** 2
            ohms += each * len(contacts)
        known = not broken and all_known and ld["amps"] is not None and ohm_known
        assumes = ["The current is direct and steady; the resistance per metre is used as given, at whatever temperature it is given for."]
        if contacts:
            at = ", ".join(c["at"] for c in contacts)
            assumes.append("Contact resistance is left out: the load gives none (contact_ohm) for its %d contacts, %s." % (len(contacts), at)
                           if each is None else "Contact resistance is included: %s ohm for each of %d contacts, %s." % (_tidy(each), len(contacts), at))
        if splices:
            assumes.append("The joint%s at %s %s taken as having no resistance." % (
                "" if len(splices) == 1 else "s", _join(splices), "is" if len(splices) == 1 else "are"))
        if loose:
            assumes.append("What %s %s joined to outside the harness is taken as having no resistance there." % (
                _join(loose), "is" if len(loose) == 1 else "are"))
        if inline:
            assumes.append("Pins mated to another connector (%s) are taken as passing the current on and drawing none." % ", ".join(dict.fromkeys(inline)))
        others = sorted({x for w in wires for x in w["amps_from"]} - {ld["id"]})
        if others:
            assumes.append("Wires on the way also carry the current of %s: all loads are taken as drawing at once, and the loss is all "
                           "that is lost in these wires." % _join(others))
        if design.dropped_wires:
            assumes.append("%s cannot be read (see the errors) and %s left out: a branch there is not seen." % (
                _join(design.dropped_wires), "is" if len(design.dropped_wires) == 1 else "are"))
        return {"id": ld["id"], "name": str(ld.get("name") or ""), "state": "known" if known else "unknown",
                "supply": ld["supply"], "return": ld["return"], "amps": _tidy(ld["amps"]), "contact_ohm": _tidy(each),
                "loop_ohm": _tidy(ohms) if ohm_known and not broken else None, "drop_v": _tidy(volts) if known else None,
                "loss_w": _tidy(watts) if known else None, "wires": wires, "contacts": contacts,
                "splices": splices, "assumes": assumes, "missing": missing}

    return [one(ld) for ld in design.loads]


# ---- mass --------------------------------------------------------------------------------------

def mass(design) -> dict:
    """The mass of the wires and cables as cut: ``{rows, total_g, known_g, complete, assumes, missing}``.
    ``rows`` has one for each loose wire and each described cable, ``{item, kind, wires, g_per_m,
    g_per_m_from, length_mm, length_is, grams, note}``. ``total_g`` is None while any is not known;
    ``known_g`` is the sum of the rest."""
    rows, missing, done = [], [], set()
    for w in design.wires:
        cid = _cable(design, w)
        if cid in done:
            continue
        note = ""
        if cid:
            done.add(cid)
            cores = [x for x in design.wires if _cable(design, x) == cid]
            per_m, whence = _number(design.cables[cid].get("g_per_m")), "cable %s" % cid
            own = [x["id"] for x in cores if _number(x.get("g_per_m")) is not None]
            if own:
                note = "what %s give%s is not added: %s" % (_join(own), "s" if len(own) == 1 else "",
                                                            "it is in the cable's own" if per_m is not None else
                                                            "it leaves out the cable's jacket and shield")
        else:
            cores, per_m, whence = [w], _number(w.get("g_per_m")), "wire %s" % w["id"]
        item = cid or w["id"]
        if per_m is None:
            whence = ""
            _add(missing, _need("g_per_m", item, "the mass per metre (g_per_m) of %s" % ("cable %s as a whole" % cid if cid else item)))
        cut, _routed, needs = _length(design, cores)
        _add(missing, *needs)
        rows.append({"item": item, "kind": "cable" if cid else "wire", "wires": [x["id"] for x in cores], "g_per_m": _tidy(per_m),
                     "g_per_m_from": whence, "length_mm": _tidy(cut), "length_is": "cut",
                     "grams": None if per_m is None or cut is None else _tidy(per_m * cut / 1000), "note": note})
    for wid in design.dropped_wires:
        _add(missing, _need("wire", wid, "wire %s, which cannot be read (see the errors)" % wid))
    known = sum(r["grams"] for r in rows if r["grams"] is not None)
    complete = not missing
    return {"rows": rows, "total_g": _tidy(known) if complete else None, "known_g": _tidy(known), "complete": complete,
            "missing": missing, "assumes": ["Wires and cables only, as cut (allowance and extra length included): not the "
                                            "connectors, terminals, seals, coverings or labels."]}


# ---- bundles -----------------------------------------------------------------------------------

def _across(ods: list) -> float:
    """The diameter of round things of these diameters, together."""
    return 0.0 if not ods else ods[0] if len(ods) == 1 else PACKING * sum(o * o for o in ods) ** 0.5


def bundles(design) -> list:
    """Each segment's outside diameter and least bend radius: ``{segment, wires, diameter_mm, diameter_is,
    parts, min_bend_mm, min_bend_is, min_bend_from, given_min_mm, estimated_min_mm, bend_radius_mm,
    verdict, assumes}``.

    ``parts`` is what runs through it, ``[{of, od_mm, from}]``: each loose wire and each described cable
    once, or a cable's cores where it gives no ``od_mm``. An outside diameter not given is estimated
    from the wire's size; that of a coax is then not known (None), nor is the diameter of the segment. The least
    bend radius is the largest of those given for what runs through it
    (``given_min_mm``), and, for what gives none, ``BEND_FACTOR`` times its diameter, a rule of thumb
    (``estimated_min_mm``). ``diameter_is`` and ``min_bend_is`` are ``given`` or ``estimate``, ``""`` for an
    empty segment and where the figure is None: where a coax gives neither radius nor diameter, the least bend radius is not
    known either. ``verdict`` is on ``bend_radius_mm``, the radius it is installed at: ``pass``,
    ``too-tight`` (below one given), ``below-estimate``, or ``""`` where none is given, or the least one is not known."""
    by_id, out = {w["id"]: w for w in design.wires}, []
    for sid, ids in design.segment_load().items():
        parts, given, lacking, ods, assumes, bare, sizeless, thick, stiff, done = [], [], [], [], [], [], [], [], [], set()

        def cross(it: dict, kind: str) -> dict:
            od = _number(it.get("od_mm"))
            if od is not None:
                return {"of": it["id"], "od_mm": od, "from": "given on %s %s" % (kind, it["id"])}
            if not wire_gauge(it) or (wire_area(it) is None):
                sizeless.append(it["id"])
                return {"of": it["id"], "od_mm": _DEFAULT_OD_MM, "from": "assumed: it has no size"}
            return {"of": it["id"], "od_mm": wire_od(it), "from": "estimated from %s" % wire_gauge(it)}

        for i in ids:
            cid = _cable(design, by_id[i])
            if cid in done:
                continue
            done.add(cid or i)
            it = design.cables[cid] if cid else by_id[i]
            cores = [by_id[x] for x in ids if _cable(design, by_id[x]) == cid] if cid else []
            least = _number(it.get("min_bend_mm"))
            if cid and is_coax(it) and _number(it.get("od_mm")) is None:
                parts.append({"of": cid, "od_mm": None, "from": "not given"})
                thick.append(cid)
                if least is None:
                    stiff.append(cid)
                else:
                    given.append((least, "cable %s" % cid))
                continue
            if cid and _number(it.get("od_mm")) is None:
                mine = [cross(w, "wire") for w in cores]
                bare.append(cid)
            else:
                mine = [cross(it, "cable" if cid else "wire")]
            parts += mine
            if least is not None:
                given.append((least, "%s %s" % ("cable" if cid else "wire", it["id"])))
            else:                                          # a core's own limit holds, but is not the cable's
                given += [(v, "wire %s" % w["id"]) for w in cores for v in [_number(w.get("min_bend_mm"))] if v is not None]
                lacking.append(it["id"])
                ods += [p["od_mm"] for p in mine]
        d, rough = None if thick else _across([p["od_mm"] for p in parts]), _across(ods)
        exact = len(parts) == 1 and parts[0]["from"].startswith("given")
        firm, firm_from = max(given, key=lambda x: x[0]) if given else (None, "")
        guess = _tidy(round(rough * BEND_FACTOR, 1)) if lacking else None
        by_guess = guess is not None and (firm is None or guess > firm)
        if thick:
            assumes.append("Coax %s gives no outside diameter (od_mm), so that of the segment is not known." % _join(thick))
        elif len(parts) > 1:
            assumes.append("The diameter is an estimate: %d round wires packed with gaps, %s times the root of the sum of their "
                           "diameters squared, which fills %d %% of the circle." % (len(parts), PACKING, FILL_PERCENT))
        elif parts and not exact:
            assumes.append("The diameter is an estimate, of a typical insulated wire of that size.")
        if sizeless:
            assumes.append("%s: no size is given; %s mm is assumed." % (", ".join(sizeless), _tidy(_DEFAULT_OD_MM)))
        if bare:
            assumes.append("Cable %s gives no outside diameter (od_mm): its cores are taken, without a jacket." % _join(bare))
        segment = next(s for s in design.segments if s["id"] == sid)
        if parts and segment.get("covering"):
            assumes.append("The covering (%s) is not in the diameter." % segment["covering"])
        if lacking:
            assumes.append("No least bend radius is given (min_bend_mm) for %s: %s times the diameter, %s mm, is a rule of thumb." % (
                _join(lacking), BEND_FACTOR, guess))
        if stiff:
            assumes.append("No least bend radius is given (min_bend_mm) for coax %s, so how tightly the segment may be bent is not known." % _join(stiff))
        bend = _number(segment.get("bend_radius_mm"), zero=True)
        verdict = "" if bend is None or not parts else "too-tight" if firm is not None and bend < firm \
            else "below-estimate" if guess is not None and bend < guess else "" if stiff else "pass"
        out.append({"segment": sid, "wires": len(ids), "diameter_mm": _tidy(d if exact or thick else round(d, 1)),
                    "diameter_is": "" if not parts or thick else "given" if exact else "estimate", "parts": [dict(p, od_mm=_tidy(p["od_mm"])) for p in parts],
                    "min_bend_mm": 0 if not parts else None if stiff else guess if by_guess else _tidy(firm),
                    "min_bend_is": "" if not parts or stiff else "estimate" if by_guess else "given",
                    "min_bend_from": "" if not parts or stiff else "%s times the diameter of %s" % (BEND_FACTOR, _join(lacking)) if by_guess else firm_from,
                    "given_min_mm": _tidy(firm), "given_min_from": firm_from, "estimated_min_mm": guess, "estimated_for": lacking,
                    "bend_radius_mm": _tidy(bend), "verdict": verdict, "assumes": assumes})
    return out


def bend_findings(design) -> list:
    """The segments installed at a radius below their least, as findings: ``bend-radius``
    (block) below one that is given, ``bend-estimate`` (review) below one that is only estimated, which
    a person may confirm."""
    out, load = [], design.segment_load()
    for r in bundles(design):
        sid, bend = r["segment"], r["bend_radius_mm"]
        if r["verdict"] == "too-tight":
            rule, least = BEND_RADIUS, r["given_min_mm"]
            message = ("%s is bent to a radius of %s mm, and %s may not be bent below %s mm. Open the bend: this cannot be confirmed."
                       % (sid, bend, r["given_min_from"], least))
        elif r["verdict"] == "below-estimate":
            rule, least = BEND_ESTIMATE, r["estimated_min_mm"]
            message = ("%s is bent to a radius of %s mm. No least radius is given for %s; an estimate, by a rule of thumb, is %s mm. "
                       "Give the maker's (min_bend_mm), open the bend, or confirm it." % (sid, bend, _join(r["estimated_for"]), least))
        else:
            continue
        ev = {"basis": "bend", "segment": sid, "bend_radius_mm": bend, "min_bend_mm": least,
              "from": r["given_min_from"] if rule == BEND_RADIUS else "estimate"}
        out.append(finding(rule, sid, message, list(load[sid]), [sid] + load[sid], [ev], dict(ev, wires=sorted(load[sid]))))
    return out


def calculations(design) -> dict:
    """Every table here, and the unit of each value by its name."""
    return {"units": dict(UNITS), "loads": loads(design), "mass": mass(design), "bundles": bundles(design)}
