"""A problem of a design as the report lists it, and what it says besides its message: what a person has to give for it
to be settled (``needs``), which problems come of one lack (``cause``), and whether it keeps the design from being made
(``blocks``). An interface groups the problems and leads to the field by these; it reads nothing out of a message.
docs/format-v2.md, "What a problem says", has what may be relied on.

    need(kind, id, field)      one field of one item that has to be given
    needs(design, finding)     what a finding of the rules needs
    causes(problems, place)    which problems have one cause, and what it is called
    settle(design)             the problems of a design with all of it

design.py and the checks import this module, and it imports none of them.
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace

# what a finding of the rules carries in a report, besides its level, code, where and message
_FINDING = ("rule", "severity", "wires", "refs", "endpoints", "evidence", "fingerprint", "net", "nets", "path")


@dataclass(frozen=True)
class Issue:
    level: str      # "error" | "warning"
    code: str       # stable machine-readable id, e.g. "no-route", "bad-endpoint"
    where: str      # the id of the offending item ("" when it has none)
    message: str
    item: dict = field(default=None, compare=False, repr=False)    # what a rule found, or a void confirmation of it
    needs: list = field(default=(), compare=False, repr=False)     # what a person has to give (need), where something is missing
    cause: str = field(default="", compare=False, repr=False)      # one for all that come of the same lack (causes)

    @property
    def blocks(self) -> bool:
        """Whether it keeps the design from being made, as findings.release says it: an error in the design itself, or
        a finding. A finding that a person confirmed is no problem any more, so each one listed is still open."""
        return self.level == "error" if self.item is None else bool(self.item.get("severity"))

    def row(self) -> dict:
        """The problem as the report has it."""
        return dict({"level": self.level, "code": self.code, "where": self.where, "message": self.message, "blocks": self.blocks},
                    **{k: v for k, v in (self.item or {}).items() if k in _FINDING},
                    **({"cause": self.cause, "needs": list(self.needs)} if self.needs else {}))

    def __str__(self) -> str:
        rule = " (rule %s)" % self.item["rule"] if self.item and self.item.get("severity") else ""
        return "%s: %s%s%s" % (self.level, ("[%s] " % self.where) if self.where else "", self.message, rule)


def issue(code: str, message: str, where: str = "", level: str = "warning", refs=()) -> dict:
    """A problem that is not of a design's own, as plain data: of a board that was read, or of what was asked."""
    return {"level": level, "code": code, "where": where, "message": message, "refs": list(refs)}


def refused(code: str, message: str) -> dict:
    """The answer where nothing was made of what was asked."""
    return {"document": None, "issues": [issue(code, message, level="error")]}


# ---- what a problem needs --------------------------------------------------------------------------------

def need(kind: str, iid, field: str) -> dict:
    """A field of an item that has to be given, or given otherwise. ``kind`` is the item's section of the format in the
    singular (``wire``, ``segment``, ``finished_cable``), ``pin`` for what is declared about a pin, or ``design`` for
    the top of the file. An item without an id is named by its place (``parts[0]``), and one whose id is what is missing
    by ""."""
    return {"kind": kind, "id": str(iid), "field": field}


def needs(design, r: dict) -> list:
    """What finding ``r`` of the rules needs, [] where nothing is missing. One about a terminal or a coax says it itself
    (terminals.py, coax.py); of the others it is read off what was found. None of it is in the evidence or in the fingerprint."""
    if "needs" in r:
        return r["needs"]
    rule, said = r["rule"], r["evidence"]
    read = _READ.get(rule)
    return read(design, r, said) if read else []


def _incomplete_wire(design, r, said):
    """Of a coax it is the cable that lacks something."""
    if said[0]["missing"] == ["type"]:
        return [need("cable", i, "type") for i in dict.fromkeys(str(w["cable"]) for w in design.wires if w["id"] in r["wires"])]
    fields = [{"gauge": "awg", "colour": "color"}[k] for k in said[0]["missing"]]
    return [need("wire", w, f) for w in r["wires"] for f in fields]


def _bend_estimate(design, r, said):
    """A cable is bent as a whole, so its cores are not asked."""
    wires = {w["id"]: w for w in design.wires}
    held = {}
    for i in r["wires"]:
        cable = str(wires[i].get("cable") or "")
        held.update({("cable", cable): design.cables[cable]} if cable in design.cables else {("wire", i): wires[i]})
    return [need(kind, i, "min_bend_mm") for (kind, i), it in held.items() if it.get("min_bend_mm") in (None, "")]


