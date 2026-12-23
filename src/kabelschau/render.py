"""Kabelschau's layout + SVG renderer.

Draws a ``pinout`` (see :func:`kabelschau.model.aggregate_pinout`) as one SVG: a schematic socket and
its mating plug per connector, each cable as a parallel offset bundle with constant perpendicular
spacing, hub fan-out for connectors carrying several cables, twisted pairs, coax, folded cables, and
every pin reorder confined to a labelled cable-box node. The mating (right-hand) connector is drawn
rotated 180 degrees (pins bottom-to-top). Cable runs scale with ``length_mm``.

Pure Python: the only optional dependency is Pillow, used to read a reference photo's aspect ratio.

The constants below are the theme (colours, font) and the layout geometry. They are module-level;
:func:`build_svg` accepts ``theme={...}`` to override the colour/font ones for a single call.
"""
from __future__ import annotations
import base64
import math
import re
import threading
from pathlib import Path

# ---- theme -------------------------------------------------------------------------------------
ACCENT = "#0761B0"        # connector title bar, cable-box tab, pin stubs
ACCENT_LIGHT = "#E1F3FA"  # connector body fill
ACCENT_MID = "#9BDAFA"    # pin-row rules, cable-box outline
INK = "#143b4d"           # primary text
GREY = "#6b7c88"          # secondary text
FONT = "Montserrat"       # font-family written into the SVG; must be available to whatever renders it

THEME_KEYS = ("ACCENT", "ACCENT_LIGHT", "ACCENT_MID", "INK", "GREY", "FONT", "PALETTE", "COAX_SHEATH")
_theme_lock = threading.Lock()

# ---- geometry ----------------------------------------------------------------------------------
CONN_W = 168          # connector box width
TITLE_H = 28
PIN_PITCH = 32        # vertical distance between pin rows
PIN_TOP_PAD = 16      # gap below title before first pin
GAP = 132             # horizontal routing room between the plug and the cable box
BOX_W = 168           # cable box width
MARGIN = 30
CORNER_R = 100        # rounded-corner radius where a wire turns into / out of its diagonal (pairs)
LEN_K = 1.8           # px per mm — clamped-linear scale for PROPORTIONAL SPAN (Phase 4): the plug->plug
LEN_RUN_MAX = 620     # wire run scales with a cable's length_mm, clamped to [box-fit, LEN_RUN_MAX]
# Hub fan-out — each cable is its OWN parallel bundle (constant internal pitch) routed to a per-cable
# cable-box node, then straight into its partner. The bundle's horizontal length scales with how far
# it must reach vertically, so far bundles get a gentler slope and the fan staggers (a staggered fan).
SEG1_BASE = 150       # hub->box horizontal length for a near-aligned (zero-reach) bundle
SEG1_K = 1.45         # extra horizontal length per unit of vertical reach: keeps the slope gentle
                      # (<~35 deg) so the perpendicular offset stays near-vertical and nested
                      # bundles don't splay their wires into each other near the hub
SEG1_MIN = 150        # clamp: shortest bundle
SEG1_MAX = 1000       # clamp: longest bundle
HUB_LEAD = 70         # straight horizontal run after the hub plug before any bend (wires leave the
                      # hub parallel for this distance, then start the S-curve)
SEG2_WIRE = 46        # straight wire from the cable-box right edge to the partner plug
WIRE_MARGIN = 17      # clearance kept between the dashed cable-box and the OUTERMOST wires, so the
                      # box never touches a wire no matter how thick the bundle is
BOX_CROSS_STEP = 34   # extra cable-box WIDTH per crossing wire (more crossings -> longer box)
FOLD_RESERVE = 210    # extra vertical room reserved ABOVE a folded hub partner for its fold lane
PLUG_W = 84           # cable-plug / housing box width (holds the connector's housing photo)
PLUG_GAP = 11         # gap between socket mating face and plug (shows they are separate parts)


# distinct, visible fallback palette for wires with no authored colour (so the bundle is legible)
PALETTE = ["#C0392B", "#2C3E50", "#E08E0B", "#1E8449", "#7D3C98", "#0E7C86",
           "#A0522D", "#1F6FB2", "#B03060", "#5D6D7E"]

# 2-letter wire colour codes -> hex (DIN/IEC convention)
_WIRE_HEX = {
    "BK": "#000000", "WH": "#ffffff", "GY": "#999999", "PK": "#ff66cc", "RD": "#ff0000",
    "OG": "#ff8000", "YE": "#ffff00", "OL": "#708000", "GN": "#00ff00", "TQ": "#00ffff",
    "LB": "#a0dfff", "BU": "#0066ff", "VT": "#8000ff", "BN": "#895956", "BG": "#ceb673",
    "IV": "#f5f0d0", "SL": "#708090", "CU": "#d6775e", "SN": "#aaaaaa", "SR": "#84878c",
    "GD": "#ffcf80",
}


def wire_hex(color: str) -> str | None:
    """Map an authored wire colour (2-letter code like 'BU', or a '#rrggbb' hex) to a single hex.
    Returns None when no colour is authored or it resolves to white (caller then assigns a palette
    colour) -- white wires would be invisible on the white page."""
    if not color:
        return None
    c = color.strip()
    h = c.split(":")[0] if c.startswith("#") else _WIRE_HEX.get(c[:2].upper())
    return None if (not h or h.lower() in ("#ffffff", "#fff")) else h


def stripe_hex(color: str) -> str | None:
    """Second colour of a STRIPED/zebra wire token: 'WHBN' -> BN, '#aaa:#bbb' -> #bbb, else None."""
    if not color:
        return None
    c = color.strip()
    if c.startswith("#"):
        p = c.split(":")
        return p[1] if len(p) > 1 and p[1].startswith("#") else None
    return _WIRE_HEX.get(c[2:4].upper()) if len(c) >= 4 else None


def awg_of(wire: dict, cable: dict) -> int | None:
    """The AWG number for a wire: per-wire `gauge` wins, else the cable's `awg`/`gauge`. None if absent."""
    for v in (wire.get("gauge"), cable.get("awg"), cable.get("gauge")):
        if v is None or v == "":
            continue
        m = re.search(r"\d+", str(v))
        if m:
            return int(m.group())
    return None


def awg_width(awg: int | None) -> float:
    """AWG -> stroke width (px). Lower AWG = thicker wire; ~+13%/AWG, clamped. Unknown -> default."""
    if not awg:
        return WIRE_W
    return max(2.0, min(9.0, WIRE_W * (1.13 ** (28 - awg))))


# coax connector families (the `model` string a coax endpoint carries) -> auto-detect a coaxial line
_COAX_CONN = ("mmcx", "mcx", "sma", "smp", "smb", "smc", "ump", "umrf", "umcc", "u.fl", "ufl",
              "ipex", "ipx", "mmbx", "bnc", "tnc", "n-type", "amf6", "arf6")


def is_coax(cable: dict, lc: dict | None = None, rc: dict | None = None) -> bool:
    """True if this cable should render as a COAX line (grey sheath + thin bright core). Explicit
    `coax: true` (or per-cable `type` containing 'coax'/'rf') wins; otherwise auto-detect from either
    end's connector family (MMCX / MCX / SMA / UMP / U.FL / ...)."""
    if cable.get("coax") is not None:
        return bool(cable.get("coax"))
    t = str(cable.get("type") or "").lower()
    if "coax" in t or t in ("rf", "rg178", "rg316", "rg174"):
        return True
    for c in (lc, rc):
        if c:
            m = str(c.get("model") or c.get("name") or "").lower()
            if any(k in m for k in _COAX_CONN):
                return True
    return False


# ---- SVG primitives ----------------------------------------------------------------------------
def esc(s) -> str:
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def cable_label(cable: dict, nwires: int) -> str:
    """Cable-box title 'id  -  Nx' (shared by every renderer so the format can't drift). Length is
    conveyed by the PROPORTIONAL SPAN (Phase 4), not crammed into the width-constrained title tab."""
    return "%s  -  %dx" % (cable.get("id", "cable"), nwires)


def embed_photo(rel: str | None, disp_w: int) -> tuple[str, int] | None:
    """Return (data_uri, display_height) for a connector reference photo, or None."""
    if not rel:
        return None
    p = Path(rel)
    if not p.exists():
        return None
    try:
        from PIL import Image       # Pillow is optional
        with Image.open(p) as im:
            ar = im.width / im.height
    except Exception:
        ar = 1.4
    h = round(disp_w / ar)
    b64 = base64.b64encode(p.read_bytes()).decode("ascii")
    sub = p.suffix.lstrip(".").lower().replace("jpg", "jpeg")
    return ("data:image/%s;base64,%s" % (sub, b64), h)


def pin_y(top: float, idx: int) -> float:
    """Centre y of the idx-th pin row (0-based)."""
    return top + TITLE_H + PIN_TOP_PAD + idx * PIN_PITCH + PIN_PITCH / 2


