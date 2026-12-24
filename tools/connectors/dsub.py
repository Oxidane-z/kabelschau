"""D-Sub connectors of standard density, drawn from the dimensions of the standard: no maker's model is needed.

The picture is the MATING FACE, wide side of the D up, as the standard and the makers draw it. Pin 1 is at the top left of
a plug (pins) and at the top right of a socket: the two faces are mirror images of each other, or they would not mate. The
wire side of each is the mirror image of its mating face, and is not what is shown.

Every dimension is the standard's own, in inches, largest and smallest; what is drawn is the middle. Where each was
read is in research/dsub.yaml, and what the drawings say of pin 1 in pinout-evidence.yaml.
"""
from __future__ import annotations

import math

INCH = 25.4

# MIL-DTL-24308G w/Amendment 2, appendix A, figures A-1 to A-4, arrangement 1: how far the contacts are from the centre line,
# to either side: the first row, which is the longer one and in the wide side of the D, and the second.
ROWS = {
    9: ((0, .108, .216), (.054, .162)),
    15: ((.054, .162, .270, .378), (0, .108, .216, .324)),
    25: ((0, .109, .218, .326, .435, .544, .652), (.055, .163, .272, .381, .489, .598)),
    37: ((0, .109, .218, .326, .435, .544, .652, .761, .870, .978), (.055, .163, .272, .381, .489, .598, .707, .815, .924)),
}
ROW = .056                                             # each row from the middle of the face (same figures)

# MIL-DTL-24308/4P w/Amendment 2 (plug) and /2T w/Amendment 1 (receptacle), figure 1. A: flange width, B: width of the D, C: from
# hole to hole, D: height of the D, E: flange height, F: both halves of the shell together, G: how far the shell stands out
# of the flange, H and J: width and height of the rear half, K: thickness of the flange, R and S: the round corners of the D
# and of the rear half.
FLANGE = {9: {"A": (1.228, 1.198), "C": (.989, .979), "H": (.769, .749)}, 15: {"A": (1.556, 1.526), "C": (1.317, 1.307), "H": (1.093, 1.073)},
          25: {"A": (2.103, 2.073), "C": (1.857, 1.847), "H": (1.635, 1.615)}, 37: {"A": (2.744, 2.714), "C": (2.505, 2.495), "H": (2.282, 2.262)}}
SAME = {"E": (.509, .479), "J": (.432, .412), "S": (.092, .062)}
PLUG = {"D": (.334, .324), "R": (.107, .092)}          # B and D of a plug are the inside of its shell, which goes over the socket's
PLUG_B = {9: (.671, .661), 15: (.999, .989), 25: (1.539, 1.529), 37: (2.187, 2.177)}
SOCKET = {"D": (.316, .302), "R": (.103, .097), "F": (.439, .419), "G": (.248, .238), "K": (.060, .035)}       # the outside
SOCKET_B = {9: (.648, .638), 15: (.976, .966), 25: (1.516, 1.506), 37: (2.164, 2.154)}
SMALL = {"F": (.432, .412), "G": (.241, .229), "K": (.060, .035)}                  # the plug's shell, 9 and 15 ways
LARGE = {"F": (.436, .416), "G": (.236, .224), "K": (.070, .050)}                  # 25 and 37 ways
HOLE = (.125, .115)                                    # the holes for the screws, both sheets
PIN = (.041, .039)                                     # MIL-DTL-24308/4P, note 5
PIN_OUT = .220                                         # /4P, figure 1: the tip of a pin from the flange, at most
SLOPE = math.radians(10)                               # the sides of the D lean by 10 degrees, "typ." on both sheets

# Not in the standard, and so no dimension of the part: only how the lines are laid.
METAL = 0.5                                            # mm between the two lines that stand for the metal of the shell
CORNER = 1.5                                           # mm, the corners of the flange, which the sheets draw round and do not dimension


def _mid(limits) -> float:
    return sum(limits) / 2 * INCH


def dimensions(n: int, plug: bool) -> dict:
    """The shell of a connector with ``n`` ways, in mm."""
    of = dict(FLANGE[n], **SAME, **(dict(PLUG, B=PLUG_B[n], **(SMALL if n < 25 else LARGE)) if plug else dict(SOCKET, B=SOCKET_B[n])))
    return {k: _mid(v) for k, v in of.items()}


def centres(n: int, plug: bool) -> list:
    """Where the contacts are on the mating face, ``[(x, y), ...]`` for pin 1..n, in mm from its middle, y up. The numbers run
    along the first row and then along the second: to the right on a plug, to the left on a socket."""
    out = []
    for half, y in zip(ROWS[n], (ROW, -ROW)):
        across = sorted({side * x for x in half for side in (-1, 1)})
        out += [((x if plug else -x) * INCH, y * INCH) for x in across]
    return out


