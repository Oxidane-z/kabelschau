"""The layout on the manufacturing drawing (drawing.py): each run with its dimension, each connector, branch
point, splice and loose end where it hangs.

It is laid out in rows, so that nothing can come to lie on anything else, whatever the harness: the
longest way through runs straight along the first row, and every branch drops square from its node to a row
of its own below, those of a farther node above those of a nearer one. So no two runs cross, and what
belongs to a node or a run has a rectangle to itself. A run is drawn in proportion to its length where that
leaves its text room. What is too wide or too high for a sheet goes on in another piece, from the node where it
was cut, and both say where the other is.
"""
from __future__ import annotations

from .coax import is_coax
from .sheets import GREY, INK, balloon, balloon_r, fmt, path, quoted, rect, text, width, wrap

LONGEST = 52.0             # the longest run is drawn about this long, if there is room
SHORTEST, WIDEST = 28.0, 40.0      # what a run is drawn at least, by the text it has
BETWEEN = 2.0              # between two rows
TITLE = 6.0                # the line over the layout of a network
NAME, WORDS = 32.0, 34.0   # how wide a connector's name and what hangs at a node may be


class Node:
    """What is drawn at a node, around its place, or ``again`` in the piece that goes on from there: ``left``, ``right``, ``up`` and ``down`` are how far it
    reaches, ``out`` how far from the middle a run to its side starts and ``under`` one that drops from it."""

    def __init__(self, lay, nid, again="", mark=""):
        d, self.nid = lay.d, nid
        self.box = nid in d.connectors
        self.again = again
        hangs = [] if again else lay.hangs.get(nid, [])
        self.hangs = hangs + ([("on", ["goes on: sheet %s" % mark], [], "")] if mark else [])
        numbers = [] if again else lay.find.get(nid, [])
        if self.box:
            label = d.connectors[nid].get("label")
            self.names = wrap(nid, NAME, 3.2, True, True, 6, lay.short)
            self.label = wrap(label, NAME, most=5, short=lay.short) if label not in (None, "") else []
            self.see = "from sheet %s" % again if again else "pins: sheet %s" % lay.sheets.later(("pins", nid))
            self.half = max([9.0] + [width(n, 3.2, True, True) / 2 + 1.5 for n in self.names]
                            + [width(s) / 2 + 1.5 for s in self.label + [self.see]]
                            + [sum(2 * balloon_r(n) + 0.6 for n in numbers) / 2])
            self.high = 1.6 + 3.8 * len(self.names) + 3.2 * len(self.label) + 3.2
            self.left = self.right = self.out = self.half
            self.under = self.down = self.high / 2
            self.up = self.high / 2 + (max(2 * balloon_r(n) for n in numbers) + 0.8 if numbers else 0)
        else:
            self.names = wrap(nid, NAME, 3, True, True, 6, lay.short)
            self.see = "from sheet %s" % again if again else ""
            self.left = self.right = max([1.5, width(self.see) / 2] + [width(n, 3, True, True) / 2 + 0.5 for n in self.names])
            self.out = self.under = 0.0
            self.up, self.down = 5.6 + 3.6 * len(self.names) + (3.2 if again else 0), 1.5
        self.numbers = numbers
        for _kind, lines, finds, _id in self.hangs:
            self.right = max(self.right, 5 + max(width(s, SIZE_ID, True, True) for s in lines) + sum(2 * balloon_r(n) + 1 for n in finds) + 0.5)
            self.down += self._tall(lines, finds)
        if self.hangs:
            self.down += 0.8

    @staticmethod
    def _tall(lines, finds) -> float:
        """What hangs at the node takes this much height; a number in a circle beside its first line needs more than the line."""
        return max(3.6 * len(lines) + 1.1, 5.8) if finds else 3.6 * len(lines)

    def draw(self, x, y) -> str:
        out = []
        if self.box:
            out.append(rect(x - self.half, y - self.high / 2, 2 * self.half, self.high, "#fff", INK, 0.45,
                            ' rx="1.2"' + (' stroke-dasharray="1.6 1.2"' if self.again else "")))
            ty = y - self.high / 2 + 3.6
            for name in self.names:
                out.append(text(x, ty, name, 3.2, "middle", True, mono=True))
                ty += 3.8
            for line in self.label + [self.see]:
                out.append(text(x, ty - 0.5, line, anchor="middle", fill=GREY))
                ty += 3.2
            bx = x + self.half
            for n in reversed(self.numbers):
                r = balloon_r(n)
                out.append(path("M%.2f,%.2f V%.2f" % (bx - r, y - self.high / 2, y - self.high / 2 - 0.8)))
                out.append(balloon(bx - r, y - self.high / 2 - 0.8 - r, n))
                bx -= 2 * r + 0.6
        else:
            out.append('<circle cx="%.2f" cy="%.2f" r="1.2" fill="%s"/>' % (x, y, INK))
            ty = y - 6.4
            if self.see:
                out.append(text(x, ty, self.see, anchor="middle", fill=GREY))
                ty -= 3.4
            out += [text(x, ty - 3.6 * i, name, 3, "middle", True, mono=True) for i, name in enumerate(reversed(self.names))]
        hy = y + (self.high / 2 if self.box else 1.5) + 0.8
        for kind, lines, finds, lid in self.hangs:
            tall = self._tall(lines, finds)
            my = hy + (2.9 if finds else 1.8)
            out.append('<g%s>' % (' data-loose="%s"' % quoted(lid) if lid else ""))
            out.append(path("M%.2f,%.2f V%.2f H%.2f" % (x, y + self.under, my, x + (1.8 if kind != "on" else 4.2))))
            if kind == "splice":
                out.append(path("M%.2f,%.2f l1.3,-1.3 l1.3,1.3 l-1.3,1.3 Z" % (x + 1.8, my), 0.35))
            elif kind == "loose":
                out.append('<circle cx="%.2f" cy="%.2f" r="1.1" fill="#fff" stroke="%s" stroke-width="0.35"/>' % (x + 2.9, my, INK))
            elif kind == "bought":
                out.append(path("M%.2f,%.2f h2.6" % (x + 1.8, my), 0.9))
            out += [text(x + 5, my + 1 + 3.6 * i, line, SIZE_ID, bold=True, mono=True) for i, line in enumerate(lines)]
            bx = x + 5.8 + max(width(s, SIZE_ID, True, True) for s in lines)
            for n in finds:
                out.append(balloon(bx + balloon_r(n), my, n))
                bx += 2 * balloon_r(n) + 1
            out.append("</g>")
            hy += tall
        return "".join(out)