def connector_svg(conn: dict, x: float, top: float, side: str, pitch: float = PIN_PITCH,
                  flip: bool | None = None) -> tuple[list[str], dict, float]:
    """Render a schematic connector box. side='L' => pins/contacts on right edge (mating face right);
    side='R' => contacts on left edge. `pitch` = vertical pin spacing. `flip` draws the pins
    BOTTOM-TO-TOP (pin 1 at the bottom) to depict a connector physically mounted rotated 180deg;
    default = the mating/right connector (side='R'), overridable per connector via conn['flip'].
    Returns (svg_parts, {pin:y}, box_h)."""
    pins = list(conn["pins"])
    pincount = int(conn.get("pincount", len(pins)) or len(pins))
    if pincount > len(pins):                              # also show UNUSED pins (e.g. a 34-pin hub, 32 wired)
        have = {str(p["pin"]) for p in pins}
        pins = pins + [{"pin": str(i), "signal": ""} for i in range(1, pincount + 1) if str(i) not in have]
    pins.sort(key=lambda p: int(p["pin"]) if str(p["pin"]).isdigit() else 1 << 30)
    if flip is None:                                     # 180deg-rotated mating connector -> pins bottom-to-top
        flip = bool(conn["flip"]) if conn.get("flip") is not None else (side == "R")
    if flip:
        pins = pins[::-1]
    n = max(len(pins), 1)
    base = top + TITLE_H + PIN_TOP_PAD
    pin_y_list = [base + i * pitch + pitch / 2 for i in range(n)]
    body_h = TITLE_H + PIN_TOP_PAD + n * pitch + 12
    total_h = body_h                                     # housing photo now lives in the plug box, not below
    parts = [f'<g>']
    # body + title
    parts.append(f'<rect x="{x}" y="{top}" width="{CONN_W}" height="{body_h}" rx="9" '
                 f'fill="{ACCENT_LIGHT}" stroke="{ACCENT}" stroke-width="1.3"/>')
    parts.append(f'<path d="M{x+9},{top} h{CONN_W-18} a9,9 0 0 1 9,9 v{TITLE_H-9} h-{CONN_W} '
                 f'v-{TITLE_H-9} a9,9 0 0 1 9,-9 z" fill="{ACCENT}"/>')
    title = conn["name"]
    tfs = 13 if len(title) <= 17 else (11 if len(title) <= 22 else 9.5)
    if len(title) > 28:
        title = title[:27] + "…"
    parts.append(f'<text x="{x+CONN_W/2}" y="{top+19}" text-anchor="middle" font-family="{FONT}" '
                 f'font-size="{tfs}" font-weight="600" fill="#ffffff">{esc(title)}</text>')
    model = conn.get("model") or ""
    if model:
        parts.append(f'<text x="{x+CONN_W/2}" y="{top+TITLE_H+12}" text-anchor="middle" '
                     f'font-family="{FONT}" font-size="9.5" fill="{GREY}">{esc(model)}</text>')
    # pin rows
    ys = {}
    edge = x + CONN_W if side == "L" else x
    stub_x = (edge - 3) if side == "L" else (edge - 9)
    for i, pin in enumerate(pins):
        y = pin_y_list[i]
        ys[str(pin["pin"])] = y
        if i and (pin_y_list[i] - pin_y_list[i-1]) <= 1.6 * pitch:   # separator only between adjacent rows (skip block gaps)
            sep = (pin_y_list[i-1] + pin_y_list[i]) / 2
            parts.append(f'<line x1="{x+8}" y1="{sep}" x2="{x+CONN_W-8}" y2="{sep}" '
                         f'stroke="{ACCENT_MID}" stroke-width="0.7"/>')
        label = ("%s  %s" % (pin["pin"], pin["signal"])).strip()
        ta, tx = ("start", x + 12) if side == "L" else ("end", x + CONN_W - 12)
        parts.append(f'<text x="{tx}" y="{y+4}" text-anchor="{ta}" font-family="{FONT}" '
                     f'font-size="11.5" font-weight="500" fill="{INK}">{esc(label)}</text>')
        parts.append(f'<rect x="{stub_x}" y="{y-7}" width="12" height="14" rx="2" fill="{ACCENT}"/>')
    parts.append('</g>')
    return parts, ys, total_h


def conn_photo(conn: dict):
    """The connector's housing/socket photo as (data_uri, h), or None — shown INSIDE its plug box."""
    return embed_photo(conn.get("housing_photo") or conn.get("socket_photo"), PLUG_W)


def plug_svg(x0: float, x1: float, ytop: float, ybot: float, pin_ys: dict, side: str,
             photo=None, rotate: float = 0) -> list[str]:
    """Cable PLUG / housing box docked against the socket's mating face. side='L': mating contacts on
    the LEFT (toward socket), wires exit the RIGHT edge; side='R': mirror. When `photo` (data_uri, h)
    is given the box SHOWS the connector's real housing photo (fitted, optionally rotated `rotate`
    degrees to align it), so the plug reads as the physical part. No keying-notch triangle: it cannot
    track fold/unfold so it would mislead."""
    parts = ['<g>']
    w = x1 - x0
    parts.append(f'<rect x="{x0}" y="{ytop}" width="{w}" height="{ybot-ytop}" rx="6" '
                 f'fill="{"#ffffff" if photo else "#EAEFF2"}" stroke="{ACCENT}" stroke-width="1.2"/>')
    if photo:
        rot = (f' transform="rotate({rotate:.0f}, {x0+w/2:.1f}, {(ytop+ybot)/2:.1f})"') if rotate else ''
        parts.append(f'<image x="{x0+5:.1f}" y="{ytop+5:.1f}" width="{w-10:.1f}" height="{ybot-ytop-10:.1f}" '
                     f'href="{photo[0]}" preserveAspectRatio="xMidYMid meet"{rot}/>')
    for y in pin_ys.values():                            # metal mating contacts toward the socket
        cx = x0 - 7 if side == "L" else x1
        parts.append(f'<rect x="{cx}" y="{y-4}" width="7" height="8" fill="#5b6b75"/>')
    parts.append('</g>')
    return parts


def box_width(cw: list, label: str) -> float:
    """Cable-box (node) WIDTH: wide enough for the label, plus extra room scaled by how many wires
    actually CROSS inside it (a 1-1 pass-through box is short; a box with several swaps is longer, so
    the rounded crossings have room)."""
    n_cross = sum(1 for w in cw if abs(w.get("yT", w["yR"]) - w["yR"]) > 0.5)
    label_w = 7.0 * len(label) + 30
    return max(label_w, 96 + BOX_CROSS_STEP * n_cross)


def cable_box(x0: float, x1: float, ys: list, label: str) -> list[str]:
    """A cable-box NODE: dashed rounded body kept WIRE_MARGIN clear of the outermost wires (`ys`),
    with an accent-colour title TAB sitting ABOVE it (never overlapping a wire). Shared by the hub fan-out
    and the connector-pair renderer so every cable box reads identically."""
    btop, bbot, w = min(ys) - WIRE_MARGIN, max(ys) + WIRE_MARGIN, x1 - x0
    return [
        f'<rect x="{x0:.1f}" y="{btop:.1f}" width="{w:.1f}" height="{bbot-btop:.1f}" rx="6" '
        f'fill="#F2F8FC" stroke="{ACCENT_MID}" stroke-width="1.1" stroke-dasharray="5 4"/>',
        f'<rect x="{x0:.1f}" y="{btop-26:.1f}" width="{w:.1f}" height="26" rx="6" fill="{ACCENT}"/>',
        f'<text x="{x0+w/2:.1f}" y="{btop-8:.1f}" text-anchor="middle" font-family="{FONT}" '
        f'font-size="11.5" font-weight="600" fill="#ffffff">{esc(label)}</text>',
    ]


# ---- the routing engine ------------------------------------------------------------------------
def route(x0: float, y0: float, x1: float, y1: float, bx0: float, bx1: float, r: float) -> str:
    """Wire path: horizontal lead-in at y0 -> rounded turn -> a STRAIGHT DIAGONAL across the shared
    bend band [bx0, bx1] -> rounded turn -> horizontal lead-out at y1. Wires that share the band and
    shift by the same amount get PARALLEL, equally-spaced diagonals with equal-radius corners (the
    "ribbon bend" look); a 1-1 wire (y0==y1) stays a straight horizontal line; wires that must swap
    cross cleanly inside the band. This replaces the old per-column orthogonal staircase."""
    if abs(y1 - y0) < 0.5:                                  # 1-1: clean straight line
        return f'M{x0:.1f},{y0:.1f} L{x1:.1f},{y1:.1f}'
    dx, dy = bx1 - bx0, y1 - y0
    length = math.hypot(dx, dy) or 1.0
    ux, uy = dx / length, dy / length                       # diagonal unit vector
    rr = max(2.0, min(r, length / 2.0, bx0 - x0, x1 - bx1))  # corner radius (pull-back), clamped to fit
    return (f'M{x0:.1f},{y0:.1f} '
            f'L{bx0 - rr:.1f},{y0:.1f} '                                   # horizontal lead-in
            f'Q{bx0:.1f},{y0:.1f} {bx0 + rr*ux:.1f},{y0 + rr*uy:.1f} '     # rounded turn into diagonal
            f'L{bx1 - rr*ux:.1f},{y1 - rr*uy:.1f} '                        # straight parallel diagonal
            f'Q{bx1:.1f},{y1:.1f} {bx1 + rr:.1f},{y1:.1f} '               # rounded turn back to horizontal
            f'L{x1:.1f},{y1:.1f}')                                         # horizontal lead-out