def corners(width: float, height: float, radius: float, slope: float = 0.0) -> list:
    """The middles of the four round corners of a D, wide side up, or of a plain plate (no ``slope``), anticlockwise from
    the top right. ``width`` is taken where the shape is widest."""
    x, y = width / 2 - radius, height / 2 - radius
    low = x - 2 * y * math.tan(slope)
    return [(x, y), (-x, y), (-low, -y), (low, -y)]


def around(points: list, radius: float) -> list:
    """The outline that keeps ``radius`` away from the convex shape through ``points`` (anticlockwise), as a closed line."""
    out, n = [], len(points)
    for i, (x, y) in enumerate(points):
        (ax, ay), (bx, by) = points[i - 1], points[(i + 1) % n]
        a, b = math.atan2(ax - x, y - ay), math.atan2(x - bx, by - y)                # square to the side before, and to the one after
        turn = (b - a) % (2 * math.pi)
        steps = max(2, round(turn / math.radians(7.5)))
        out += [(x + radius * math.cos(a + turn * k / steps), y + radius * math.sin(a + turn * k / steps)) for k in range(steps + 1)]
    return out + out[:1]


def circle(x: float, y: float, radius: float) -> list:
    return [(x + radius * math.cos(math.radians(a)), y + radius * math.sin(math.radians(a))) for a in range(0, 361, 15)]


def _way(entry: dict) -> tuple:
    n, gender = int(entry["pins"]), entry.get("gender")
    if n not in ROWS or gender not in ("male", "female"):
        raise ValueError("%s: a D-Sub is drawn with %s pins and a gender, male or female" % (entry.get("id"), ", ".join(map(str, ROWS))))
    return n, gender == "male"


def face(entry: dict):
    """The mating face, end on, and the pin centres: pins solid, sockets open."""
    n, plug = _way(entry)
    d, at, pin = dimensions(n, plug), centres(n, plug), _mid(PIN) / 2
    shell, plate = corners(d["B"], d["D"], d["R"], SLOPE), corners(d["A"], d["E"], CORNER)
    other = around(shell, d["R"] + (METAL if plug else -METAL))                    # the other side of the metal
    contacts, screws = [circle(x, y, pin) for x, y in at], [circle(s * d["C"] / 2, 0, _mid(HOLE) / 2) for s in (-1, 1)]
    lines = [around(shell, d["R"]), other]
    w, h = d["A"] / 2, d["E"] / 2
    return {"bbox": [-w, -h, w, h], "outline": [around(plate, CORNER), lines[1 if plug else 0]], "sharp": [lines[0 if plug else 1]] + screws + contacts,
            "solid": contacts if plug else []}, at


def solid(entry: dict) -> str:
    """The same connector as solids for the three-quarter view (KP_BOXES of fc_extract.py): x across, y towards the mating end,
    z up, the front of the flange at y = 0. What stands out behind the shell is left out: it is not the same for crimp
    contacts and solder cups, and this view does not show it."""
    n, plug = _way(entry)
    d, pin = dimensions(n, plug), _mid(PIN) / 2
    shell, plate = corners(d["B"], d["D"], d["R"], SLOPE), corners(d["A"], d["E"], CORNER)
    rear = corners(d["H"], d["J"], d["S"], SLOPE)
    thick, front, back = d["K"], d["G"], d["F"] - d["G"]

    def plate_of(sign, y, depth, radius, points):
        return "%splate %.4f,%.4f,%.4f,%s" % (sign, y, depth, radius, ",".join("%.4f,%.4f" % p for p in points))

    def rod(sign, x, z, y, depth, radius):
        return "%srod %.4f,%.4f,%.4f,%.4f,%.4f" % (sign, x, y, z, depth, radius)

    out = [plate_of("+", -thick, thick, CORNER, plate), plate_of("+", -back, back, d["S"], rear), plate_of("+", 0, front, d["R"] + (METAL if plug else 0), shell)]
    if plug:                                           # hollow, down to the insulator that the pins stand in
        out.append(plate_of("-", 0, front + 1, d["R"], shell))
    out += [rod("-", s * d["C"] / 2, 0, -thick - 1, thick + 2, _mid(HOLE) / 2) for s in (-1, 1)]
    for x, z in centres(n, plug):
        out.append(rod("+", x, z, 0, PIN_OUT * INCH, pin) if plug else rod("-", x, z, front - 3, 4, pin))
    return ";".join(out)
