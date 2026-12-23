"""What a design changes against an earlier one, in the terms it is built and tested in: its wires, its
pins and its checks, each before and after, with the ids that every other table has.

:func:`changes` compares two designs by id. A wire is the same wire while its id is, a pin while its
connector and cavity are, a check while it is made between the same pins. Nothing is guessed: a wire
or connector given another id is one taken away and one added."""
from __future__ import annotations

from .assembly import _COMPARED, _same
from .design import Design
from .system import graph


def changes(before: dict, after: dict) -> dict:
    """``{before, after, connectors, wires, pins, tests}``: the two designs' names, and the rows that differ.

    A row of the first three says which item (``connector``, ``wire`` or ``pin``), its ``change``
    ("added", "removed" or "changed"), and for one that changed its ``fields`` and ``values``,
    ``[{field, before, after}]``. A pin's row lists the ``wires`` on it before or after. A row of
    ``tests`` is a check of the test table or its isolation rows: "added", "removed", "changed" (its
    net has another name), or "again" where the check is the same and a wire it goes through is not;
    ``wires`` are the wires it is about, so that each changed wire leads to the checks to make again."""
    old, new = Design(before), Design(after)
    wires = _rows("wire", {r["wire"]: r for r in old.cut_list()}, {r["wire"]: r for r in new.cut_list()}, _COMPARED,
                  lambda a, b: {k: (b or a)[k] for k in ("signal", "from", "to")})
    was, now = _pins(old), _pins(new)
    pins = _rows("pin", was["pins"], now["pins"], _PIN, lambda a, b: {
        "wires": list(dict.fromkeys((a or {}).get("wires", []) + (b or {}).get("wires", [])))})
    touched = {r["wire"] for r in wires}
    tests = []
    for key in list(now["tests"]) + [k for k in was["tests"] if k not in now["tests"]]:
        a, b = was["tests"].get(key), now["tests"].get(key)
        on = list(dict.fromkeys((a or {}).get("wires", []) + (b or {}).get("wires", [])))
        change = "added" if a is None else "removed" if b is None else "changed" if a["named"] != b["named"] else \
            "again" if touched & set(on) else ""
        if change:
            tests.append(dict({k: (b or a)[k] for k in ("net", "from", "to", "expect")}, change=change,
                              was=None if a is None else a["net"], wires=on))
    return {"before": _name(old), "after": _name(new),
            "connectors": _rows("connector", was["connectors"], now["connectors"], ("housing", "label", "pins", "meets"), lambda a, b: {}),
            "wires": wires, "pins": pins, "tests": tests}


_PIN = ("signal", "on", "to", "terminal", "seal", "plug", "board_pin", "board_net")


def _name(d: Design) -> dict:
    return {"name": d.name, "part_number": str(d.meta.get("part_number") or ""), "revision": str(d.meta.get("revision") or "")}


def _rows(what: str, before: dict, after: dict, fields, more) -> list:
    """The items that differ, those of ``after`` in their order and then those only in ``before``."""
    out = []
    for key in list(after) + [k for k in before if k not in after]:
        a, b = before.get(key), after.get(key)
        differ = [f for f in fields if not _same((a or {}).get(f), (b or {}).get(f))]
        if a is not None and b is not None and not differ:
            continue
        both = a is not None and b is not None
        out.append(dict({what: key, "change": "added" if a is None else "removed" if b is None else "changed",
                         "fields": differ if both else [],
                         "values": [{"field": f, "before": a[f], "after": b[f]} for f in differ] if both else []}, **more(a, b)))
    return out


def _pins(d: Design) -> dict:
    """What each connector and pin is, and each check with its wires. A net nobody named goes by
    ``net-3``, a number that moves as wires are added: such a name is not compared."""
    g = graph(d)
    names = {i["id"]: "%s %s" % (dev["name"], i["ref"] or i["id"]) for dev in g["devices"] for i in dev["interfaces"]}
    named = {n["name"]: ", ".join(n["signals"]) or (n["name"] if n["shields"] else "") for n in g["nets"]}
    nodes = {n["id"]: n for n in g["nodes"]}
    far = {}
    for e in g["edges"]:
        far.setdefault(e["from"], []).append(e["to"])
        far.setdefault(e["to"], []).append(e["from"])
    crimps, plugs = d.pin_terminals(), {p["at"]: p["plug"] for p in d.plugs()}
    meets = {c["id"]: names.get(c["interface"], "") for c in g["connectors"]}
    connectors, pins = {}, {}
    for cid, c in d.connectors.items():
        style = d.styles.get(str(c.get("style"))) or {}
        connectors[cid] = {"housing": " ".join(str(x) for x in (style.get("maker"), style.get("part") or style.get("model") or c.get("model")) if x),
                           "label": str(c.get("label") or ""), "pins": d.pincount(cid), "meets": meets.get(cid, "")}
        for pin in dict.fromkeys(list(d.pin_names(cid)) + d.populated()[cid]):
            key = "%s.%s" % (cid, pin)
            n, t = nodes.get(key) or {}, crimps.get(key) or {}
            on = list(n.get("wires") or []) + list(n.get("shields") or []) + list(n.get("mates") or [])
            pins[key] = {"signal": named.get(n.get("net"), ""), "on": ", ".join(on), "to": ", ".join(far.get(key, [])),
                         "terminal": t.get("part", ""), "seal": t.get("seal", ""), "plug": plugs.get(key, ""),
                         "board_pin": str((n.get("board_pin") or {}).get("pin") or ""), "board_net": str(n.get("board_net") or ""),
                         "wires": list(n.get("wires") or [])}
    of_net = {n["name"]: n["wires"] for n in g["nets"]}
    checks = g["tests"] + [dict(r, wires=list(of_net[r["net"]])) for r in d.isolation()]
    return {"connectors": connectors, "pins": pins,
            "tests": {(t["expect"], t["from"], t["to"]): dict(t, named=named.get(t["net"], "")) for t in checks}}
