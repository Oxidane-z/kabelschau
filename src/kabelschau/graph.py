"""One connectivity graph of a design: the boards, the harness between them, and what joins what.

Derived, never authored. The design already says everything it holds once: which board connector each
harness connector mates (``bindings``), what the board said about each of its pins (``devices``), and
which harness pins and splices each wire joins (``wires``, ``splices``). This puts those together, so
that the system, the harness and its manufacturing tables are views of one thing:

    graph(design)          the graph of a Design, as a dictionary (system.connectivity: of one that is a dictionary itself)
    core(design)           its devices, connectors, nodes, edges and nets alone, worked out once per
                           check: the electrical rules (checks.py, erc.py) read wire ends to board pins here
    path(graph, a, b)      the nodes and wires between two nodes of the graph, or why there are none

``design`` is read here and never made: the rules a Design is checked by as it is made need its graph, so nothing here
imports design.py or a rule.

The graph is ``{devices, connectors, nodes, edges, copper, nets, tests, links, networks, issues}``:

- ``devices``: the boards, ``{id, name, board, instances, interfaces: [{id, ref, connector, pins}],
  connectors}``. ``board`` names the board design by its files; devices that share it are physical
  boards of one design (``instances``, in file order, itself included).
- ``connectors``: every harness connector, ``{id, device, interface, network}``; ``device`` and
  ``interface`` are None for a connector that mates no board connector.
- ``nodes``: each harness pin that holds a wire or the end of a shield, is mated pin to pin, or meets a
  board pin, each splice, and each loose end. ``{id, kind: "pin" | "splice" | "loose", connector, pin, device, interface,
  board_pin, board_net, splice, at, network, net, wires, shields, mates}``. ``id`` is the pin as wire ends name it (``fc-J1.1``) or the splice's id,
  or the loose end's, which has no connector, pin or device: an end with no pin, and no fault.
  ``board_pin`` is the board pin it meets as the design recorded it, every key kept (``pin``, ``net``,
  ``nc``, ``nets``, ``function``, ``type``, and whatever else the record holds); ``board_net`` is its
  net's name. ``net`` is the name of the harness net it is on (as in ``Design.nets()`` and the test
  table), None for a pin in no net. ``pin`` is its cavity (``Design.cavity``): a pin its housing names
  ``T`` is ``K.T`` however a wire end writes it. ``shields`` are the shields terminated on it at one
  end only (``W1.s``, from ``shield_ends``), held as a wire end is but joining nothing else; ``mates``
  the edges of kind ``mate`` at it.
- ``edges``: ``{id, kind, from, to, route, length_mm, cable, signal, network, net}``. Of ``kind``
  ``wire``, one per wire: it joins node ``from`` to node ``to`` and runs through the segments in
  ``route``. Of ``kind`` ``mate``, one per pair of pins mated pin to pin (``mates``), with no wire:
  ``id`` is ``from=to``, ``route``, ``length_mm``, ``cable`` and ``signal`` are None, and ``mate``
  (``X2-X3``) and ``direction`` say which mate it is. Connectors mated as a whole join no pins, so
  they make no edge.
- ``copper``: the edges of kind ``board``, kept apart from ``edges`` because they are no part of the
  harness: ``{id, kind: "board", device, net, nodes}``, the two or more harness pins that meet one net
  of one board, which that board's own copper joins. The nets, links, tests and paths here are the
  harness alone and do not follow them; the electrical rules do (erc.py), and ``path(..., through=True)``.
  A pin is left out where its net is not known for certain (none, several, ``nc``, a KiCad
  ``unconnected-(`` name or ``no_connect`` type, a pin declared ``nc``), and so is every pin of a
  connector the board does not fit, which the harness cannot touch.
- ``nets``: the groups of nodes the wires and mates join, named as ``Design.nets()`` names them (a net
  through a mate is one net, which the rules check as one), with every node, pin, splice, loose end, wire
  and mate in them, the shields terminated in them, the devices they reach and the board pins they meet. ``erc``, for a
  design with boards or declared pins, is the electrical rules' verdict on the net (``checks.states``):
  ``{state, rules, missing, unchecked, through}``.
- ``tests``: the test table (``Design.test_table()``), each check with the ``wires`` it goes through
  (a check through a mate goes through it too; ``path`` names it).
- ``links``: what joins two places of the system, a place being a device or a harness connector that
  mates no board: ``{id, between: [place, place], interfaces, connectors, nets, wires}``, each place
  ``{"device": id}`` or ``{"connector": id}``. ``wires`` are those on the way from one to the other,
  ``mates`` the mates on the way (two connectors mated pin to pin are joined with no wire).
- ``networks``: the system networks the segments are labelled with (``network``), as a split makes
  projects of them: ``{name, segments, nodes, connectors, splices, wires, devices}``.
- ``issues``: ``[{level, code, where, message, refs}]``. ``partial-graph`` when the design has errors of
  its own (not what the electrical rules found): what they touch is not in the graph.

Nothing here reads a net's name as a promise about voltage or direction, and board nets of the same
name on two boards are never joined, two physical boards of one design among them: two pins are on one
net only where wires and splices join them.
"""
from __future__ import annotations