def _domain_mismatch(design, r, said):
    """The voltages that are not declared, to compare instead of the names. Of a pull-up, the first pin, it is the
    voltage it pulls up to."""
    pull = "a pull-up to domain" in r["message"]
    return [need("pin", e["at"], "pull_up" if pull and not n else "volts") for n, e in enumerate(said) if (pull and not n) or not e["volts"]]


def _unmated(design, r, said):
    """By the reasons mating.mating goes through: the housing, what the housing mates, or the part on the board. A
    housing that is known not to mate is to be another one."""
    ev = said[0]
    housing, have = ev["housing"], design.pincount(ev["connector"])
    if housing.get("id") and (not ev["pins"] or not have or ev["pins"] == have):
        if not housing["mates"]:
            return [need("style", housing["id"], "mates")]
        if not ev["part"] and not ev["footprint"]:
            return [need("interface", ev["interface"], "part")]
    return [need("connector", ev["connector"], "style")]


_READ = {
    "no-length": lambda design, r, said: [need("segment", r["where"], "length_mm")],
    "incomplete-wire": _incomplete_wire,
    "incomplete-finished": lambda design, r, said: [need("finished_cable", r["where"], k) for k in ("part", "length_mm") if not said[0][k]],
    "bend-estimate": _bend_estimate,
    "unbound-pin": lambda design, r, said: [need("binding", said[0]["interface"], "pins")],
    "mating-unverified": _unmated,
    # of connectors mated as a whole, which is about no net: which pin meets which. Of a net the names contradict.
    "net-mismatch": lambda design, r, said: [] if "net" in r else [need("mate", "-".join(r["refs"][:2]), "pins")],
    "no-pull-up": lambda design, r, said: [need("pin", e["at"], "pull_up") for e in said],
    "domain-mismatch": _domain_mismatch,
}


# ---- which problems have one cause -----------------------------------------------------------------------

# the word in a cause for the fields whose name does not say it. A gauge and a cross-section are one thing said two ways
_WORD = {"awg": "size", "mm2": "size", "length_mm": "length", "od_mm": "diameter", "from_terminal": "terminal", "to_terminal": "terminal"}


def called(n: dict) -> str:
    """What the cause is called whose first need is ``n``: ``wire-size:W1``, ``wire-terminal:W1.from``."""
    end = "." + n["field"].split("_")[0] if n["field"].endswith("_terminal") else ""
    return "%s-%s:%s%s" % (n["kind"], _WORD.get(n["field"], n["field"]), n["id"], end)


def causes(problems: list, place: dict) -> list:
    """The cause of each of ``problems``, ``[(needs, also)]``, and "" for one that needs nothing. Problems that need the
    same thing have one cause, and so have those joined by a third that needs what each of them does: the finding that
    four wires have no gauge joins the pins that wait for the gauge of one. So what one cause needs, no other does.
    ``also`` is something more that problems have in common, "" for nothing.

    A cause is called after the first thing it needs: the first in the file by ``place``, ``{(kind, id): number}``, else
    in the order the problems come."""
    up: dict = {}

    def top(x):
        up.setdefault(x, x)
        while up[x] != x:
            up[x] = up[up[x]]
            x = up[x]
        return x

    names, order = [[called(n) for n in needs] for needs, _also in problems], {}
    for mine, (needs, also) in zip(names, problems):
        for name, n in zip(mine, needs):
            order.setdefault(name, (place.get((n["kind"], n["id"]), -1), len(order)))
        for name in mine[1:] + ([also] if also and mine else []):
            up[top(name)] = top(mine[0])
    first: dict = {}
    for name in sorted(order, key=order.get):
        first.setdefault(top(name), name)
    return [first[top(mine[0])] if mine else "" for mine in names]


def settle(design) -> list:
    """The problems of a design, each with what it needs and its cause. A confirmed finding is no problem, but still
    says what belongs together: that four wires have no gauge is one cause of what is left, confirmed or not."""
    said = [i.needs or (needs(design, i.item) if i.item and i.item.get("severity") else
                        [need(i.where[:-1], "", "id")] if i.code == "missing-id" else [])       # where it is, is the section
            for i in design.issues]
    confirmed = [(needs(design, r), "") for r in design.risks if r.get("confirmed")]
    place = {(kind, it["id"]): n for kind, items in (("wire", design.wires), ("segment", design.segments)) for n, it in enumerate(items)}
    named = causes([(n, i.cause) for n, i in zip(said, design.issues)] + confirmed, place)
    return [replace(i, needs=n, cause=cause) if n else i for i, n, cause in zip(design.issues, said, named)]
