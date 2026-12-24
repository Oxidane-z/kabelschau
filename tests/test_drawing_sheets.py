"""The manufacturing drawing on sheets of paper: what is printed is measured, not looked at. Every text is
a box as wide as its letters; a box that leaves its sheet, or touches another, fails."""
import json
import math
import re
import xml.etree.ElementTree as ET

import pytest

from kabelschau.design import Design
from kabelschau.drawing import draw, revisions, sheets
from kabelschau.quote import missing
from kabelschau.sheets import BORDER, PAPERS, SMALL, width

SVG = "{http://www.w3.org/2000/svg}"
MOVE = "examples/move-iiia/harness.yaml"
DEMO = "examples/branch-demo/harness.yaml"


# ---- designs --------------------------------------------------------------------------------------
def design(connectors, segments, wires, nodes=(), **more):
    """``connectors`` is ``{id: {...}}``, ``segments`` ``[(id, from, to, mm, {...})]``."""
    d = Design(dict({
        "kabelschau": 2, "name": "T", "connectors": [dict({"id": i}, **c) for i, c in connectors.items()],
        "topology": {"nodes": [{"id": n} for n in nodes],
                     "segments": [dict({"id": i, "between": [a, b], "length_mm": mm}, **rest) for i, a, b, mm, rest in segments]},
        "wires": wires}, **more))
    assert d.errors == [] and len(d.wires) == len(wires) and len(d.connectors) == len(connectors), d.errors
    return d


def long_names():
    """A design in which every text that a person may write is far longer than its place."""
    word = "Antennenverteilerplatinenanschlussstecker"
    said = "Left-hand avionics bay, forward bulkhead, connector to the redundant power conditioning unit " * 2
    a, b, c, at, sp = "J_" + word, "J2/" + said.strip().replace(" ", "-"), "X" * 70, "N" * 50, "SP-" + word
    note = "Protect every branch with tape before the harness is pulled through the bulkhead, and record who did so. " * 4
    wires = [{"id": "W0-" + word, "from": "%s.%s+" % (a, word), "to": sp, "signal": said, "color": "GNYE", "awg": 22}]
    wires += [{"id": "W%d-%s" % (i, word), "from": sp, "to": "%s.%d" % (c, i), "signal": said, "color": "GNYE", "awg": 22} for i in range(1, 30)]
    return design(
        {a: {"style": "s", "label": said}, b: {"style": "s", "label": word * 3}, c: {"pincount": 40, "label": "线束 Ω " * 20}},
        [("S-" + word, a, at, 1234.5, {"covering": said}), ("S2", at, b, 10, {}), ("S3", at, c, None, {})], wires, [at],
        name=said, meta={"part_number": "PN-" + "0123456789" * 6, "revision": "B-" + word, "author": said, "notes": [note, "W" * 300],
                         "length_tolerance": "+10/-0 mm on every branch shorter than 300 mm and +2 % on every other", "workmanship": said},
        styles=[{"id": "s", "model": said, "maker": word, "part": "P" * 60, "pincount": 3, "pins": [word + "+", word + "-", "SHLD"]}],
        splices=[{"id": sp, "at": at}], labels=[{"id": "L-" + word, "where": "S2", "text": said, "at_mm": 5}])


def star(n, mm=100, **more):
    """One connector with ``n`` runs to others."""
    return design(dict({"HUB": {"pincount": n}}, **{"J%d" % i: {"pincount": 1, "label": "Sensor %d" % i} for i in range(1, n + 1)}),
                  [("S%d" % i, "HUB", "J%d" % i, mm, more) for i in range(1, n + 1)],
                  [{"id": "W%d" % i, "from": "HUB.%d" % i, "to": "J%d.1" % i, "color": "RD", "awg": 24} for i in range(1, n + 1)])


def chain(n):
    """A trunk of ``n`` branch points, a connector at each: too long for any sheet."""
    way = ["J0"] + ["B%d" % i for i in range(1, n + 1)] + ["J%d" % (n + 1)]
    return design(dict({"J0": {"pincount": n + 1}}, **{"J%d" % i: {"pincount": 1} for i in range(1, n + 2)}),
                  [("T%d" % i, way[i], way[i + 1], 300, {}) for i in range(n + 1)] + [("D%d" % i, "B%d" % i, "J%d" % i, 80, {}) for i in range(1, n + 1)],
                  [{"id": "W%d" % i, "from": "J0.%d" % i, "to": "J%d.1" % i, "color": "BK", "awg": 24} for i in range(1, n + 2)], way[1:-1])


def ring():
    """Four branch points in a ring, so one run closes a loop, with two splices at one of them and a loose end."""
    return design({"J%d" % i: {"pincount": 3} for i in range(1, 5)},
                  [("R%d" % i, "B%d" % i, "B%d" % (i % 4 + 1), 100, {}) for i in range(1, 5)] + [("S%d" % i, "B%d" % i, "J%d" % i, 50, {}) for i in range(1, 5)],
                  [{"id": "W1", "from": "J1.1", "to": "SP1", "color": "RD", "awg": 24}, {"id": "W2", "from": "J3.1", "to": "J4.1", "color": "BK", "awg": 24},
                   {"id": "W3", "from": "SP1", "to": "J2.1", "color": "RD", "awg": 24}, {"id": "W4", "from": "SP1", "to": "SP2", "color": "RD", "awg": 24, "extra_mm": 20},
                   {"id": "W5", "from": "SP2", "to": "J2.2", "color": "RD", "awg": 24}, {"id": "W6", "from": "SP2", "to": "LE1", "color": "RD", "awg": 24}],
                  ["B1", "B2", "B3", "B4"], splices=[{"id": "SP1", "at": "B1"}, {"id": "SP2", "at": "B1"}],
                  loose_ends=[{"id": "LE1", "at": "B3", "finish": "tinned", "strip_mm": 5}])


