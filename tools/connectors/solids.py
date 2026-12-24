"""Line drawings of plain solids with their hidden lines left out, in plain Python: for connectors that are drawn from their
dimensions, so that they need neither a maker's model nor FreeCAD.

A solid is a list of faces, a face a list of closed loops of points (x, y, z): its outline, anticlockwise seen from outside, and
its holes, clockwise. Solids may touch, and are put together by adding their lists; they may not run into each other, as no line
is found where two of them cross.
"""
from __future__ import annotations

import math

NEAR = 1e-6                                            # mm, what counts as the same place
BESIDE = 1e-4                                          # mm, how far to either side of an edge is looked


def _dot(a, b) -> float:
    return sum(p * q for p, q in zip(a, b))


def _cross(a, b) -> tuple:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _unit(a) -> tuple:
    size = math.sqrt(_dot(a, a))
    return tuple(c / size for c in a)


def _normal(loop: list) -> tuple:
    """Which way a face looks: out of the solid."""
    total = [0.0, 0.0, 0.0]
    for a, b in zip(loop, loop[1:] + loop[:1]):
        total = [t + c for t, c in zip(total, _cross(a, b))]
    return _unit(total)


def _inside(loops: list, x: float, y: float) -> bool:
    """Whether a flat face covers a point: in its outline and in none of its holes."""
    odd = False
    for loop in loops:
        for (ax, ay), (bx, by) in zip(loop, loop[1:] + loop[:1]):
            if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
                odd = not odd
    return odd


# ---- making them ---------------------------------------------------------------------------------------------
def prism(axis: str, outline: list, low: float, high: float) -> list:
    """What an ``outline`` ``[(a, b), ...]``, anticlockwise, becomes when it is drawn out along an axis from ``low`` to
    ``high``. a and b are the two axes that follow it: x and y for z, y and z for x, z and x for y."""
    i = "xyz".index(axis)

    def at(a, b, c):
        p = {i: c, (i + 1) % 3: a, (i + 2) % 3: b}
        return p[0], p[1], p[2]
    near, far = [at(a, b, low) for a, b in outline], [at(a, b, high) for a, b in outline]
    n = len(outline)
    return [[far], [near[::-1]]] + [[[near[k], near[(k + 1) % n], far[(k + 1) % n], far[k]]] for k in range(n)]


