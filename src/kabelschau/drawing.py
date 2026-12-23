"""A manufacturing drawing of a branching design (format 2), as one SVG.

Not a picture of the harness but the sheet you build it from: the topology drawn square, with every
run dimensioned, then a pin table per connector, the splices, the cut list, and the cables and
coverings to order. Runs are drawn in proportion to their lengths where that leaves room for the
labels, but the drawing is NOT to scale: build from the dimensions.

:func:`draw` takes a :class:`~kabelschau.design.Design` and returns the SVG text. It imports nothing
from the package, so the browser editor can run this file as it is.
"""
from __future__ import annotations

from xml.sax.saxutils import escape

INK = "#1d232a"
GREY = "#6f7780"
RULE = "#c9ced3"
FONT = "Inter, 'Segoe UI', Arial, sans-serif"
MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace"

COLORS = {"BK": "#000000", "WH": "#ffffff", "GY": "#999999", "PK": "#ff66cc", "RD": "#ff0000",
          "OG": "#ff8000", "YE": "#ffff00", "GN": "#00c000", "TQ": "#00ffff", "BU": "#0066ff",
          "VT": "#8000ff", "BN": "#895956",
          # the further codes render.py reads, with the same values (the editor draws them too)
          "OL": "#708000", "LB": "#a0dfff", "BG": "#ceb673", "IV": "#f5f0d0", "SL": "#708090",
          "CU": "#d6775e", "SN": "#aaaaaa", "SR": "#84878c", "GD": "#ffcf80"}

MARGIN = 40
MIN_RUN = 96          # shortest a run is drawn, in px, so its dimension fits
TARGET = 880          # the longest path through the harness is drawn about this long
ROW = 17
LINE = 12             # a further line of a cell
CHAR = 6.0            # how wide a character of a cell is: 10 px, monospaced
PART_COLUMNS = ("PART NO.", "TERMINAL", "SEAL")
# what a length may be off by where the design does not say: plus only, as IPC/WHMA-A-620 has it,
# but tighter than its table, which allows 25 mm on the shortest lead
LENGTH_TOLERANCE = "+3 mm or +2 %, whichever is more, and -0"
CONN_W, CONN_H = 96, 38


def _css(color) -> str | None:
    c = str(color or "")
    if not c:
        return None
    return c.split(":")[0] if c.startswith("#") else COLORS.get(c[:2].upper())


def _t(x, y, text, size=11, anchor="start", weight=400, fill=INK, family=FONT) -> str:
    return ('<text x="%.1f" y="%.1f" font-family="%s" font-size="%s" font-weight="%s" '
            'text-anchor="%s" fill="%s">%s</text>'
            % (x, y, family, size, weight, anchor, fill, escape(str(text))))


def _fmt(v) -> str:
    if v is None:
        return "?"
    return str(int(v)) if float(v).is_integer() else ("%.1f" % v)


def _size(r: dict) -> str:
    """A wire's size, short: its AWG number, or its cross-section such as 0.5 mm²; "" if neither."""
    for key, unit in (("awg", ""), ("mm2", " mm²")):
        v = r.get(key)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return ("%d" % v if float(v).is_integer() else ("%g" % v)) + unit
    return ""


