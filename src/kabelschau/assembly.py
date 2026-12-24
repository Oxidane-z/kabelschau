"""Split a network-labelled design without renumbering wires or losing topology."""
from __future__ import annotations

from uuid import uuid4

from .connections import split_end
from .design import Design
from .formats import format_version
from .lines import device_of
from .progress import count


def split_networks(doc: dict) -> list[dict]:
    if doc.get("assembly"):
        raise ValueError("This design is already a network project.")
    design = Design(doc)
    if design.faults:                       # what the electrical rules find goes with the parts, and is found there
        raise ValueError(str(design.faults[0]))
    owners = {}

    def claim(key, network):
        if owners.setdefault(key, network) != network:
            raise ValueError("Cannot split shared endpoint %s across system networks." % key)

    groups = {}
    # an id by position is another one in a part with fewer segments: written out, so that via, cable
    # and labels name the same segment there
    for raw, seg in zip(doc["topology"]["segments"], design.segments):
        s = dict(raw, id=seg["id"])
        network = str(s.get("network") or "").strip()
        if not network:
            raise ValueError("Missing system network. Reconvert the original cable list.")
        groups.setdefault(network, []).append(s)
        for node in s["between"]:
            claim(str(node), network)
    if len(groups) < 2:
        raise ValueError("This design has fewer than two system networks.")
    if set(design.nodes) - owners.keys():
        raise ValueError("Assign all connectors and branch nodes to a network before splitting.")
    for s in doc.get("splices", []):
        claim(str(s["id"]), owners[str(s["at"])])
    for e in design.loose_ends.values():
        claim(e["id"], owners[e["at"]])
    for f in design.finished.values():
        if len({owners[e] for e in f["ends"]}) > 1:
            raise ValueError("Finished cable %s runs across system networks." % f["id"])

    wires = {name: [] for name in groups}
    cable_owner = {}
    for raw, wire in zip(doc["wires"], design.wires):
        name = owners[wire["_from"]["node"]]
        cable = raw.get("cable")
        if cable and cable_owner.setdefault(str(cable), name) != name:
            raise ValueError("Cable %s crosses system networks." % cable)
        wires[name].append(dict(raw, id=wire["id"]))
    if len(design.wires) != len(doc["wires"]):
        raise ValueError("Cannot split unresolved wires.")
    if any(str(c["id"]) not in cable_owner for c in doc.get("cables", [])):
        raise ValueError("Assign each cable to a network before splitting.")
    for m in design.mates:
        if owners[m["from"]] != owners[m["to"]]:
            raise ValueError("Connectors %s and %s are mated across system networks." % (m["from"], m["to"]))

    for ld in design.loads:
        if len({owners[pin.rsplit(".", 1)[0]] for pin in ld["supply"] + ld["return"]}) > 1:
            raise ValueError("Load %s runs across system networks." % ld["id"])

    # an extra item is bought once: in the project of its network, or, for one of the whole harness, in the first
    extra = {name: [] for name in groups}
    for p in doc.get("parts") or []:
        network = str(p.get("network") or "").strip()
        if network and network not in groups:
            raise ValueError("The extra item %s names the network %s, which no segment is in." % (p.get("item") or p.get("part"), network))
        whole = "for all of %s" % (doc.get("name") or "the harness")
        extra[network or min(groups)].append(p if network else dict(p, note="; ".join(x for x in (str(p.get("note") or ""), whole) if x)))

    # a line of a list of connections goes with the cable that was made of it, and one that waits into the first project,
    # so that none is made twice
    held, listed = doc.get("connections") if isinstance(doc.get("connections"), dict) else {}, {name: [] for name in groups}
    network_of = {s["id"]: name for name, runs in groups.items() for s in runs}
    for row in held.get("rows") if isinstance(held.get("rows"), list) else []:
        made = row["made"] if isinstance(row, dict) and isinstance(row.get("made"), dict) else {}
        named = [network_of.get(str(r)) for r in made.get("runs") or []] + [owners.get(str(e.get("connector"))) for e in made.get("ends") or [] if isinstance(e, dict)]
        listed[next((n for n in named if n), min(groups))].append(row)

    assembly = {"id": uuid4().hex, "name": doc.get("name", "Assembly"), "networks": sorted(groups)}
    all_wires = {w["id"] for w in design.wires}
    bound_anywhere = {str(b.get("interface")) for b in doc.get("bindings") or [] if isinstance(b, dict)}
    result = []
    for name in sorted(groups):
        def members(items):
            return [item for item in items if owners[str(item["id"])] == name]

        connectors = members(doc["connectors"])
        styles = {c.get("style") for c in connectors}
        # every section and field a project does not split goes to each as it was, in the topology too
        part = dict(doc, name=name, assembly=dict(assembly, network=name),
                    connectors=connectors, styles=[s for s in doc.get("styles", []) if s["id"] in styles],
                    topology=dict(doc["topology"], nodes=members(doc["topology"].get("nodes", [])), segments=groups[name]),
                    splices=members(doc.get("splices", [])), wires=wires[name])
        if "loose_ends" in doc:
            part["loose_ends"] = members(doc["loose_ends"] or [])
            if not part["loose_ends"]:
                del part["loose_ends"]
        if doc.get("parts"):
            part["parts"] = extra[name]
            if not part["parts"]:
                del part["parts"]
        if held and not listed[name]:
            del part["connections"]
        elif listed[name]:
            part["connections"] = dict(held, rows=listed[name])
        if doc.get("finished_cables"):
            part["finished_cables"] = [f for f in doc["finished_cables"] if owners[design.finished[str(f["id"])]["ends"][0]] == name]
            if not part["finished_cables"]:
                del part["finished_cables"]
        if doc.get("twists"):
            here = {str(w.get("twist")) for w in wires[name]}
            part["twists"] = [t for t in doc["twists"] if str(t.get("id")) in here]
            if not part["twists"]:
                del part["twists"]
        if "cables" in doc:
            part["cables"] = [c for c in doc["cables"] if cable_owner[str(c["id"])] == name]
        if doc.get("devices") or doc.get("bindings"):
            # a binding goes with its connector, a board with the bindings of its connectors; a board
            # bound nowhere stays in every project, so that nothing read from it is lost, and one that a line of
            # the list names in that of the line
            here = {str(c["id"]) for c in connectors}
            named = {device_of(design, held, split_end(r.get(end))[0]) for r in listed[name] if isinstance(r, dict) for end in ("from", "to")}
            part["bindings"] = [b for b in doc.get("bindings") or [] if str(b.get("connector")) in here]
            bound = {str(b.get("interface")) for b in part["bindings"]}
            part["devices"] = [d for d in doc.get("devices") or []
                               if str(d.get("id")) in named or {str(i.get("id")) for i in d.get("interfaces") or []} & bound
                               or not {str(i.get("id")) for i in d.get("interfaces") or []} & bound_anywhere]
            for key in ("devices", "bindings"):
                if not part[key]:
                    del part[key]
        if isinstance(doc.get("system_view"), dict):
            # where the system view puts each board and loose connector: only those in this project
            view = doc["system_view"]
            here = {"devices": {str(d.get("id")) for d in part.get("devices") or []},
                    "connectors": {str(c["id"]) for c in connectors}}
            part["system_view"] = {k: {i: p for i, p in view[k].items() if i in here[k]}
                                   for k in ("devices", "connectors") if isinstance(view.get(k), dict)}
        if doc.get("confirmations"):
            # a confirmation goes with the wires it confirmed; one naming no wire of any project stays in
            # every project, where the checks say it no longer holds
            here = {w["id"] for w in wires[name]}
            part["confirmations"] = [c for c in doc["confirmations"]
                                     if not isinstance(c, dict) or not _named(c) & all_wires or _named(c) & here]
            if not part["confirmations"]:
                del part["confirmations"]
        if doc.get("mates"):
            here = {str(c["id"]) for c in connectors}
            part["mates"] = [m for m in doc["mates"] if str(m.get("from")) in here]
            if not part["mates"]:
                del part["mates"]
        if doc.get("loads"):
            here = {ld["id"] for ld in design.loads if owners[ld["supply"][0].rsplit(".", 1)[0]] == name}
            part["loads"] = [dict(raw, id=lid) for raw, lid in zip(doc["loads"], (ld["id"] for ld in design.loads)) if lid in here]
            if not part["loads"]:
                del part["loads"]
        if "labels" in doc:
            # a label goes with the segment or wire it is on; numbered ones keep their number
            here = {str(s["id"]) for s in groups[name]} | {w["id"] for w in wires[name]}
            part["labels"] = [dict(raw, id=str(raw.get("id") or "L%d" % i))
                              for i, raw in enumerate(doc["labels"], 1)
                              if str(raw.get("where") or "") in here
                              or str(raw.get("where") or "").rsplit(".", 1)[0] in here]
        for key in ("review", "parent"):                 # of the whole design: no project is the one reviewed, or
            part.pop(key, None)                          # a revision of the release it was made from
        part["kabelschau"] = format_version(part)        # what this part holds, not what the whole did
        check = Design(part)
        if check.faults:
            raise ValueError(str(check.faults[0]))
        result.append(part)
    return result


