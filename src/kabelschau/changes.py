"""What a new revision changed against the release it was made from: the wires, the continuity tests and
everything else that decides what is made.

:func:`difference` compares two designs and gives plain data. The wires are compared as the comparison
of split projects does (assembly.changed_rows) and the board pins they meet are named as the update of
a board names them (kicad.py); added here are the ends' seals and strip lengths, the shields, the tests,
the bill of materials, and every other field two designs with different fingerprints differ in, so
that a difference is never without a row that says it. :func:`changes` is the same comparison with what
each pin was and is, and the isolation checks, for the list of changes in a manufacturing package.
"""
from __future__ import annotations

from .assembly import _COMPARED, _same, changed_rows
from .calc import loads
from .checks import _graph, board_pin
from .design import Design
from .kicad import _words
from .mating import _on
from .standing import made

_KEYS = ("id", "interface", "pin", "part", "item", "name", "file")      # what an item of a list is known by, the first it has


def _keyed(items: list) -> dict:
    """The items of a list of mappings by what each is known by: its id, or what stands for one."""
    out: dict = {}
    for i, it in enumerate(items, 1):
        key = "%s-%s" % (it["from"], it["to"]) if "from" in it and "to" in it and "id" not in it else next(
            (str(it[k]) for k in _KEYS if it.get(k) not in (None, "")), "#%d" % i)
        out[key if key not in out else "%s #%d" % (key, i)] = it
    return out


def _rows(*values) -> bool:
    """Whether these are lists of mappings (None: no list), to be compared item by item."""
    return any(values) and all(v is None or isinstance(v, list) and all(isinstance(x, dict) for x in v) for v in values)


def _leaves(old, new, path: str = ""):
    """Each value that is not the same in both, ``{field, before, after}``, named by the way to it:
    ``interfaces.fc-J1.pins.2.net``."""
    if _rows(old, new):
        old, new = _keyed(old or []), _keyed(new or [])
    if isinstance(old or {}, dict) and isinstance(new or {}, dict) and (old or new):
        old, new = old or {}, new or {}
        for k in list(old) + [k for k in new if k not in old]:
            yield from _leaves(old.get(k), new.get(k), "%s.%s" % (path, k) if path else k)
    elif old != new:
        yield {"field": path, "before": old, "after": new}


def _meets(design, at: str, nodes: dict) -> str:
    """The board pin a harness pin meets and its net as recorded: ``J1 pin 2 of fc, /I2C_SDA``, or ""."""
    found = board_pin(design, at, nodes)
    return "" if found is None else "%s pin %s of %s, %s" % (found["ref"], found["pin"], found["device"], _words(found["record"]))


def _conductors(design, doc: dict) -> dict:
    """What there is to make of each wire, by its id: its row of the cut list, the board pin, seal and
    strip length at each end, and its other fields as written. A shield terminated at one end has a row
    of its own (``W1.s``)."""
    nodes = _graph(design)[1]
    written = {str(w["id"]): w for w in made(doc).get("wires") or []}
    out = {}
    for w, cut in zip(design.wires, design.cut_list()):
        row = {k: cut[k] for k in _COMPARED}
        for side in ("from", "to"):
            row[side + "_board"] = _meets(design, w["_" + side]["key"], nodes)
        row.update({k: v for k, v in (written.get(w["id"]) or {}).items() if k not in row and k != "id"})
        out[w["id"]] = row
    for e in design.ends():
        if e["end"] == "shield":
            out[e["wire"]] = {"from": e["at"], "to": "", "signal": e["signal"], "cut_mm": None, "from_terminal": e["terminal"],
                              "from_board": _meets(design, e["at"], nodes)}
        side = "from" if e["end"] == "shield" else e["end"]
        out[e["wire"]].update({side + "_seal": e["seal"], side + "_strip_mm": e["strip_mm"]})
    return out


def _touched(design, section: str, key: str) -> list:
    """The wires of a design that something named in a section holds, joins or carries."""
    if section == "connectors":
        return _on(design, key)
    if section == "bindings":
        return [w for b in design.bindings if b["interface"] == key for w in _on(design, b["connector"])]
    if section == "styles":
        return [w for cid, c in design.connectors.items() if str(c.get("style")) == key for w in _on(design, cid)]
    if section == "segments":
        return design.segment_load().get(key, [])
    if section == "cables":
        return [w["id"] for w in design.wires if str(w.get("cable") or "") == key]
    if section == "twists":
        return design.twists.get(key, {}).get("wires", [])
    if section == "finished_cables":
        return [w for a in design.assemblies() if a["id"] == key for w in a["wires"]]
    if section == "splices":
        return [w["id"] for w in design.wires if key in (w["_from"]["splice"], w["_to"]["splice"])]
    if section == "loose_ends":
        return [w["id"] for w in design.wires if key in (w["_from"].get("loose"), w["_to"].get("loose"))]
    if section == "labels":
        return [w["id"] for w in design.wires for l in design.label_defs
                if l["id"] == key and str(l.get("where")).rsplit(".", 1)[0] == w["id"]]
    if section == "loads":
        return sorted({x["wire"] for r in loads(design) if r["id"] == key for x in r["wires"]})
    return []


