"""Sheets of paper for the manufacturing drawing (drawing.py): text measured before it is set, tables
that go on in the next column and on the next sheet, and a count of the sheets that later ones and
earlier ones can name. All in millimetres, as printed.

No text is smaller than ``SMALL``. How wide a text comes out is taken from the letter widths of
Helvetica and Arial (``letters.json``, which the PDF writer sets its text by as well) and, for letters
of one width, from the widest of the usual fonts. So what fits here fits in a browser and in the PDF.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from functools import lru_cache, partial
from pathlib import Path
from xml.sax.saxutils import escape

PAPERS = {"A3": (420, 297), "A4": (297, 210)}      # landscape
SMALL = 2.5                # the smallest text: 7 pt, its capitals 1.8 mm high, the least ISO 3098 has for lettering
BORDER, INSET, GAP = 10.0, 3.0, 5.0                # paper to border, border to what is in it, between two things
PAD, LINE, ROW = 1.2, 3.2, 4.3                     # beside a cell's text; a further line of a cell; a row of one line
HEADS, FOOT = 4.2, 4.2                             # a table's headings; the line that says where it goes on

INK, GREY, RULE, RED = "#1d232a", "#5a626b", "#c9ced3", "#c8102e"
SANS = "Arial, Helvetica, 'Liberation Sans', sans-serif"
MONO = "Consolas, 'DejaVu Sans Mono', 'Courier New', monospace"

COLORS = {"BK": "#000000", "WH": "#ffffff", "GY": "#999999", "PK": "#ff66cc", "RD": "#ff0000",
          "OG": "#ff8000", "YE": "#ffff00", "GN": "#00c000", "TQ": "#00ffff", "BU": "#0066ff",
          "VT": "#8000ff", "BN": "#895956",
          # the further codes render.py reads, with the same values (the editor draws them too)
          "OL": "#708000", "LB": "#a0dfff", "BG": "#ceb673", "IV": "#f5f0d0", "SL": "#708090",
          "CU": "#d6775e", "SN": "#aaaaaa", "SR": "#84878c", "GD": "#ffcf80"}


def css(color):
    """The first colour of a wire (its base; a stripe is told by the code beside it), or None. A hex colour
    only as such: it is written into the drawing as it is."""
    c = str(color or "").strip()
    if c.startswith("#"):
        c = c.split(":")[0]
        return c if re.fullmatch(r"#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})", c) else None
    return COLORS.get(c[:2].upper())


# ---- text --------------------------------------------------------------------------------------
_LETTERS = json.loads(Path(__file__).with_name("letters.json").read_text(encoding="utf-8"))
_ONE = 0.602               # of the fonts with one width: Courier and DejaVu Sans Mono; Consolas is narrower
_REF = 0xF0000             # a number not known yet stands in the text as one letter from here on (Sheets.later)


@lru_cache(maxsize=None)
def _em(c: str, bold: bool, mono: bool) -> float:
    if ord(c) >= _REF:
        return 1.81                                 # three figures
    if unicodedata.combining(c):
        return 0.0
    try:
        byte = c.encode("cp1252")[0]
    except UnicodeEncodeError:
        return 1.0                                  # drawn in whatever font has it: none is wider than its height
    return _ONE if mono else (_LETTERS["bold" if bold else "normal"][byte - 32] / 1000 if byte >= 32 else 0.0)


def width(s: str, size: float = SMALL, bold: bool = False, mono: bool = False) -> float:
    return size * sum(_em(c, bold, mono) for c in s)


def clean(s) -> str:
    """A text on one line, without what an SVG cannot hold."""
    return re.sub("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff\ufffe\uffff]", "", str(s)).strip()


def wrap(s, room: float, size: float = SMALL, bold: bool = False, mono: bool = False, most: int = 0, short=None) -> list:
    """The text in lines that fit ``room``, with nothing left out: broken at a space; inside a word only
    where the word alone is longer than a line, then after a comma, slash or hyphen if there is one.
    With ``most``, no more lines than that, the last ending in "…" where there was more; the dictionary ``short``
    then gets the whole text, for a note."""
    room -= 0.1
    out, line = [], ""
    for word in re.split(r"[ \t\r\n]+", clean(s)):
        if width(line + " " + word if line else word, size, bold, mono) <= room:
            line = line + " " + word if line else word
            continue
        if line:
            out.append(line)
        while width(word, size, bold, mono) > room:
            n, w = 0, 0.0
            while n < len(word) and w + size * _em(word[n], bold, mono) <= room:
                w += size * _em(word[n], bold, mono)
                n += 1
            n = max(1, n)
            at = max(word.rfind(c, 0, n) + 1 for c in ",/-;")
            n = at if at > n // 3 else n
            out.append(word[:n])
            word = word[n:]
        line = word
    if line or not out:
        out.append(line)
    if most and len(out) > most:
        if short is not None:
            short[clean(s)] = None
        last = out[most - 1]
        while last and width(last + "…", size, bold, mono) > room:
            last = last[:-1]
        out = out[:most - 1] + [last.rstrip() + "…"]
    return out


def text(x, y, s, size=SMALL, anchor="start", bold=False, fill=INK, mono=False) -> str:
    return '<text x="%.2f" y="%.2f" font-size="%g"%s%s%s fill="%s">%s</text>' % (
        x, y, size, ' font-family="%s"' % MONO if mono else "", ' font-weight="700"' if bold else "",
        ' text-anchor="%s"' % anchor if anchor != "start" else "", fill, escape(clean(s)))


def fmt(v) -> str:
    if v is None:
        return "?"
    return str(int(v)) if float(v).is_integer() else ("%.1f" % v)


def rect(x, y, w, h, fill="none", stroke="", thick=0.25, more="") -> str:
    return '<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" fill="%s"%s%s/>' % (
        x, y, w, h, fill, ' stroke="%s" stroke-width="%g"' % (stroke, thick) if stroke else "", more)


def path(d, thick=0.25, stroke=INK, more="") -> str:
    return '<path d="%s" fill="none" stroke="%s" stroke-width="%g"%s/>' % (d, stroke, thick, more)


def quoted(s) -> str:
    return escape(clean(s), {'"': "&quot;"})


def balloon(x, y, number) -> str:
    """A find number in a circle."""
    return ('<g data-find="%s"><circle cx="%.2f" cy="%.2f" r="%.2f" fill="#fff" stroke="%s" stroke-width="0.25"/>'
            % (number, x, y, balloon_r(number), INK) + text(x, y + 0.9, number, SMALL, "middle", True, mono=True) + "</g>")


def balloon_r(number) -> float:
    return max(2.7, width(str(number), SMALL, True, True) / 2 + 0.6)


# ---- tables ------------------------------------------------------------------------------------
class Table:
    """A ruled table that can be cut between any two of its lines. ``cols`` is ``[(heading, anchor)]``; a cell is
    text, wrapped where it is longer than its column is wide, or ``("color", code)`` for a swatch.
    It is as wide as what is in it, up to ``room``, or just ``wide``. ``high`` is all the height a column of an empty
    sheet has: a row taller than that is cut too. ``keep`` names the columns whose cells are to stay in one
    piece if that is possible. ``extra`` lines, ``(height, draw(x, y))``, follow the rows."""

    def __init__(self, title, cols, rows, room, high, sub="", side="", keep=(), wide=0.0, mono=True, extra=()):
        self.title, self.side, self.mono, self.cols, self.short = clean(title), side, mono, cols, {}
        self.widths = self._widths(rows, wide or room, keep, bool(wide))
        self.width = sum(self.widths)
        self.bar = wrap(self.title, self.width - 3 - (width(side) + 3 if side else 0), 2.9, True, most=8, short=self.short)
        self.sub = wrap(sub, self.width - 3, most=8, short=self.short) if clean(sub) else []
        self.heads = any(h for h, _a in cols)
        most = max(1, int((high - self._top(False) - FOOT - ROW) // LINE))
        self.lines = []
        for row in rows:
            cells = [cell if isinstance(cell, tuple) else wrap("" if cell is None else cell, w - 2 * PAD, mono=mono)
                     for cell, w in zip(row, self.widths)]
            deep = max(1 if isinstance(c, tuple) else len(c) for c in cells)
            for at in range(0, deep, most):
                some = [(c if not at else "") if isinstance(c, tuple) else c[at:at + most] for c in cells]
                tall = ROW + LINE * (max(1 if isinstance(c, tuple) else len(c) for c in some) - 1)
                self.lines.append((tall, partial(self._row, some, not at), True))
        self.lines += [(h, draw, False) for h, draw in extra]

    def _widths(self, rows, room, keep, stretch):
        def cell(v):
            return 3.4 + width(clean(v[1]), mono=True) if isinstance(v, tuple) else width(clean("" if v is None else v), mono=self.mono)
        heads = [width(h, SMALL, True) for h, _a in self.cols]
        want = [max([heads[i]] + [cell(r[i]) for r in rows]) + 2 * PAD + 0.2 for i in range(len(self.cols))]
        least = [min(w, max(h, width("000000", mono=True)) + 2 * PAD + 0.2) for w, h in zip(want, heads)]
        whole = [w if c[0] in keep else lo for c, w, lo in zip(self.cols, want, least)]
        low = whole if sum(whole) <= room else least
        if sum(want) > room:                        # the widest give way, down to what a heading needs
            lo, hi = 0.0, max(want)
            for _ in range(30):
                cap = (lo + hi) / 2
                lo, hi = (lo, cap) if sum(max(a, min(w, cap)) for a, w in zip(low, want)) > room else (cap, hi)
            want = [max(a, min(w, lo)) for a, w in zip(low, want)]
        more = (room - sum(want)) / len(want) if stretch else 0
        return [w + more for w in want]

    def _row(self, cells, first, x, y) -> str:
        out, cx = ['<g data-row="%s">' % ("" if first else "on")], x
        for cell, w, (_h, anchor) in zip(cells, self.widths, self.cols):
            if isinstance(cell, tuple):
                fill = css(cell[1])
                if fill:
                    out.append(rect(cx + PAD, y + 0.9, 2.5, 2.5, fill, INK, 0.15))
                if clean(cell[1]):
                    out.append(text(cx + PAD + 3.4, y + 3.05, cell[1], mono=True))
            else:
                at = cx + (w - PAD if anchor == "end" else PAD)
                out += [text(at, y + 3.05 + LINE * i, line, anchor=anchor, mono=self.mono) for i, line in enumerate(cell) if line]
            cx += w
        return "".join(out) + "</g>"

    def _top(self, on: bool) -> float:
        """How high the bar with the title is, with the headings under it."""
        return ((5.2 if on else 1.4 + 3.8 * len(self.bar) + LINE * len(self.sub) + (0.6 if self.sub else 0))
                + (HEADS if self.heads else 0))

    def fill(self, i: int, high: float) -> tuple:
        """``(next, height)`` of a part that starts at line ``i`` and is no higher than ``high``. It has one line at least."""
        tall = self._top(i > 0)
        n = i
        while n < len(self.lines) and (n == i or tall + self.lines[n][0] <= high):
            tall += self.lines[n][0]
            n += 1
        return n, tall

    def least(self, i: int) -> float:
        """What the start of a part takes: its headings, and three lines if there are as many."""
        return self._top(i > 0) + sum(h for h, _d, _r in self.lines[i:i + 3])

    def part(self, x, y, i, high, came="") -> tuple:
        """``(svg, next, height)`` of such a part. ``came`` says where the table comes from, on another sheet."""
        n, tall = self.fill(i, high)
        bar = self._top(i > 0) - (HEADS if self.heads else 0)
        out = ['<g data-table="%s">' % quoted(self.title), rect(x, y, self.width, bar, INK)]
        if i:
            tail = ", continued" + (" from sheet %s" % came if came else "")
            out.append(text(x + 1.5, y + 3.7, wrap(self.title, self.width - 3 - width(tail, 2.9, True), 2.9, True, most=1)[0] + tail,
                            2.9, bold=True, fill="#fff"))
        else:
            out += [text(x + 1.5, y + 3.7 + 3.8 * k, line, 2.9, bold=True, fill="#fff") for k, line in enumerate(self.bar)]
            out += [text(x + 1.5, y + 3.8 * len(self.bar) + 3.4 + LINE * k, line, fill="#d5d9dd") for k, line in enumerate(self.sub)]
            if self.side:
                out.append(text(x + self.width - 1.5, y + 3.7, self.side, anchor="end", fill="#d5d9dd"))
        cy = y + bar
        if self.heads:
            cx = x
            for (head, anchor), w in zip(self.cols, self.widths):
                out.append(text(cx + (w - PAD if anchor == "end" else PAD), cy + 3.05, head, SMALL, anchor, True, GREY))
                cx += w
            cy += HEADS
        for h, draw, ruled in self.lines[i:n]:
            if ruled and cy > y + bar:
                out.append(path("M%.2f,%.2f H%.2f" % (x, cy, x + self.width), 0.13, RULE))
            out.append(draw(x, cy))
            cy += h
        return "".join(out) + rect(x, y, self.width, tall, "none", INK) + "</g>", n, tall


# ---- sheets ------------------------------------------------------------------------------------
class Sheets:
    """Sheets filled from the top, a new one whenever the next thing does not fit. ``top`` and ``bottom``
    leave room for what the frame of a sheet takes (drawing.py)."""

    def __init__(self, paper: str, top: float, bottom: float):
        wide, high = PAPERS[paper]
        self.left, self.width = BORDER + INSET, wide - 2 * (BORDER + INSET)
        self.top, self.bottom = BORDER + top, high - BORDER - bottom
        self.high = self.bottom - self.top                      # of an empty sheet
        self.sheets: list = []
        self.set = ""
        self.y = self.top
        self._beside = None                                      # what is free next to the last table: (x, y, how high that is)
        self._later: list = []                                   # what is named before its sheet is known
        self.where: dict = {}                                    # what is on which sheet

    @property
    def number(self) -> int:
        return len(self.sheets)

    @property
    def fresh(self) -> bool:
        return not self.sheets or self.y == self.top

    def start(self, name: str) -> None:
        """A new set of sheets (one network's, say), on a sheet of its own."""
        self.set = name
        self.turn()

    def turn(self) -> None:
        if self.sheets and self.y == self.top and not self.sheets[-1]["body"]:
            self.sheets[-1]["set"] = self.set
            return
        self.sheets.append({"set": self.set, "body": []})
        self.y, self._beside = self.top, None

    def put(self, svg: str) -> None:
        self.sheets[-1]["body"].append(svg)

    def room(self, high: float) -> None:
        """Turn the sheet unless that much is left of it."""
        if self.y + high > self.bottom + 1e-6 and not self.fresh:
            self.turn()

    def here(self, key) -> None:
        """What is known as ``key`` is on this sheet, unless it was on an earlier one."""
        self.where.setdefault(key, self.number)

    def later(self, key) -> str:
        """The number of the sheet ``key`` is on, wherever that turns out to be: in a text, a letter that
        ``done`` puts the number in place of."""
        if key not in self._later:
            self._later.append(key)
        return chr(_REF + self._later.index(key))

    def done(self) -> list:
        """The sheets: ``[{set, body}]``."""
        def number(m):
            i = ord(m.group()) - _REF
            return str(self.where.get(self._later[i], "?")) if i < len(self._later) else ""
        letters = re.compile("[%s-\U0010ffff]" % chr(_REF))
        return [{"set": s["set"], "body": letters.sub(number, "".join(s["body"]))} for s in self.sheets]

    # ---- tables ----------------------------------------------------------------------------------
    def table(self, t: Table, whole: bool = False) -> None:
        """A table: beside the one before if all of it fits there, else below, in as many columns side by side as it has
        use for. ``whole``: on one sheet if it fits one."""
        _n, tall = t.fill(0, float("inf"))
        if self._beside and self._beside[0] + t.width <= self.left + self.width + 1e-6 and self._beside[1] + tall <= self.bottom + 1e-6:
            x, y, deep = self._beside
            self.here(("table", self.set, t.title))
            self.put(t.part(x, y, 0, tall)[0])
            self._beside = (x + t.width + GAP, y, max(deep, tall))
            self.y = y + max(deep, tall) + GAP
            return
        n = max(1, int((self.width + GAP) // (t.width + GAP)))
        if whole and self._level(t, 0, n, self.bottom - self.y) is None and self._level(t, 0, n, self.high) is not None:
            self.turn()
        i, came = 0, ""
        while True:
            self.room(t.least(i) + FOOT)
            self.here(("table", self.set, t.title))
            high = self._level(t, i, n, self.bottom - self.y)
            last, high, deep, used = high is not None, self.bottom - self.y - FOOT if high is None else high, 0.0, 0
            for k in range(n):
                if i >= len(t.lines):
                    break
                used += 1
                svg, i, tall = t.part(self.left + k * (t.width + GAP), self.y, i, high, came if not k else "")
                self.put(svg)
                deep = max(deep, tall)
            if last:
                self._beside = (self.left + used * (t.width + GAP), self.y, deep)
                self.y += deep + GAP
                return
            came = str(self.number)
            self._goes_on(self.left + (t.width + GAP) * n - GAP)
            self.turn()

    def _goes_on(self, x: float) -> None:
        self.put(text(x, self.bottom - 0.9, "continued on sheet %d" % (self.number + 1), anchor="end", fill=GREY))

    def _level(self, t: Table, i: int, n: int, room: float):
        """How high ``n`` columns have to be to take the rest of a table, all as high as each other; None if ``room``
        is not enough. No lower than 45 mm: a short table is one column."""
        def ends(high):
            at, deep = i, 0.0
            for _ in range(n):
                if at < len(t.lines):
                    at, tall = t.fill(at, high)
                    deep = max(deep, tall)
            return at >= len(t.lines) and deep <= room + 1e-6
        if not ends(room):
            return None
        lo, hi = min(45.0, room), room
        if ends(lo):
            return lo
        for _ in range(12):
            mid = (lo + hi) / 2
            lo, hi = (lo, mid) if ends(mid) else (mid, hi)
        return hi

    def pack(self, groups: list) -> None:
        """Pieces of the layout, ``[(width, height, draw(x, y))]``, in places of one width across the sheet, as many as
        waste the least: each on the first of the sheets that has room for it, as high up as it goes, and as far left.
        ``groups`` has those of one part of the harness together: one goes on from another, so is on no sheet before it."""
        pieces = [p for g in groups for p in g]
        across = lambda n, w: math.ceil((w + GAP) / ((self.width + GAP) / n) - 1e-9)                     # noqa: E731
        n = min((n for n in range(1, 9) if all(across(n, w) <= n for w, _h, _d in pieces)),
                key=lambda n: (round(sum(across(n, w) * h for w, h, _d in pieces) / n, 3), n))
        step, open_ = (self.width + GAP) / n, [([self.y] * n, [])]
        since = 0
        for w, h, draw, first in [p + (not i,) for g in groups for i, p in enumerate(g)]:
            k, since = across(n, w), 0 if first else since
            for i, (tops, on) in enumerate(open_[since:], since):
                y, at = min((max(tops[j:j + k]), j) for j in range(n - k + 1))
                if y + h <= self.bottom + 1e-6:
                    break
            else:
                i, (tops, on), y, at = len(open_), ([self.top] * n, []), self.top, 0
                open_.append((tops, on))
            since = i
            on.append((draw, self.left + at * step, y))
            tops[at:at + k] = [y + h + GAP] * k
        for i, (tops, on) in enumerate(open_):
            if i:
                self.turn()
            for draw, x, y in on:
                self.put(draw(x, y))
            self.y = max(tops)

    def columns(self, tables: list, wide: float) -> None:
        """Tables of one width beside each other, each under the shortest column so far; one higher than a
        sheet goes on in the next column and on the next sheet. ``tables`` is ``[(key, Table)]``."""
        n = max(1, int((self.width + GAP + 0.01) // (wide + GAP)))
        x = lambda k: self.left + k * (wide + GAP)              # noqa: E731
        tops = [self.y] * n

        def turn():
            nonlocal tops
            self.y = max(tops)
            self.turn()
            tops = [self.y] * n
        for key, t in tables:
            k = tops.index(min(tops))
            _n, tall = t.fill(0, float("inf"))
            if tall > self.high and max(tops) > self.top:
                turn()
                k = 0
            elif tall <= self.high and tops[k] + tall > self.bottom + 1e-6:
                turn()
                k = 0
            i, came = 0, ""
            while i < len(t.lines) or not i:
                self.here(key)
                on = tall > self.high
                svg, i, h = t.part(x(k), tops[k], i, self.bottom - tops[k] - (FOOT if on else 0), came)
                self.put(svg)
                tops[k] += h + GAP
                came = ""
                if i >= len(t.lines):
                    break
                if k + 1 < n:
                    k += 1
                else:
                    came = str(self.number)
                    self._goes_on(x(k) + wide)
                    turn()
                    k = 0
        self.y = max(tops)