def _named(confirmation: dict) -> set:
    wires = confirmation.get("wires")
    return {str(w) for w in (wires if isinstance(wires, list) else [wires] if wires else [])}


def summarize(docs: list[dict]) -> dict:
    """Recalculate the current projects. Local wire IDs are scoped by network. ``formal`` says
    whether every project may be made (Design.release), and ``message`` what stands in the way."""
    if not docs or any(not isinstance(d, dict) or not isinstance(d.get("assembly"), dict) for d in docs):
        raise ValueError("Select network projects from the same assembly.")
    meta = docs[0]["assembly"]
    if not meta.get("id") or not meta.get("name") or not isinstance(meta.get("networks"), list):
        raise ValueError("Invalid assembly metadata.")
    expected = set(meta["networks"])
    rows = {}
    for doc in docs:
        info = doc.get("assembly") or {}
        name = info.get("network")
        if info.get("id") != meta["id"] or name not in expected or set(info.get("networks") or []) != expected:
            raise ValueError("Projects belong to different assemblies.")
        if name in rows:
            raise ValueError("Duplicate network: %s. Keep only one copy in the assembly." % name)
        d = Design(doc)
        if d.faults:
            raise ValueError("%s: %s" % (name, d.faults[0]))
        cuts = d.cut_list()
        release = d.release()
        inside = d.prebuilt_wires()             # not cut: they come with a finished cable assembly
        made = [r["cut_mm"] for r in cuts if r["wire"] not in inside]
        rows[name] = dict(network=name, name=d.name, connectors=len(d.connectors),
                          segments=len(d.segments), wires=len(cuts),
                          known_mm=round(sum(mm or 0 for mm in made), 4),
                          unknown=sum(mm is None for mm in made), cuts=cuts, prebuilt_wires=inside, build=count(d.segments),
                          release={k: release[k] for k in ("formal", "summary", "message")})
    networks = [rows[n] for n in sorted(rows)]
    return dict(name=meta["name"], networks=networks, missing=sorted(expected - rows.keys()),
                formal=all(r["release"]["formal"] for r in networks),
                message=" ".join("%s: %s" % (r["network"], r["release"]["message"]) for r in networks
                                 if not r["release"]["formal"]))