def bundle_paths(cw: list, x0: float, x1: float, lead: float = 0.0, samples: int = 48) -> list[str]:
    """ONE cable's bundle as TRUE PARALLEL (offset) curves, from the hub plug (x0) to the cable-box
    LEFT edge (x1). Wires first run STRAIGHT & PARALLEL for `lead` px (leaving the hub horizontally
    before any bend), then a single CENTERLINE S-curve over [x0+lead, x1] with each wire the centreline
    OFFSET along its NORMAL by a constant signed distance. Each wire goes from its hub pin `yL` to its
    box-left slot `yT` (slots are the partner pin y's in HUB-PIN order, so this phase is monotonic ->
    NO crossings out in the open; any pin reorder happens later, inside the box). Returns
    (wire_pts, cen): `wire_pts` = one POLYLINE (point list) per wire [(x0,yL), (xc,yL), …curve…] (the
    caller joins it to a path and appends the in-box crossing + straight tail); `cen` = the sampled
    bundle CENTRELINE [(x,y,nx,ny,t)] (used later to lay a twisted-pair braid along the bundle).

    Why offset-along-normal and not a vertical translate: parallel offset curves keep a constant
    distance measured PERPENDICULAR to the bundle direction, so neighbours never bunch or overlap in
    steep/curved sections (a vertical translate keeps the *vertical* gap constant but the perpendicular
    gap collapses to gap*cos(slope)). The endpoints are horizontal, so the normal there is vertical ->
    the offsets land exactly on the (vertically pitched) hub pins and box slots."""
    n = len(cw)
    if n == 0:
        return [], []
    xc = x0 + lead                             # curve starts here; [x0, xc] is the parallel lead-out
    cy0 = sum(w["yL"] for w in cw) / n        # bundle centre at the hub
    cy1 = sum(w["yT"] for w in cw) / n        # bundle centre at the box-left edge
    kx = (x1 - xc) * 0.5                        # symmetric cubic -> horizontal tangents at both ends
    p0, p1, p2, p3 = (xc, cy0), (xc + kx, cy0), (x1 - kx, cy1), (x1, cy1)
    cen = []                                   # sampled centreline: (Cx, Cy, unit-normal nx, ny, t)
    for j in range(samples + 1):
        t = j / samples
        mt = 1 - t
        cx = mt**3*p0[0] + 3*mt*mt*t*p1[0] + 3*mt*t*t*p2[0] + t**3*p3[0]
        cy = mt**3*p0[1] + 3*mt*mt*t*p1[1] + 3*mt*t*t*p2[1] + t**3*p3[1]
        dx = 3*mt*mt*(p1[0]-p0[0]) + 6*mt*t*(p2[0]-p1[0]) + 3*t*t*(p3[0]-p2[0])
        dy = 3*mt*mt*(p1[1]-p0[1]) + 6*mt*t*(p2[1]-p1[1]) + 3*t*t*(p3[1]-p2[1])
        ln = math.hypot(dx, dy) or 1.0
        cen.append((cx, cy, -dy/ln, dx/ln, t))   # normal (-dy,dx): at horizontal ends -> (0,+1) = down
    out = []
    for w in cw:
        dL, dR = w["yL"] - cy0, w["yT"] - cy1    # offset from centre at each end (== const for a uniform bundle)
        pts = [(cx + (dL*(1-t) + dR*t)*nx, cy + (dL*(1-t) + dR*t)*ny) for cx, cy, nx, ny, t in cen]
        # pts[0] == (xc, yL): straight lead-out from the hub pin (x0,yL) to xc, then the offset curve
        out.append([(x0, w["yL"])] + pts)
    return out, cen


def _open_d(pts: list) -> str:
    """An OPEN polyline as an SVG path of straight segments: 'M x0,y0 L x1,y1 …'. Byte-identical to the
    string bundle_paths used to build inline (so the polyline plumbing changes no output)."""
    return ("M%.1f,%.1f " % (pts[0][0], pts[0][1])) + " ".join("L%.1f,%.1f" % (p[0], p[1]) for p in pts[1:])


def signal_color_map(pinout: dict) -> dict:
    """Stable signal -> colour map: same signal name gets the same colour across the whole harness."""
    sigs = sorted({p["signal"].strip() for c in pinout["connectors"]
                   for p in c["pins"] if p.get("signal")})
    return {s: PALETTE[i % len(PALETTE)] for i, s in enumerate(sigs)}


def _u(a: tuple, b: tuple) -> tuple:
    dx, dy = b[0] - a[0], b[1] - a[1]
    l = math.hypot(dx, dy) or 1.0
    return (dx / l, dy / l)


def polyline_to_d(pts: list, r: float) -> str:
    """SVG path through `pts` with rounded (quadratic) corners of radius r (clamped per corner)."""
    d = "M%.1f,%.1f" % (pts[0][0], pts[0][1])
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        u1, u2 = _u(b, a), _u(b, c)
        rr = min(r, math.dist(a, b) / 2, math.dist(b, c) / 2)
        pin = (b[0] + u1[0] * rr, b[1] + u1[1] * rr)
        pout = (b[0] + u2[0] * rr, b[1] + u2[1] * rr)
        d += " L%.1f,%.1f Q%.1f,%.1f %.1f,%.1f" % (pin[0], pin[1], b[0], b[1], pout[0], pout[1])
    d += " L%.1f,%.1f" % (pts[-1][0], pts[-1][1])
    return d


def route_pts(x0: float, y0: float, x1: float, y1: float, bx0: float, bx1: float) -> list:
    """The VERTEX polyline of route()'s shape: horizontal lead-in at y0 -> diagonal across [bx0,bx1]
    -> horizontal lead-out at y1. A 1-1 wire (y0==y1) is a straight 2-pt line. route() rounds the
    corners itself; this vertex list is what a twisted-pair braid samples to follow the same path."""
    if abs(y1 - y0) < 0.5:
        return [(x0, y0), (x1, y1)]
    return [(x0, y0), (bx0, y0), (bx1, y1), (x1, y1)]