# ---- layout ------------------------------------------------------------------------------------
def _layout(d):
    """Place every node. Returns ``(pos, tree, closing)``: positions by node id, the ids of the
    segments drawn as straight runs, and those that close a loop (drawn dashed, not to length)."""
    known = sorted(s["length_mm"] for s in d.segments if s["length_mm"])
    fallback = known[len(known) // 2] if known else 60.0
    length = {s["id"]: (s["length_mm"] or fallback) for s in d.segments}

    # a spanning forest: the first route found to each node is a straight run, the rest close loops
    tree_adj = {n: [] for n in d.nodes}
    tree, seen, order = set(), set(), []
    for root in d.nodes:
        if root in seen:
            continue
        seen.add(root)
        order.append(root)
        stack = [root]
        while stack:
            n = stack.pop()
            for nxt, seg in d._adj.get(n, []):
                if nxt not in seen:
                    seen.add(nxt)
                    tree.add(seg["id"])
                    tree_adj[n].append((nxt, seg))
                    tree_adj[nxt].append((n, seg))
                    stack.append(nxt)

    def farthest(start):
        best, stack, dist = (0.0, start), [(start, None, 0.0)], {}
        while stack:
            n, parent, at = stack.pop()
            dist[n] = at
            if at > best[0]:
                best = (at, n)
            for nxt, seg in tree_adj[n]:
                if nxt != parent:
                    stack.append((nxt, n, at + length[seg["id"]]))
        return best

    span = max([farthest(farthest(r)[1])[0] for r in order] or [0.0])
    scale = min(4.0, max(0.4, TARGET / span)) if span else 1.0

    memo: dict = {}

    def depth(n, parent):
        key = (n, parent)
        if key not in memo:
            memo[key] = max([length[s["id"]] + depth(m, n) for m, s in tree_adj[n] if m != parent] or [0.0])
        return memo[key]

    pos, y0, turn = {}, 0.0, 0
    for root in order:
        start = farthest(root)[1]                    # one end of the longest path: it runs left to right
        local = {}
        stack = [(start, None, (0.0, 0.0), (1, 0))]
        while stack:
            n, parent, p, direction = stack.pop()
            local[n] = p
            kids = sorted(((m, s) for m, s in tree_adj[n] if m != parent),
                          key=lambda ms: -(length[ms[1]["id"]] + depth(ms[0], n)))
            for i, (m, s) in enumerate(kids):
                if i == 0:
                    way = direction                  # the longest way on carries straight ahead
                else:
                    turn += 1                        # branches leave square, on alternate sides
                    side = 1 if turn % 2 else -1
                    way = (-direction[1] * side, direction[0] * side)
                run = max(MIN_RUN, length[s["id"]] * scale)
                stack.append((m, n, (p[0] + way[0] * run, p[1] + way[1] * run), way))
        top = min(p[1] for p in local.values())
        for n, p in local.items():
            pos[n] = (p[0], p[1] - top + y0)
        y0 = max(p[1] for p in pos.values()) + 150   # the next unconnected part goes underneath
    return pos, tree, [s for s in d.segments if s["id"] not in tree]


# ---- tables ------------------------------------------------------------------------------------
def _lines(text, width) -> list:
    """The text in lines that fit a cell ``width`` px wide, with nothing left out: broken at a space, or
    after a comma, slash or hyphen, else where the line is full."""
    text, n, out = str(text), max(4, int((width - 10) // CHAR)), []
    while len(text) > n:
        at = max(text.rfind(" ", 0, n + 1), *(text.rfind(c, 0, n) + 1 for c in ",/-"))
        at = at if at > n // 3 else n
        out.append(text[:at].rstrip())
        text = text[at:].lstrip()
    return out + [text]


def _roomy(cols, rows, room) -> list:
    """``cols`` with the columns of part numbers wide enough for the longest of them, as far as the
    table then still fits ``room`` px: a part number is read best in one piece."""
    spare, out = room - sum(c[1] for c in cols), []
    for i, (head, w, anchor) in enumerate(cols):
        if head in PART_COLUMNS:
            more = max(0, min(spare, max([len(r[i]) for r in rows]) * CHAR + 10 - w))
            w, spare = w + more, spare - more
        out.append((head, w, anchor))
    return out


def _table(x, y, title, cols, rows, subtitle=""):
    """A ruled table. ``cols`` is ``[(heading, width, anchor)]``; a cell is text, wrapped where it is
    longer than its column is wide, or ``("color", code)`` for a swatch. Returns ``(svg, height)``."""
    width = sum(c[1] for c in cols)
    # beside the title if both fit, else under it
    under = _lines(subtitle, width) if 7 * len(title) + CHAR * len(subtitle) + 30 > width and subtitle else []
    top = 20 + 13 * len(under)
    out = ['<rect x="%.1f" y="%.1f" width="%d" height="%d" fill="%s"/>' % (x, y, width, top, INK),
           _t(x + 7, y + 14, title, 11, weight=700, fill="#fff")]
    if subtitle and not under:
        out.append(_t(x + width - 7, y + 14, subtitle, 10, "end", fill="#d5d9dd"))
    out += [_t(x + 7, y + 27 + 13 * i, line, 10, fill="#d5d9dd") for i, line in enumerate(under)]
    cy = y + top
    cx = x
    for head, w, anchor in cols:
        out.append(_t(cx + (w - 6 if anchor == "end" else 6), cy + 12, head, 9, anchor, 600, GREY))
        cx += w
    cy += ROW
    for r in rows:
        out.append('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="0.6"/>'
                   % (x, cy, x + width, cy, RULE))
        cx, deep = x, 1
        for cell, (_h, w, anchor) in zip(r, cols):
            if isinstance(cell, tuple):
                css = _css(cell[1])
                if css:
                    out.append('<rect x="%.1f" y="%.1f" width="9" height="9" rx="2" fill="%s" '
                               'stroke="%s" stroke-width="0.7"/>' % (cx + 6, cy + 4, css, INK))
                out.append(_t(cx + 19, cy + 12, cell[1] or "", 10, family=MONO))
            elif cell not in (None, ""):
                lines = _lines(cell, w)
                deep = max(deep, len(lines))
                out += [_t(cx + (w - 6 if anchor == "end" else 6), cy + 12 + LINE * i, line, 10, anchor, family=MONO)
                        for i, line in enumerate(lines)]
            cx += w
        cy += ROW + LINE * (deep - 1)
    out.append('<rect x="%.1f" y="%.1f" width="%d" height="%.1f" fill="none" stroke="%s" '
               'stroke-width="1"/>' % (x, y, width, cy - y, INK))
    return "".join(out), cy - y


def _balloon(x, y, number, tx=None, ty=None) -> str:
    """A find number in a circle at (x, y), with a leader to (tx, ty) when given."""
    lead = "" if tx is None else ('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="0.8"/>'
                                  % (x, y, tx, ty, INK))
    return (lead + '<circle cx="%.1f" cy="%.1f" r="8" fill="#fff" stroke="%s" stroke-width="1"/>' % (x, y, INK)
            + _t(x, y + 3.5, str(number), 9, "middle", 700, family=MONO))


def _face(d, cid, x, y, width):
    """The cavities of a connector in a row, pin 1 first and marked, each filled with the colour of
    its wire and crossed where it stays empty. Nominal: the format does not hold the housing's
    shape, so the row says which cavity takes which wire, not how the housing looks. Returns
    ``(svg, height)``; nothing for a connector with no numbered pins."""
    names = d.pin_names(cid)
    n = len(names)
    if n < 1:
        return "", 0
    per = min(n, max(1, int((width - 96) // 13)))            # cavities to a line
    cell = min(18.0, (width - 96) / per)
    out = [_t(x, y + 12, "CAVITIES", 8, weight=600, fill=GREY), _t(x, y + 22, "pin 1 first", 7, fill=GREY)]
    held = d.populated().get(cid, [])                 # a shield terminated there fills it too
    for i in range(n):
        key = "%s.%s" % (cid, names[i])
        ws = [w for w in d.wires if key in (w["_from"]["key"], w["_to"]["key"])]
        cx, cy = x + 92 + (i % per) * cell, y + 3 + (i // per) * (cell + 9)
        css = _css(ws[0].get("color")) if ws else None
        out.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="%s" stroke="%s" stroke-width="%s"/>'
                   % (cx, cy, cell - 2, cell - 2, css or "#fff", INK, "1.8" if i == 0 else "0.8"))
        if not ws and names[i] not in held:
            out.append('<path d="M%.1f,%.1f l%.1f,%.1f m0,%.1f l%.1f,%.1f" stroke="%s" stroke-width="0.6"/>'
                       % (cx, cy, cell - 2, cell - 2, -(cell - 2), -(cell - 2), cell - 2, GREY))
        out.append(_t(cx + (cell - 2) / 2, cy + cell + 5, names[i], 7, "middle", 700 if i == 0 else 400, family=MONO))
    rows = (n - 1) // per + 1
    return "".join(out), rows * (cell + 9) + 6


def _pins(d, cid):
    """Pin names of a connector, in order: its cavities (by name, else number), then any other named
    pins that wires use."""
    numbered = d.pin_names(cid)
    return numbered + [p for p in d.populated()[cid] if p not in numbered]


# ---- the sheet ---------------------------------------------------------------------------------
def draw(d, date: str = "") -> str:
    """The manufacturing drawing of design ``d`` as SVG text. ``date`` is printed in the title
    block when given (it is left out by default so the output depends only on the design)."""
    pos, tree, closing = _layout(d)
    info, load = d.segment_info(), d.segment_load()
    xs, ys = [p[0] for p in pos.values()] or [0], [p[1] for p in pos.values()] or [0]
    ox, oy = MARGIN + 60 - min(xs), MARGIN + 110 - min(ys)
    P = {n: (p[0] + ox, p[1] + oy) for n, p in pos.items()}
    body = []
    bom = d.bom()
    find = {ref: b["find"] for b in bom if b["kind"] in ("connector", "covering", "splice") for ref in b["refs"]}

    def run_label(seg) -> str:
        i = info[seg["id"]]
        bits = [seg["id"], "%d wire%s" % (i["wires"], "" if i["wires"] == 1 else "s")]
        if i["diameter_mm"]:
            bits.append("⌀%s" % _fmt(i["diameter_mm"]))
        if seg.get("covering"):
            bits.append(str(seg["covering"]))
        return "  ·  ".join(bits)

    # runs, each with its dimension
    for seg in d.segments:
        (x1, y1), (x2, y2) = P[seg["between"][0]], P[seg["between"][1]]
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        dim = "%s" % _fmt(seg["length_mm"])
        if seg["id"] not in tree:
            body.append('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="2" '
                        'stroke-dasharray="7 5"/>' % (x1, y1, x2, y2, INK))
            body.append('<rect x="%.1f" y="%.1f" width="150" height="30" fill="#fff"/>' % (mx - 75, my - 15))
            body.append(_t(mx, my - 2, dim + " mm", 12, "middle", 700))
            body.append(_t(mx, my + 11, run_label(seg) + "  ·  closes a loop", 9, "middle", fill=GREY))
            continue
        width = 2 + min(6, len(load[seg["id"]]) ** 0.5 * 1.6)
        body.append('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="%.1f" '
                    'stroke-linecap="round"/>' % (x1, y1, x2, y2, INK, width))
        if abs(y2 - y1) < 1:                         # horizontal: dimension above, details below
            a, b, dy = min(x1, x2), max(x1, x2), my - 20
            body.append('<path d="M%.1f,%.1f V%.1f M%.1f,%.1f V%.1f M%.1f,%.1f H%.1f" fill="none" '
                        'stroke="%s" stroke-width="0.8"/>'
                        % (a, my - 8, dy - 4, b, my - 8, dy - 4, a, dy, b, GREY))
            body.append('<rect x="%.1f" y="%.1f" width="44" height="14" fill="#fff"/>' % (mx - 22, dy - 8))
            body.append(_t(mx, dy + 4, dim, 12, "middle", 700))
            body.append(_t(mx, my + 17, run_label(seg), 9, "middle", fill=GREY))
            if seg["id"] in find:
                bx = a + (b - a) * 0.86
                body.append(_balloon(bx, my + 34, find[seg["id"]], bx, my + 3))
        else:                                        # vertical: dimension to the right, details left
            a, b, dx = min(y1, y2), max(y1, y2), mx + 20
            body.append('<path d="M%.1f,%.1f H%.1f M%.1f,%.1f H%.1f M%.1f,%.1f V%.1f" fill="none" '
                        'stroke="%s" stroke-width="0.8"/>'
                        % (mx + 8, a, dx + 4, mx + 8, b, dx + 4, dx, a, b, GREY))
            body.append('<rect x="%.1f" y="%.1f" width="40" height="16" fill="#fff"/>' % (dx - 4, my - 8))
            body.append(_t(dx + 6, my + 4, dim, 12, weight=700))
            body.append(_t(mx - 10, my + 3, run_label(seg), 9, "end", fill=GREY))
            if seg["id"] in find:
                by = a + (b - a) * 0.25
                body.append(_balloon(mx - 30, by, find[seg["id"]], mx - 3, by))

    # labels on runs: a tick where each sits, with its distance from the run's first end
    seg_by_id = {s["id"]: s for s in d.segments}
    labels = d.labels()
    for l in labels:
        seg = seg_by_id.get(l["where"])
        if seg is None or seg["id"] not in tree or l["at_mm"] is None or not l["run_mm"]:
            continue
        (x1, y1), (x2, y2) = P[seg["between"][0]], P[seg["between"][1]]
        t = min(1.0, l["at_mm"] / l["run_mm"])
        x, y = x1 + (x2 - x1) * t, y1 + (y2 - y1) * t
        flat = abs(y2 - y1) < 1
        body.append('<rect x="%.1f" y="%.1f" width="%d" height="%d" fill="#fff" stroke="%s" stroke-width="1.4"/>'
                    % (((x - 3, y - 9, 6, 18) if flat else (x - 9, y - 3, 18, 6)) + (INK,)))
        tag = "%s @ %s" % (l["label"], _fmt(l["at_mm"]))
        body.append(_t(x, y + 42, tag, 9, "middle", 700, family=MONO) if flat
                    else _t(x - 14, y + 16, tag, 9, "end", 700, family=MONO))

    # nodes over the runs
    for nid, node in d.nodes.items():
        x, y = P[nid]
        if node["kind"] == "connector":
            c = d.connectors[nid]
            body.append('<rect x="%.1f" y="%.1f" width="%d" height="%d" rx="4" fill="#fff" stroke="%s" '
                        'stroke-width="1.6"/>' % (x - CONN_W / 2, y - CONN_H / 2, CONN_W, CONN_H, INK))
            label = str(c.get("label") or "")
            body.append(_t(x, y + (-2 if label else 4.5), nid, 13, "middle", 700, family=MONO))
            if label:
                body.append(_t(x, y + 11, label if len(label) <= 15 else label[:14] + "\u2026", 9, "middle", fill=GREY))
            if nid in find:
                body.append(_balloon(x + CONN_W / 2 + 6, y - CONN_H / 2 - 8, find[nid], x + CONN_W / 2 - 4, y - CONN_H / 2 + 3))
        else:
            body.append('<circle cx="%.1f" cy="%.1f" r="5.5" fill="%s"/>' % (x, y, INK))
            body.append(_t(x + 9, y - 9, nid, 10, weight=700, family=MONO))
    at_node: dict = {}
    for sid, sp in d.splices.items():
        x, y = P[sp["at"]]
        k = at_node.setdefault(sp["at"], 0)
        at_node[sp["at"]] += 1
        sx, sy = x + 16 + k * 44, y + CONN_H / 2 + 14 if sp["at"] in d.connectors else y + 16
        body.append('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="1"/>'
                    % (x, y, sx, sy, INK))
        body.append('<rect x="%.1f" y="%.1f" width="10" height="10" fill="#fff" stroke="%s" '
                    'stroke-width="1.5" transform="rotate(45 %.1f %.1f)"/>' % (sx - 5, sy - 5, INK, sx, sy))
        body.append(_t(sx + 10, sy + 4, sid, 10, weight=700, family=MONO))
        if sid in find and at_node[sp["at"]] == 1:      # one number for every splice: once at each node
            body.append(_balloon(sx - 2, sy + 20, find[sid], sx, sy + 7))
    for lid, end in d.loose_ends.items():                # beside the splices there: a wire end with nothing on it
        x, y = P[end["at"]]
        k = at_node.setdefault(end["at"], 0)
        at_node[end["at"]] += 1
        sx, sy = x + 16 + k * 44, y + CONN_H / 2 + 14 if end["at"] in d.connectors else y + 16
        body.append('<g data-loose="%s"><path d="M%.1f,%.1f L%.1f,%.1f" stroke="%s" stroke-width="1"/>'
                    '<circle cx="%.1f" cy="%.1f" r="3.5" fill="#fff" stroke="%s" stroke-width="1.5"/>'
                    % (escape(lid, {'"': "&quot;"}), x, y, sx, sy, INK, sx, sy, INK)
                    + _t(sx + 7, sy + 4, lid, 10, weight=700, family=MONO) + "</g>")

    diagram_w = max(xs) - min(xs) + 2 * MARGIN + 180
    sheet_w = max(1100.0, diagram_w)
    y = max(ys) - min(ys) + MARGIN + 110 + 80

    # a pin table per connector, packed into columns
    cols = [("PIN", 38, "start"), ("SIGNAL", 96, "start"), ("COLOUR", 58, "start"),
            ("SIZE", 60, "end"), ("WIRE", 46, "start"), ("TO", 74, "start")]
    tw, gap = sum(c[1] for c in cols), 20
    per_row = max(1, int((sheet_w - 2 * MARGIN + gap) // (tw + gap)))
    heights = [y] * per_row
    for cid, c in d.connectors.items():
        rows = []
        for pin in _pins(d, cid):
            key = "%s.%s" % (cid, pin)
            ws = [w for w in d.wires if key in (w["_from"]["key"], w["_to"]["key"])]
            shields = [e["ref"] for e in d.shield_ends if e["to"] == key]     # terminated here, one end
            if not ws and not shields:
                rows.append([pin, "", "", "", "", ""])
            for i, w in enumerate(ws):
                far = w["_to"]["key"] if w["_from"]["key"] == key else w["_from"]["key"]
                rows.append([pin if i == 0 else "", str(w.get("signal") or ""), ("color", str(w.get("color") or "")),
                             _size(w), w["id"], far])
            for i, ref in enumerate(shields):
                rows.append([pin if not ws and i == 0 else "", "shield", "", "", ref, ""])
        style = d.styles.get(str(c.get("style"))) or {}
        k = heights.index(min(heights))
        title = cid + ("   " + str(c["label"]) if c.get("label") else "")
        order = " ".join(str(style[x]) for x in ("maker", "part") if style.get(x))      # what to buy, if known
        sub = (order or str(style.get("model") or "")) + ("  (pre-built)" if style.get("prebuilt") else "")
        svg, h = _table(MARGIN + k * (tw + gap), heights[k], title, cols, rows, sub)
        body.append(svg)
        heights[k] += h
        if not style.get("prebuilt"):
            face, fh = _face(d, cid, MARGIN + k * (tw + gap), heights[k] + 4, tw)
            body.append(face)
            heights[k] += fh + (4 if fh else 0)
        heights[k] += 18
    y = max(heights) + 12

    def full(title, cols, rows, y):
        if not rows:
            return y
        svg, h = _table(MARGIN, y, title, _roomy(cols, rows, sheet_w - 2 * MARGIN), rows)
        body.append(svg)
        return y + h + 22

    y = full("SPLICES", [("SPLICE", 80, "start"), ("AT", 70, "start"), ("JOINS", 520, "start")],
             [[sid, sp["at"], ",  ".join(
                 ["%s (%s)" % (w["id"], w["_to"]["key"] if w["_from"]["key"] == sid else w["_from"]["key"])
                  for w in d.wires if sid in (w["_from"]["key"], w["_to"]["key"])]
                 + ["%s (shield)" % e["ref"] for e in d.shield_ends if e["to"] == sid])]
              for sid, sp in d.splices.items()], y)
    ends = d.ends()
    y = full("ENDS IN NO CONNECTOR", [("END", 80, "start"), ("AT", 70, "start"), ("WIRE", 60, "start"), ("SIZE", 56, "start"),
                            ("COLOUR", 90, "start"), ("FINISH", 90, "start"), ("STRIP mm", 70, "end"), ("GOES TO", 260, "start")],
             [[e["at"], d.loose_ends[e["at"]]["at"], e["wire"], _size(e), ("color", e["color"]), e["finish"],
               "" if e["strip_mm"] is None else _fmt(e["strip_mm"]), e["goes_to"]] for e in ends if e["kind"] == "loose"], y)
    inside, cables = set(d.prebuilt_wires()), d.cut_cables()
    y = full("CUT LIST",
             [("WIRE", 54, "start"), ("SIGNAL", 110, "start"), ("COLOUR", 62, "start"), ("SIZE", 60, "end"),
              ("CABLE", 70, "start"), ("FROM", 80, "start"), ("TO", 80, "start"), ("ROUTED mm", 80, "end"),
              ("CUT mm", 70, "end"), ("ROUTE", 300, "start")],
             [[r["wire"], r["signal"], ("color", r["color"]), _size(r), r["cable"], r["from"], r["to"],
               _fmt(r["length_mm"]), _fmt(r["cut_mm"]), r["route"]] for r in d.cut_list() if r["wire"] not in inside], y)
    y = full("WIRE TO CUT", [("SIZE", 60, "end"), ("COLOUR", 70, "start"), ("WIRES", 60, "end"),
                             ("TOTAL mm", 90, "end"), ("NOTE", 240, "start")],
             [[_size(t) or "?", ("color", t["color"]), str(t["wires"]), _fmt(t["total_mm"]),
               "+ %d of unknown length" % t["unknown"] if t["unknown"] else ""] for t in d.cut_summary()], y)
    y = full("CABLES", [("CABLE", 80, "start"), ("TYPE", 200, "start"), ("SHIELD", 60, "start"),
                        ("TWISTED", 66, "start"), ("CORES", 200, "start"), ("CUT mm", 70, "end")],
             [[c["cable"], c["type"], "yes" if c["shield"] else "", "yes" if c["twisted"] else "",
               ", ".join(c["wires"]), _fmt(c["cut_mm"])] for c in cables], y)
    y = full("COVERINGS", [("COVERING", 200, "start"), ("ON RUNS", 240, "start"), ("TOTAL mm", 90, "end"),
                           ("NOTE", 200, "start")],
             [[c["covering"], ", ".join(c["segments"]), _fmt(c["total_mm"]),
               "+ %d run(s) of unknown length" % c["unknown"] if c["unknown"] else ""]
              for c in d.coverings()], y)

    ends = [e for e in ends if e["kind"] != "loose"]     # those have a table of their own
    if any(e["terminal"] or e["seal"] or e["strip_mm"] is not None for e in ends):
        y = full("WIRE ENDS",
                 [("WIRE", 60, "start"), ("END", 50, "start"), ("AT", 110, "start"), ("SIZE", 60, "start"),
                  ("COLOUR", 90, "start"), ("TERMINAL", 170, "start"), ("SEAL", 130, "start"),
                  ("STRIP mm", 70, "end"), ("SAME TERMINAL AS", 200, "start")],
                 [[e["wire"], e["end"], e["at"], _size(e), ("color", e["color"]), e["terminal"], e["seal"],
                   "" if e["strip_mm"] is None else _fmt(e["strip_mm"]), e["shared"]] for e in ends], y)

    y = full("LABELS",
             [("LABEL", 60, "start"), ("TEXT", 300, "start"), ("KIND", 70, "start"), ("ON", 110, "start"),
              ("AT mm", 70, "end"), ("PART NO.", 160, "start")],
             [[l["label"], l["text"], l["kind"], l["where"], "" if l["at_mm"] is None else _fmt(l["at_mm"]),
               l["part"]] for l in labels], y)

    y = full("BILL OF MATERIALS",
             [("FIND", 44, "end"), ("KIND", 86, "start"), ("ITEM", 250, "start"), ("MAKER", 90, "start"),
              ("PART NO.", 130, "start"), ("QTY", 70, "end"), ("UNIT", 44, "start"), ("NOTE", 280, "start")],
             [[str(b["find"]), b["kind"], b["item"], b["maker"], b["part"], _fmt(b["qty"]), b["unit"],
               b["note"]] for b in bom], y)

    notes = list(d.meta.get("notes") or [])
    if d.meta.get("workmanship") not in (None, ""):
        notes.append("Workmanship: %s." % str(d.meta["workmanship"]).rstrip("."))
    notes.append("Not to scale. Dimensions in mm, measured along the run: from the centre of a branch point, "
                 "and to the face of a housing its wires enter by.")
    notes.append("Length tolerance unless stated: %s." % str(d.meta.get("length_tolerance") or LENGTH_TOLERANCE).rstrip("."))
    if bom:
        notes.append("A number in a circle is the FIND number of that part in the bill of materials.")
    if cables:
        notes.append("A wire in a cable that CABLES lists is a core of it: cut the cable, once, to its length there. WIRE TO "
                     "CUT is the loose wire only.")
    if inside:
        notes.append("%d wire%s run%s inside a finished cable assembly, bought as it comes: %s in the pin tables, and not in the "
                     "cut list." % (len(inside), *(("", "s", "it is") if len(inside) == 1 else ("s", "", "they are"))))
    if any(e["terminal"] for e in ends):
        notes.append("Crimp every terminal with the tool, and to the crimp height, that its maker gives for the wire's gauge; "
                     "strip lengths are in WIRE ENDS.")
    tests = d.test_table() + d.isolation()
    if tests:
        notes.append("Test every harness built: continuity along each net, and none between nets or to a pin "
                     "listed open (%d checks in the test table)." % len(tests)
                     + (" Reach a loose or soldered end by hand: ENDS IN NO CONNECTOR says what is bare there." if d.loose_ends else ""))
    if d.connectors:
        notes.append("CAVITIES shows which cavity takes which wire, pin 1 with a heavy outline. It is not the "
                     "housing's shape: find pin 1 by the marking on the housing itself.")
    if d.allowance["per_end_mm"] or d.allowance["percent"]:
        notes.append("Cut lengths include an allowance of %s%% plus %s mm at each end."
                     % (_fmt(d.allowance["percent"]), _fmt(d.allowance["per_end_mm"])))
    if any(i["diameter_mm"] for i in info.values()):
        notes.append("⌀ is the estimated bundle diameter; keep the bend radius to at least 6 diameters.")
    if d.errors or d.warnings:
        notes.append("This design has %d error(s) and %d warning(s): see Problems in the editor before building."
                     % (len(d.errors), len(d.warnings)))
    release = d.release()
    if not release["formal"]:
        notes.append(release["message"])
    body.append(_t(MARGIN, y + 4, "NOTES", 11, weight=700))
    y += 17
    for k, n in enumerate(notes, 1):
        body.append(_t(MARGIN, y + 4, "%d." % k, 10, fill=GREY, family=MONO))
        body.append(_t(MARGIN + 22, y + 4, n, 10, fill=GREY))
        y += 15

    head = [_t(MARGIN, MARGIN + 14, d.name, 22, weight=700),
            _t(MARGIN, MARGIN + 34, "%d connectors  ·  %d branch nodes  ·  %d runs  ·  %d wires  ·  %d splices"
               % (len(d.connectors), len(d.nodes) - len(d.connectors), len(d.segments), len(d.wires),
                  len(d.splices)), 11, fill=GREY),
            _t(sheet_w - MARGIN, MARGIN + 14, "HARNESS DRAWING", 11, "end", 700),
            _t(sheet_w - MARGIN, MARGIN + 30, "  ·  ".join(x for x in (
                "P/N %s" % d.meta["part_number"] if d.meta.get("part_number") not in (None, "") else "",
                "Rev %s" % d.meta["revision"] if d.meta.get("revision") not in (None, "") else "",
                str(d.meta.get("author") or ""), str(d.meta.get("date") or date or ""), "Kabelschau") if x),
               10, "end", fill=GREY),
            '<line x1="%d" y1="%d" x2="%.1f" y2="%d" stroke="%s" stroke-width="1.5"/>'
            % (MARGIN, MARGIN + 46, sheet_w - MARGIN, MARGIN + 46, INK)]
    height = y + MARGIN
    if not release["formal"]:      # a design not ready to be made still draws, to show what is there, as a draft
        words = "NOT FOR MANUFACTURE  \u00b7  %s" % release["summary"].upper()
        body.append('<rect x="%d" y="%d" width="%.1f" height="22" fill="#c8102e"/>' % (MARGIN, MARGIN + 54, sheet_w - 2 * MARGIN)
                    + _t(sheet_w / 2, MARGIN + 69, words, 12, "middle", 700, fill="#fff"))
        for wy in range(260, int(height), 420):
            body.append('<text x="%.1f" y="%d" font-family="%s" font-size="54" font-weight="700" text-anchor="middle" '
                        'fill="#c8102e" fill-opacity="0.16" transform="rotate(-18 %.1f %d)">%s</text>'
                        % (sheet_w / 2, wy, FONT, sheet_w / 2, wy, "NOT FOR MANUFACTURE"))
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">'
            '<rect width="100%%" height="100%%" fill="#fff"/>%s%s</svg>\n'
            % (sheet_w, height, sheet_w, height, "".join(head), "".join(body)))