from collections import deque

from .boards import dnp_state
from .problems import issue as _issue


def _files(dev: dict) -> str:
    """The board design a device is, by the files it was read from."""
    files = []
    for s in [dev.get("source") or {}] + list(dev.get("sources") or []):
        if isinstance(s, dict) and s.get("file") not in (None, "") and str(s["file"]) not in files:
            files.append(str(s["file"]))
    return " + ".join(sorted(files))


def graph(design) -> dict:
    """The connectivity graph of a design (see the module's documentation for its shape)."""
    issues = []
    if design.faults:
        issues.append(_issue("partial-graph", "The design has %d error(s); the wires, connectors and bindings they "
                             "touch are left out of the graph." % len(design.faults),
                             refs=sorted({i.where for i in design.faults if i.where})))
    c = core(design)
    states = getattr(design, "erc", None) or {}
    out = {"devices": c["devices"], "connectors": c["connectors"], "nodes": c["nodes"], "edges": c["edges"],
           "copper": c["copper"], "nets": [dict(n, erc=states[n["name"]]) if n["name"] in states else n for n in c["nets"]],
           "tests": [], "links": [], "networks": [], "issues": issues}
    out["tests"] = _tests(design, out)
    out["links"] = _links(out, c["_place_of"])
    out["networks"] = _networks(design, out, c["_owner"])
    return out


def core(design) -> dict:
    """``{devices, connectors, nodes, edges, copper, nets}`` of the graph: what joins what, worked out once for
    a design and kept with it. The electrical rules (checks.py) read the board pin of each wire end and
    the nets from here as the design is checked, so the checks and the system view see one graph."""
    found = getattr(design, "_graph", None)
    if found is None:
        found = _core(design)
        design._graph = found
    return found


