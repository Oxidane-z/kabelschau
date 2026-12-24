"""What of a harness is bought, and by which part number: cables that come finished (``finished_cables``),
and the wire that is cut here from a reel.

``finished_cables: [{id, ends, maker, part, length_mm}]``. A finished cable is one thing to buy, with its
connectors, its wires and what joins them: ``ends`` names every connector of the harness that is on it,
and the nodes where it ends in bare leads. A wire between two of these is inside it, and so is one
between a connector of it and a splice there; nothing of that is cut, crimped or counted. ``part`` is the
number it is ordered by and ``length_mm`` the length it is ordered in, which is its maker's, never
worked out from its run: one that is not as long as its run is reported (:func:`findings`).

A connector model may also be marked ``prebuilt`` (it only comes on such a cable). Which two of those
are one cable is then read from the wires between them (``Design._assemblies``), and its length is not
given. Declaring the cable says both.
"""
from __future__ import annotations

from .findings import finding, FINISHED_LENGTH, FINISHED_SHORT, INCOMPLETE_FINISHED
from .names import join
from .problems import need
from .values import _fmt_len, _num, _size, gauge_cells, meant, size_text, wire_type

SAME_MM = 1.0           # makers' lengths are in inches as often as not: 12 in is 304.8 or 305 mm
OPEN = "xx"             # how a catalogue writes the length in a part number that leaves it open: ARC6-08-xx.x-LU


def number(it: dict, key: str = "part") -> str:
    return str(it.get(key) or "").strip()


def leaves_length_open(part: str) -> bool:
    """Whether a part number is only the pattern of one, its length still to be filled in."""
    return OPEN in part


# ---- finished cables ---------------------------------------------------------------------------

def parse(design, raw: list) -> dict:
    """``{id: finished cable}`` of the section, with ``ends`` as a list of ids and ``length_mm`` as a number,
    or None where it is not given. One that does not name its ends is reported and left out: the harness
    is then checked as if it were made here."""
    out, on = {}, {}
    for it in raw:
        fid = str(it.get("id") or "")
        if not fid:
            design._issue("error", "missing-id", "finished_cables", "a finished cable has no id")
            continue
        if fid in out:
            design._issue("error", "duplicate-id", fid, "duplicate finished cable id")
            continue
        ends = it.get("ends") if isinstance(it.get("ends"), list) else [it.get("ends")]
        ends = [str(e) for e in dict.fromkeys(ends) if e not in (None, "")]
        unknown = [e for e in ends if e not in design.nodes]
        taken = [e for e in ends if e in on]
        if unknown:
            design._issue("error", "unknown-node", fid, "end %s of a finished cable is not a connector or node%s"
                          % (", ".join(unknown), meant(unknown[0], design.nodes)))
        elif len(ends) < 2:
            design._issue("error", "bad-finished-cable", fid, "ends must name the connectors on it, and the node where it "
                          "ends in bare leads: two at least (found %r)" % (it.get("ends"),), [need("finished_cable", fid, "ends")])
        elif taken:
            design._issue("error", "bad-finished-cable", fid, "%s is on finished cable %s already" % (taken[0], on[taken[0]]))
        else:
            length = _num(it.get("length_mm"))
            if it.get("length_mm") not in (None, "") and not length:
                design._issue("error", "bad-length", fid, "length_mm must be a number above 0 (found %r)" % (it["length_mm"],))
            on.update({e: fid for e in ends if e in design.connectors})      # leads of several may end at one node
            out[fid] = dict(it, id=fid, ends=ends, length_mm=length or None)
    return out


def inside(design, w: dict):
    """The id of the declared finished cable a wire runs in, or None."""
    a, b = w["_from"]["node"], w["_to"]["node"]
    return next((f["id"] for f in design.finished.values()
                 if a in f["ends"] and b in f["ends"] and (a != b or a in design.connectors)), None)