def sample_polyline(pts: list, samples: int = 120) -> list:
    """Resample a polyline to `samples`+1 points evenly by ARC LENGTH, each with a unit normal
    (local tangent rotated +90). Returns [(x, y, nx, ny, s)] with cumulative arc length s. Lets a
    twisted-pair braid ride ANY routed centreline (straight pair, hub bundle, or fold hook)."""
    if len(pts) < 2:
        x, y = pts[0]
        return [(x, y, 0.0, 1.0, 0.0)]
    seg = [0.0]
    for a, b in zip(pts, pts[1:]):
        seg.append(seg[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    total = seg[-1] or 1.0
    out = []
    for k in range(samples + 1):
        s = total * k / samples
        j = 0
        while j < len(seg) - 2 and seg[j + 1] < s:
            j += 1
        a, b = pts[j], pts[j + 1]
        seglen = (seg[j + 1] - seg[j]) or 1.0
        f = (s - seg[j]) / seglen
        x, y = a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f
        tx, ty = (b[0] - a[0]) / seglen, (b[1] - a[1]) / seglen
        out.append((x, y, -ty, tx, s))
    return out


def round_polyline(pts: list, r: float, steps: int = 10) -> list:
    """Densify a corner-polyline into a smooth point list with quadratic-rounded corners of radius r
    (same geometry polyline_to_d draws, but as POINTS). A braid centreline sampled from this follows
    rounded bends instead of kinking at the sharp fold/route corners. Dense inputs pass through ~intact
    (corner radius clamps to half the shortest adjacent segment)."""
    if len(pts) < 3:
        return [tuple(p) for p in pts]
    out = [tuple(pts[0])]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        u1, u2 = _u(b, a), _u(b, c)
        rr = min(r, math.dist(a, b) / 2, math.dist(b, c) / 2)
        pin = (b[0] + u1[0] * rr, b[1] + u1[1] * rr)
        pout = (b[0] + u2[0] * rr, b[1] + u2[1] * rr)
        out.append(pin)
        for s in range(1, steps):                          # sample the quadratic pin -> b -> pout
            t = s / steps
            mt = 1 - t
            out.append((mt*mt*pin[0] + 2*mt*t*b[0] + t*t*pout[0],
                        mt*mt*pin[1] + 2*mt*t*b[1] + t*t*pout[1]))
        out.append(pout)
    out.append(tuple(pts[-1]))
    return out


WIRE_W = 3.4          # coloured wire stroke
WIRE_CASING = 8.6     # white "casing" under each wire -> a gap on both sides of the upper wire at
                      # every crossing, so the over/under order reads at a glance


COAX_SHEATH = "#7c8b95"   # coax outer-shield grey (drawn under a thin bright inner conductor)


def cased_wires(items: list, casing: str = "#ffffff") -> list[str]:
    """Emit wires so crossings read as clean over/under: each wire = a wide white CASING then its
    colour, interleaved in z-order so a later wire's casing breaks earlier wires it crosses.
    Each item = (path_d, hex[, width[, stripe_hex[, style]]]): `width` sets the stroke (AWG-driven),
    `stripe_hex` overlays a dashed second colour for ZEBRA / striped wires, and `style == "coax"`
    draws a thick grey shield sheath with a thin bright inner conductor on top (a coaxial line).
    Caller controls z-order via list order."""
    pad = WIRE_CASING - WIRE_W                            # white halo width on each side
    out = []
    for it in items:
        d, hx = it[0], it[1]
        width = it[2] if len(it) > 2 and it[2] else WIRE_W
        stripe = it[3] if len(it) > 3 else None
        style = it[4] if len(it) > 4 else None
        if style == "coax":                               # coax: white casing -> grey sheath -> bright core
            sheath = max(width + 4.6, 8.0)
            core = max(1.8, min(width, sheath * 0.42))
            out.append(f'<path d="{d}" fill="none" stroke="{casing}" stroke-width="{sheath+pad:.1f}" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
            out.append(f'<path d="{d}" fill="none" stroke="{COAX_SHEATH}" stroke-width="{sheath:.1f}" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
            out.append(f'<path d="{d}" fill="none" stroke="{hx}" stroke-width="{core:.1f}" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
            continue
        out.append(f'<path d="{d}" fill="none" stroke="{casing}" stroke-width="{width+pad:.1f}" '
                   f'stroke-linecap="round" stroke-linejoin="round"/>')
        out.append(f'<path d="{d}" fill="none" stroke="{hx}" stroke-width="{width:.1f}" '
                   f'stroke-linecap="round" stroke-linejoin="round"/>')
        if stripe:                                        # zebra: dashed second colour over the base
            out.append(f'<path d="{d}" fill="none" stroke="{stripe}" stroke-width="{width:.1f}" '
                       f'stroke-linecap="butt" stroke-dasharray="7 7"/>')
    return out


TWIST_PITCH = 30.0    # target horizontal px per half-twist (one crossing) — sets how tight the braid is


def braid_svg(cen: list, ya: float, yb: float, hexA: str, hexB: str, wA: float, wB: float,
              crossed: bool, casing: str = "#ffffff") -> list[str]:
    """Two strands woven along centreline `cen` (a TWISTED PAIR). Strand A lands on the top pin `ya`,
    B on the bottom pin `yb`; both swing +/- amp = (yb-ya)/2 along the centreline normal, so they meet
    the pins exactly at both ends. The number of half-twist lenses is chosen ~L/TWIST_PITCH and parity-
    snapped: EVEN lenses return each strand to its own pin (1-1), ODD lenses swap them (`crossed`). At
    each crossing the front strand's white casing breaks the back strand, alternating per lens -> a
    clean over/under rope. Returns SVG path strings (casing+colour, lens by lens)."""
    L = cen[-1][4] or 1.0
    amp = (yb - ya) / 2.0
    half = max(2, round(L / TWIST_PITCH))                 # number of half-twist lenses
    if crossed and half % 2 == 0:
        half += 1                                          # odd -> strands swap ends
    if (not crossed) and half % 2 == 1:
        half += 1                                          # even -> strands return to own pins
    period = 2.0 * L / half
    pad = WIRE_CASING - WIRE_W

    def pt(node, sign):
        x, y, nx, ny, s = node
        off = sign * amp * math.cos(2 * math.pi * s / period)
        return (x + off * nx, y + off * ny)

    bounds, k = [0], 0
    while True:                                            # lens boundaries at crossings (cos == 0)
        sc = period * (0.25 + 0.5 * k)
        if sc >= L:
            break
        idx = min(range(len(cen)), key=lambda i: abs(cen[i][4] - sc))
        if idx > bounds[-1]:
            bounds.append(idx)
        k += 1
    bounds.append(len(cen) - 1)
    out = []
    for li in range(len(bounds) - 1):
        i0, i1 = bounds[li], bounds[li + 1]
        segA = [pt(cen[i], -1) for i in range(i0, i1 + 1)]   # A = top pin (sign -1)
        segB = [pt(cen[i], +1) for i in range(i0, i1 + 1)]   # B = bottom pin (sign +1)
        order = ([(segB, hexB, wB), (segA, hexA, wA)] if li % 2 == 0
                 else [(segA, hexA, wA), (segB, hexB, wB)])   # alternate which strand is on top
        for seg, hx, w in order:
            d = ("M%.1f,%.1f " % seg[0]) + " ".join("L%.1f,%.1f" % p for p in seg[1:])
            out.append(f'<path d="{d}" fill="none" stroke="{casing}" stroke-width="{w+pad:.1f}" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
            out.append(f'<path d="{d}" fill="none" stroke="{hx}" stroke-width="{w:.1f}" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
    return out


TWIST_SAMPLES_PER_LENS = 16   # samples per half-twist hump -> smooth braid (not a faceted polyline)


def braid_pair(wa: dict, wb: dict, pa: list, pb: list) -> list[str]:
    """Weave a twisted pair along the MIDLINE of its two ROUTED polylines `pa`, `pb` — works for ANY
    topology (standalone pair, hub bundle, or fold), because the midline already does whatever reorder
    the two wires do (e.g. a crossing inside the cable box), and the net-zero cos weave just rides it.
    Resamples both by arc length, averages to a midline, and runs braid_svg on it. Sample density SCALES
    with the path length (TWIST_SAMPLES_PER_LENS per half-twist) so a long fold weave stays smooth
    instead of degrading into a coarse polyline. amp = half the pair's perpendicular start spacing.
    `crossed` (strands swap ends) is read from the routed endpoints, so the weave parity lands each
    strand on its real pin. The routed polylines are corner-ROUNDED first (braid_r, default CORNER_R)
    so the weave bends naturally through fold/box corners instead of kinking. Returns SVG path strings."""
    radius = wa.get("braid_r", CORNER_R)
    pa, pb = round_polyline(pa, radius), round_polyline(pb, radius)
    if pa[0][1] > pb[0][1]:                                # wa = strand starting on top
        wa, wb, pa, pb = wb, wa, pb, pa
    plen = lambda p: sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(p, p[1:]))
    L = (plen(pa) + plen(pb)) / 2.0
    samples = max(160, int(round(L / TWIST_PITCH)) * TWIST_SAMPLES_PER_LENS)
    sa, sb = sample_polyline(pa, samples), sample_polyline(pb, samples)
    mid = [((a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0) for a, b in zip(sa, sb)]
    cen = sample_polyline(mid, samples)
    crossed = pa[-1][1] > pb[-1][1]                        # ends swapped -> odd lens parity
    return braid_svg(cen, pa[0][1], pb[0][1], wa["hex"], wb["hex"],
                     wa.get("width", WIRE_W), wb.get("width", WIRE_W), crossed)


def route_link(wires: list, cable: dict) -> tuple[list[str], list[str]]:
    """LAYER 3 — the single styling chokepoint every link routes through, so coax / AWG / zebra /
    twist apply UNIFORMLY regardless of topology (pair, hub bundle, or fold). Each wire dict must
    already carry its geometry: `d_single` (the wire's SVG path if drawn as a plain conductor) and
    `pts` (the same wire as a polyline, for a braid midline), plus hex/width/stripe/style/fp/twist.
    Splits into twisted pairs (woven via braid_pair along their routed midline) and singles. Returns
    (single_items, braid_svgs): `single_items` are UNCASED (d, hex, width, stripe, style) tuples — the
    caller feeds them to cased_wires (one global pass per diagram preserves cross-cable over/under);
    `braid_svgs` are already cased. Wire order is preserved for z-stable casing."""
    pairs, singles = twist_groups(wires, cable)
    sset = {id(w) for w in singles}
    items = [(w["d_single"], w["hex"], w.get("width"), w.get("stripe"), w.get("style"))
             for w in wires if id(w) in sset]
    braids = []
    for wa, wb in pairs:
        braids.extend(braid_pair(wa, wb, wa["pts"], wb["pts"]))
    return items, braids


def twist_groups(wires: list, cable: dict) -> tuple[list, list]:
    """Split a cable's wire dicts into TWISTED PAIRS and singles. Each wire dict carries `fp` (from-pin)
    and optional `twist` (group id). Spec, in precedence: `cable.twisted == True` (the cable's 2 wires
    are a pair) -> per-wire `twist: <id>` groups -> `cable.twisted == [[p1, p2], ...]` pin-pair lists.
    Returns ([(wa, wb), ...], [singles])."""
    tw = cable.get("twisted")
    pairs = []
    if tw is True:                                          # whole cable is twisted -> pair sequentially
        ws = sorted(wires, key=lambda w: int(w["fp"]) if str(w.get("fp", "")).isdigit() else 1 << 30)
        pairs = [(ws[i], ws[i + 1]) for i in range(0, len(ws) - 1, 2)]
        return pairs, ([ws[-1]] if len(ws) % 2 else [])
    byid = {}
    for w in wires:
        t = w.get("twist")
        if t not in (None, "", False):
            byid.setdefault(str(t), []).append(w)
    for ms in byid.values():
        if len(ms) >= 2:
            pairs.append((ms[0], ms[1]))
    if isinstance(tw, list):
        for grp in tw:
            ids = [str(x) for x in grp]
            ms = [w for w in wires if w.get("fp") in ids]
            if len(ms) >= 2:
                pairs.append((ms[0], ms[1]))
    used = {id(w) for p in pairs for w in p}
    singles = [w for w in wires if id(w) not in used]
    return pairs, singles


def fold_route(cw: list, x_start: float, right_edge: float) -> list:
    """ONE fold router for BOTH the pair hook and the hub nested bracket — the only difference is the
    lane. Each cw item carries its assigned columns: {yL, yR, rx, r, ly?, dx?, hex, width?, stripe?,
    style?}. A wire WITH a lane `ly` routes a concentric bracket
    `x_start@yL -> rx@yL -> rx@ly -> dx@ly -> dx@yR -> right_edge@yR`; a wire with `ly` None collapses
    to the hook `x_start@yL -> rx@yL -> rx@yR -> right_edge@yR` (rx is the single vertical run). Returns
    one (pts, r, hex, width, stripe, style) per wire — the caller rounds via polyline_to_d(pts, r)."""
    out = []
    for w in cw:
        yL, yR, rx, r = w["yL"], w["yR"], w["rx"], w["r"]
        if w.get("ly") is None:
            pts = [(x_start, yL), (rx, yL), (rx, yR), (right_edge, yR)]
        else:
            dx, ly = w["dx"], w["ly"]
            pts = [(x_start, yL), (rx, yL), (rx, ly), (dx, ly), (dx, yR), (right_edge, yR)]
        out.append((pts, r, w["hex"], w.get("width"), w.get("stripe"), w.get("style")))
    return out


def render_fold_pair(lc: dict, rc: dict, link: dict, top: float, sigcol: dict, pal_start: int,
                     lsig: dict) -> tuple[list[str], float, float]:
    """FOLD-BACK pair (cable['fold'] is true): A at left, B below-and-right, both facing the same way
    (pins on their right edge, NOT label-flipped). A parallel, NON-crossing bundle hooks from A around
    into B's right edge with CONCENTRIC rounded corners, preserving pin order (pin k -> pin k). The
    180deg mounting is expressed by the FOLD route, not by crossings."""
    xL = MARGIN
    aparts, lys, lh = connector_svg(lc, xL, top, "L", flip=False)
    a_edge = xL + CONN_W
    aw = a_edge + PLUG_GAP + PLUG_W                       # A's wires exit AFTER its mating plug
    bx = a_edge + 90
    btop = top + lh + 56                                  # B sits below A so the hook has room
    bparts, rys, rh = connector_svg(rc, bx, btop, "L", flip=False)
    b_edge = bx + CONN_W
    bw = b_edge + PLUG_GAP + PLUG_W                       # B's wires enter AFTER its mating plug

    cstyle = "coax" if is_coax(link["cable"], lc, rc) else None
    ws = []
    for w in link["wires"]:
        fp, tp = str(w["from_pin"]), str(w["to_pin"])
        if fp not in lys or tp not in rys:
            continue
        sig = (w.get("label") or lsig.get(fp, "")).strip()
        hx = wire_hex(w.get("color")) or sigcol.get(sig) or PALETTE[(pal_start + len(ws)) % len(PALETTE)]
        ws.append({"ya": lys[fp], "yb": rys[tp], "hex": hx, "fp": fp, "twist": w.get("twist"),
                   "stripe": stripe_hex(w.get("color")), "width": awg_width(awg_of(w, link["cable"])),
                   "style": cstyle})
    ws.sort(key=lambda w: w["ya"])                        # pin 1 / top first = outermost wire
    n = len(ws)
    vx = bw + 70                                          # vertical run, just right of B's plug

    fcw = [dict(w, yL=w["ya"], yR=w["yb"],                 # outer wire (pin 1) runs furthest right;
                rx=vx + (n - 1 - i) * PIN_PITCH,           #   concentric -> larger radius. ly None = hook.
                r=44 + (n - 1 - i) * PIN_PITCH) for i, w in enumerate(ws)]
    for fc, (pts, r, *_rest) in zip(fcw, fold_route(fcw, aw, bw)):   # Layer-2 geometry -> per-wire
        fc["d_single"] = polyline_to_d(pts, r)
        fc["pts"] = pts
        fc["braid_r"] = r
    items, fbraids = route_link(fcw, link["cable"])       # Layer-3 styling (twisted pairs braid here too)
    out = cased_wires(items)
    out.extend(fbraids)
    # grey mating-plug box (+ keying-notch triangle) on each connector's right edge, like the
    # non-folded pair — this is the "connector small box" that was missing on folded cables.
    avals = list(lys.values()) or [top + TITLE_H]
    bvals = list(rys.values()) or [btop + TITLE_H]
    out.extend(plug_svg(a_edge + PLUG_GAP, aw, min(avals) - 12, max(avals) + 12, lys, "L",
                        photo=conn_photo(lc), rotate=lc.get("photo_rotate", 0)))
    out.extend(plug_svg(b_edge + PLUG_GAP, bw, min(bvals) - 12, max(bvals) + 12, rys, "L",
                        photo=conn_photo(rc), rotate=rc.get("photo_rotate", 0)))
    for w in ws:
        out.append(f'<rect x="{aw-2:.1f}" y="{w["ya"]-4:.1f}" width="8" height="8" rx="1.5" fill="{w["hex"]}"/>')
        out.append(f'<rect x="{bw-2:.1f}" y="{w["yb"]-4:.1f}" width="8" height="8" rx="1.5" fill="{w["hex"]}"/>')
    clabel = cable_label(link["cable"], len(link["wires"]))
    ytab = (min(w["ya"] for w in ws) if ws else top + TITLE_H) - 16
    cwid = 7.0 * len(clabel) + 18
    lx = a_edge + 80
    out.append(f'<rect x="{lx:.1f}" y="{ytab-22:.1f}" width="{cwid:.1f}" height="22" rx="6" fill="{ACCENT}"/>')
    out.append(f'<text x="{lx+cwid/2:.1f}" y="{ytab-7:.1f}" text-anchor="middle" font-family="{FONT}" '
               f'font-size="11.5" font-weight="600" fill="#ffffff">{esc(clabel)}</text>')
    out.extend(aparts)
    out.extend(bparts)
    return out, max(top + lh, btop + rh), vx + (n - 1) * PIN_PITCH + 24


def render_cable(link: dict, by_cref: dict, top: float, sigcol: dict, permute: bool,
                 pal_start: int) -> tuple[list[str], float, float]:
    """Render ONE cable unit (socket+plug | bundle | plug+socket) at vertical offset `top`.
    Returns (svg_parts, bottom_y, right_x). Wire colour: authored colour -> signal colour -> palette."""
    lc, rc = by_cref[link["from_cref"]], by_cref[link["to_cref"]]
    lsig = {str(p["pin"]): p.get("signal", "") for p in lc["pins"]}
    if link["cable"].get("fold"):                         # per-cable opt-in fold-back representation
        return render_fold_pair(lc, rc, link, top, sigcol, pal_start, lsig)

    # horizontal bands: [socket L][plug L]  ...wires...  [box]  ...wires...  [plug R][socket R]
    xL = MARGIN
    xPL0 = xL + CONN_W + PLUG_GAP
    xPL1 = xPL0 + PLUG_W
    wireLx = xPL1
    cable = link["cable"]
    clabel = cable_label(cable, len(link["wires"]))
    # PROPORTIONAL SPAN (Phase 4): the wire run (plug -> plug) scales with length_mm (clamped); the
    # cable box shrinks to fit a short run. Cables without length_mm keep the original fixed geometry.
    mm = cable.get("length_mm")
    if mm:
        run = max(7.0 * len(clabel) + 30 + 2 * 30, min(LEN_RUN_MAX, mm * LEN_K))
        bw = min(BOX_W, run - 2 * 30)
        side = (run - bw) / 2
    else:
        run, bw, side = GAP + BOX_W + GAP, BOX_W, GAP
    xC0 = wireLx + side
    xC1 = xC0 + bw
    wireRx = xC1 + side
    xPR0 = wireRx
    xPR1 = xPR0 + PLUG_W
    xR = xPR1 + PLUG_GAP

    lparts, lys, lh = connector_svg(lc, xL, top, "L")
    rparts, rys, rh = connector_svg(rc, xR, top, "R")
    cstyle = "coax" if is_coax(link["cable"], lc, rc) else None

    wires = []
    rpins = [str(p["pin"]) for p in rc["pins"]]
    for w in link["wires"]:
        fp, tp = str(w["from_pin"]), str(w["to_pin"])
        if permute:                              # synthetic remap to exercise crossings
            tp = rpins[(rpins.index(tp) + 2) % len(rpins)] if tp in rpins else tp
        if fp not in lys or tp not in rys:
            continue
        sig = (w.get("label") or lsig.get(fp, "")).strip()
        hx = wire_hex(w.get("color")) or sigcol.get(sig) or PALETTE[(pal_start + len(wires)) % len(PALETTE)]
        wires.append({"yL": lys[fp], "yR": rys[tp], "hex": hx, "sig": sig, "fp": fp,
                      "twist": w.get("twist"),
                      "stripe": stripe_hex(w.get("color")), "width": awg_width(awg_of(w, link["cable"])),
                      "style": cstyle})

    ys_all = [w["yL"] for w in wires] + [w["yR"] for w in wires] or [top + TITLE_H]
    pin_top, pin_bot = min(ys_all), max(ys_all)
    box_top = min(top + TITLE_H, pin_top) - 22
    box_bot = pin_bot + 22

    for w in wires:                                          # Layer-2 geometry: face-to-face route
        w["d_single"] = route(wireLx, w["yL"], wireRx, w["yR"], xC0, xC1, CORNER_R)
        w["pts"] = route_pts(wireLx, w["yL"], wireRx, w["yR"], xC0, xC1)
    items, braids = route_link(wires, cable)                 # Layer-3 styling (coax/AWG/zebra/twist)
    out = []
    out.extend(cable_box(xC0, xC1, ys_all, clabel))          # same node + WIRE_MARGIN as the hub boxes
    out.extend(cased_wires(items))
    out.extend(braids)
    out.append(f'<g font-family="{FONT}" font-size="9" fill="{GREY}" text-anchor="middle">')
    for w in wires:
        if w["sig"]:
            out.append(f'<text x="{wireLx+(xC0-wireLx)/2:.0f}" y="{w["yL"]-5:.0f}">{esc(w["sig"])}</text>')
    out.append('</g>')
    out.extend(plug_svg(xPL0, xPL1, pin_top - 12, pin_bot + 12, lys, "L",
                        photo=conn_photo(lc), rotate=lc.get("photo_rotate", 0)))
    out.extend(plug_svg(xPR0, xPR1, pin_top - 12, pin_bot + 12, rys, "R",
                        photo=conn_photo(rc), rotate=rc.get("photo_rotate", 0)))
    for w in wires:
        out.append(f'<rect x="{wireLx-2}" y="{w["yL"]-4}" width="8" height="8" rx="1.5" fill="{w["hex"]}"/>')
        out.append(f'<rect x="{wireRx-6}" y="{w["yR"]-4}" width="8" height="8" rx="1.5" fill="{w["hex"]}"/>')
    out.extend(lparts)
    out.extend(rparts)
    return out, max(top + lh, top + rh, box_bot), xR + CONN_W


def hub_fold_paths(cw: list, wireLx: float, riser_x: float, lane_y: float, drop_x: float,
                   right_edge: float, down: bool) -> list[tuple[str, str]]:
    """ONE folded hub cable as a NESTED BRACKET: hub pin -> up/down at `riser_x` -> across at `lane_y`
    -> down/up at `drop_x` -> hook into the partner's right edge `right_edge`. The caller assigns a
    UNIQUE (riser_x, lane_y, drop_x) per fold so the brackets are concentric and never share a column
    -> no overlap, however many cables are folded. cw sorted by hub pin; pin 1 (i=0) is the OUTERMOST
    wire (leftmost riser, furthest lane, rightmost drop, largest radius). `down` = fold below the
    stack (lane below). Each wire keeps a constant pitch the whole way. Assigns each wire its nested
    columns and delegates the polyline to fold_route. Returns one (pts, r, hex, width, stripe, style)."""
    n = len(cw)
    sgn = 1.0 if down else -1.0
    fcw = []
    for i, w in enumerate(cw):                               # i=0 = pin 1 = outermost
        o = n - 1 - i
        fcw.append(dict(w,
                        rx=riser_x + i * PIN_PITCH,           # pin 1 leftmost riser
                        ly=lane_y + sgn * o * PIN_PITCH,      # pin 1 furthest into the lane
                        dx=drop_x + o * PIN_PITCH,            # pin 1 rightmost drop
                        r=16 + o * PIN_PITCH * 0.6))          # concentric: pin 1 largest radius
    return fold_route(fcw, wireLx, right_edge)


def render_fanout(hub_cref: str, hub_links: list, by_cref: dict, top: float, sigcol: dict,
                  pal_start: int) -> tuple[list[str], float, float]:
    """Hub fan-out: hub drawn ONCE on the left; each NON-folded cable is its own parallel bundle to a
    per-cable cable-box node then into its partner. FOLDED cables (cable['fold']) are drawn as NESTED
    BRACKETS: the partner is rotated 180deg in place (pins on its right edge, housing photo kept) and
    the bundle wraps over the top (or under the bottom) and hooks into the right edge. Each fold gets a
    unique nesting depth so brackets are concentric and never overlap. Returns (parts, bottom, right_x)."""
    hub = by_cref[hub_cref]
    xL = MARGIN
    xHP0 = xL + CONN_W + PLUG_GAP            # hub plug, docked against the hub socket
    xHP1 = xHP0 + PLUG_W
    wireLx = xHP1                            # hub-side wires start here (plug right edge)

    # order partners by their hub pins so the stack runs in hub-pin order (a monotonic fan)
    def _minpin(l):
        ps = [w["from_pin"] if l["from_cref"] == hub_cref else w["to_pin"] for w in l["wires"]]
        nums = [int(p) for p in ps if str(p).isdigit()]
        return min(nums) if nums else 1 << 30
    hub_links = sorted(hub_links, key=_minpin)

    # --- pass A: stack the partners vertically with breathing room (folded partners face RIGHT). The
    #     fold direction defaults to top-half=up / bottom-half=down; per-cable override via
    #     `fold: "up"` / `fold: "down"`. ---
    PARTNER_GAP = 56
    n_links = len(hub_links)
    cables, ptop, palc = [], top, pal_start
    for idx, link in enumerate(hub_links):
        if link["from_cref"] == hub_cref:
            partner = by_cref[link["to_cref"]]
            hp_of, pp_of = (lambda w: str(w["from_pin"])), (lambda w: str(w["to_pin"]))
        else:
            partner = by_cref[link["from_cref"]]
            hp_of, pp_of = (lambda w: str(w["to_pin"])), (lambda w: str(w["from_pin"]))
        fv = link["cable"].get("fold")
        fold = bool(fv)
        if isinstance(fv, str) and fv.lower() in ("up", "above", "top"):
            fold_up = True
        elif isinstance(fv, str) and fv.lower() in ("down", "below", "bottom"):
            fold_up = False
        else:
            fold_up = idx < n_links / 2                      # auto: top half folds up, bottom half down
        side = "L" if fold else "R"                          # folded partner faces right (pins on right)
        pflip = False if fold else None
        _, pys, ph = connector_svg(partner, 0.0, ptop, side, flip=pflip)   # y-layout only (x cancels)
        cstyle = "coax" if is_coax(link["cable"], hub, partner) else None
        cw = []
        for w in link["wires"]:
            hp, pp = hp_of(w), pp_of(w)
            if pp not in pys:
                continue
            sig = (w.get("label") or "").strip()
            hx = wire_hex(w.get("color")) or sigcol.get(sig) or PALETTE[palc % len(PALETTE)]
            palc += 1
            cw.append({"hp": hp, "yR": pys[pp], "hex": hx, "sig": sig, "fp": str(w.get("from_pin")),
                       "twist": w.get("twist"),
                       "stripe": stripe_hex(w.get("color")), "width": awg_width(awg_of(w, link["cable"])),
                       "style": cstyle})
        cables.append({"link": link, "partner": partner, "ptop": ptop, "wires": cw,
                       "fold": fold, "fold_up": fold_up, "ph": ph})
        ptop += ph + PARTNER_GAP
    partner_span = (ptop - PARTNER_GAP) - top

    # --- hub drawn ONCE, uniform pin pitch (same as every connector), centered on the partner stack ---
    hub_pincount = max(len(hub["pins"]), int(hub.get("pincount", 0) or 0), 1)   # incl. unused pins
    hub_full_h = TITLE_H + PIN_TOP_PAD + hub_pincount * PIN_PITCH + 12          # photo is in the plug now
    hub_top = top + max(0.0, (partner_span - hub_full_h) / 2)
    hub_parts, hub_ys, hub_h = connector_svg(hub, xL, hub_top, "L")
    hv = list(hub_ys.values()) or [hub_top + TITLE_H]

    # --- resolve each cable's wires + box width; reserve the RISER ZONE for nested folds ---
    for cab in cables:
        cw = [dict(w, yL=hub_ys[w["hp"]]) for w in cab["wires"] if w["hp"] in hub_ys]
        cw.sort(key=lambda w: w["yL"])                      # order by hub pin (top -> bottom)
        slots = sorted(w["yR"] for w in cw)                  # box-left SLOTS = partner y's in HUB order
        for i, w in enumerate(cw):
            w["yT"] = slots[i]
        cab["cw"] = cw
        cab["label"] = cable_label(cab["link"]["cable"], len(cab["link"]["wires"]))
        cab["bw"] = box_width(cw, cab["label"]) if cw else 0.0

    def _reach(cab):
        ws = cab["cw"]
        if not ws:
            return 0.0
        return abs(sum(w["yR"] for w in ws) / len(ws) - sum(w["yL"] for w in ws) / len(ws))
    ups = [c for c in cables if c["fold"] and c["fold_up"] and c["cw"]]        # top->bottom
    downs = [c for c in cables if c["fold"] and not c["fold_up"] and c["cw"]]  # top->bottom
    for r, c in enumerate(ups):
        c["frank"] = r                                       # rank 0 = topmost = OUTERMOST bracket
    for r, c in enumerate(reversed(downs)):
        c["frank"] = r                                       # rank 0 = bottommost = OUTERMOST bracket
    U, D = len(ups), len(downs)
    max_fn = max((len(c["cw"]) for c in (ups + downs)), default=4)
    FOLD_STEP = (max_fn + 1) * PIN_PITCH                     # x/y gap between successive nested brackets
    riser_zone = ((max(U, D, 1) - 1) * FOLD_STEP + max_fn * PIN_PITCH + 40) if (U or D) else 0

    nf = [c for c in cables if not c["fold"] and c["cw"]]
    common_bw = max(SEG1_MIN, min(SEG1_MAX, SEG1_BASE + SEG1_K * max((_reach(c) for c in nf), default=0.0))) if nf else 0
    boxLx = wireLx + riser_zone + common_bw                  # non-fold boxes sit RIGHT of the riser zone
    max_box_w = max((c["bw"] for c in nf), default=0.0)
    xPR0 = boxLx + max_box_w + (SEG2_WIRE if nf else 0)       # default partner plug left (length-less cables)
    xPR1 = xPR0 + PLUG_W
    partner_x = xPR1 + PLUG_GAP                              # default/common partner column (folds + length-less)
    stack_bottom = top + partner_span
    # PROPORTIONAL SPAN (Phase 4) for hub fan-out: a non-fold cable WITH length_mm gets its OWN partner
    # x (hub -> partner run scales with length, clamped); the box shrinks to fit. Length-less cables keep
    # the common column above, so they are unchanged. Folds keep the common partner_x (length n/a to a wrap).
    base = wireLx + riser_zone
    run_min = HUB_LEAD + 100 + SEG2_WIRE
    for cab in nf:
        mm = cab["link"]["cable"].get("length_mm")
        if mm:
            run = max(run_min, min(LEN_RUN_MAX, mm * LEN_K))
            bw = max(60.0, min(cab["bw"], run - HUB_LEAD - SEG2_WIRE - 40))
            cab["boxLx"] = base + HUB_LEAD + max(0.0, (run - HUB_LEAD - SEG2_WIRE - bw) * 0.5)
            cab["boxRx"] = cab["boxLx"] + bw
            cab["xPR0"] = base + run
            cab["partner_x"] = cab["xPR0"] + PLUG_W + PLUG_GAP
        else:
            cab["boxLx"], cab["boxRx"] = boxLx, boxLx + cab["bw"]
            cab["xPR0"], cab["partner_x"] = xPR0, partner_x
    max_partner_x = max([partner_x] + [c["partner_x"] for c in nf])
    DROP_BASE = max_partner_x + CONN_W + PLUG_GAP + PLUG_W + 30   # nested drops start right of every partner

    boxes, plugs, wirepaths, nubs, sigs, sockets, labels, braids = [], [], [], [], [], [], [], []
    plugs.extend(plug_svg(xHP0, xHP1, min(hv) - 12, max(hv) + 12, hub_ys, "L",
                          photo=conn_photo(hub), rotate=hub.get("photo_rotate", 0)))
    right_x = partner_x + CONN_W
    fold_min_y, fold_max_y = top, stack_bottom
    for cab in cables:
        cw = cab["cw"]
        if not cw:
            continue
        if cab["fold"]:
            # NESTED BRACKET fold: partner faces right (pins on right edge, housing photo kept); the
            # bundle wraps at this fold's own depth and hooks into the right edge. No overlap ever.
            pparts, pys, ph = connector_svg(cab["partner"], partner_x, cab["ptop"], "L", flip=False)
            sockets.extend(pparts)
            b_edge = partner_x + CONN_W
            f_plug_x0 = b_edge + PLUG_GAP
            f_plug_x1 = f_plug_x0 + PLUG_W
            pvals = list(pys.values()) or [cab["ptop"] + TITLE_H]
            plugs.extend(plug_svg(f_plug_x0, f_plug_x1, min(pvals) - 12, max(pvals) + 12, pys, "L",
                                  photo=conn_photo(cab["partner"]), rotate=cab["partner"].get("photo_rotate", 0)))
            n = len(cw)
            r = cab["frank"]
            down = not cab["fold_up"]
            grp = D if down else U
            riser_x = wireLx + HUB_LEAD + r * FOLD_STEP                       # rank 0 leftmost
            drop_x = DROP_BASE + (grp - 1 - r) * FOLD_STEP                    # rank 0 rightmost
            if down:
                lane_y = (stack_bottom + 50) + (grp - 1 - r) * FOLD_STEP      # rank 0 lowest
            else:
                lane_y = (top - 50) - (grp - 1 - r) * FOLD_STEP              # rank 0 highest
            fold_out = hub_fold_paths(cw, wireLx, riser_x, lane_y, drop_x, f_plug_x1, down)
            for i, (fpts, fr, _h, _w, _s, _y) in enumerate(fold_out):     # Layer-2 geometry -> per-wire
                cw[i]["d_single"] = polyline_to_d(fpts, fr)
                cw[i]["pts"] = fpts
                cw[i]["braid_r"] = fr                                     # round the weave at fold corners
            items, br = route_link(cw, cab["link"]["cable"])              # Layer-3 styling
            wirepaths.extend(items)
            braids.extend(br)
            for w in cw:
                nubs.append((wireLx - 2, w["yL"], w["hex"]))
                nubs.append((f_plug_x1 - 6, w["yR"], w["hex"]))
            cwid = 7.0 * len(cab["label"]) + 18              # label tab at the bracket's near corner
            ltx, lty = riser_x + n * PIN_PITCH + 14, lane_y + (1 if down else -1) * (n + 1) * PIN_PITCH
            labels.append(f'<rect x="{ltx:.1f}" y="{lty-11:.1f}" width="{cwid:.1f}" height="22" rx="6" fill="{ACCENT}"/>')
            labels.append(f'<text x="{ltx+cwid/2:.1f}" y="{lty+4:.1f}" text-anchor="middle" font-family="{FONT}" '
                          f'font-size="11.5" font-weight="600" fill="#ffffff">{esc(cab["label"])}</text>')
            span = (n - 1) * PIN_PITCH
            fold_min_y = min(fold_min_y, lane_y - span if not down else lane_y, lty - 11)
            fold_max_y = max(fold_max_y, lane_y + span if down else lane_y, lty + 11)
            right_x = max(right_x, drop_x + span + 30)
            continue
        boxLx_c, boxRx, xPR0_c = cab["boxLx"], cab["boxRx"], cab["xPR0"]  # per-cable (length-proportional)
        xPR1_c, partner_x_c = xPR0_c + PLUG_W, cab["partner_x"]
        pparts, pys, ph = connector_svg(cab["partner"], partner_x_c, cab["ptop"], "R")
        sockets.extend(pparts)
        pvals = list(pys.values()) or [cab["ptop"] + TITLE_H]
        plugs.extend(plug_svg(xPR0_c, xPR1_c, min(pvals) - 12, max(pvals) + 12, pys, "R",
                              photo=conn_photo(cab["partner"]), rotate=cab["partner"].get("photo_rotate", 0)))
        boxes.extend(cable_box(boxLx_c, boxRx, [w["yR"] for w in cw] + [w["yT"] for w in cw], cab["label"]))
        bundles, _cen = bundle_paths(cw, wireLx, boxLx_c, HUB_LEAD)
        bpmap = {id(w): pts for pts, w in zip(bundles, cw)}
        for w in cw:                                                     # Layer-2 geometry: bundle + in-box tail
            tail = route_pts(boxLx_c, w["yT"], xPR0_c, w["yR"], boxLx_c + 30, boxRx - 30)
            rt = route(boxLx_c, w["yT"], xPR0_c, w["yR"], boxLx_c + 30, boxRx - 30, CORNER_R)
            w["d_single"] = _open_d(bpmap[id(w)]) + " " + rt.split(" ", 1)[1]
            w["pts"] = bpmap[id(w)] + tail[1:]
            nubs.append((wireLx - 2, w["yL"], w["hex"]))
            nubs.append((xPR0_c - 6, w["yR"], w["hex"]))
            if w["sig"]:
                sigs.append((boxRx + (xPR0_c - boxRx) / 2, w["yR"] - 5, w["sig"]))
        items, br = route_link(cw, cab["link"]["cable"])                 # Layer-3 styling
        wirepaths.extend(items)
        braids.extend(br)
        right_x = max(right_x, partner_x_c + CONN_W)

    # assemble (z-order: boxes under wires under plugs under nubs under labels under connectors)
    parts = []
    parts.extend(boxes)
    parts.extend(cased_wires(wirepaths))
    parts.extend(braids)                                     # twisted-pair weaves ride the wire layer
    parts.extend(plugs)
    for x, y, hx in nubs:
        parts.append(f'<rect x="{x:.1f}" y="{y-4:.1f}" width="8" height="8" rx="1.5" fill="{hx}"/>')
    parts.extend(labels)
    if sigs:
        parts.append(f'<g font-family="{FONT}" font-size="9" fill="{GREY}" text-anchor="middle">')
        for sx, sy, st in sigs:
            parts.append(f'<text x="{sx:.0f}" y="{sy:.0f}">{esc(st)}</text>')
        parts.append('</g>')
    parts.extend(sockets)
    parts.extend(hub_parts)
    content_bottom = max(hub_top + hub_h, ptop)
    extra_top = max(0.0, top - fold_min_y)                   # shift down so fold-up lanes stay on-canvas
    if extra_top:
        parts = [f'<g transform="translate(0,{extra_top:.1f})">'] + parts + ['</g>']
    return parts, max(content_bottom, fold_max_y) + extra_top, right_x


COL_STRIDE = CONN_W + 2 * (PLUG_GAP + PLUG_W) + 2 * GAP + BOX_W   # x between adjacent column left edges


def _seg_wires(link, src_ys, dst_ys, src_from, sigcol, pal0):
    """Wire dicts for ONE link given the resolved src/dst pin y-maps. `src_from` True = link.from is the
    src side. Carries everything route_link needs (hex/width/stripe/style/fp/twist)."""
    cstyle = "coax" if is_coax(link["cable"]) else None
    ws = []
    for w in link["wires"]:
        sp = str(w["from_pin"] if src_from else w["to_pin"])
        dp = str(w["to_pin"] if src_from else w["from_pin"])
        if sp not in src_ys or dp not in dst_ys:
            continue
        sig = (w.get("label") or "").strip()
        hx = wire_hex(w.get("color")) or sigcol.get(sig) or PALETTE[(pal0 + len(ws)) % len(PALETTE)]
        ws.append({"yL": src_ys[sp], "yR": dst_ys[dp], "hex": hx, "sig": sig,
                   "fp": str(w["from_pin"]), "twist": w.get("twist"),
                   "stripe": stripe_hex(w.get("color")), "width": awg_width(awg_of(w, link["cable"]))
                   , "style": cstyle})
    return ws


def render_multihub(hubs: list, links: list, by_cref: dict, top: float, sigcol: dict,
                    pal_start: int) -> tuple[list[str], float, float]:
    """LAYER 1 for a connected group of >=2 LINKED hubs: place every connector ONCE in BFS columns
    (primary hub = column 0), so a shared hub is never drawn twice. Forward links (to a higher column)
    route as a bundle through a cable box; a backward inter-hub link (into a right-facing hub) wraps via
    fold_route. All wires go through route_link, so coax/twist/AWG/zebra work here too. Returns
    (parts, bottom, right_x)."""
    adj, nodes = {}, []
    for l in links:
        for a, b in ((l["from_cref"], l["to_cref"]), (l["to_cref"], l["from_cref"])):
            adj.setdefault(a, []).append((l, b))
            if a not in nodes:
                nodes.append(a)
    deg = {n: len(adj[n]) for n in nodes}
    primary = max(hubs, key=lambda h: deg.get(h, 0))
    col = {primary: 0}
    q, qi = [primary], 0
    while qi < len(q):                                       # BFS column assignment
        n = q[qi]; qi += 1
        for _l, o in adj[n]:
            if o not in col:
                col[o] = col[n] + 1
                q.append(o)
    for n in nodes:
        col.setdefault(n, 0)
    facing = {n: ("L" if any(col[o] > col[n] for _l, o in adj[n]) else "R") for n in nodes}

    # order each column (col 0 first) by the average y of already-placed lower-column neighbours
    by_col = {}
    for n in nodes:
        by_col.setdefault(col[n], []).append(n)
    placed_y, parts_conn, ys_of, hpad = {}, [], {}, 46.0
    for c in sorted(by_col):
        members = by_col[c]
        if c > 0:
            members.sort(key=lambda n: sum(placed_y.get(o, top) for _l, o in adj[n] if col[o] < c)
                         / max(1, sum(1 for _l, o in adj[n] if col[o] < c)))
        cy = top
        x = MARGIN + c * COL_STRIDE
        for n in members:
            cparts, ys, h = connector_svg(by_cref[n], x, cy, facing[n])
            parts_conn.extend(cparts)
            ys_of[n] = (ys, x, facing[n])
            placed_y[n] = cy + h / 2
            cy += h + hpad
    bottom = max((cy_ for n, (ys, x, f) in ys_of.items()
                  for cy_ in [max(ys.values()) if ys else top]), default=top) + 40

    wirepaths, braids, plugs, nubs, boxes = [], [], [], [], []
    right_x = MARGIN + (max(col.values()) + 1) * COL_STRIDE
    pal = pal_start
    for l in links:
        a, b = l["from_cref"], l["to_cref"]
        u, v = (a, b) if col[a] <= col[b] else (b, a)        # u = lower column (source)
        (uys, ux, uf), (vys, vx, vf) = ys_of[u], ys_of[v]
        u_edge = ux + CONN_W                                  # u faces right (it has a higher neighbour)
        ws = _seg_wires(l, uys, vys, src_from=(u == a), sigcol=sigcol, pal0=pal)
        pal += len(l["wires"])
        if not ws:
            continue
        clabel = cable_label(l["cable"], len(l["wires"]))
        if vf == "R":                                         # FORWARD: bundle u.right -> v.left, box midway
            uPx1 = u_edge + PLUG_GAP + PLUG_W                 # u plug right edge (wires start here)
            v_left = vx
            vPx0 = v_left - PLUG_GAP - PLUG_W
            xC0 = uPx1 + GAP
            xC1 = xC0 + BOX_W
            ys_all = [w["yL"] for w in ws] + [w["yR"] for w in ws]
            boxes.extend(cable_box(xC0, xC1, ys_all, clabel))
            for w in ws:
                w["d_single"] = route(uPx1, w["yL"], vPx0, w["yR"], xC0, xC1, CORNER_R)
                w["pts"] = route_pts(uPx1, w["yL"], vPx0, w["yR"], xC0, xC1)
                nubs.append((uPx1 - 2, w["yL"], w["hex"]))
                nubs.append((vPx0 - 6, w["yR"], w["hex"]))
            uvals = list(uys.values()); vvals = list(vys.values())
            plugs.extend(plug_svg(u_edge + PLUG_GAP, uPx1, min(uvals) - 12, max(uvals) + 12, uys, "L",
                                  photo=conn_photo(by_cref[u]), rotate=by_cref[u].get("photo_rotate", 0)))
            plugs.extend(plug_svg(vPx0, v_left - PLUG_GAP, min(vvals) - 12, max(vvals) + 12, vys, "R",
                                  photo=conn_photo(by_cref[v]), rotate=by_cref[v].get("photo_rotate", 0)))
        else:                                                 # BACKWARD inter-hub: wrap fold u.right -> v.right
            uPx1 = u_edge + PLUG_GAP + PLUG_W
            v_edge = vx + CONN_W
            vPx1 = v_edge + PLUG_GAP + PLUG_W
            n = len(ws)
            ws.sort(key=lambda w: w["yL"])
            fcw = [dict(w, rx=uPx1 + 40 + i * PIN_PITCH, ly=top - 40 - (n - 1 - i) * PIN_PITCH,
                       dx=vPx1 + 40 + (n - 1 - i) * PIN_PITCH, r=20 + (n - 1 - i) * PIN_PITCH * 0.6)
                   for i, w in enumerate(ws)]
            for w, fc in zip(ws, fcw):
                fpts = fold_route([fc], uPx1, vPx1)[0][0]
                w["d_single"] = polyline_to_d(fpts, fc["r"])
                w["pts"] = fpts
                nubs.append((uPx1 - 2, w["yL"], w["hex"]))
                nubs.append((vPx1 - 6, w["yR"], w["hex"]))
            uvals = list(uys.values()); vvals = list(vys.values())
            plugs.extend(plug_svg(u_edge + PLUG_GAP, uPx1, min(uvals) - 12, max(uvals) + 12, uys, "L",
                                  photo=conn_photo(by_cref[u]), rotate=by_cref[u].get("photo_rotate", 0)))
            plugs.extend(plug_svg(v_edge + PLUG_GAP, vPx1, min(vvals) - 12, max(vvals) + 12, vys, "L",
                                  photo=conn_photo(by_cref[v]), rotate=by_cref[v].get("photo_rotate", 0)))
            right_x = max(right_x, vPx1 + n * PIN_PITCH + 60)
        items, br = route_link(ws, l["cable"])
        wirepaths.extend(items)
        braids.extend(br)

    parts = []
    parts.extend(boxes)
    parts.extend(cased_wires(wirepaths))
    parts.extend(braids)
    parts.extend(plugs)
    for x, y, hx in nubs:
        parts.append(f'<rect x="{x:.1f}" y="{y-4:.1f}" width="8" height="8" rx="1.5" fill="{hx}"/>')
    parts.extend(parts_conn)
    return parts, bottom, right_x


def build_svg(pinout: dict, permute: bool = False, theme: dict | None = None) -> str:
    """Render a whole network to an SVG string.

    ``permute`` applies a synthetic pin remap to degree-1 cables (a debugging aid that exercises
    wire crossings). ``theme`` overrides theme constants for this call, keyed by lower-case name:
    ``accent``, ``accent_light``, ``accent_mid``, ``ink``, ``grey``, ``font``, ``palette``,
    ``coax_sheath``. Raises ValueError if the network has no cables or a theme key is unknown."""
    if not theme:
        return _build_svg(pinout, permute)
    over = {k.upper(): v for k, v in theme.items()}
    unknown = sorted(set(over) - set(THEME_KEYS))
    if unknown:
        raise ValueError("unknown theme key(s): %s (known: %s)"
                         % (", ".join(k.lower() for k in unknown),
                            ", ".join(k.lower() for k in THEME_KEYS)))
    g = globals()
    with _theme_lock:                       # the theme is module state: swap it in for this call only
        saved = {k: g[k] for k in over}
        g.update(over)
        try:
            return _build_svg(pinout, permute)
        finally:
            g.update(saved)


def _build_svg(pinout: dict, permute: bool) -> str:
    """Hub connectors (degree > 1) become fan-out units (hub drawn once); the remaining degree-1
    cables stack as socket-plug-bundle-plug-socket pairs."""
    links = pinout["links"]
    if not links:
        raise ValueError("network has no cables")
    by_cref = {c["cref"]: c for c in pinout["connectors"]}
    sigcol = signal_color_map(pinout)

    deg = {}
    for l in links:
        deg[l["from_cref"]] = deg.get(l["from_cref"], 0) + 1
        deg[l["to_cref"]] = deg.get(l["to_cref"], 0) + 1
    hub_crefs = sorted([c for c, d in deg.items() if d > 1], key=lambda c: -deg[c])

    ROW_GAP = 50.0
    top = 50.0
    parts, pal = [], 0
    max_right = MARGIN + CONN_W              # widest drawn extent (each unit reports its own right_x)

    # union-find hubs that are DIRECTLY linked (share a cable) -> a multi-hub group placed once
    hub_set = set(hub_crefs)
    parent = {h: h for h in hub_crefs}

    def _find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for l in links:
        a, b = l["from_cref"], l["to_cref"]
        if a in hub_set and b in hub_set:
            parent[_find(a)] = _find(b)

    consumed, done_group = set(), set()
    for hub in hub_crefs:                                # hubs in degree order; render each GROUP once
        g = _find(hub)
        if g in done_group:
            continue
        done_group.add(g)
        members = [h for h in hub_crefs if _find(h) == g]
        mset = set(members)
        glinks = [l for l in links if (l["from_cref"] in mset or l["to_cref"] in mset) and id(l) not in consumed]
        if not glinks:
            continue
        for l in glinks:
            consumed.add(id(l))
        if len(members) >= 2:                            # >=2 LINKED hubs -> multi-hub layout (placed once)
            p, bottom, right_x = render_multihub(members, glinks, by_cref, top, sigcol, pal)
        else:                                            # lone hub -> the tuned single-hub fan-out
            p, bottom, right_x = render_fanout(hub, glinks, by_cref, top, sigcol, pal)
        parts.extend(p)
        top = bottom + ROW_GAP
        max_right = max(max_right, right_x)
        pal += sum(len(l["wires"]) for l in glinks)

    for link in links:                                   # remaining degree-1 cables as stacked pairs
        if id(link) in consumed:
            continue
        p, bottom, right_x = render_cable(link, by_cref, top, sigcol, permute, pal)
        parts.extend(p)
        top = bottom + ROW_GAP
        max_right = max(max_right, right_x)
        pal += len(link["wires"])

    W = max_right + MARGIN
    H = top + 10
    head = (f'<svg viewBox="0 0 {W:.0f} {H:.0f}" xmlns="http://www.w3.org/2000/svg" '
            f'role="img" aria-label="{esc(pinout["harness"])}">')
    return head + "\n" + "\n".join(parts) + "\n</svg>"
