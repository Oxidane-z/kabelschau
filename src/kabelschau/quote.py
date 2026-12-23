"""What a harness maker needs for a quote and the design does not say: lengths, gauges, part numbers,
quantities, tolerance. Read off what the checks (rules.py) and the bill of materials find, so there is one
judgement of each. It is a list to work through and stops nothing: whether the design may be made is
``Design.release()`` alone. On the last sheet of the drawing, and ``report()["missing_for_quote"]``.
"""
from __future__ import annotations

from .rules import INCOMPLETE_WIRE, NO_LENGTH

# what fits a pin has its number as the name of its row in the bill of materials
NUMBERED = ("terminal", "seal", "cavity plug", "plug")
MADE_HERE = ("splice",)                     # a joint, not something to order


def missing(design) -> list:
    """``[{need, code, where, message, confirmed}]``: ``need`` is what is missing (length, gauge, colour, part
    number, terminal, quantity, tolerance, workmanship, revision or wire), ``where`` the ids it is about, and
    ``confirmed`` who settled it otherwise and how, where a person confirmed the finding ("" if nobody did)."""
    out = []

    def add(need, code, where, message, confirmed=None):
        out.append({"need": need, "code": code, "where": [str(x) for x in where], "message": message,
                    "confirmed": "%s: %s" % (confirmed["by"], confirmed["why"]) if confirmed else ""})

    if design.dropped_wires:
        add("wire", "dropped-wire", design.dropped_wires, "Left out of every list and total because of errors in the design.")
    for r in design.risks:
        if r["rule"] == NO_LENGTH:
            add("length", NO_LENGTH, [r["where"]], "The run has no length: %s through it." % (
                "%d wires go" % len(r["wires"]) if len(r["wires"]) != 1 else "1 wire goes"), r.get("confirmed"))
        elif r["rule"] == INCOMPLETE_WIRE:
            for what in r["evidence"][0]["missing"]:
                add(what, INCOMPLETE_WIRE, r["wires"], "The wire%s no %s." % (" has" if len(r["wires"]) == 1 else "s have", what), r.get("confirmed"))

    reel = []                               # wire by gauge and colour, all of it without a number: said once
    for b in design.bom():
        if str(b.get("part") or "").strip() or b.get("kind") in NUMBERED + MADE_HERE:
            continue
        if b.get("kind") == "wire":
            reel.append(b)
        else:
            add("part number", "no-part-number", b.get("refs") or [], "%s has none (find %s)." % (str(b.get("item") or b.get("kind")), b.get("find")))
    if reel:
        add("part number", "no-part-number", [w for b in reel for w in b.get("refs") or []],
            "Wire is given by gauge and colour only (find %s): its type, insulation and rating are open." % _spans([b.get("find") for b in reel]))
    bare: dict = {}                         # of a housing with no number the terminal follows once it has one
    for pin, t in design.pin_terminals().items():
        cid = pin.rsplit(".", 1)[0]
        style = design.styles.get(str(design.connectors[cid].get("style"))) or {}
        if not t["part"] and style.get("part"):
            bare.setdefault((str(style["part"]), t["problem"]), []).append(pin)
    why = {"gauge": "none it lists takes the wire", "unknown": "it lists several, and the wire has no gauge to choose by"}
    for (part, problem), pins in bare.items():
        add("terminal", "no-terminal", pins, "No terminal is known for these pins of %s: %s." % (part, why.get(problem, "its model names none")))

    inside = set(design.prebuilt_wires())
    short = [r["wire"] for r in design.cut_list() if r["cut_mm"] is None and r["wire"] not in inside]
    if short:
        add("quantity", "open-quantity", short, "Of unknown length, so the totals of wire, cable and covering leave %s out." % ("it" if len(short) == 1 else "them"))
    add("quantity", "no-build-quantity", [], "How many harnesses to make is not part of the design: give it with the request.")
    for key, need, message in (
            ("length_tolerance", "tolerance", "No length tolerance is given: the drawing prints a default of its own."),
            ("workmanship", "workmanship", "No workmanship standard or class is given."),
            ("part_number", "part number", "The harness itself has none."),
            ("revision", "revision", "The design has no revision to quote for.")):
        if design.meta.get(key) in (None, ""):
            add(need, "no-" + key.replace("_", "-"), [], message)
    return out


def _spans(numbers) -> str:
    """Numbers in few words: ``3, 5 to 9``."""
    out: list = []
    for n in sorted(n for n in numbers if isinstance(n, int)):
        if out and out[-1][1] == n - 1:
            out[-1][1] = n
        else:
            out.append([n, n])
    return ", ".join("%d" % a if a == b else "%d%s%d" % (a, ", " if b == a + 1 else " to ", b) for a, b in out)