def hung():
    """More loose ends with long names at one branch point than have room under it on a sheet."""
    ends = ["LE%d-%s" % (i, "caMi/ab-" * 6) for i in range(14)]
    return design({"A": {"pincount": 14}}, [("S1", "A", "B", 100, {})],
                  [{"id": "W%d" % i, "from": "A.%d" % (i + 1), "to": e, "color": "RD", "awg": 24} for i, e in enumerate(ends)], ["B"],
                  loose_ends=[{"id": e, "at": "B", "finish": "tinned", "strip_mm": 5} for e in ends])


def finished(**more):
    """Two cables bought ready-made: F1 between housings that have a number of their own, and F2 with bare leads
    at both ends, of which neither number nor length is given, its name on two lines under a loose end with a
    longer one. Two wires alike come from two reels."""
    d = design({"A1": {"style": "h"}, "A2": {"style": "h"}, "A3": {"style": "h"}},
               [("S1", "A1", "A2", 300, {}), ("S2", "A2", "A3", 120, {"covering": "Sleeve", "covering_maker": "Acme", "covering_part": "SL-6"}),
                ("S3", "A3", "N1", 90, {"covering": "Sleeve"}), ("S4", "N1", "N2", 200, {})],
               [{"id": "W1", "from": "A1.1", "to": "A2.1", "awg": 26, "color": "RD"}, {"id": "W2", "from": "SP1", "to": "SP2", "awg": 26, "color": "BU"},
                {"id": "W3", "from": "A2.2", "to": "A3.1", "awg": 26, "color": "BK", "maker": "Acme", "part": "M22759/33-26"},
                {"id": "W4", "from": "A2.3", "to": "A3.2", "awg": 26, "color": "BK", "maker": "Acme", "part": "M22759/11-26"},
                {"id": "W5", "from": "A3.3", "to": "SP1", "awg": 26, "color": "BK", "cable": "K1"},
                {"id": "W6", "from": "A3.4", "to": "LE-" + "W" * 18, "awg": 26, "color": "BK", "part": "M22759/11-26", "maker": "Acme"}], ["N1", "N2"],
               styles=[{"id": "h", "model": "Header", "maker": "Acme", "part": "H-4", "pincount": 4}], splices=[{"id": "SP1", "at": "N1"}, {"id": "SP2", "at": "N2"}],
               cables=[{"id": "K1", "type": "one core", "maker": "Acme", "part": "C-1"}], loose_ends=[{"id": "LE-" + "W" * 18, "at": "N1", "finish": "cut"}],
               **dict({"kabelschau": 5, "finished_cables": [{"id": "F1", "ends": ["A1", "A2"], "maker": "Samtec", "part": "ARC6-08-12.0", "length_mm": 300},
                                                            {"id": "F2-antennenteiler", "ends": ["N1", "N2"]}]}, **more))
    assert d.wire_classes() == {"W1": "inside", "W2": "inside", "W3": "loose", "W4": "loose", "W5": "core", "W6": "loose"}
    return d


def many():
    """Eighteen coaxial cables and eight twisted pairs of loose wires, two of these with no pitch given, all in one run."""
    plugs = {"%s%d" % (side, i): {"style": "sma"} for side in "AB" for i in range(1, 19)}
    pairs = [(i, sign) for i in range(1, 9) for sign in "+-"]
    return design(dict(plugs, P1={"pincount": 16}, P2={"pincount": 16}),
                  [("%s-%s" % (n, c), n, c, 60, {}) for n, side in (("N1", "A"), ("N2", "B")) for c in [side + str(i) for i in range(1, 19)] + ["P1" if side == "A" else "P2"]]
                  + [("TRUNK", "N1", "N2", 400, {"covering": "Braided sleeve"})],
                  [{"id": "W%d" % i, "from": "A%d.1" % i, "to": "B%d.1" % i, "signal": "RF_%d" % i, "cable": "K%d" % i} for i in range(1, 19)]
                  + [{"id": "P%d%s" % (i, s), "from": "P1.%d" % n, "to": "P2.%d" % n, "signal": "LVDS_%d_%s" % (i, "PN"[s == "-"]), "color": "GN" if s == "+" else "WHGN", "awg": 28,
                      "twist": "T%d" % i} for n, (i, s) in enumerate(pairs, 1)], ["N1", "N2"], kabelschau=5,
                  styles=[{"id": "sma", "model": "SMA plug", "category": "RF coaxial", "pincount": 1, "cables": ["RG316"], "impedance_ohm": 50}],
                  cables=[{"id": "K%d" % i, "kind": "coax", "type": "RG316", "impedance_ohm": 50} for i in range(1, 19)],
                  twists=[{"id": "T%d" % i, "pitch_mm": 15, "pair": True} for i in range(1, 7)])