SIZE_ID = 2.6              # of a splice, a loose end, a label


class LoopEnd:
    """Where a run that closes a loop goes: its far node is drawn elsewhere, so it is named."""
    out = under = 0.0

    def __init__(self, lay, other):
        self.lines = wrap("to %s" % other, NAME, SIZE_ID, True, True, 5, lay.short) + ["closes a loop"]
        self.up = self.down = 1.6 * len(self.lines) + 0.4
        self.left, self.right = 0.0, 1.5 + max(width(s, SIZE_ID, True, True) for s in self.lines)

    def draw(self, x, y) -> str:
        return "".join(text(x + 1, y + 1 + 3.2 * (i - (len(self.lines) - 1) / 2), s, SIZE_ID, bold=i < len(self.lines) - 1, mono=True)
                       for i, s in enumerate(self.lines))


class Runs:
    """The layout of design ``d`` on ``sheets``. ``find`` has the find numbers of the bill of materials by
    connector, segment and splice."""

    def __init__(self, d, sheets, find):
        self.d, self.sheets, self.find = d, sheets, find
        self.info, self.load = d.segment_info(), d.segment_load()
        coax = {w["id"] for w in d.wires if w.get("core") != "s" and is_coax(d.cables.get(str(w.get("cable") or "")))}      # each by its centre conductor
        self.kinds = (("coax", coax), ("twisted", {w for t in d.twists.values() for w in t["wires"]}))
        self.short: dict = {}                                          # what there was no room for in full
        self.labels: dict = {}
        for row in d.labels():
            self.labels.setdefault(row["where"], []).append(row)
        self.hangs: dict = {}
        at: dict = {}
        for sid, sp in d.splices.items():
            at.setdefault(sp["at"], []).append(sid)
        for nid, ids in at.items():                                    # one number for every splice: once at each node
            self.hangs[nid] = [("splice", wrap(", ".join(ids), WORDS, SIZE_ID, True, True, 6, self.short),
                                list(dict.fromkeys(n for i in ids for n in find.get(i, []))), "")]
        loose: dict = {}
        for lid, end in d.loose_ends.items():
            loose.setdefault(end["at"], []).append(lid)
        for nid, ids in loose.items():                                 # each for itself on up to ten lines, the rest together
            on, n = [wrap(i, WORDS, SIZE_ID, True, True, 5, self.short) for i in ids], 0
            while n < len(on) and sum(map(len, on[:n + 1])) <= 10:
                n += 1
            self.hangs.setdefault(nid, []).extend(
                [("loose", lines, [], i) for lines, i in zip(on[:n], ids)]
                + ([("loose", wrap(", ".join(ids[n:]), WORDS, SIZE_ID, True, True, 4, self.short), [], " ".join(ids[n:]))] if ids[n:] else []))
        bare: dict = {}                                                # a finished cable that ends here with no connector
        for fid, f in d.finished.items():
            for nid in (e for e in f["ends"] if e not in d.connectors):
                bare.setdefault(nid, []).append(fid)
        for nid, ids in bare.items():
            self.hangs.setdefault(nid, []).append(("bought", wrap("cable " + ", ".join(ids), WORDS, SIZE_ID, True, True, 4, self.short), find.get(nid, []), ""))
        self.kids, self.parts = self._forest()
        self._cuts = 0

    def _forest(self) -> tuple:
        """``(kids, parts)``: what each node goes on to, ``[(node, segment)]`` with the longest way first and a run
        that closes a loop as ``(None, segment)``; and each connected part as ``(root, nodes, segments)``, its root
        one end of the longest way through it."""
        d, known = self.d, sorted(s["length_mm"] for s in self.d.segments if s["length_mm"])
        usual = known[len(known) // 2] if known else 60.0
        self.length = {s["id"]: s["length_mm"] or usual for s in d.segments}
        tree, seen, drawn, parts = {n: [] for n in d.nodes}, set(), set(), []
        for first in d.nodes:
            if first in seen:
                continue
            seen.add(first)
            nodes, stack = [first], [first]
            while stack:
                n = stack.pop()
                for m, seg in d._adj.get(n, []):
                    if m not in seen:
                        seen.add(m)
                        nodes.append(m)
                        drawn.add(seg["id"])
                        tree[n].append((m, seg))
                        tree[m].append((n, seg))
                        stack.append(m)
            parts.append(nodes)

        def walk(root):
            """The nodes from ``root`` on, each with where it was come from and how far it is."""
            way, stack = {}, [(root, None, 0.0)]
            while stack:
                n, back, far = stack.pop()
                way[n] = (back, far)
                stack += [(m, n, far + self.length[s["id"]]) for m, s in tree[n] if m != back]
            return way
        kids, out = {n: [] for n in d.nodes}, []
        closing, ends = {}, {}
        self.shut = {s["id"] for s in d.segments if s["id"] not in drawn}
        for s in d.segments:
            if s["id"] in self.shut:
                a, b = (str(x) for x in s["between"])
                closing.setdefault(a, []).append(s)
                ends.setdefault(b, []).append("%s from %s" % (s["id"], a))
        for n, those in ends.items():
            self.hangs.setdefault(n, []).append(("on", wrap("ends here: " + ", ".join(those), WORDS, SIZE_ID, True, True, 4, self.short), [], ""))
        for nodes in parts:
            way = walk(nodes[0])
            root = max(way, key=lambda n: way[n][1])
            way = walk(root)
            deep = {n: 0.0 for n in way}
            for n in sorted(way, key=lambda n: -way[n][1]):
                back = way[n][0]
                if back is not None:
                    deep[back] = max(deep[back], deep[n] + way[n][1] - way[back][1])
            for n in way:
                on = [(m, s) for m, s in tree[n] if m != way[n][0]]
                kids[n] = sorted(on, key=lambda ms: -(self.length[ms[1]["id"]] + deep[ms[0]])) + [(None, s) for s in closing.get(n, [])]
            out.append((root, nodes, [s for n in way for _m, s in kids[n]]))
        return kids, out

    # ---- a run ---------------------------------------------------------------------------------------
    def words(self, seg) -> str:
        i = self.info[seg["id"]]
        here = {kind: sum(w in those for w in self.load[seg["id"]]) for kind, those in self.kinds}
        what = "%d wire%s" % (i["wires"], "" if i["wires"] == 1 else "s")
        if any(here.values()):
            what = "%d coax" % here["coax"] if here["coax"] == i["wires"] else "%s (%s)" % (what, ", ".join("%d %s" % (n, k) for k, n in here.items() if n))
        return " · ".join([seg["id"], what]
                          + (["Ø%s" % fmt(i["diameter_mm"])] if i["diameter_mm"] else [])
                          + ([str(seg["covering"])] if seg.get("covering") else []))

    def _need(self, seg) -> float:
        finds = self.find.get(seg["id"], [])
        return min(WIDEST, max(SHORTEST, width(self.words(seg)) / 2 + 4)) + sum(2 * balloon_r(n) + 1 for n in finds)

    def _under(self, seg, room) -> tuple:
        """What is written under a run in the ``room`` it has: ``(lines, tags)``, the tags those of its labels."""
        finds = self.find.get(seg["id"], [])
        lines = wrap(self.words(seg), room - 3 - sum(2 * balloon_r(n) + 1 for n in finds), most=8, short=self.short)
        tags = ", ".join(r["label"] + ("" if r["at_mm"] is None else " @ %s" % fmt(r["at_mm"])) for r in self.labels.get(seg["id"], []))
        return lines, wrap(tags, room - 3, SIZE_ID, True, True, 12, self.short) if tags else []

    def _low(self, seg, room) -> float:
        lines, tags = self._under(seg, room)
        finds = self.find.get(seg["id"], [])
        return 1.8 + max(3.2 * len(lines), 2 * max(map(balloon_r, finds)) + 0.8 if finds else 0) + 3.4 * len(tags)

    def _run(self, seg, first, x0, x1, a, room, y, drop=None) -> str:
        """A run from ``x0`` to ``x1`` along ``y``, its text in the ``room`` from ``a`` on, as its row was measured with. ``first``: it is drawn from its
        first end. ``drop``: how high up the node is that it drops from."""
        shut = seg["id"] in self.shut
        thick = min(2.2, 0.5 + 0.22 * len(self.load[seg["id"]]) ** 0.5)
        way = "M%.2f,%.2f H%.2f" % (x0, y, x1) if drop is None else "M%.2f,%.2f V%.2f H%.2f" % (x0, drop, y, x1)
        mid = a + room / 2
        out = ['<g data-run="%s">' % quoted(seg["id"]), path(way, thick, more=' stroke-dasharray="2.4 1.6"' if shut else ' stroke-linecap="round"'),
               path("M%.2f,%.2f V%.2f M%.2f,%.2f V%.2f M%.2f,%.2f H%.2f" % (x0, y - 1.8, y - 4.4, x1, y - 1.8, y - 4.4, x0, y - 3.6, x1), 0.18, GREY),
               text(mid, y - 4.6, fmt(seg["length_mm"]), 3.2, "middle", True)]
        lines, tags = self._under(seg, room)
        finds, tx, low = self.find.get(seg["id"], []), a + 1.5, y + 1.8
        for n in finds:
            r = balloon_r(n)
            out += [path("M%.2f,%.2f V%.2f" % (tx + r, y, low)), balloon(tx + r, low + r, n)]
            tx += 2 * r + 1
        out += [text(tx if finds else mid, low + 2.2 + 3.2 * i + (1.4 if finds and len(lines) == 1 else 0), line, anchor="start" if finds else "middle", fill=GREY)
                for i, line in enumerate(lines)]
        low += max(3.2 * len(lines), 2 * max(map(balloon_r, finds)) + 0.8 if finds else 0)
        out += [text(mid, low + 2.4 + 3.4 * i, line, SIZE_ID, "middle", True, mono=True) for i, line in enumerate(tags)]
        for row in self.labels.get(seg["id"], []):                     # a mark where each label sits, in the order of the tags
            if row["at_mm"] is not None and row["run_mm"]:
                t = min(1.0, row["at_mm"] / row["run_mm"])
                out.append(rect(x0 + (x1 - x0) * (t if first else 1 - t) - 0.5, y - 1.5, 1.0, 3.0, "#fff", INK, 0.3))
        return "".join(out) + "</g>"

    # ---- pieces --------------------------------------------------------------------------------------
    def pieces(self, part, scale) -> list:
        """A connected part of the harness as pieces to put on sheets, ``[(width, height, draw(x, y))]``: one, if it fits a
        sheet, drawn to ``scale`` (mm on paper to the mm) or, if it is too large for that, as short as its text allows."""
        root = part[0]
        for by in (scale, 0.0):
            got, left = self._piece(root, self.kids[root], by, None)
            if not left:
                return [got]
        out, todo = [got], left
        while todo:
            node, on, key = todo.pop(0)
            got, left = self._piece(node, on, 0.0, key)
            out.append(got)
            todo = left + todo
        return out

    def _piece(self, root, on, scale, key) -> tuple:
        """``(piece, left)``: one piece from ``root`` along ``on``, and what of it has to go into others, ``[(node, on, key)]``.
        ``key``: of the cut it goes on from; ``("cut",) + key`` is where that was made."""
        again = self.sheets.later(("cut",) + key) if key else ""
        marks: dict = {}
        for turn in range(12):
            rows, left, size = self._place(root, on, scale, again, marks)
            new = [n for n in left if n not in marks]
            if not new:
                break
            for n in new if turn < 8 else self.d.nodes:                # room for the word that it goes on; it may move the cut
                if n not in marks:
                    self._cuts += 1
                    marks[n] = ("piece", n, self._cuts)
        for r in rows:
            for _x, cell in r["nodes"]:
                if isinstance(cell, Node) and cell.nid in marks and cell.nid not in left:
                    cell.hangs.pop()                                   # there was room after all

        def draw(x, y) -> str:
            back, front = [], []
            if key:
                self.sheets.here(key)
            for n in left:
                self.sheets.here(("cut",) + marks[n])
            for r in rows:
                base = y + r["y"]
                for seg, first, x0, x1, a, gap, drop in r["runs"]:
                    self.sheets.here(("segment", seg["id"]))
                    back.append(self._run(seg, first, x + x0, x + x1, x + a, gap, base, None if drop is None else y + drop))
                for nx, cell in r["nodes"]:
                    if isinstance(cell, Node) and not cell.again:
                        self.sheets.here(("node", cell.nid))
                    front.append(cell.draw(x + nx, base))
            return "".join(back + front)
        return (size[0], size[1], draw), [(n, edges, marks[n]) for n, edges in left.items()]

    def _place(self, root, on, scale, again, marks) -> tuple:
        """Lay a piece out: ``(rows, left, (width, height))``. A row is ``{y, runs, nodes}``; ``left`` has the runs there was no
        room for, by the node they leave."""
        room, high = self.sheets.width, self.sheets.high - TITLE
        rows, left, bottom, wide = [], {}, 0.0, 0.0
        cell = lambda n, again="": Node(self, n, again, self.sheets.later(marks[n]) if n in marks else "")      # noqa: E731
        # each row still to place: the node it leaves, where that is, how low it reaches, and the run it starts with
        todo = [(root, None, 0.0, None)]
        while todo:
            n, seg_on, x, drop = todo.pop()
            row, up, down = {"runs": [], "nodes": []}, 0.0, 0.0
            if seg_on is None:
                here = cell(n, again)
                x = here.left
                row["nodes"].append((x, here))
                up, down, end, go = here.up, here.down, x + here.right, on
                ways = [(n, x, here, go[1:])]
                go = go[0] if go else None
            else:
                here, go, end, ways = None, seg_on, x, []
            cut = None
            while go:
                m, seg = go
                at = n if not ways else ways[-1][0]
                far = LoopEnd(self, seg["between"][1]) if m is None else cell(m)
                a = end if here is not None else x                    # where the text of the run starts
                gap = max(self._need(seg), self.length[seg["id"]] * scale)
                mx = a + gap + far.left
                if mx + far.right > room + 1e-6:
                    cut = (at, go)
                    break
                x0 = x + here.out if here is not None else x
                row["runs"].append((seg, str(seg["between"][0]) == str(at), x0, mx - far.out, a, gap, drop if here is None else None))
                row["nodes"].append((mx, far))
                up, down = max(up, far.up, 7.2), max(down, far.down, self._low(seg, gap))
                end, x, here = mx + far.right, mx, far
                if m is None:
                    break
                ways.append((m, mx, far, self.kids[m][1:]))
                go = self.kids[m][0] if self.kids[m] else None
            if not row["nodes"] or (rows and bottom + BETWEEN + up + down > high + 1e-6):
                left.setdefault(n, []).append(seg_on)                  # the whole row goes into another piece
                continue
            if cut:
                left.setdefault(cut[0], []).append(cut[1])
            row["y"] = bottom + (BETWEEN if rows else 0) + up
            bottom = row["y"] + down
            wide = max(wide, end)
            rows.append(row)
            for m, mx, far, more in ways:                             # popped from the last: the farthest node's first branch
                todo += [(m, go, mx, row["y"] + far.under) for go in reversed(more)]
        return rows, left, (wide, bottom)
