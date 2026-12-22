"""One connectivity graph of a design: the boards, the harness between them, and what joins what.

Derived, never authored. The design already says everything it holds once: which board connector each
harness connector mates (``bindings``), what the board said about each of its pins (``devices``), and
which harness pins and splices each wire joins (``wires``, ``splices``). This puts those together, so
that the system, the harness and its manufacturing tables are views of one thing:

    connectivity(doc)      the graph of a design, as a dictionary
    graph(design)          the same, of a Design already made
    core(design)           its devices, connectors, nodes, edges and nets alone, worked out once per
                           check: the electrical rules (rules.py, erc.py) read wire ends to board pins here
    path(graph, a, b)      the nodes and wires between two nodes of the graph, or why there are none

The graph is ``{devices, connectors, nodes, edges, nets, tests, links, networks, issues}``:

- ``devices``: the boards, ``{id, name, board, instances, interfaces: [{id, ref, connector, pins}],
  connectors}``. ``board`` names the board design by its files; devices that share it are physical
  boards of one design (``instances``, in file order, itself included).
- ``connectors``: every harness connector, ``{id, device, interface, network}``; ``device`` and
  ``interface`` are None for a connector that mates no board connector.
- ``nodes``: each harness pin that holds a wire or meets a board pin, and each splice.
  ``{id, kind: "pin" | "splice", connector, pin, device, interface, board_pin, board_net, splice, at,
  network, net, wires}``. ``id`` is the pin as wire ends name it (``fc-J1.1``) or the splice's id.
  ``board_pin`` is the board pin it meets as the design recorded it, every key kept (``pin``, ``net``,
  ``nc``, ``nets``, ``function``, ``type``, and whatever else the record holds); ``board_net`` is its
  net's name. ``net`` is the name of the harness net it is on (as in ``Design.nets()`` and the test
  table), None for a pin without a wire.
- ``edges``: one per wire, ``{id, from, to, route, length_mm, cable, signal, network, net}``: the wire
  joins node ``from`` to node ``to`` and runs through the segments in ``route``.
- ``nets``: the groups of nodes the wires join, named as ``Design.nets()`` names them, with every node,
  pin, splice and wire in them, the devices they reach and the board pins they meet. ``erc``, for a
  design with boards or declared pins, is the electrical rules' verdict on the net (``rules.states``):
  ``{state, rules, missing}``.
- ``tests``: the test table (``Design.test_table()``), each check with the ``wires`` it goes through.
- ``links``: what joins two places of the system, a place being a device or a harness connector that
  mates no board: ``{id, between: [place, place], interfaces, connectors, nets, wires}``, each place
  ``{"device": id}`` or ``{"connector": id}``. ``wires`` are those on the way from one to the other.
- ``networks``: the system networks the segments are labelled with (``network``), as a split makes
  projects of them: ``{name, segments, nodes, connectors, splices, wires, devices}``.
- ``issues``: ``[{level, code, where, message, refs}]``. ``partial-graph`` when the design has errors of
  its own (not what the electrical rules found): what they touch is not in the graph.

Nothing here reads a net's name as a promise about voltage or direction, and board nets of the same
name on two boards are never joined: two pins are on one net only where wires and splices join them.
"""
from __future__ import annotations

from collections import deque

from .design import Design


def _issue(code: str, message: str, where: str = "", level: str = "warning", refs=()) -> dict:
    return {"level": level, "code": code, "where": where, "message": message, "refs": list(refs)}


def _files(dev: dict) -> str:
    """The board design a device is, by the files it was read from."""
    files = []
    for s in [dev.get("source") or {}] + list(dev.get("sources") or []):
        if isinstance(s, dict) and s.get("file") not in (None, "") and str(s["file"]) not in files:
            files.append(str(s["file"]))
    return " + ".join(sorted(files))


def connectivity(doc: dict) -> dict:
    """The connectivity graph of a design given as a dictionary."""
    return graph(Design(doc))


def graph(design: Design) -> dict:
    """The connectivity graph of a Design (see the module's documentation for its shape)."""
    issues = []
    if design.faults:
        issues.append(_issue("partial-graph", "The design has %d error(s); the wires, connectors and bindings they "
                             "touch are left out of the graph." % len(design.faults),
                             refs=sorted({i.where for i in design.faults if i.where})))
    c = core(design)
    states = getattr(design, "erc", None) or {}
    out = {"devices": c["devices"], "connectors": c["connectors"], "nodes": c["nodes"], "edges": c["edges"],
           "nets": [dict(n, erc=states[n["name"]]) if n["name"] in states else n for n in c["nets"]],
           "tests": [], "links": [], "networks": [], "issues": issues}
    out["tests"] = _tests(design, out)
    out["links"] = _links(out, c["_place_of"])
    out["networks"] = _networks(design, out, c["_owner"])
    return out


def core(design: Design) -> dict:
    """``{devices, connectors, nodes, edges, nets}`` of the graph: what joins what, worked out once for
    a design and kept with it. The electrical rules (rules.py) read the board pin of each wire end and
    the nets from here as the design is checked, so the checks and the system view see one graph."""
    found = getattr(design, "_graph", None)
    if found is None:
        found = _core(design)
        design._graph = found
    return found