def small():
    return Design.load(DEMO)


DESIGNS = {"move": lambda: Design.load(MOVE), "small": small, "long": long_names, "star": lambda: star(30), "chain": lambda: chain(14), "ring": ring, "hung": hung, "finished": finished,
           "many": many, "empty": lambda: Design({})}


@pytest.fixture(scope="module", params=[(n, p) for n in DESIGNS for p in PAPERS], ids=lambda x: "-".join(x))
def drawn(request):
    name, paper = request.param
    return name, paper, sheets(DESIGNS[name](), "2026-12-23", paper)


# ---- what is on a sheet -------------------------------------------------------------------------------
class Sheet:
    def __init__(self, svg):
        self.root = ET.fromstring(svg)
        self.size = tuple(float(v) for v in self.root.get("viewBox").split()[2:])
        self.texts, self.circles, self.boxes, self.tables, self.runs = [], [], [], [], []
        self._walk(self.root, None, None)

    def _walk(self, el, table, find):
        for e in el:
            tag, t, f = e.tag.replace(SVG, ""), table, find
            if tag == "g":
                f = e if e.get("data-find") else find
                if e.get("data-table") is not None:
                    t = {"title": e.get("data-table"), "rows": 0, "on": 0, "box": box(e.findall(SVG + "rect")[-1])}
                    self.tables.append(t)
                if e.get("data-row") is not None:
                    table["on" if e.get("data-row") else "rows"] += 1
                if e.get("data-run") is not None:
                    self.runs.append((e.get("data-run"), e.find(SVG + "path").get("d")))
                self._walk(e, t, f)
            elif tag == "text" and e.get("data-stamp") is None:
                size = float(e.get("font-size"))
                w = width(e.text or "", size, e.get("font-weight") == "700", "mono" in (e.get("font-family") or ""))
                x, y = float(e.get("x")), float(e.get("y"))
                x -= {None: 0, "middle": w / 2, "end": w}[e.get("text-anchor")]
                self.texts.append({"s": e.text or "", "size": size, "box": (x, y - 0.73 * size, x + w, y + 0.22 * size), "table": table, "find": find})
            elif tag == "circle" and find is not None:
                self.circles.append((float(e.get("cx")), float(e.get("cy")), float(e.get("r")), find))
            elif tag == "rect" and e.get("rx"):
                self.boxes.append(box(e))


def box(r):
    x, y = float(r.get("x")), float(r.get("y"))
    return x, y, x + float(r.get("width")), y + float(r.get("height"))


def meet(a, b, by=0.02):
    return min(a[2], b[2]) - max(a[0], b[0]) > by and min(a[3], b[3]) - max(a[1], b[1]) > by


def inside(a, b, by=0.02):
    return a[0] >= b[0] - by and a[1] >= b[1] - by and a[2] <= b[2] + by and a[3] <= b[3] + by


def pairs(boxes):
    """Those that meet, of boxes sorted along x."""
    order = sorted(range(len(boxes)), key=lambda i: boxes[i][0])
    for n, i in enumerate(order):
        for j in order[n + 1:]:
            if boxes[j][0] >= boxes[i][2]:
                break
            if meet(boxes[i], boxes[j]):
                yield i, j


# ---- geometry --------------------------------------------------------------------------------------------
def test_every_text_is_inside_the_border_of_its_sheet_and_large_enough_to_read(drawn):
    _name, paper, got = drawn
    w, h = PAPERS[paper]
    for g in got:
        s = Sheet(g["svg"])
        assert s.size == (w, h) and 'width="%dmm" height="%dmm"' % (w, h) in g["svg"]
        assert s.texts
        for t in s.texts:
            assert inside(t["box"], (BORDER, BORDER, w - BORDER, h - BORDER)), (g["sheet"], t["s"], t["box"])
            assert t["size"] >= SMALL == 2.5, t["s"]                          # 7 pt; its capitals 1.8 mm high


def test_no_two_texts_overlap(drawn):
    for g in drawn[2]:
        s = Sheet(g["svg"])
        assert [(g["sheet"], s.texts[i]["s"], s.texts[j]["s"]) for i, j in pairs([t["box"] for t in s.texts])] == []


def test_no_text_lies_on_a_number_in_a_circle_an_edge_of_a_box_or_a_run(drawn):
    for g in drawn[2]:
        s = Sheet(g["svg"])
        for i, (cx, cy, r, find) in enumerate(s.circles):
            for t in s.texts:
                x, y = min(max(cx, t["box"][0]), t["box"][2]), min(max(cy, t["box"][1]), t["box"][3])
                assert t["find"] is find or math.hypot(x - cx, y - cy) > r, (g["sheet"], t["s"], find.get("data-find"))
            assert all(math.hypot(cx - x, cy - y) > r + r2 for x, y, r2, _f in s.circles[:i])
            assert inside((cx - r, cy - r, cx + r, cy + r), (BORDER, BORDER, s.size[0] - BORDER, s.size[1] - BORDER))
        assert list(pairs(s.boxes)) == []
        for b in s.boxes:
            assert [t["s"] for t in s.texts if meet(t["box"], b) and not inside(t["box"], b)] == []
        for run, d in s.runs:
            x0, y0, rest = re.match(r"M([\d.]+),([\d.]+)(.*)", d).groups()
            x0, y0, y = float(x0), float(y0), float((re.search(r"V([\d.]+)", rest) or [0, y0])[1])
            x1 = float(re.search(r"H([\d.]+)", rest)[1])
            for line in ((x0, y - .05, x1, y + .05), (x0 - .05, y0, x0 + .05, y)):
                assert [t["s"] for t in s.texts if meet(t["box"], line, 0) and not any(inside(t["box"], b) for b in s.boxes)] == [], (g["sheet"], run)


