"""The branching-harness model (format version 2): topology + connectivity, and what follows from them.

Three layers, authored separately:

* **components** -- ``styles`` (reusable connector models) and ``connectors`` (the instances).
* **topology**   -- ``nodes`` (branch points) and ``segments`` (a run between two nodes, with a
  length). Connectors are nodes too. Loops and parallel runs are allowed.
* **connectivity** -- ``wires`` (pin to pin, or pin to splice) and ``splices`` (a joint located at
  a node).

Everything else is DERIVED, never authored: a wire's route is the shortest path between its two
ends, its length is the sum of the segments on that path, nets are the groups of pins joined by
wires and splices, and the cut list falls out of those.

:class:`Design` never raises on bad content; it records :class:`Issue` objects (``errors`` block
the derived results they touch, ``warnings`` do not). See ``docs/format-v2.md`` for the format.
"""
from __future__ import annotations

import heapq
from dataclasses import dataclass
from pathlib import Path

FORMAT_VERSION = 2


@dataclass(frozen=True)
class Issue:
    level: str      # "error" | "warning"
    code: str       # stable machine-readable id, e.g. "no-route", "bad-endpoint"
    where: str      # the id of the offending item ("" when it has none)
    message: str

    def __str__(self) -> str:
        return "%s: %s%s" % (self.level, ("[%s] " % self.where) if self.where else "", self.message)