# the cut list's columns a change is looked for in: a wire's ends, size and terminals among them
_COMPARED = ("from", "to", "signal", "color", "awg", "mm2", "cable", "cut_mm", "route", "from_terminal", "to_terminal", "twist", "type")


def _same(a, b) -> bool:
    """Two values of a cut list column, compared as what they mean: numbers as numbers (0.50 is 0.5),
    text without the spaces around it."""
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return round(float(a), 6) == round(float(b), 6)
    norm = lambda v: v.strip() if isinstance(v, str) else v      # noqa: E731
    return norm(a) == norm(b)


def changed_rows(before: dict, after: dict, keys, fields=_COMPARED):
    """Each wire of two cut lists (rows by key) that is not the same in both, as ``(key, change)``:
    ``change`` ``added``, ``removed`` or ``changed``, the ``fields`` that differ and their ``values``."""
    for key in keys:
        old, new = before.get(key), after.get(key)
        differ = [] if old is None or new is None else [f for f in fields if not _same(old.get(f), new.get(f))]
        if old is not None and new is not None and not differ:
            continue
        row = new or old
        yield key, {"change": "added" if old is None else "removed" if new is None else "changed",
                    "fields": differ, "values": [{"field": f, "before": old.get(f), "after": new.get(f)} for f in differ],
                    "before_mm": None if old is None else old["cut_mm"], "after_mm": None if new is None else new["cut_mm"],
                    "signal": row["signal"], "from": row["from"], "to": row["to"]}


def compare(original: dict, docs: list[dict]) -> dict:
    """What the network projects changed against the whole design they were split from. Wires are
    matched by network and id, which a split keeps. Networks with no project open are left out.

    Each change names its wire and, for one that changed, ``fields`` (the cut list columns that
    differ) and ``values``, ``[{field, before, after}]`` in the same order: the end, size, terminal
    at each end, length or route it had and has. The editor and ``kabelschau summary --against``
    both show this."""
    report = summarize(docs)
    before_design = Design(original)
    owner = {}
    for s in before_design.segments:
        for node in s["between"]:
            owner.setdefault(node, str(s.get("network") or ""))
    present = {n["network"] for n in report["networks"]}
    before, inside = {}, {(n["network"], w) for n in report["networks"] for w in n["prebuilt_wires"]}
    came = set(before_design.prebuilt_wires())
    for wire, row in zip(before_design.wires, before_design.cut_list()):
        network = owner.get(wire["_from"]["node"], "")
        if network in present:
            before[(network, row["wire"])] = row
    after = {(n["network"], r["wire"]): r for n in report["networks"] for r in n["cuts"]}
    if not before:
        raise ValueError("The original design shares no network with these projects.")
    changes = [dict({"network": key[0], "wire": key[1]}, **row)
               for key, row in changed_rows(before, after, sorted(before.keys() | after.keys()))]

    def total(rows, not_cut):
        return round(sum(r["cut_mm"] or 0 for key, r in rows.items() if not not_cut(key)), 4)

    return dict(name=report["name"], missing=report["missing"], changes=changes,
                before_mm=total(before, lambda k: k[1] in came), after_mm=total(after, lambda k: k in inside),
                wires_before=len(before), wires_after=len(after))
