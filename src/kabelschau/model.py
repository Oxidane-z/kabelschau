"""The harness model: cables -> wiring networks -> a pin-level ``pinout`` the renderer draws.

A *cable* is a plain dict (see README for the input format)::

    {"id": "K03", "from": {"system": "EPS", "connector": "Picolock 4c", "cref": "c-1"},
     "to": {"system": "OBC"}, "length_mm": 120, "awg": 28,
     "wires": [{"from_pin": 1, "to_pin": 2, "color": "RD", "label": "5V"}]}

Connector identity is DEFAULT-UNIQUE: each cable end is its own connector unless several ends share
the same ``cref`` (see :func:`cref_of`). Nothing merges by name or model, so a missing ``cref`` can
only ever produce one-connector-per-endpoint, never a wrong merge.
"""
from __future__ import annotations

import re


def slug(s: str) -> str:
    """A filesystem-safe stem for a network name."""
    return re.sub(r"[^A-Za-z0-9]+", "_", (s or "?")).strip("_") or "X"


def _pin_int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return v


def _pin_sort(p):
    iv = _pin_int(p)
    return (0, iv) if isinstance(iv, int) else (1, str(p))


def _safe_name(s: str) -> str:
    """Strip designator-hostile punctuation ('.', '--', arrows) from a connector display name."""
    if not s:
        return s
    s = s.replace(".", "").replace("-->", "->").replace("<--", "<-").replace("--", "-")
    return s.strip() or "?"


def _endpoint_key(ep: dict) -> str:
    """The name that groups cable ends into a wiring network: the endpoint's ``system``, else its
    ``node`` (anything after a '#' instance suffix is ignored), else '?'."""
    name = (ep.get("system") or "").strip()
    if name:
        return name
    node = ep.get("node")
    return node.split("#", 1)[0] if isinstance(node, str) and node else "?"


def cref_of(cable: dict, side: str) -> str:
    """The connector identity of one cable end: the endpoint's ``cref`` if set, else a deterministic
    per-endpoint seed ``c-<cableId>-<side>``. A shared ``cref`` is the ONLY way two cable ends land
    on the same connector."""
    ep = cable.get(side) or {}
    cref = ep.get("cref")
    if cref:
        return str(cref)
    return "c-%s-%s" % (cable.get("id", "?"), side)


def networks(cables: list) -> dict:
    """Partition cables into independent wiring networks (union-find over shared endpoint names).
    Returns ``{name: [cable, ...]}``; a network is named after its busiest endpoint (the hub)."""
    parent: dict[str, str] = {}

    def find(x):
        parent.setdefault(x, x)
        root = x
        while parent[root] != root:
            root = parent[root]
        while parent[x] != root:
            parent[x], x = root, parent[x]
        return root

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    deg: dict[str, int] = {}
    for c in cables:
        fk, tk = _endpoint_key(c.get("from", {}) or {}), _endpoint_key(c.get("to", {}) or {})
        union(fk, tk)
        deg[fk] = deg.get(fk, 0) + 1
        deg[tk] = deg.get(tk, 0) + 1

    by_root: dict[str, list] = {}
    for c in cables:
        by_root.setdefault(find(_endpoint_key(c.get("from", {}) or {})), []).append(c)

    out: dict[str, list] = {}
    for root, cabs in by_root.items():
        hub = max((k for k in deg if find(k) == root), key=lambda k: deg[k], default=root)
        name, i = hub, 1
        while name in out:                     # unique-ify name collisions so no network is lost
            i += 1
            name = "%s #%d" % (hub, i)
        out[name] = cabs
    return out