def check(design) -> None:
    """A finished cable with no wire in it, a part number that is not ordered, and one part number
    given to wires of two sizes."""
    holds = {inside(design, w) for w in design.wires}
    for fid, f in design.finished.items():
        if fid not in holds:
            design._issue("warning", "idle-finished-cable", fid, "no wire runs between %s, so nothing says what this "
                          "finished cable joins or how long its run is" % " and ".join(f["ends"]))
    kinds, first = design.wire_classes(), {}
    for w in design.wires:
        part, size = number(w), _size_of(w)
        if not part:
            continue
        if kinds[w["id"]] != "loose":
            design._issue("warning", "part-not-ordered", w["id"], "it has a part number, but it %s: %s is not ordered" % (
                "is a core of cable %s, which is bought whole" % w["cable"] if kinds[w["id"]] == "core"
                else "comes inside a finished cable", part))
        elif size:
            known = first.setdefault((number(w, "maker"), part), (w["id"], size))
            if known[1] != size:
                design._issue("error", "wire-spec-conflict", w["id"], "wire %s is bought as %s, as wire %s is, but is %s, not %s"
                              % (w["id"], " ".join(x for x in (number(w, "maker"), part) if x), known[0], _text(size), _text(known[1])))


def findings(design) -> list:
    """What the rules find of the declared finished cables: ``finished-short`` (block) for one that does
    not reach along its run, ``finished-length`` (review) for one that is longer, and
    ``incomplete-finished`` (review) for one without a part number or a length."""
    out, runs = [], {a["id"]: a for a in design.assemblies() if a["id"]}
    for fid, f in design.finished.items():
        a, length = runs[fid], f["length_mm"]
        run, wires = a["length_mm"], a["wires"]
        said = {"basis": "finished cable", "id": fid, "ends": f["ends"], "part": a["part"],
                "length_mm": None if length is None else _fmt_len(length), "run_mm": run}

        def found(rule, message):
            out.append(finding(rule, fid, message, list(wires), f["ends"] + wires, [said], dict(said, wires=sorted(wires))))

        lacks = [word for word, no in (("part number (part)", not a["part"]), ("length (length_mm)", length is None)) if no]
        if lacks:
            found(INCOMPLETE_FINISHED, "Finished cable %s has no %s: %s. Give %s, or confirm why not." % (
                fid, " and no ".join(lacks), "it cannot be ordered" if not a["part"] else
                "whether it reaches along its run%s is not known" % ("" if run is None else " of %s mm" % run),
                "it" if len(lacks) == 1 else "them"))
        if length is None or run is None or abs(length - run) <= SAME_MM:
            continue
        both = "Finished cable %s (%s) is %s mm long, and its run is %s mm" % (fid, join(f["ends"]), _fmt_len(length), run)
        if length < run:
            found(FINISHED_SHORT, "%s: it is %s mm too short. Choose a longer one, or correct the lengths of the run: "
                  "this cannot be confirmed." % (both, _fmt_len(run - length)))
        else:
            found(FINISHED_LENGTH, "%s: %s mm are left over. Choose another length, correct the run, or confirm where "
                  "the rest of it goes." % (both, _fmt_len(length - run)))
    return out


# ---- wire from a reel --------------------------------------------------------------------------

def _size_of(w: dict):
    """``(unit, number)`` of a wire's size, or None without one."""
    a, m = _size(w.get("awg")), _size(w.get("mm2"))
    return ("awg", float(a)) if a is not None else ("mm2", float(m)) if m is not None else None


def _text(size) -> str:
    return size_text(size)


def reels(design) -> list:
    """The loose wire to buy, each kind of it once, in the order the wires come: ``[{type, awg, mm2, gauge, color,
    maker, part, wires, total_mm, unknown}]``, ``wires`` the ids, ``total_mm`` what is cut of it and
    ``unknown`` how many of them have no known length. Wire of one part number and colour is one kind; a
    wire that gives no size or type then has that of the others. Without a part number it goes by type, size and colour."""
    loose, size, types = design.loose_wires(), {}, {}
    for w in loose:
        if number(w) and _size_of(w):
            size.setdefault((number(w, "maker"), number(w)), w)
        if number(w) and wire_type(w):
            types.setdefault((number(w, "maker"), number(w)), wire_type(w))
    out: dict = {}
    for w in loose:
        maker, part = number(w, "maker"), number(w)
        cells, color, cut = gauge_cells(size.get((maker, part), w) if part else w), str(w.get("color") or ""), design.cut_length(w)
        kind = types.get((maker, part), "") if part else wire_type(w)
        a = out.setdefault((maker, part, None if part else (kind, cells["gauge"]), color), dict(
            cells, type=kind, color=color, maker=maker, part=part, wires=[], total_mm=0.0, unknown=0))
        a["wires"].append(w["id"])
        if cut is None:
            a["unknown"] += 1
        else:
            a["total_mm"] += cut
    return list(out.values())