def test_tables_lie_apart_and_hold_their_text(drawn):
    for g in drawn[2]:
        s = Sheet(g["svg"])
        assert list(pairs([t["box"] for t in s.tables])) == []
        for t in s.texts:
            if t["table"]:
                assert inside(t["box"], t["table"]["box"]), (g["sheet"], t["table"]["title"], t["s"])


# ---- what is where ---------------------------------------------------------------------------------------
def printed(got):
    return [Sheet(g["svg"]) for g in got]


def lines(sheet, title):
    """The texts of the tables with this title on a sheet, as printed."""
    return [t["s"] for t in sheet.texts if t["table"] and t["table"]["title"] == title]


def rows(got, title):
    return sum(t["rows"] for s in printed(got) for t in s.tables if t["title"] == title)


@pytest.fixture(scope="module")
def move():
    d = Design.load(MOVE)
    return d, sheets(d, "2026-12-23")


def test_each_network_has_sheets_of_its_own_with_its_runs_and_the_pins_of_its_connectors(move):
    d, got = move
    names = [g["network"] for g in got]
    assert list(dict.fromkeys(names)) == ["CDH", "Battery", "PL SB", "BP", "Solar panel Y-", "Solar panel Y+", "SUS", "All networks"]
    assert names == sorted(names, key=list(dict.fromkeys(names)).index)                          # one set after the other
    assert [(g["sheet"], g["of"]) for g in got] == [(i, len(got)) for i in range(1, len(got) + 1)]
    held = {s["id"]: str(s["network"]) for s in d.segments}
    at = {end: held[s["id"]] for s in d.segments for end in s["between"]}
    runs, pins = [], []
    for g, s in zip(got, printed(got)):
        assert {held[r] for r, _d in s.runs} <= {g["network"]}
        runs += [r for r, _d in s.runs]
        heads = [t["title"].split("   ")[0] for t in s.tables if t["title"].split("   ")[0] in d.connectors]
        assert {at[c] for c in heads} <= {g["network"]}
        pins += heads
    assert sorted(runs) == sorted(held) and set(pins) == set(d.connectors) and len(held) > 50 and len(pins) > 90


def test_runs_lie_side_by_side_and_not_one_below_the_other(move):
    d, got = move
    cdh = [s for g, s in zip(got, printed(got)) if g["network"] == "CDH" and s.runs]
    assert sum(len(s.runs) for s in cdh) == 31 and len(cdh) == 2                                  # one below the other: 31 rows, on four sheets
    across = [s for s in cdh[0].runs if abs(float(re.match(r"M[\d.]+,([\d.]+)", s[1])[1]) - float(re.match(r"M[\d.]+,([\d.]+)", cdh[0].runs[0][1])[1])) < 0.01]
    assert len(across) == 4


def test_the_length_of_a_short_run_is_clear_of_the_numbers_in_circles(move):
    _d, got = move
    s = next(s for s in printed(got) if "K28" in dict(s.runs))
    x0, y, x1 = map(float, re.match(r"M([\d.]+),([\d.]+) H([\d.]+)", dict(s.runs)["K28"]).groups())
    said = [t for t in s.texts if t["s"] == "70" and x0 < t["box"][0] and t["box"][2] < x1 and 0 < y - t["box"][3] < 6]
    assert len(said) == 1
    a = said[0]["box"]
    assert min(math.hypot(max(a[0] - cx, cx - a[2], 0), max(a[1] - cy, cy - a[3], 0)) - r for cx, cy, r, _f in s.circles) > 1


def test_sheets_refer_to_each_other_by_the_numbers_they_have(move):
    d, got = move
    pages = printed(got)
    layout, table = {}, {}
    for n, s in enumerate(pages, 1):
        for b in s.boxes:
            words = [t["s"] for t in s.texts if inside(t["box"], b)]
            layout["".join(w for w in words if not w.startswith("pins: "))] = (n, words[-1])
        for t in s.texts:
            if t["s"].startswith("layout: sheet "):
                table[t["table"]["title"].replace("   ", "").replace(" ", "")] = (n, t["s"])
    layout = {k.replace(" ", ""): v for k, v in layout.items()}
    assert len(layout) == len(d.connectors) and set(layout) == set(table)
    for k, (n, said) in layout.items():
        assert said == "pins: sheet %d" % table[k][0] and table[k][1] == "layout: sheet %d" % n
    # and the bill of materials names every sheet a number in a circle is on
    seen = {}
    for n, s in enumerate(pages, 1):
        for *_xy, find in s.circles:
            seen.setdefault(find.get("data-find"), set()).add(n)
    last = pages[-2]
    for b in d.bom():
        row = [e for e in last.root.iter(SVG + "g") if e.get("data-row") == "" and e[0].text == str(b["find"]) and any(b["item"] == t.text for t in e)]
        assert len(row) == 1 and (row[0][-1].text == ", ".join(map(str, sorted(seen[str(b["find"])]))) if str(b["find"]) in seen else row[0][-1].text != "1"), b