def _core(design) -> dict:
    # the system network of each node of the topology, as a split assigns it: the first segment it ends
    owner: dict = {}
    for s in design.segments:
        name = str(s.get("network") or "").strip()
        if name:
            for n in s["between"]:
                owner.setdefault(n, name)

    binding_of = {b["connector"]: b for b in design.bindings}
    bound = {b["interface"]: b["connector"] for b in design.bindings}
    devices = []
    by_board: dict = {}
    for did, d in design.devices.items():
        board = _files(d)
        if board:
            by_board.setdefault(board, []).append(did)
        itfs = [i for i in design.interfaces.values() if i["_device"] == did]
        devices.append({"id": did, "name": str(d.get("name") or did), "board": board, "instances": [],
                        "interfaces": [{"id": i["id"], "ref": str(i.get("ref") or i["id"]),
                                        "connector": bound.get(i["id"]), "pins": len(i["_pins"])} for i in itfs],
                        "connectors": [bound[i["id"]] for i in itfs if i["id"] in bound]})
    for d in devices:
        d["instances"] = list(by_board.get(d["board"], [])) if d["board"] else [d["id"]]

    connectors = []
    for cid in design.connectors:
        b = binding_of.get(cid)
        connectors.append({"id": cid, "device": design.interfaces[b["interface"]]["_device"] if b else None,
                           "interface": b["interface"] if b else None, "network": owner.get(cid)})
    place_of = {c["id"]: ({"device": c["device"]} if c["device"] else {"connector": c["id"]}) for c in connectors}

    nodes: dict = {}

    def pin_node(cid: str, pin) -> dict:
        pin = design.cavity(cid, pin) or str(pin)      # one node per cavity, however its pin is written
        key = "%s.%s" % (cid, pin)
        if key not in nodes:
            b = binding_of.get(cid)
            itf = design.interfaces[b["interface"]] if b else None
            bp = b["_harness"].get(str(pin)) if b else None
            record = dict(itf["_pins"][bp]) if bp is not None else None
            net = record.get("net") if record else None
            nodes[key] = {"id": key, "kind": "pin", "connector": cid, "pin": str(pin),
                          "device": itf["_device"] if itf else None, "interface": itf["id"] if itf else None,
                          "board_pin": record, "board_net": None if net in (None, "") else str(net),
                          "splice": None, "at": cid, "network": owner.get(cid), "net": None, "wires": [],
                          "shields": [], "mates": []}
        return nodes[key]

    def splice_node(sid: str, kind: str = "splice") -> dict:
        """A node with no pin: a splice, or a loose end."""
        at = (design.splices if kind == "splice" else design.loose_ends)[sid]["at"]
        return nodes.setdefault(sid, {
            "id": sid, "kind": kind, "connector": None, "pin": None, "device": None, "interface": None,
            "board_pin": None, "board_net": None, "splice": sid if kind == "splice" else None, "at": at, "network": owner.get(at), "net": None,
            "wires": [], "shields": [], "mates": []})

    # every pin a binding puts against a board pin, wired or not, in the order of the board's pins
    for b in design.bindings:
        for bp in design.interfaces[b["interface"]]["_pins"]:
            if bp in b["_pins"]:
                pin_node(b["connector"], b["_pins"][bp])

    def end_node(ep: dict) -> dict:
        return splice_node(ep["splice"]) if ep["splice"] else splice_node(ep["loose"], "loose") if ep.get("loose") \
            else pin_node(ep["connector"], ep["pin"])

    edges = []
    for w in design.wires:
        ends = []
        for ep in (w["_from"], w["_to"]):
            n = end_node(ep)
            n["wires"].append(w["id"])
            ends.append(n["id"])
        route = design.route(w)
        length = design.wire_length(w)
        if length is not None:
            length = int(length) if float(length).is_integer() else round(length, 3)
        edges.append({"id": w["id"], "kind": "wire", "from": ends[0], "to": ends[1],
                      "route": None if route is None else [s["id"] for s in route], "length_mm": length,
                      "cable": str(w.get("cable") or "") or None, "signal": str(w.get("signal") or "") or None,
                      "network": owner.get(w["_from"]["node"]) or owner.get(w["_to"]["node"]), "net": None})
    # a shield terminated at one end is held in its pin or splice, and joins nothing else
    for e in design.shield_ends:
        if e["_to"]:
            end_node(e["_to"])["shields"].append(e["ref"])
    # two pins mated pin to pin are joined with no wire: an edge of its own kind
    for m in design.mates:
        for x, y in m["_pairs"]:
            a, b = pin_node(x["connector"], x["pin"]), pin_node(y["connector"], y["pin"])
            eid = "%s=%s" % (a["id"], b["id"])
            a["mates"].append(eid)
            b["mates"].append(eid)
            edges.append({"id": eid, "kind": "mate", "from": a["id"], "to": b["id"], "route": None, "length_mm": None,
                          "cable": None, "signal": None, "network": owner.get(m["from"]) or owner.get(m["to"]),
                          "net": None, "mate": "%s-%s" % (m["from"], m["to"]), "direction": m["direction"]})

    # nets as the design names them, so that a net here is the net of the test table
    edge_of = {e["id"]: e for e in edges}
    mates_at = {}
    for e in edges:
        if e["kind"] == "mate":
            mates_at.setdefault(e["from"], []).append(e["id"])
    nets = []
    for n in design.nets():
        members = []
        for wid in n["wires"]:
            for k in (edge_of[wid]["from"], edge_of[wid]["to"]):
                if k not in members:
                    members.append(k)
        for k in list(n["pins"]) + list(n["splices"]) + list(n["loose"]):    # mated, or holding a shield, with no wire of its own
            if k not in members and k in nodes:
                members.append(k)
        mates = [eid for k in members for eid in mates_at.get(k, [])]
        for k in members:
            nodes[k]["net"] = n["name"]
        for wid in list(n["wires"]) + mates:
            edge_of[wid]["net"] = n["name"]
        reached = []
        for k in members:
            if nodes[k]["device"] and nodes[k]["device"] not in reached:
                reached.append(nodes[k]["device"])
        nets.append({"name": n["name"], "nodes": members, "pins": list(n["pins"]), "splices": list(n["splices"]), "loose": list(n["loose"]),
                     "wires": list(n["wires"]), "mates": mates, "shields": list(n.get("shields") or []),
                     "signals": list(n["signals"]), "devices": reached,
                     "board_pins": [{"node": k, "device": nodes[k]["device"], "interface": nodes[k]["interface"],
                                     "pin": nodes[k]["board_pin"]["pin"], "net": nodes[k]["board_net"]}
                                    for k in members if nodes[k]["board_pin"] is not None]})

    # what each board joins through its own copper: by its net on that one board, never by a name alone
    copper: dict = {}
    for n in nodes.values():
        net = _copper_net(n["board_pin"])
        if net and dnp_state(design.interfaces[n["interface"]].get("dnp")) != "yes":
            copper.setdefault((n["device"], net), []).append(n["id"])

    return {"devices": devices, "connectors": connectors, "nodes": list(nodes.values()), "edges": edges, "nets": nets,
            "copper": [{"id": "%s:%s" % (did, net), "kind": "board", "device": did, "net": net, "nodes": ks}
                       for (did, net), ks in copper.items() if len(ks) > 1],
            "_owner": owner, "_place_of": place_of}