def aggregate_pinout(cables: list, title: str, conn_defs: dict | None = None,
                     styles: dict | None = None) -> dict:
    """Project a cable set into ``{harness, connectors: [...], links: [...]}``.

    ``conn_defs`` maps a connector id (a ``cref``) to its definition (``designator``, ``style_ref``,
    plus any extra fields). ``styles`` maps a style id to ``{model, pincount, housing_photo,
    socket_photo}``; a connector whose definition has ``style_ref`` takes its model, a pin-count
    floor and its reference photos from that style."""
    conn_defs = conn_defs or {}
    styles = styles or {}
    instances: dict = {}
    order: list = []

    def inst(cref: str, ep: dict) -> dict:
        it = instances.get(cref)
        if it is None:
            it = instances[cref] = {
                "cref": cref, "def": conn_defs.get(cref) or {},
                "system": (ep.get("system") or "").strip(),
                "models": set(), "pins": {}, "_auto": 0,
            }
            order.append(cref)
        if ep.get("connector"):
            it["models"].add(ep["connector"])
        return it

    def assign_pin(it: dict, pin, sig: str) -> str:
        if pin in (None, ""):
            n = it["_auto"] + 1
            while str(n) in it["pins"]:           # respect any explicit pins already taken
                n += 1
            it["_auto"] = n
            pin = n
        pin = str(pin)
        slot = it["pins"].setdefault(pin, {"signal": ""})
        if sig and not slot["signal"]:
            slot["signal"] = sig
        return pin

    links: list = []
    for c in cables:
        frm, to = c.get("from") or {}, c.get("to") or {}
        fcref, tcref = cref_of(c, "from"), cref_of(c, "to")
        fi, ti = inst(fcref, frm), inst(tcref, to)
        sig = (c.get("signal") or "").strip()
        cwires = c.get("wires") or [{}]           # synthesise ONE conductor when none authored
        lwires = []
        for idx, w in enumerate(cwires, 1):
            wlabel = (w.get("label") or "").strip()
            wsig = wlabel or sig
            fp = assign_pin(fi, w.get("from_pin"), wsig)
            tp = assign_pin(ti, w.get("to_pin"), wsig)
            lwires.append({"idx": idx, "from_pin": fp, "to_pin": tp,
                           "color": (w.get("color") or "").strip(), "label": wlabel})
        links.append({"cable": c, "from_cref": fcref, "to_cref": tcref, "wires": lwires})

    # display names, unique: the definition's designator wins, else the system name; collisions
    # (default-unique -> many endpoints share a system) get a trailing ordinal.
    used: set = set()
    for cref in order:
        it = instances[cref]
        name = _safe_name((it["def"].get("designator") or "").strip() or it["system"] or "?")
        base, i = name, 1
        while name in used:
            i += 1
            name = "%s %d" % (base, i)
        used.add(name)
        it["name"] = name

    connectors: list = []
    for cref in order:
        it = instances[cref]
        defd = it["def"] or {}
        fields = {k: v for k, v in defd.items() if k not in ("id", "designator", "style_ref")}
        style = styles.get(defd.get("style_ref")) if defd.get("style_ref") else None
        plist, maxpin = [], 0
        for pnum, pdata in sorted(it["pins"].items(), key=lambda kv: _pin_sort(kv[0])):
            plist.append({"pin": pnum, "signal": pdata["signal"]})
            iv = _pin_int(pnum)
            if isinstance(iv, int):
                maxpin = max(maxpin, iv)
        style_floor = int(style.get("pincount") or 0) if style else 0
        model = (style.get("model") if style and style.get("model") else None) \
            or " / ".join(sorted(it["models"])) or "connector"
        conn = {
            "name": it["name"], "cref": cref,
            "model": model,
            "pincount": max(len(plist), maxpin, style_floor, 1),
            "pins": plist, "fields": fields,
        }
        if style and style.get("housing_photo"):
            conn["housing_photo"] = style["housing_photo"]
        if style and style.get("socket_photo"):
            conn["socket_photo"] = style["socket_photo"]
        connectors.append(conn)

    return {
        "harness": title,
        "connectors": connectors,
        "links": links,
        "_stats": {
            "connectors": len(connectors),
            "multi_pin": sum(1 for c in connectors if c["pincount"] > 1),
            "cables": len(links),
        },
    }