def _num(v):
    """A non-negative number, or None."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    return float(v) if v >= 0 else None


def _fmt_len(v: float) -> float | int:
    return int(v) if float(v).is_integer() else round(v, 3)


class Design:
    """A parsed harness. Attributes ``styles``, ``connectors``, ``nodes``, ``splices`` are dicts by
    id; ``segments`` and ``wires`` are lists of dicts in file order; ``issues`` is every problem
    found while parsing."""

    def __init__(self, doc: dict | None):
        doc = doc if isinstance(doc, dict) else {}
        self.name: str = str(doc.get("name") or "harness")
        self.issues: list[Issue] = []
        self.styles: dict = {}
        self.connectors: dict = {}
        self.nodes: dict = {}          # every topology node: connectors + branch points
        self.splices: dict = {}
        self.segments: list = []
        self.wires: list = []
        self._adj: dict = {}           # node id -> [(neighbour id, segment)]
        self._parse(doc)

    # ---- loading -------------------------------------------------------------------------------
    @classmethod
    def load(cls, path: str | Path) -> "Design":
        import yaml
        return cls(yaml.safe_load(Path(path).read_text(encoding="utf-8")))

    def _issue(self, level: str, code: str, where, message: str) -> None:
        self.issues.append(Issue(level, code, str(where or ""), message))

    def _items(self, raw, section: str) -> list:
        if raw is None:
            return []
        if not isinstance(raw, list):
            self._issue("error", "bad-section", section, "'%s' must be a list" % section)
            return []
        out = []
        for i, it in enumerate(raw):
            if isinstance(it, dict):
                out.append(it)
            else:
                self._issue("error", "bad-item", "%s[%d]" % (section, i), "must be a mapping")
        return out

    def _claim_id(self, it: dict, section: str, taken: dict):
        """Return the item's id if it is usable and not already taken (ids are global across
        connectors, nodes and splices, so an endpoint or a segment end is never ambiguous)."""
        iid = it.get("id")
        if iid in (None, ""):
            self._issue("error", "missing-id", section, "an item in '%s' has no id" % section)
            return None
        iid = str(iid)
        if "." in iid or any(ch.isspace() for ch in iid):
            self._issue("error", "bad-id", iid, "ids may not contain '.' or spaces")
            return None
        if iid in taken:
            self._issue("error", "duplicate-id", iid,
                        "id is already used by a %s" % taken[iid])
            return None
        taken[iid] = section.rstrip("s")
        return iid

    def _parse(self, doc: dict) -> None:
        v = doc.get("kabelplot")
        if v != FORMAT_VERSION:
            self._issue("warning", "format-version", "",
                        "expected 'kabelplot: %d' at the top of the file (found %r)"
                        % (FORMAT_VERSION, v))

        for s in self._items(doc.get("styles"), "styles"):
            sid = s.get("id")
            if sid in (None, ""):
                self._issue("error", "missing-id", "styles", "a style has no id")
            elif str(sid) in self.styles:
                self._issue("error", "duplicate-id", sid, "duplicate style id")
            else:
                self.styles[str(sid)] = s

        taken: dict = {}
        for c in self._items(doc.get("connectors"), "connectors"):
            cid = self._claim_id(c, "connectors", taken)
            if cid is None:
                continue
            ref = c.get("style")
            if ref is not None and str(ref) not in self.styles:
                self._issue("error", "unknown-style", cid, "style %r is not defined" % ref)
            self.connectors[cid] = c
            self.nodes[cid] = {"id": cid, "kind": "connector"}

        topo = doc.get("topology") if isinstance(doc.get("topology"), dict) else {}
        if doc.get("topology") is not None and not isinstance(doc.get("topology"), dict):
            self._issue("error", "bad-section", "topology", "'topology' must be a mapping")
        for n in self._items(topo.get("nodes"), "nodes"):
            nid = self._claim_id(n, "nodes", taken)
            if nid is not None:
                self.nodes[nid] = dict(n, id=nid, kind=str(n.get("kind") or "branch"))

        self._parse_segments(self._items(topo.get("segments"), "segments"))

        for s in self._items(doc.get("splices"), "splices"):
            sid = self._claim_id(s, "splices", taken)
            if sid is None:
                continue
            at = s.get("at")
            if at is None or str(at) not in self.nodes:
                self._issue("error", "unknown-node", sid,
                            "splice must be located 'at' an existing node (found %r)" % at)
                continue
            self.splices[sid] = dict(s, id=sid, at=str(at))

        self._parse_wires(self._items(doc.get("wires"), "wires"))
        self._check_usage()

    def _parse_segments(self, raw: list) -> None:
        seen_ids: set = set()
        for i, s in enumerate(raw, 1):
            sid = str(s.get("id") or "S%d" % i)
            if sid in seen_ids:
                self._issue("error", "duplicate-id", sid, "duplicate segment id")
                continue
            seen_ids.add(sid)
            ends = s.get("between")
            if not (isinstance(ends, list) and len(ends) == 2):
                self._issue("error", "bad-segment", sid, "'between' must list exactly two node ids")
                continue
            a, b = str(ends[0]), str(ends[1])
            missing = [e for e in (a, b) if e not in self.nodes]
            if missing:
                self._issue("error", "unknown-node", sid,
                            "segment end %s is not a connector or node" % ", ".join(missing))
                continue
            if a == b:
                self._issue("error", "bad-segment", sid, "a segment cannot join a node to itself")
                continue
            length = _num(s.get("length_mm"))
            if s.get("length_mm") is None:
                self._issue("warning", "no-length", sid,
                            "segment has no length_mm; wires through it have no computed length")
            elif length is None:
                self._issue("error", "bad-length", sid,
                            "length_mm must be a non-negative number (found %r)" % s.get("length_mm"))
            seg = dict(s, id=sid, between=[a, b], length_mm=length)
            self.segments.append(seg)
            self._adj.setdefault(a, []).append((b, seg))
            self._adj.setdefault(b, []).append((a, seg))

    def _endpoint(self, raw, wid: str):
        """Resolve a wire end. Returns ``{"key", "node", "connector", "pin", "splice"}`` or None."""
        if raw in (None, ""):
            self._issue("error", "bad-endpoint", wid, "wire end is missing")
            return None
        text = str(raw)
        if text in self.splices:
            sp = self.splices[text]
            return {"key": text, "node": sp["at"], "connector": None, "pin": None, "splice": text}
        if "." not in text:
            hint = " (a connector end is written 'CONNECTOR.PIN')" if text in self.connectors else ""
            self._issue("error", "bad-endpoint", wid,
                        "%r is neither a splice nor a CONNECTOR.PIN reference%s" % (text, hint))
            return None
        cid, pin = text.rsplit(".", 1)
        if cid not in self.connectors or pin == "":
            self._issue("error", "bad-endpoint", wid, "%r does not name a pin of a known connector" % text)
            return None
        count = self.pincount(cid)
        if count and pin.isdigit() and not 1 <= int(pin) <= count:
            self._issue("error", "pin-out-of-range", wid,
                        "%s has %d pins; pin %s does not exist" % (cid, count, pin))
            return None
        return {"key": "%s.%s" % (cid, pin), "node": cid, "connector": cid, "pin": pin, "splice": None}

    def _parse_wires(self, raw: list) -> None:
        seen: set = set()
        for i, w in enumerate(raw, 1):
            wid = str(w.get("id") or "W%d" % i)
            if wid in seen:
                self._issue("error", "duplicate-id", wid, "duplicate wire id")
                continue
            seen.add(wid)
            a, b = self._endpoint(w.get("from"), wid), self._endpoint(w.get("to"), wid)
            if a is None or b is None:
                continue
            if a["key"] == b["key"]:
                self._issue("error", "bad-wire", wid, "wire starts and ends at the same place")
                continue
            self.wires.append(dict(w, id=wid, _from=a, _to=b))

    def _check_usage(self) -> None:
        per_pin: dict = {}
        per_splice = {s: 0 for s in self.splices}
        wired_connectors: set = set()
        for w in self.wires:
            for ep in (w["_from"], w["_to"]):
                if ep["splice"]:
                    per_splice[ep["splice"]] += 1
                else:
                    per_pin[ep["key"]] = per_pin.get(ep["key"], 0) + 1
                    wired_connectors.add(ep["connector"])
            if self.route(w) is None:
                self._issue("error", "no-route", w["id"],
                            "no path through the topology from %s to %s"
                            % (w["_from"]["key"], w["_to"]["key"]))
        for key, n in per_pin.items():
            if n > 2:
                self._issue("warning", "crowded-pin", key,
                            "%d wires share this pin; more than two rarely fit one terminal" % n)
        for sid, n in per_splice.items():
            if n < 2:
                self._issue("warning", "idle-splice", sid, "splice joins %d wire(s)" % n)
        for cid in self.connectors:
            if cid not in wired_connectors:
                self._issue("warning", "unwired-connector", cid, "connector has no wires")
        load = self.segment_load()
        for seg in self.segments:
            if not load[seg["id"]]:
                self._issue("warning", "empty-segment", seg["id"], "no wire runs through this segment")
        for net in self.nets():
            if len(net["signals"]) > 1:
                self._issue("warning", "signal-conflict", net["name"],
                            "one net carries several signal names: %s" % ", ".join(net["signals"]))

    # ---- queries -------------------------------------------------------------------------------
    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "error"]

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.level == "warning"]

    def pincount(self, connector_id: str) -> int:
        """The connector's pin count (its own ``pincount``, else its style's), or 0 if unknown."""
        c = self.connectors.get(connector_id) or {}
        style = self.styles.get(str(c.get("style"))) or {}
        try:
            return int(c.get("pincount") or style.get("pincount") or 0)
        except (TypeError, ValueError):
            return 0

    def route(self, wire: dict) -> list | None:
        """The segments a wire runs through, in order from its ``from`` end: the SHORTEST path by
        length (fewest segments breaks a tie, then file order). A segment without a length counts
        as zero. ``[]`` when both ends sit at the same node; None when nothing connects them."""
        start, goal = wire["_from"]["node"], wire["_to"]["node"]
        if start == goal:
            return []
        best: dict = {start: (0.0, 0)}
        prev: dict = {}
        heap = [(0.0, 0, 0, start)]
        tick = 0                               # keeps heap entries comparable and the order stable
        while heap:
            dist, hops, _t, node = heapq.heappop(heap)
            if node == goal:
                break
            if (dist, hops) > best[node]:
                continue
            for nxt, seg in self._adj.get(node, []):
                cand = (dist + (seg["length_mm"] or 0.0), hops + 1)
                if nxt not in best or cand < best[nxt]:
                    best[nxt] = cand
                    prev[nxt] = (node, seg)
                    tick += 1
                    heapq.heappush(heap, (cand[0], cand[1], tick, nxt))
        if goal not in prev:
            return None
        path, node = [], goal
        while node != start:
            node, seg = prev[node]
            path.append(seg)
        return path[::-1]

    def wire_length(self, wire: dict) -> float | None:
        """Routed length in mm, or None if there is no route or a segment on it has no length."""
        path = self.route(wire)
        if path is None or any(s["length_mm"] is None for s in path):
            return None
        return sum(s["length_mm"] for s in path)

    def segment_load(self) -> dict:
        """``{segment id: [wire id, ...]}`` -- which wires run through each segment."""
        load = {s["id"]: [] for s in self.segments}
        for w in self.wires:
            for seg in self.route(w) or []:
                load[seg["id"]].append(w["id"])
        return load

    def double_crimps(self) -> dict:
        """``{"CONNECTOR.PIN": [wire id, ...]}`` for every pin holding more than one wire."""
        per: dict = {}
        for w in self.wires:
            for ep in (w["_from"], w["_to"]):
                if not ep["splice"]:
                    per.setdefault(ep["key"], []).append(w["id"])
        return {k: v for k, v in per.items() if len(v) > 1}

    def nets(self) -> list:
        """Electrically joined groups: ``[{name, pins, splices, wires, signals}]`` in file order.
        A net is named after its wires' ``signal`` when they agree on one, else ``net-N``."""
        parent: dict = {}

        def find(x):
            parent.setdefault(x, x)
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        for w in self.wires:
            parent[find(w["_from"]["key"])] = find(w["_to"]["key"])
        groups: dict = {}
        for w in self.wires:
            g = groups.setdefault(find(w["_from"]["key"]),
                                  {"pins": [], "splices": [], "wires": [], "signals": []})
            g["wires"].append(w["id"])
            sig = str(w.get("signal") or "").strip()
            if sig and sig not in g["signals"]:
                g["signals"].append(sig)
            for ep in (w["_from"], w["_to"]):
                bucket = g["splices"] if ep["splice"] else g["pins"]
                if ep["key"] not in bucket:
                    bucket.append(ep["key"])
        out, used = [], set()
        for n, g in enumerate(groups.values(), 1):
            name = g["signals"][0] if g["signals"] else "net-%d" % n
            base, i = name, 1
            while name in used:                # two separate nets may carry the same signal name
                i += 1
                name = "%s#%d" % (base, i)
            used.add(name)
            out.append(dict(g, name=name))
        return out

    def cut_list(self) -> list:
        """One row per wire: what to cut and where it goes. ``length_mm`` is None when unknown."""
        rows = []
        for w in self.wires:
            length = self.wire_length(w)
            rows.append({
                "wire": w["id"],
                "signal": str(w.get("signal") or ""),
                "color": str(w.get("color") or ""),
                "awg": w.get("awg") if w.get("awg") is not None else "",
                "cable": str(w.get("cable") or ""),
                "from": w["_from"]["key"],
                "to": w["_to"]["key"],
                "length_mm": None if length is None else _fmt_len(length),
                "route": " > ".join(s["id"] for s in self.route(w) or []),
            })
        return rows

    def cut_summary(self) -> list:
        """Totals per (awg, color): ``[{awg, color, wires, total_mm, unknown}]``; ``unknown`` counts
        wires whose length could not be computed (they are not in ``total_mm``)."""
        acc: dict = {}
        for r in self.cut_list():
            a = acc.setdefault((str(r["awg"]), r["color"]),
                               {"awg": r["awg"], "color": r["color"], "wires": 0,
                                "total_mm": 0.0, "unknown": 0})
            a["wires"] += 1
            if r["length_mm"] is None:
                a["unknown"] += 1
            else:
                a["total_mm"] += r["length_mm"]
        return [dict(a, total_mm=_fmt_len(a["total_mm"])) for _k, a in sorted(acc.items())]

    def report(self) -> dict:
        """Everything derived, as plain JSON-serialisable data (what an editor needs to show)."""
        return {
            "issues": [{"level": i.level, "code": i.code, "where": i.where, "message": i.message}
                       for i in self.issues],
            "nets": self.nets(),
            "routes": {w["id"]: (None if self.route(w) is None else [s["id"] for s in self.route(w)])
                       for w in self.wires},
            "segment_load": self.segment_load(),
            "double_crimps": self.double_crimps(),
            "cut_list": self.cut_list(),
            "cut_summary": self.cut_summary(),
        }