def test_a_table_goes_on_under_its_headings_and_says_where_from_and_to(move):
    d, got = move
    pages = printed(got)
    inside_ = set(d.prebuilt_wires())
    assert rows(got, "CUT LIST") == len(d.wires) - len(inside_) > 100
    assert rows(got, "WIRE ENDS") == len([e for e in d.ends() if e["kind"] != "loose"]) > 300
    assert rows(got, "BILL OF MATERIALS") == len(d.bom()) > 30
    on = 0
    for n, s in enumerate(pages, 1):
        said = [t["s"] for t in s.texts]
        for t in s.tables:
            words = [x["s"] for x in s.texts if x["table"] is t]
            if t["title"] == "CUT LIST":
                assert words[1:12] == ["WIRE", "FIND", "SIGNAL", "COLOUR", "SIZE", "CABLE", "FROM", "TO", "ROUTED mm", "CUT mm", "ROUTE"]
            back = re.search(r"continued from sheet (\d+)$", words[0])
            if back:
                on += 1
                assert int(back[1]) == n - 1 and "continued on sheet %d" % n in [x["s"] for x in pages[n - 2].texts]
        assert sum(x.startswith("continued on sheet") for x in said) == (n < len(pages) and any(re.search("continued from sheet", x["s"]) for x in pages[n].texts))
    assert on >= 3


def test_a_harness_too_large_for_a_sheet_goes_on_from_the_node_where_it_was_cut():
    for make, runs in ((lambda: chain(14), 29), (lambda: star(30), 30), (lambda: star(90), 90), (DESIGNS["move"], 54)):
        got = sheets(make(), "", "A4")
        pages = printed(got)
        drawn = [r for s in pages for r, _d in s.runs]
        assert len(drawn) == len(set(drawn)) == runs                                             # each once
        out = [(n, int(t["s"].split()[-1])) for n, s in enumerate(pages, 1) for t in s.texts if t["s"].startswith("goes on: sheet")]
        back = [(int(t["s"].split()[-1]), n) for n, s in enumerate(pages, 1) for t in s.texts if t["s"].startswith("from sheet")]
        assert out and sorted(out) == sorted(back)                                               # each names the other
        assert all(a <= b for a, b in out)                                                       # and it goes on, not back
    assert not any("goes on" in t["s"] for s in printed(sheets(star(3))) for t in s.texts)


def test_the_text_of_a_run_is_broken_where_its_row_was_measured(monkeypatch):
    """Worked out again where the run is drawn, the room for it may differ in its last digit, and the text take a line more."""
    from kabelschau.runs import Runs
    asked, under = {}, Runs._under
    monkeypatch.setattr(Runs, "_under", lambda self, seg, room: (asked.setdefault(seg["id"], set()).add(room), under(self, seg, room))[1])
    for make in DESIGNS.values():
        asked.clear()
        sheets(make(), "", "A4")
        assert [(i, a, b) for i, rooms in asked.items() for a in rooms for b in rooms if 0 < b - a < 1e-6] == []


def test_a_loop_is_closed_by_name_and_every_run_is_drawn():
    for paper in PAPERS:
        s = printed(sheets(ring(), "", paper))[0]
        assert sorted(r for r, _d in s.runs) == ["R1", "R2", "R3", "R4", "S1", "S2", "S3", "S4"]
        said = [t["s"] for t in s.texts]
        assert said.count("closes a loop") == 1 and "ends here: R2 from B2" in said and "to B3" in said
        assert "SP1, SP2" in said and 'data-loose="LE1"' in ET.tostring(s.root, encoding="unicode")


def test_nothing_that_is_cut_short_is_lost():
    d = long_names()
    got = sheets(d, "2026-12-23", "A4")
    text = lambda s: re.sub(r"\s", "", s)                                                          # noqa: E731
    notes = text("".join(x for s in printed(got) for x in lines(s, "NOTES")))
    assert any(t["s"].endswith("…") for s in printed(got) for t in s.texts)
    full = text("".join(t["s"] for s in printed(got) for t in s.texts))
    for value in (d.name, d.meta["part_number"], d.meta["author"], d.meta["workmanship"], d.meta["length_tolerance"], d.meta["notes"][0], d.meta["notes"][1],
                  *d.connectors, *(c["label"] for c in d.connectors.values()), "N" * 50, d.segments[0]["covering"], d.wires[7]["id"]):
        assert text(value) in notes or text(value) in full, value