def _copper_net(record):
    """The net a board's copper carries at one of its pins, or None where that is not known for certain."""
    if not record or record.get("nc") or record.get("nets") or "no_connect" in str(record.get("type") or "") \
            or str(record.get("role") or "").strip().lower() == "nc":
        return None
    net = str(record.get("net") or "").strip()
    return None if not net or net.rsplit("/", 1)[-1].startswith("unconnected-(") or net.startswith("unconnected-(") else net


def _tests(design, g: dict) -> list:
    """The test table, each check with the wires it goes through: the wires a passing check proves.
    An ``open`` check of a pin is about the wires on that pin, if any; one of the shell of a connector for
    coax about the coax, and the way on from where its shield ends (continuity.py)."""
    adj, trees = _adjacency(g), {}
    on = {n["id"]: n["wires"] for n in g["nodes"]}
    mate = {e["id"] for e in g["edges"] if e["kind"] == "mate"}
    out = []
    for row in design.test_table(proving=True):
        coax = row.pop("wires", [])
        start = row.pop("at", None) if coax else row["from"]
        if row["to"]:
            if start not in trees:
                trees[start] = _tree(adj, start)
            wires = coax + [w for w in _walk(trees[start], row["to"])[1] if w not in mate and w not in coax]
        else:
            wires = list(on.get(row["from"], []))
        out.append(dict(row, wires=wires))
    return out


def _place_key(place: dict) -> str:
    return "device:%s" % place["device"] if "device" in place else "connector:%s" % place["connector"]


def _links(g: dict, place_of: dict) -> list:
    """Each pair of places some net joins directly: by wires and splices that reach no pin of a third
    place on the way (two boards on a bus that runs through a third one's pin are each joined to that
    one, not to each other). With the wires on the way between them."""
    nodes = {n["id"]: n for n in g["nodes"]}
    adj = _adjacency(g)
    mate = {e["id"] for e in g["edges"] if e["kind"] == "mate"}
    found: dict = {}
    for net in g["nets"]:
        at: dict = {}                                  # place -> the pin nodes of the net there
        for k in net["nodes"]:
            n = nodes[k]
            if n["kind"] == "pin":
                p = place_of[n["connector"]]
                at.setdefault(_place_key(p), (p, []))[1].append(k)
        where = {k: key for key, (_p, ks) in at.items() for k in ks}
        keys = sorted(at)
        trees = {k: _tree(adj, k) for a in keys[:-1] for k in at[a][1]}
        for i, a in enumerate(keys):
            for b in keys[i + 1:]:
                ways = []
                for x in at[a][1]:
                    for y in at[b][1]:
                        on, wires = _walk(trees[x], y)
                        if on is not None and all(where.get(k, a) in (a, b) for k in on[1:-1]):
                            ways.append((x, y, wires))
                if not ways:
                    continue
                link = found.setdefault((a, b), {"id": "%s|%s" % (a, b), "between": [at[a][0], at[b][0]],
                                                 "interfaces": [], "connectors": [], "nets": [], "wires": [],
                                                 "mates": []})
                link["nets"].append(net["name"])
                for x, y, wires in ways:
                    for wid in wires:
                        key = "mates" if wid in mate else "wires"
                        if wid not in link[key]:
                            link[key].append(wid)
                    for k in (x, y):
                        n = nodes[k]
                        if n["interface"] and n["interface"] not in link["interfaces"]:
                            link["interfaces"].append(n["interface"])
                        if n["connector"] not in link["connectors"]:
                            link["connectors"].append(n["connector"])
    order = {e["id"]: i for i, e in enumerate(g["edges"])}
    for link in found.values():
        link["wires"].sort(key=lambda w: order[w])
        link["mates"].sort(key=lambda w: order[w])
    return list(found.values())


def _adjacency(g: dict) -> dict:
    adj: dict = {}
    for e in g.get("edges") or []:
        adj.setdefault(e["from"], []).append((e["to"], e["id"]))
        adj.setdefault(e["to"], []).append((e["from"], e["id"]))
    return adj