def box(x0, x1, y0, y1, z0, z1) -> list:
    return prism("z", [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1)


def sink(faces: list, centre: tuple, across: float, depth: float) -> list:
    """The solid with a square hole ``across`` wide and ``depth`` deep, its mouth around ``centre``, a point of a face that is
    square to an axis."""
    for k, face in enumerate(faces):
        n = _normal(face[0])
        i = max(range(3), key=lambda c: abs(n[c]))
        a, b = (i + 1) % 3, (i + 2) % 3
        if abs(n[i]) < 1 - NEAR or abs(centre[i] - face[0][0][i]) > NEAR or not _inside([[(p[a], p[b]) for p in loop] for loop in face], centre[a], centre[b]):
            continue

        def corner(s, t, down):
            p = {i: centre[i] - down * n[i], a: centre[a] + s * across / 2, b: centre[b] + t * across / 2}
            return p[0], p[1], p[2]
        ring = [(-1, -1), (-1, 1), (1, 1), (1, -1)][::1 if n[i] > 0 else -1]          # clockwise, seen from outside
        mouth, floor = [corner(s, t, 0) for s, t in ring], [corner(s, t, depth) for s, t in ring]
        walls = [[[floor[j], floor[(j + 1) % 4], mouth[(j + 1) % 4], mouth[j]]] for j in range(4)]
        return faces[:k] + [face + [mouth]] + faces[k + 1:] + walls + [[floor[::-1]]]
    raise ValueError("no face at %s" % (centre,))


# ---- looking at them -----------------------------------------------------------------------------------------
class _Look:
    """The faces turned towards the viewer, flat in the picture (x to the right, y up), each with how near its plane is."""

    def __init__(self, faces: list, spec: str):
        towards, up = ([float(c) for c in part.split(",")] for part in spec.split("/"))
        v = _unit(towards)
        r = _unit(_cross(up, v))
        u = _cross(v, r)
        self.faces = []
        for face in faces:
            n = _normal(face[0])
            if _dot(n, v) < NEAR:                      # looks away, or is seen edge on
                continue
            loops = [[(_dot(p, r), _dot(p, u)) for p in loop] for loop in face]
            off, xs, ys = _dot(n, face[0][0]), [x for x, _ in loops[0]], [y for _, y in loops[0]]
            near = (off / _dot(n, v), _dot(n, r) / _dot(n, v), _dot(n, u) / _dot(n, v))
            plane = tuple(round(c, 5) + 0.0 for c in (*n, off))
            self.faces.append((loops, (min(xs), min(ys), max(xs), max(ys)), near, plane))

    def plane(self, x: float, y: float):
        """The plane of the face that is seen at a point, None beside the part."""
        best, seen = None, None
        for loops, (x0, y0, x1, y1), (at, by_x, by_y), plane in self.faces:
            if x0 <= x <= x1 and y0 <= y <= y1:
                near = at - x * by_x - y * by_y
                if (best is None or near > best + NEAR) and _inside(loops, x, y):
                    best, seen = near, plane
        return seen


def _cuts(edge: tuple, others: list) -> list:
    """Where along an edge, from 0 to 1, others meet it: between two of these it is seen whole or not at all."""
    (ax, ay), (bx, by) = edge
    dx, dy = bx - ax, by - ay
    out = {0.0, 1.0}
    for (cx, cy), (ex, ey) in others:
        fx, fy = ex - cx, ey - cy
        turn = dx * fy - dy * fx
        if abs(turn) < NEAR * NEAR:
            continue
        t, s = ((cx - ax) * fy - (cy - ay) * fx) / turn, ((cx - ax) * dy - (cy - ay) * dx) / turn
        if 0 < t < 1 and -NEAR <= s <= 1 + NEAR:
            out.add(t)
    return sorted(out)


def seen(faces: list, spec: str) -> dict:
    """The drawing of the solids, as ``build.draw`` takes it. ``spec`` is ``"vx,vy,vz/ux,uy,uz"``: the direction towards the
    viewer, and the one that is up in the picture.

    An edge is drawn where another plane is seen on one side of it than on the other. That leaves out what is hidden, as the
    same face lies over both sides, and the seam between two blocks that are flush."""
    look = _Look(faces, spec)
    edges = {tuple(sorted((tuple(round(c, 6) for c in a), tuple(round(c, 6) for c in b))))
             for loops, *_ in look.faces for loop in loops for a, b in zip(loop, loop[1:] + loop[:1])}
    edges = sorted(e for e in edges if math.dist(*e) > BESIDE)
    lines = []
    for edge in edges:
        (ax, ay), (bx, by) = edge
        dx, dy, size = bx - ax, by - ay, math.dist(*edge)
        sx, sy, runs = -dy / size * BESIDE, dx / size * BESIDE, []
        cuts = _cuts(edge, edges)
        for t, s in zip(cuts, cuts[1:]):
            x, y = ax + dx * (t + s) / 2, ay + dy * (t + s) / 2
            if (s - t) * size > BESIDE and look.plane(x + sx, y + sy) != look.plane(x - sx, y - sy):
                if runs and (t - runs[-1][1]) * size <= BESIDE:
                    runs[-1][1] = s
                else:
                    runs.append([t, s])
        lines += [[[round(ax + dx * t, 4), round(ay + dy * t, 4)] for t in run] for run in runs]
    boxes = [b for _, b, *_ in look.faces]
    whole = [f(b[i] for b in boxes) for i, f in enumerate((min, min, max, max))]
    return {"bbox": whole, "outline": [], "sharp": lines}