# ---- title block, stamp, notes ---------------------------------------------------------------------------
def test_every_sheet_has_the_title_block_and_its_own_number():
    d = design({"A": {"pincount": 1}, "B": {"pincount": 1}}, [("S1", "A", "B", 100, {})], [{"id": "W1", "from": "A.1", "to": "B.1", "color": "RD", "awg": 22}],
               name="Heater lead", meta={"part_number": "H-001", "revision": "C", "author": "Design office", "workmanship": "IPC/WHMA-A-620 Class 2",
                                         "length_tolerance": "+5/-0 mm", "notes": ["n %d" % i for i in range(120)]})
    got = sheets(d, "2026-12-23", "A4")
    assert len(got) >= 3
    for g, s in zip(got, printed(got)):
        said = [t["s"] for t in s.texts if not t["table"]]
        for head, value in (("NAME", "Heater lead"), ("PART NUMBER", "H-001"), ("REVISION", "C"), ("DATE", "2026-12-23"), ("AUTHOR", "Design office"),
                            ("LENGTH TOLERANCE", "+5/-0 mm"), ("WORKMANSHIP", "IPC/WHMA-A-620"), ("SHEET", "%d of %d" % (g["sheet"], len(got)))):
            assert said.count(head) == 1 and said[said.index(head) + 1] == value
        assert "NOT FOR MANUFACTURE" not in g["svg"]                                              # the control: this one may be made
    bare = printed(sheets(small()))[0]
    said = [t["s"] for t in bare.texts if not t["table"]]
    assert [said[said.index(h) + 1] for h in ("PART NUMBER", "REVISION", "DATE", "AUTHOR", "WORKMANSHIP")] == ["not given"] * 5
    assert said[said.index("LENGTH TOLERANCE") + 1] == "+3 mm or +2 %, whichever is more, and -0"


@pytest.mark.parametrize("paper", list(PAPERS))
def test_a_design_that_may_not_be_made_says_so_on_every_sheet(paper):
    d = Design.load(MOVE)
    assert not d.release()["formal"]
    for g in sheets(d, "", paper):
        s = Sheet(g["svg"])
        assert [t["s"] for t in s.texts].count("NOT FOR MANUFACTURE  ·  7 TO CONFIRM") == 1
        assert [e.text for e in s.root.iter(SVG + "text") if e.get("data-stamp") is not None] == ["NOT FOR MANUFACTURE"]


def test_how_far_building_is_changes_nothing_on_the_drawing():
    """A status says what has been done (progress.py), not what is to be made."""
    from kabelschau.reader import load
    with open(DEMO, encoding="utf-8") as f:
        doc = load(f.read())
    was = sheets(Design(doc), "2026-12-23")
    for s in doc["topology"]["segments"]:
        s["status"] = "crimped-1side"
    assert [r["status"] for r in Design(doc).report()["build"]["segments"]] == ["crimped-1side"] * 5
    assert sheets(Design(doc), "2026-12-23") == was


def test_the_drawing_is_one_svg_too_with_every_sheet_of_it():
    d = small()
    one, got = draw(d, "2026-12-23", "A4"), sheets(d, "2026-12-23", "A4")
    assert len(got) > 1 and 'viewBox="0 0 297 %d"' % (210 * len(got) + 8 * (len(got) - 1)) in one
    for g in got:
        assert g["svg"].split(">", 1)[1].rsplit("</svg>", 1)[0] in one
    assert one == draw(d, "2026-12-23", "A4") and draw(d) == draw(d, "", "A3")
    with pytest.raises(ValueError, match="A3 or A4, not on A5"):
        sheets(d, "", "A5")


def test_the_command_line_writes_a_file_for_each_sheet(tmp_path, capsys):
    from kabelschau.cli import main
    out = tmp_path / "sheets"
    assert main(["draw", DEMO, "--sheets", str(out), "--paper", "A4", "--no-date"]) == 0
    got = sheets(small(), "", "A4")
    assert [p.name for p in sorted(out.iterdir())] == ["drawing-A4-%02d.svg" % (i + 1) for i in range(len(got))]
    assert [p.read_text(encoding="utf-8") for p in sorted(out.iterdir())] == [g["svg"] for g in got]
    assert main(["draw", DEMO, "--sheets", str(out)]) == 1 and "empty folder" in capsys.readouterr().err       # sheets of before are not mixed in
    assert main(["draw", DEMO]) == 2
    assert main(["draw", MOVE, "--sheets", str(tmp_path / "no")]) == 1 and not (tmp_path / "no").exists()      # refused, as before
    assert main(["draw", MOVE, "--sheets", str(tmp_path / "draft"), "--draft"]) == 0
    assert all(p.name.startswith("drawing-A3-draft-") for p in (tmp_path / "draft").iterdir())


def test_rows_of_the_bill_of_materials_are_read_by_name_and_kinds_not_known_here_are_shown(monkeypatch):
    d = small()
    known = d.bom()
    new = [{"find": 9, "kind": "backshell", "item": "Backshell 90°", "refs": ["J1"], "qty": 1, "supplier": "x", "unit": "pcs"},
           {"find": 10, "kind": "clip", "refs": ["S1"], "qty": 2.5}, {"find": 11, "kind": "tape", "item": "Tape", "qty": None, "refs": ["nowhere"], "alternates": [{"part": "y"}]}]
    monkeypatch.setattr(d, "bom", lambda: known + new)
    got = sheets(d)
    assert rows(got, "BILL OF MATERIALS") == len(known) + 3
    finds = [f.get("data-find") for s in printed(got) for *_xy, f in s.circles]
    assert finds.count("9") == finds.count("10") == 1 and "11" not in finds
    json.dumps(d.report()["missing_for_quote"])


def cells(got, title):
    """The rows of a table as ``{heading: text}``, a cell on several lines as one text."""
    out = []
    for s in printed(got):
        for t in (t for t in s.tables if t["title"] == title):
            mine = [x for x in s.texts if x["table"] is t]
            out.append([x["s"] for x in mine])
    return out