def _items(old, new, before: dict, after: dict) -> list:
    """What differs besides the wires: ``{section, id, change, values, wires}``, ``id`` "" for a section
    that is not a list (meta, name, allowance), ``values`` each field that differs and ``wires`` those it
    touches."""
    out = []
    for section in list(after) + [k for k in before if k not in after]:
        a, b = before.get(section), after.get(section)
        if section == "wires" or a == b:
            continue
        if not _rows(a, b):
            out.append({"section": section, "id": "", "change": "changed", "wires": [],
                        "values": [dict(v, field=v["field"] or section) for v in _leaves(a, b)]})
            continue
        a, b = _keyed(a or []), _keyed(b or [])
        keys = list(b) + [k for k in a if k not in b]
        for key in keys:
            if a.get(key) == b.get(key):
                continue
            wires = [w for w in _touched(new, section, key)]
            wires += [w for w in _touched(old, section, key) if w not in wires]
            both = key in a and key in b
            out.append({"section": section, "id": key, "change": "changed" if both else "added" if key in b else "removed",
                        "values": list(_leaves(a[key], b[key])) if both else [], "wires": wires})
        if all(a.get(k) == b.get(k) for k in keys):
            out.append({"section": section, "id": "", "change": "reordered", "values": [], "wires": []})
    return out


def _tests(old, new, touched: set, rows=lambda design: design.system()["tests"]) -> list:
    """The continuity tests (or other checks, given as ``rows``) to look at again: ``added``, ``removed``, or ``repeat`` for one that is as it was
    but goes through a wire that is not. Each is a row of the test table with the ``wires`` it proves."""
    def table(design):
        return {(tuple(sorted((t["from"], t["to"]))), t["expect"]): t for t in rows(design)}
    before, after = table(old), table(new)
    out = [dict(t, change="added" if key not in before else "repeat") for key, t in after.items()
           if key not in before or touched & set(t["wires"])]
    return out + [dict(t, change="removed") for key, t in before.items() if key not in after]


def _bom(old, new) -> list:
    """The rows of the bill of materials whose quantity is not the same: ``{kind, item, maker, part, unit,
    note, before, after}``, 0 where there is no such row."""
    keys = ("kind", "item", "maker", "part", "unit", "note")
    a, b = ({tuple(r[k] for k in keys): r["qty"] for r in d.bom()} for d in (old, new))
    return [dict(zip(keys, k), before=a.get(k, 0), after=b.get(k, 0))
            for k in list(b) + [k for k in a if k not in b] if a.get(k, 0) != b.get(k, 0)]


def difference(parent: dict, doc: dict) -> dict:
    """What ``doc`` changed against ``parent``, the design of the release it was made from: ``{name, before,
    after, same, wires, tests, items, bom, before_mm, after_mm, issues}``.

    * ``before`` and ``after``: ``{revision, fingerprint}`` of each; ``same`` when nothing that decides
      what is made differs (``wires``, ``tests``, ``items`` and ``bom`` are then empty).
    * ``wires``: ``{wire, change, fields, values, signal, from, to, before_mm, after_mm}``, one row per wire
      or shield end that differs, matched by id. ``fields`` are columns of the cut list, or ``from_board``
      (the board pin that end meets, and its net), ``from_seal``, ``from_strip_mm``, the same for ``to``,
      and any other field of the wire.
    * ``tests``: the rows of the test table to do again, with ``change`` and ``wires`` (see :func:`_tests`).
    * ``items``: everything else that differs, section by section, with the ``wires`` it touches.
    * ``bom``: the rows of the bill of materials whose quantity differs.
    * ``issues``: ``partial-difference`` where one of the two has errors: what they touch is not compared."""
    old, new = Design(parent), Design(doc)
    a, b = _conductors(old, parent), _conductors(new, doc)
    fields = list(_COMPARED) + sorted({k for r in list(a.values()) + list(b.values()) for k in r} - set(_COMPARED))
    wires = [dict({"wire": key}, **row) for key, row in changed_rows(a, b, list(b) + [k for k in a if k not in b], fields)]
    items = _items(old, new, made(parent), made(doc))
    if not wires and not items and old.fingerprint != new.fingerprint:
        items.append({"section": "wires", "id": "", "change": "reordered", "values": [], "wires": []})
    # a wire labelled or loaded otherwise is still the wire that was tested
    touched = {w["wire"] for w in wires} | {w for i in items if i["section"] not in ("labels", "loads") for w in i["wires"]}
    issues = [{"level": "warning", "code": "partial-difference", "where": "", "refs": sorted({i.where for i in d.faults if i.where}),
               "message": "Revision %s has %d error%s: what %s is not compared." % (
                   d.meta.get("revision") or "(none)", len(d.faults), "" if len(d.faults) == 1 else "s",
                   "it touches" if len(d.faults) == 1 else "they touch")} for d in (old, new) if d.faults]

    def total(rows):
        return round(sum(r["cut_mm"] or 0 for r in rows.values()), 4)

    return {"name": new.name, "before": {"revision": str(old.meta.get("revision") or ""), "fingerprint": old.fingerprint},
            "after": {"revision": str(new.meta.get("revision") or ""), "fingerprint": new.fingerprint},
            "same": old.fingerprint == new.fingerprint, "wires": wires, "tests": _tests(old, new, touched), "items": items,
            "bom": _bom(old, new), "before_mm": total(a), "after_mm": total(b), "issues": issues}