def _core(design: Design) -> dict:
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

    def pin_node(cid: str, pin: str) -> dict:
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
                          "splice": None, "at": cid, "network": owner.get(cid), "net": None, "wires": []}
        return nodes[key]

    # every pin a binding puts against a board pin, wired or not, in the order of the board's pins
    for b in design.bindings:
        for bp in design.interfaces[b["interface"]]["_pins"]:
            if bp in b["_pins"]:
                pin_node(b["connector"], b["_pins"][bp])
    edges = []
    for w in design.wires:
        ends = []
        for ep in (w["_from"], w["_to"]):
            if ep["splice"]:
                at = design.splices[ep["splice"]]["at"]
                n = nodes.setdefault(ep["splice"], {
                    "id": ep["splice"], "kind": "splice", "connector": None, "pin": None, "device": None,
                    "interface": None, "board_pin": None, "board_net": None, "splice": ep["splice"], "at": at,
                    "network": owner.get(at), "net": None, "wires": []})
            else:
                n = pin_node(ep["connector"], ep["pin"])
            n["wires"].append(w["id"])
            ends.append(n["id"])
        route = design.route(w)
        length = design.wire_length(w)
        if length is not None:
            length = int(length) if float(length).is_integer() else round(length, 3)
        edges.append({"id": w["id"], "from": ends[0], "to": ends[1],
                      "route": None if route is None else [s["id"] for s in route], "length_mm": length,
                      "cable": str(w.get("cable") or "") or None, "signal": str(w.get("signal") or "") or None,
                      "network": owner.get(w["_from"]["node"]) or owner.get(w["_to"]["node"]), "net": None})

    # nets as the design names them, so that a net here is the net of the test table
    edge_of = {e["id"]: e for e in edges}
    nets = []
    for n in design.nets():
        members = []
        for wid in n["wires"]:
            for k in (edge_of[wid]["from"], edge_of[wid]["to"]):
                if k not in members:
                    members.append(k)
        for k in members:
            nodes[k]["net"] = n["name"]
        for wid in n["wires"]:
            edge_of[wid]["net"] = n["name"]
        reached = []
        for k in members:
            if nodes[k]["device"] and nodes[k]["device"] not in reached:
                reached.append(nodes[k]["device"])
        nets.append({"name": n["name"], "nodes": members, "pins": list(n["pins"]), "splices": list(n["splices"]),
                     "wires": list(n["wires"]), "signals": list(n["signals"]), "devices": reached,
                     "board_pins": [{"node": k, "device": nodes[k]["device"], "interface": nodes[k]["interface"],
                                     "pin": nodes[k]["board_pin"]["pin"], "net": nodes[k]["board_net"]}
                                    for k in members if nodes[k]["board_pin"] is not None]})

    return {"devices": devices, "connectors": connectors, "nodes": list(nodes.values()), "edges": edges, "nets": nets,
            "_owner": owner, "_place_of": place_of}


def _tests(design: Design, g: dict) -> list:
    """The test table, each check with the wires it goes through: the wires a passing check proves.
    An ``open`` check of a pin is about the wires on that pin, if any."""
    adj, trees = _adjacency(g), {}
    on = {n["id"]: n["wires"] for n in g["nodes"]}
    out = []
    for row in design.test_table():
        if row["to"]:
            if row["from"] not in trees:
                trees[row["from"]] = _tree(adj, row["from"])
            wires = _walk(trees[row["from"]], row["to"])[1]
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
                                                 "interfaces": [], "connectors": [], "nets": [], "wires": []})
                link["nets"].append(net["name"])
                for x, y, wires in ways:
                    for wid in wires:
                        if wid not in link["wires"]:
                            link["wires"].append(wid)
                    for k in (x, y):
                        n = nodes[k]
                        if n["interface"] and n["interface"] not in link["interfaces"]:
                            link["interfaces"].append(n["interface"])
                        if n["connector"] not in link["connectors"]:
                            link["connectors"].append(n["connector"])
    order = {e["id"]: i for i, e in enumerate(g["edges"])}
    for link in found.values():
        link["wires"].sort(key=lambda w: order[w])
    return list(found.values())


def _adjacency(g: dict) -> dict:
    adj: dict = {}
    for e in g.get("edges") or []:
        adj.setdefault(e["from"], []).append((e["to"], e["id"]))
        adj.setdefault(e["to"], []).append((e["from"], e["id"]))
    return adj


def _tree(adj: dict, a: str) -> dict:
    """Breadth first from ``a``: each node reached, with the node and wire it was reached by."""
    prev = {a: None}
    todo = deque([a])
    while todo:
        x = todo.popleft()
        for y, wid in adj.get(x, []):
            if y not in prev:
                prev[y] = (x, wid)
                todo.append(y)
    return prev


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


def _networks(design: Design, g: dict, owner: dict) -> list:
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
        if e["network"]:
            out[e["network"]]["wires"].append(e["id"])
    for c in g["connectors"]:
        if c["network"] and c["device"] and c["device"] not in out[c["network"]]["devices"]:
            out[c["network"]]["devices"].append(c["device"])
    return [out[k] for k in sorted(out)]


def path(g: dict, a: str, b: str) -> dict:
    """``{from, to, nodes, wires, issues}``: the fewest wires that join node ``a`` to node ``b``, and the
    nodes on the way, from ``a``. Each node is a harness pin (``fc-J1.1``) or a splice. ``no-path`` when
    no wires join them, ``unknown-node`` when one is not in the graph; then ``nodes`` and ``wires`` are
    empty. A node to itself is that node and no wire."""
    known = {n["id"] for n in g.get("nodes") or []}
    missing = [x for x in (a, b) if x not in known]
    if missing:
        return {"from": a, "to": b, "nodes": [], "wires": [],
                "issues": [_issue("unknown-node", "%s is not a pin with a wire, a pin on a board connector, or a "
                                  "splice." % ", ".join(missing), missing[0], level="error", refs=missing)]}
    nodes, wires = _walk(_tree(_adjacency(g), a), b)
    if nodes is None:
        return {"from": a, "to": b, "nodes": [], "wires": [],
                "issues": [_issue("no-path", "No wire joins %s to %s." % (a, b), a, refs=[a, b])]}
    return {"from": a, "to": b, "nodes": nodes, "wires": wires, "issues": []}