def test_a_cable_bought_ready_made_is_shown_as_one_whatever_its_housings_are():
    d = finished()
    got = sheets(d, "", "A3")
    a1, a3 = lines(printed(got)[0], "A1"), lines(printed(got)[0], "A3")
    assert "Samtec ARC6-08-12.0 (pre-built, finished cable F1)" in a1 and "Acme H-4" not in a1 and "CAVITIES" not in a1
    assert "Acme H-4" in a3 and "CAVITIES" in a3 and not any("pre-built" in x for x in a3)          # control: made here
    # one with bare leads at both ends has its number at both: nothing else on the drawing would show it
    find = {b["refs"][0]: str(b["find"]) for b in d.bom() if b["finished"]}
    circles = [f.get("data-find") for s in printed(got) for *_xy, f in s.circles]
    assert circles.count(find["A1"]) == circles.count(find["N1"]) == 2
    assert not {"W1", "W2"} & {x for t in cells(got, "CUT LIST") for x in t}


def test_wire_cable_and_covering_say_which_part_number_they_are_of():
    d = finished()
    got = sheets(d, "", "A3")
    find = {ref: str(b["find"]) for b in d.bom() for ref in b["refs"] if b["kind"] in ("wire", "cable")}
    assert find["W3"] != find["W4"]                                                                 # alike, but for the reel
    cut, = cells(got, "CUT LIST")
    assert "FIND" in cut and all(cut[cut.index(w) + 1] == find[w] for w in ("W3", "W4"))
    cable, = cells(got, "CABLES")
    assert cable[cable.index("K1") + 1] == find["K1"]
    reel, = cells(got, "WIRE TO CUT")
    assert {"M22759/33-26", "M22759/11-26"} <= set(reel) and reel.count("Acme") == 2
    sleeve, = cells(got, "COVERINGS")
    assert "SL-6" in sleeve and sleeve.count("Sleeve") == 2                                         # and one without a number
    assert "PART NO." not in cells(sheets(small(), "", "A3"), "WIRE TO CUT")[0]                     # control: nothing has one


# ---- revisions -------------------------------------------------------------------------------------------
SUM = {"A": {"source_sha256": "a" * 64, "package_sha256": "1" * 64}, "B": {"source_sha256": "b" * 64, "package_sha256": "2" * 64}}