_PIN = ("signal", "on", "to", "terminal", "seal", "plug", "board_pin", "board_net")


def _pins(d) -> dict:
    """What each pin is, by its id. A net nobody named goes by ``net-3``, a number that moves as wires are
    added: such a name is not compared."""
    g = d.system()
    named = {n["name"]: ", ".join(n["signals"]) or (n["name"] if n["shields"] else "") for n in g["nets"]}
    nodes = {n["id"]: n for n in g["nodes"]}
    far = {}
    for e in g["edges"]:
        far.setdefault(e["from"], []).append(e["to"])
        far.setdefault(e["to"], []).append(e["from"])
    crimps, plugs = d.pin_terminals(), {p["at"]: p["plug"] for p in d.plugs()}
    pins = {}
    for cid in d.connectors:
        for pin in dict.fromkeys(list(d.pin_names(cid)) + d.populated()[cid]):
            key = "%s.%s" % (cid, pin)
            n, t = nodes.get(key) or {}, crimps.get(key) or {}
            on = list(n.get("wires") or []) + list(n.get("shields") or []) + list(n.get("mates") or [])
            pins[key] = {"signal": named.get(n.get("net"), ""), "on": ", ".join(on), "to": ", ".join(far.get(key, [])),
                         "terminal": t.get("part", ""), "seal": t.get("seal", ""), "plug": plugs.get(key, ""),
                         "board_pin": str((n.get("board_pin") or {}).get("pin") or ""), "board_net": str(n.get("board_net") or ""),
                         "wires": list(n.get("wires") or [])}
    return pins


def _isolation(d) -> list:
    """The isolation rows of a design with the wires of the net each is about."""
    on = {n["name"]: n["wires"] for n in d.system()["nets"]}
    return [dict(r, wires=list(on.get(r["net"], []))) for r in d.isolation()]


def changes(before: dict, after: dict) -> dict:
    """:func:`difference` with, besides, ``pins``: ``{pin, change, fields, values, wires}`` for each pin
    that is not what it was (its signal, what is ``on`` it, where that leads ``to``, its terminal, seal
    or plug, and the board pin it meets), with the ``wires`` on it before or after. ``tests`` has the
    isolation checks as well, and ``before`` and ``after`` the ``name`` and ``part_number`` of each."""
    out, old, new = difference(before, after), Design(before), Design(after)
    was, now = _pins(old), _pins(new)
    pins = []
    for key in list(now) + [k for k in was if k not in now]:
        a, b = was.get(key), now.get(key)
        differ = [f for f in _PIN if a and b and not _same(a[f], b[f])]
        if differ or not a or not b:
            pins.append({"pin": key, "change": "added" if not a else "removed" if not b else "changed", "fields": differ,
                         "values": [{"field": f, "before": a[f], "after": b[f]} for f in differ],
                         "wires": list(dict.fromkeys((a or {}).get("wires", []) + (b or {}).get("wires", [])))})
    touched = {w for p in pins for w in p["wires"]} | {w["wire"] for w in out["wires"]}
    for side, d in (("before", old), ("after", new)):
        out[side] = dict(out[side], name=d.name, part_number=str(d.meta.get("part_number") or ""))
    return dict(out, pins=pins, tests=out["tests"] + _tests(old, new, touched, _isolation))
