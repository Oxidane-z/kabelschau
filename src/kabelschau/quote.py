"""What a harness maker needs for a quote and the design does not say: lengths, gauges, part numbers,
quantities, tolerance. Read off what the checks and the bill of materials find, so there is one
judgement of each. It is a list to work through and stops nothing: whether the design may be made is
``Design.release()`` alone. On the last sheet of the drawing, and ``report()["missing_for_quote"]``.
"""
from __future__ import annotations

from .coax import is_rf
from .findings import INCOMPLETE_FINISHED, INCOMPLETE_WIRE, NO_LENGTH, TERMINAL_CHOICE


def missing(design, made: dict | None = None) -> list:
    """``[{need, code, where, message, confirmed}]``: ``need`` is what is missing (length, gauge, colour, cable type, part
    number, terminal, quantity, tolerance, workmanship, revision or wire), ``where`` the ids it is about, and
    ``confirmed`` who settled it otherwise and how, where a person confirmed the finding ("" if nobody did).
    ``made`` is what ``Design.report()`` has worked out by then, so that an edit works no list out twice."""
    out = []
    listed = lambda what: made[what] if made else getattr(design, what)()      # noqa: E731

    def add(need, code, where, message, confirmed=""):
        out.append({"need": need, "code": code, "where": [str(x) for x in where], "message": message,
                    "confirmed": _who(confirmed) if isinstance(confirmed, dict) else confirmed or ""})

    if design.dropped_wires:
        add("wire", "dropped-wire", design.dropped_wires, "Left out of every list and total because of errors in the design.")
    for r in design.risks:
        if r["rule"] == NO_LENGTH:
            add("length", NO_LENGTH, [r["where"]], "The run has no length: %s through it." % (
                "%d wires go" % len(r["wires"]) if len(r["wires"]) != 1 else "1 wire goes"), r.get("confirmed"))
        elif r["rule"] == INCOMPLETE_WIRE:
            for what in r["evidence"][0]["missing"]:
                if what == "type":
                    add("cable type", INCOMPLETE_WIRE, [i for i in r["refs"] if i not in r["wires"]],
                        "What the coax is, is open: it has no type and no part number.", r.get("confirmed"))
                    continue
                add(what, INCOMPLETE_WIRE, r["wires"], "The wire%s no %s." % (" has" if len(r["wires"]) == 1 else "s have", what), r.get("confirmed"))

        elif r["rule"] == TERMINAL_CHOICE:
            add("terminal", TERMINAL_CHOICE, r["evidence"][0]["pins"], "Several terminals take the wire here, and which it is is open.", r.get("confirmed"))
    for i in design.issues:
        if i.code == "terminal-diameter-unknown":
            add("insulation diameter", i.code, i.item["wires"], i.message)

    # What a row lacks to be ordered, the row says itself: ``missing`` of Design.bom.
    by = agreed(design)
    reel, totals = [], []                   # wire by gauge and colour, all of it without a number: said once
    for b in listed("bom"):
        missed, refs, item = b.get("missing") or [], b.get("refs") or [], "%s (find %s)" % (b.get("item") or b.get("kind"), b.get("find"))
        if "part" in missed and b.get("kind") == "wire":
            reel.append(b)
        elif "part" in missed:
            add(lacks(b, "part"), "no-part-number", refs, "%s has none." % item, by(b))
        if "length" in missed and b.get("finished"):
            add(lacks(b, "length"), "no-order-length", refs, "%s: in which length to order it is not given." % item, by(b))
        elif "length" in missed:
            totals.append(b)
    if reel:
        add("part number", "no-part-number", [w for b in reel for w in b.get("refs") or []],
            "Wire is given by gauge and colour only (find %s): its type, insulation and rating are open." % _spans([b.get("find") for b in reel]))
    bare: dict = {}                         # of a housing with no number the terminal follows once it has one; one for coax or with solder cups has none
    for pin, t in design.pin_terminals().items():
        cid = pin.rsplit(".", 1)[0]
        style = design.styles.get(str(design.connectors[cid].get("style"))) or {}
        if not t["part"] and style.get("part") and not is_rf(style) and not t["soldered"]:
            bare.setdefault((str(style["part"]), t["problem"]), []).append(pin)
    why = {"gauge": "none it lists takes the wire", "diameter": "none it lists takes the insulation of the wire", "unknown": "it lists several, and the wire has no gauge to choose by"}
    for (part, problem), pins in bare.items():
        add("terminal", "no-terminal", pins, "No terminal is known for these pins of %s: %s." % (part, why.get(problem, "its model names none")))

    if totals:
        no_length = ({r["wire"] for r in listed("cut_list") if r["cut_mm"] is None} | {c["cable"] for c in listed("cut_cables") if c["cut_mm"] is None}
                     | {s["id"] for s in design.segments if not s["length_mm"]})
        add(lacks(totals[0], "length"), "open-quantity", dict.fromkeys(x for b in totals for x in b["refs"] if x in no_length),
            "Of unknown length, and not in the total to order (find %s)." % _spans([b.get("find") for b in totals]))
    add("quantity", "no-build-quantity", [], "How many harnesses to make is not part of the design: give it with the request.")
    for key, need, message in (
            ("length_tolerance", "tolerance", "No length tolerance is given: the drawing prints a default of its own."),
            ("workmanship", "workmanship", "No workmanship standard or class is given."),
            ("part_number", "part number", "The harness itself has none."),
            ("revision", "revision", "The design has no revision to quote for.")):
        if design.meta.get(key) in (None, ""):
            add(need, "no-" + key.replace("_", "-"), [], message)
    return out


def lacks(row: dict, what: str) -> str:
    """What a row of the bill of materials lacks, by the word in its ``missing``: a finished cable is ordered in a length,
    and of what comes by the length it is the quantity that is open."""
    return "part number" if what == "part" else "length" if row.get("finished") else "quantity"


def agreed(design):
    """A function that says of a row who confirmed that it is ordered with less, and why: a finished cable, or several
    alike of which each is confirmed. "" for every other row."""
    settled: dict = {}                      # by the ends of the cable
    for r in design.risks:
        if r["rule"] == INCOMPLETE_FINISHED:
            for end in design.finished[r["where"]]["ends"]:
                settled.setdefault(end, []).append(r.get("confirmed"))

    def of(row: dict) -> str:
        who = [c for ref in row.get("refs") or [] for c in settled.get(ref, [None])]
        return _who(who[0]) if row.get("finished") and who and all(who) else ""
    return of


def _who(confirmed: dict) -> str:
    return "%s: %s" % (confirmed["by"], confirmed["why"])


def _spans(numbers) -> str:
    """Numbers in few words: ``3, 5 to 9``."""
    out: list = []
    for n in sorted(n for n in numbers if isinstance(n, int)):
        if out and out[-1][1] == n - 1:
            out[-1][1] = n
        else:
            out.append([n, n])
    return ", ".join("%d" % a if a == b else "%d%s%d" % (a, ", " if b == a + 1 else " to ", b) for a, b in out)