def lead(revision, parent=None):
    d = {"kabelschau": 2, "name": "Lead", "meta": {"revision": revision}, "connectors": [{"id": "A", "pincount": 1}, {"id": "B", "pincount": 1}],
         "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
         "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "color": "RD", "awg": 22}]}
    return dict(d, parent=dict({"name": "Lead", "revision": parent}, **SUM[parent])) if parent else d


def test_the_revision_table_has_what_the_design_and_its_releases_record_and_no_more():
    from kabelschau.revision import review
    new = lead("C", "B")
    nothing = {"date": "", "by": "", "why": ""}
    assert revisions(Design(lead(""))) == [dict(nothing, revision="", state="checked", source="")]
    # the design alone: itself, and the release it says it was made from
    alone = revisions(Design(new))
    assert [(r["revision"], r["state"], r["date"], r["by"]) for r in alone] == [("C", "checked", "", ""), ("B", "released", "", "")]
    assert alone[0]["source"] == "revision B" and "2222222222222222" in alone[1]["why"]
    # with the releases kept beside it: who, when and why, and what those were made from; another design's are not taken
    kept = [{"name": "Lead", "revision": "B", "released": "2026-11-02T10:00:00Z", "by": "R. One", "why": "Longer", "fingerprint": "f", "sha256": "2" * 64,
             "source_sha256": "b" * 64, "parent": dict({"name": "Lead", "revision": "A"}, **SUM["A"])},
            {"name": "Lead", "revision": "A", "released": "2026-10-01T10:00:00Z", "by": "R. Two", "why": "First", "sha256": "1" * 64, "source_sha256": "a" * 64},
            {"name": "Other", "revision": "C", "released": "2026-10-09T10:00:00Z", "by": "R. Three", "why": "Not this", "sha256": "7" * 64, "source_sha256": "7" * 64}]
    got = revisions(Design(new), kept)
    assert [(r["revision"], r["state"], r["date"], r["by"], r["why"], r["source"]) for r in got] == [
        ("C", "checked", "", "", "", "revision B"), ("B", "released", "2026-11-02", "R. One", "Longer", "revision A"), ("A", "released", "2026-10-01", "R. Two", "First", "")]
    # a review is told while it holds, and not after the design changed
    seen = review(new, "R. Four", "Compared", date="2026-12-01")["document"]
    assert {k: revisions(Design(seen))[0][k] for k in ("state", "date", "by", "why")} == {"state": "reviewed", "date": "2026-12-01", "by": "R. Four", "why": "Compared"}
    seen["wires"][0]["awg"] = 24
    stale = revisions(Design(seen))[0]
    assert (stale["state"], stale["date"], stale["by"]) == ("checked", "", "") and "no longer holds" in stale["why"]
    # the release of exactly this design; and two releases that name each other end the list
    mine = {"name": "lead ", "revision": "c", "released": "2026-12-20T00:00:00Z", "by": "R. Five", "why": "Go", "fingerprint": Design(new).fingerprint}
    assert (revisions(Design(new), [mine])[0]["state"], revisions(Design(new), [mine])[0]["date"]) == ("released", "2026-12-20")
    assert revisions(Design(new), [dict(mine, fingerprint="other")])[0]["state"] == "checked"
    kept[1]["parent"] = dict({"name": "Lead", "revision": "B"}, **SUM["B"])
    assert len(revisions(Design(new), kept)) == 3
    text = [t["s"] for s in printed(sheets(Design(new), "", "A4", kept)) for t in s.texts if t["table"] and t["table"]["title"] == "REVISIONS"]
    assert text[:7] == ["REVISIONS", "REV", "STATE", "DATE", "BY", "WHY", "MADE FROM"] and "2026-11-02" in text and "R. Two" in text


# ---- missing for a quote ---------------------------------------------------------------------------------
def test_what_a_quote_needs_and_the_design_does_not_say_is_listed_as_data_and_on_the_last_sheet(move):
    d, got = move
    need = d.report()["missing_for_quote"]
    json.dumps(need)
    of = lambda what: [m for m in need if m["need"] == what]                                      # noqa: E731
    assert sorted(w for m in of("length") if m["code"] == "no-length" for w in m["where"]) == ["K03", "K46", "K47"]
    assert sorted(w for m in of("length") if m["code"] == "no-order-length" for w in m["where"]) == ["CDH-1", "DEDRA", "PLSB-1", "SBC-3"]      # two cables bought ready-made
    assert {w for m in of("gauge") for w in m["where"]} == {"K01-1", "K02-1", "K04-1", "K06-1", "K07-1", "K08-1", "K09-1", "K29-1"}
    assert len(of("tolerance")) == len(of("workmanship")) == 1 and any(m["code"] == "no-build-quantity" for m in of("quantity"))
    open_ = {b["find"] for b in d.bom() if not b["part"] and b["kind"] in ("connector", "cable")}
    assert {int(re.search(r"\(find (\d+)\) has none", m["message"])[1]) for m in of("part number") if m["message"].endswith(") has none.")} == open_
    assert not any("503764-0501" in m["message"] for m in of("part number"))                     # one that is given is not asked for
    title = "MISSING FOR A QUOTE"
    assert [bool(lines(s, title)) for s in printed(got)] == [False] * (len(got) - 1) + [True] and rows(got, title) == len(need)


def test_what_cannot_be_ordered_is_what_the_bill_of_materials_says_and_is_judged_once(monkeypatch):
    d = finished()
    need = lambda d: [(m["need"], m["where"], m["confirmed"]) for m in d.report()["missing_for_quote"] if m["code"] in ("no-part-number", "no-order-length") and m["where"]]      # noqa: E731
    assert need(d) == [("part number", ["N1", "N2"], ""), ("length", ["N1", "N2"], ""), ("part number", ["S3"], "")]
    found = next(r for r in d.risks if r["rule"] == "incomplete-finished")
    settled = finished(confirmations=[{"rule": found["rule"], "wires": found["wires"], "fingerprint": found["fingerprint"], "by": "R. One", "why": "ordered with the box"}])
    assert need(settled)[:2] == [("part number", ["N1", "N2"], "R. One: ordered with the box"), ("length", ["N1", "N2"], "R. One: ordered with the box")]
    known = d.bom()                         # what a row lacks is the row's to say, not worked out from its cells again
    monkeypatch.setattr(d, "bom", lambda: [dict(b, missing=["part"] if b["kind"] == "cable" else []) for b in known])
    assert need(d) == [("part number", ["K1"], "")]


def test_a_design_that_says_it_all_misses_only_how_many_to_make():
    part = {"maker": "M", "part": "1-1", "pincount": 1}
    d = Design({"kabelschau": 2, "name": "Lead", "meta": {"part_number": "H-1", "revision": "A", "length_tolerance": "+5/-0 mm", "workmanship": "Class 2"},
                "styles": [dict(part, id="s", model="Plug", terminals=[{"part": "T-1", "awg": [22, 24]}])], "connectors": [{"id": "A", "style": "s"}, {"id": "B", "style": "s"}],
                "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
                "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "color": "RD", "awg": 22, "maker": "M", "part": "W-1"}]})
    codes = lambda d: [m["code"] for m in d.report()["missing_for_quote"]]                       # noqa: E731
    assert codes(d) == ["no-build-quantity"], d.report()["missing_for_quote"]
    assert d.release()["formal"] and Design(lead("A")).release()["formal"]                        # what is missing stops nothing
    assert "no-part-number" in codes(Design(lead("A")))
    for key, code in (("length_tolerance", "no-length-tolerance"), ("workmanship", "no-workmanship"), ("part_number", "no-part-number"), ("revision", "no-revision")):
        less = Design(lead("A"))
        less.meta.update(part_number="H-1", revision="A", length_tolerance="+5", workmanship="x")
        less.meta.pop(key)
        assert code in codes(less)


def test_an_edit_works_out_no_list_twice_for_the_quote(monkeypatch, move):
    (d, _), ran = move, []
    for name in ("bom", "cut_list", "cut_cables"):
        monkeypatch.setattr(Design, name, lambda self, name=name, real=getattr(Design, name): ran.append(name) or real(self))
    made = d.report()
    assert ran.count("bom") == 1
    ran.clear()
    assert missing(d, made) == made["missing_for_quote"] and ran == []
    assert missing(d) == made["missing_for_quote"] and "bom" in ran                               # asked alone, it works them out
