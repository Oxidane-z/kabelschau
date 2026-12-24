"""Crimp housings drawn from the dimensions of their makers' drawings: JST XH and Molex Micro-Fit 3.0. No model is needed, and no
FreeCAD: solids.py draws them.

Each housing is a few plain solids, in the millimetres of its picture: x to the right, y up, z towards the viewer. Both its
pictures are of them. What the drawings dimension is marked so below; the other figures were measured on the drawing, to its
scale, and are for the looks only. Where each was read, and what is left out, is in research/jst-xh.yaml and
research/molex-micro-fit.yaml; where circuit 1 is, in pinout-evidence.yaml.
"""
from __future__ import annotations

from solids import box, prism, sink


def _count(entry: dict, counts) -> int:
    n = int(entry["pins"])
    if n not in counts:
        raise ValueError("%s: drawn with %s pins" % (entry.get("id"), ", ".join(map(str, counts))))
    return n


def jst_xh(entry: dict) -> tuple:
    """XHP-n: the side with the two ribs of the lock, wires down. y is 0 at the wire end, z is 0 at the plain side.

    JST draws this side with the wires up, and circuit 1 at the right. Turned round it is at the left."""
    n = _count(entry, range(2, 17))
    a, b = 2.5 * (n - 1), 2.5 * n + 2.3                # dimensioned: A, from the first circuit to the last, and B, the width
    deep, step, long = 5.7, 7.5, 7.75                  # dimensioned: over the ribs, to the step in the mating end, and to its end (7.5 + 0.25)
    front = deep - 0.8                                 # measured: the ribs stand out by this, and the flange at the wire end is as thick
    half, flange = b / 2 - 0.8, 0.8
    out = box(-b / 2, b / 2, 0, flange, 0, front)
    # the body, seen from its end: chamfered on the ribs' side, and longer on the other
    out += prism("x", [(flange, 0.8), (long, 0.8), (long, 2.41), (step, 2.66), (step, front - 0.3), (step - 0.3, front), (flange, front)], -half, half)
    # the two ribs, hooks that hold in the header, and the bar at the wire end that joins them. Measured from the outer circuits,
    # on the 6 way, which is the one that is drawn
    hook = [(a / 2 - 0.8, 0.84), (a / 2 - 0.8, 5.9), (a / 2 - 0.3, 5.9), (a / 2 + 0.5, 4.55), (a / 2 + 0.5, 3.74), (a / 2, 3.45), (a / 2 - 0.3, 0)]
    out += prism("z", [(-x, y) for x, y in hook] + hook[::-1], front, deep)
    at = [i * 2.5 - a / 2 for i in range(n)]
    for x in at:                                       # where the header's posts go in
        out = sink(out, (x, step, deep - 2.3), 1.08, 1.5)
    return out, [(x, long / 2) for x in at]


def micro_fit(entry: dict) -> tuple:
    """43025-nn00: the mating face, latch up, as Molex draws it. The middle between the rows is 0, 0; z is 0 at the wire end.

    Circuit 1 is at the left of the row away from the latch, the last circuit at the right of the row at the latch."""
    n = _count(entry, (2, 4, 6, 8, 10, 12))
    cols = n // 2
    wide, edge = 3.0 * (cols - 1) + 2 * 1.93, 1.5 + 1.93                             # dimensioned: pitch and rows 3.00, 1.93 from the outer ones to the edge
    lip, latch, arm, high, clear, long = 0.71, 3.86, 2.26, 3.28, 1.6, 14.0           # dimensioned: the lip, and the latch: its width, the height of its arm and
    half, body, thick = wide / 2, 7.62, 0.7                                          # of its end, how far it stays from the wire end; and the whole length
    small = n < 6                                      # 2 and 4 circuits have the lip at the sides too, and no tabs at the latch
    rim = half + lip if small else half
    out = box(-rim, rim, -edge - lip, edge, 0, thick) + box(-half, half, -edge, edge, thick, body)
    if not small:                                      # the pull tabs beside the latch: their width was measured on the 6 way
        out += box(-half, 2.3 - half, edge, edge + lip, 0, thick) + box(half - 2.3, half, edge, edge + lip, 0, thick)
    # the latch, seen from its side: the arm, with the end that is pressed towards the wires, and the neck it turns on
    out += prism("x", [(edge + 0.75, clear), (edge + high, clear), (edge + high, 2.58), (edge + arm, 3.53), (edge + arm, 12.14), (edge + 1.51, 12.14), (edge + 0.75, 11.38)], -latch / 2, latch / 2)
    out += box(-1.07, 1.07, edge, edge + 0.75, 5.55, 7.2)
    at = [(3.0 * i - 1.5 * (cols - 1), y) for y in (-1.5, 1.5) for i in range(cols)]
    for x, y in at:                                    # one square silo around each terminal. Some have a corner cut off, see research/
        out += sink(box(x - 1.21, x + 1.21, y - 1.21, y + 1.21, body, long), (x, y, long), 1.5, 2)
    return out, at


SOLIDS = {"jst-xh": jst_xh, "micro-fit": micro_fit}