def _tree(adj: dict, a: str, copper: dict = None) -> dict:
    """Breadth first from ``a``: each node reached, with the node and wire it was reached by. With
    ``copper``, what each node's board joins it to (:func:`_joined`), also through a board, reached by
    ``(device, net)`` in place of a wire."""
    prev = {a: None}
    todo, passed = deque([a]), set()
    while todo:
        x = todo.popleft()
        for y, wid in adj.get(x, []):
            if y not in prev:
                prev[y] = (x, wid)
                todo.append(y)
        c = copper.get(x) if copper else None
        if c is not None and (c["device"], c["net"]) not in passed:       # all its pins are reached at once
            passed.add((c["device"], c["net"]))
            for y in c["nodes"]:
                if y not in prev:
                    prev[y] = (x, (c["device"], c["net"]))
                    todo.append(y)
    return prev


def _joined(g: dict) -> dict:
    return {k: c for c in g.get("copper") or [] for k in c["nodes"]}


def _walk(prev: dict, b: str):
    """The nodes and wires from the root of ``prev`` to ``b``, or None if it is not reached."""
    if b not in prev:
        return None, []
    nodes, wires, x = [b], [], b
    while prev[x] is not None:
        x, wid = prev[x]
        wires.append(wid)
        nodes.append(x)
    return nodes[::-1], wires[::-1]


def _networks(design, g: dict, owner: dict) -> list:
    """The system networks named on the segments, each with what is in it."""
    out: dict = {}
    for s in design.segments:
        name = str(s.get("network") or "").strip()
        if name:
            out.setdefault(name, {"name": name, "segments": [], "nodes": [], "connectors": [], "splices": [],
                                  "wires": [], "devices": []})["segments"].append(s["id"])
    for node, name in owner.items():
        key = "connectors" if node in design.connectors else "nodes"
        out[name][key].append(node)
    for sid, sp in design.splices.items():
        if owner.get(sp["at"]):
            out[owner[sp["at"]]]["splices"].append(sid)
    for e in g["edges"]:
        if e["network"] and e["kind"] == "wire":
            out[e["network"]]["wires"].append(e["id"])
    for c in g["connectors"]:
        if c["network"] and c["device"] and c["device"] not in out[c["network"]]["devices"]:
            out[c["network"]]["devices"].append(c["device"])
    return [out[k] for k in sorted(out)]


def _way(nodes: list, edges: list, mate: set) -> dict:
    """``{nodes, wires, mates, boards}`` of a walk: ``boards`` are the boards it goes through, each
    ``{device, net, from, to}`` with the two pins it goes in and out by."""
    return {"nodes": nodes, "wires": [e for e in edges if isinstance(e, str) and e not in mate],
            "mates": [e for e in edges if isinstance(e, str) and e in mate],
            "boards": [{"device": e[0], "net": e[1], "from": nodes[i], "to": nodes[i + 1]}
                       for i, e in enumerate(edges) if not isinstance(e, str)]}


def path(g: dict, a: str, b: str, through: bool = False) -> dict:
    """``{from, to, nodes, wires, mates, issues}``: the fewest wires and mates that join node ``a`` to
    node ``b``, and the nodes on the way, from ``a``; ``mates`` are the edges of kind ``mate`` on the way.
    Each node is a harness pin (``fc-J1.1``) or a splice. ``no-path`` when nothing joins them,
    ``unknown-node`` when one is not in the graph; then ``nodes``, ``wires`` and ``mates`` are empty. A
    node to itself is that node and no wire. With ``through``, the way may also go through a board from
    one of its pins to another on the same net of it (``copper``), and ``boards`` lists each one passed:
    ``{device, net, from, to}``."""
    known = {n["id"] for n in g.get("nodes") or []}
    missing = [x for x in (a, b) if x not in known]
    none = dict({"from": a, "to": b, "nodes": [], "wires": [], "mates": []}, **({"boards": []} if through else {}))
    if missing:
        return dict(none, issues=[_issue("unknown-node", "%s is not a pin with a wire, a pin on a board connector, or a "
                                         "splice." % ", ".join(missing), missing[0], level="error", refs=missing)])
    nodes, edges = _walk(_tree(_adjacency(g), a, _joined(g) if through else None), b)
    if nodes is None:
        return dict(none, issues=[_issue("no-path", "No wire joins %s to %s." % (a, b), a, refs=[a, b])])
    way = _way(nodes, edges, {e["id"] for e in g.get("edges") or [] if e.get("kind") == "mate"})
    if not through:
        del way["boards"]
    return dict({"from": a, "to": b}, issues=[], **way)
