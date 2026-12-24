#!/usr/bin/env python3
"""Connector pictures and pin positions from CAD models.

    python tools/connectors/build.py MODELS_DIR [--only ID ...] [--sheet review.png] [--views ID]

For every entry of ``catalogue.yaml`` whose model is found in MODELS_DIR (as ``<file>`` or, by
default, ``<part number without dashes>.stp``) this

1. asks FreeCAD (headless) for the hidden-line view named in the entry,
2. draws it true to scale as black line art on white, like a datasheet outline,
3. places the pins as a grid at the entry's pitch, centred on the housing,
4. writes ``web/src/builtin/<id>.png`` and the entry (with ``image_size`` and ``pin_at``) into
   ``web/src/builtin/connectors.json``, which the editor ships as its built-in library.

Entries without a model show their ``photo`` meanwhile, with no pins marked, and are listed as missing. An entry
with ``picture: <id>`` (a variant of a part that differs only in the cable it takes) is not drawn: it gets that
entry's picture and pin. ``--views ID`` draws all six views of one model, to choose ``view`` for a new family.
``--sheet`` writes every result with its pin marks on one page, to check by eye. ``--jobs N`` reads N models at once.

The models are the manufacturers' and are not part of this repository; see README.md here.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

import crimp
import dsub
import solids
from catalogue import load

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "web" / "src" / "builtin"
SIDE = 640                                             # longer side of a picture, px
THUMB = 300                                            # the three-quarter view's long side
SS = 3                # supersampling for smooth lines

# name: (towards the viewer, up in the picture), in the model's own axes
VIEWS = {
    "top": ("0,0,1", "0,1,0"), "bottom": ("0,0,-1", "0,1,0"),
    "front": ("0,-1,0", "0,0,1"), "back": ("0,1,0", "0,0,1"),
    "left": ("-1,0,0", "0,0,1"), "right": ("1,0,0", "0,0,1"),
}


def freecad() -> str:
    found = os.environ.get("FREECADCMD") or shutil.which("freecadcmd") or shutil.which("FreeCADCmd")
    if found:
        return found
    for p in (Path.home() / "AppData/Local/Programs").glob("FreeCAD*/bin/freecadcmd.exe"):
        return str(p)
    for p in Path("C:/Program Files").glob("FreeCAD*/bin/freecadcmd.exe"):
        return str(p)
    sys.exit("FreeCADCmd not found: install FreeCAD or set FREECADCMD to its headless executable")


def extract(model, views: dict, stretch: str = "", end: str = "", keep: str = "", hlr: str = "") -> dict:
    """Run fc_extract.py on a model (a file, or boxes as a string); ``views`` is ``{name: "v/u"}``."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "views.json"
        source = {"KP_BOXES": model} if isinstance(model, str) else {"KP_IN": str(model)}
        env = dict(os.environ, **source, KP_OUT=str(out), KP_STRETCH=stretch, KP_END=end, KP_KEEP=keep, KP_HLR=hlr,
                   KP_VIEWS=";".join("%s=%s" % kv for kv in views.items()))
        run = subprocess.run([freecad(), str(HERE / "fc_extract.py")], env=env, capture_output=True, text=True)
        if not out.exists():
            raise RuntimeError("FreeCAD gave no result for %s:\n%s" % (getattr(model, "name", "boxes"), (run.stdout + run.stderr)[-600:]))
        return json.loads(out.read_text())["views"]


def view_spec(entry: dict) -> str:
    v = entry.get("view", "top")
    if v in VIEWS:
        return "%s/%s" % VIEWS[v]
    return v                                           # "vx,vy,vz/ux,uy,uz" written out


def iso_spec(entry: dict) -> str:
    """A three-quarter view to go with the flat one: it shows what the flat view cannot, such as
    whether pins stand out of the mating face. Same hidden-line drawing, seen from a corner."""
    v, u = [[float(t) for t in part.split(",")] for part in view_spec(entry).split("/")]
    r = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    for _ in range(int(entry.get("turns", 0)) % 4):    # the picture's own up and right, after its turns
        u, r = r, [-c for c in u]
    if entry.get("iso") == "upright":                  # standing as in the flat view (an RF connector seen
        d, up = [v[i] + 0.55 * u[i] + 0.65 * r[i] for i in range(3)], u      # from the side): from above and to one side
    elif entry.get("looking", "across") == "across":   # lying flat, mating end away: stand over that end
        d, up = [0.75 * v[i] + u[i] + 0.7 * r[i] for i in range(3)], v
    else:                                              # facing the cavities: step up and to the side
        d, up = [v[i] + 0.55 * u[i] + 0.65 * r[i] for i in range(3)], u
    return "%s/%s" % (",".join("%.4f" % c for c in d), ",".join("%.4f" % c for c in up))


def thumb(view: dict) -> Image.Image:
    frame = Frame(view["bbox"], 0)
    img = draw(view, frame)
    img.thumbnail((THUMB, THUMB), Image.LANCZOS)
    return img


# ---- drawing -----------------------------------------------------------------------------------
class Frame:
    """Where a view's millimetres land in its picture, after the entry's quarter turns."""

    def __init__(self, bbox, turns: int):
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.turns = turns % 4
        w, h = self.x1 - self.x0, self.y1 - self.y0
        self.w_mm, self.h_mm = (h, w) if self.turns % 2 else (w, h)
        self.margin = 0.05 * max(w, h)
        self.k = SIDE / (max(w, h) + 2 * self.margin)
        self.size = (round((self.w_mm + 2 * self.margin) * self.k), round((self.h_mm + 2 * self.margin) * self.k))

    def unit(self, x, y):
        """A point of the view as fractions (0..1, y down) of the turned outline's box."""
        u, v = (x - self.x0) / (self.x1 - self.x0), (self.y1 - y) / (self.y1 - self.y0)
        for _ in range(self.turns):                    # a quarter turn clockwise
            u, v = 1 - v, u
        return u, v

    def px(self, x, y, scale=1.0):
        u, v = self.unit(x, y)
        return ((self.margin + u * self.w_mm) * self.k * scale, (self.margin + v * self.h_mm) * self.k * scale)

    def frac(self, x, y):
        px, py = self.px(x, y)
        return [round(px / self.size[0], 4), round(py / self.size[1], 4)]


INK = (29, 35, 42)


def draw(view: dict, frame: Frame) -> Image.Image:
    img = Image.new("RGB", (frame.size[0] * SS, frame.size[1] * SS), "white")
    d = ImageDraw.Draw(img)
    for shape in view.get("solid", []):
        d.polygon([frame.px(x, y, SS) for x, y in shape], fill=INK)
    for group, width in (("sharp", 1.3), ("outline", 2.2)):
        for line in view[group]:
            d.line([frame.px(x, y, SS) for x, y in line], fill=INK, width=max(1, round(width * SS)), joint="curve")
    if view.get("coarse"):
        img.paste(INK, mask=outer_edge(img))
    return img.resize(frame.size, Image.LANCZOS)


def save(img: Image.Image, path: Path) -> None:
    """A drawing as 16 greys: it is black lines on white, and so a fifth of the size of full colour."""
    img.convert("L").quantize(16).save(path, optimize=True)


def outer_edge(img: Image.Image) -> Image.Image:
    """Where the outline goes on a picture whose lines are all of one kind (a coarse view, see
    fc_extract.py): a band just outside everything drawn, as thick again as the difference between
    an outline and an edge. Found by filling the white around the drawing from its margin, which is
    left empty, so it needs the drawing's outer lines to be closed (short gaps are bridged first)."""
    bridge = 2 * SS + 1
    ink = img.convert("L").point(lambda v: 255 if v < 128 else 0).filter(ImageFilter.MaxFilter(bridge))
    small = ink.resize((max(1, ink.width // SS), max(1, ink.height // SS)), Image.BOX).point(lambda v: 255 if v else 0)
    ImageDraw.floodfill(small, (0, 0), 128)
    closed = small.point(lambda v: 0 if v == 128 else 255).resize(img.size, Image.BILINEAR).point(lambda v: 255 if v > 127 else 0)
    inside = closed.filter(ImageFilter.MinFilter(bridge))          # back to the lines' own extent
    band = round((2.2 - 1.3) * SS) * 2 + 1
    return ImageChops.darker(ImageChops.invert(inside), inside.filter(ImageFilter.MaxFilter(band)))


# ---- placing the pins ------------------------------------------------------------------------
def find_pins(entry: dict, view: dict):
    """Pin centres in the view's millimetres, in order: ``[(x, y), ...]`` for pins 1..n.

    The picture is true to scale, so the pins are a grid at the catalogued pitch. It is centred on
    the housing, which is right for nearly every connector, and ``offset_mm`` moves it for the few
    that are not symmetric. (Finding the cavities in the model itself was tried and dropped:
    manufacturers' models are simplified, often with the cavities filled in.)"""
    pins, rows = int(entry["pins"]), int(entry.get("rows", 1))
    cols = -(-pins // rows)
    pitch = float(entry.get("pitch_mm", 0) or 0)
    row_pitch = float(entry.get("row_pitch_mm", pitch))
    x0, y0, x1, y1 = view["bbox"]
    dx, dy = entry.get("offset_mm", [0, 0])
    cx, cy = (x0 + x1) / 2 + dx, (y0 + y1) / 2 + dy
    upside_down = int(entry.get("turns", 0)) % 4 == 2  # pin_y and pin1 describe the finished picture
    if entry.get("looking", "across") == "across":     # the wires run down the picture: one row across it
        down = float(entry.get("pin_y", 0.5))
        ys = [y1 - (y1 - y0) * (1 - down if upside_down else down) + dy]
    else:                                              # looking into the cavities: row 1 is the top row
        ys = [cy + (rows - 1) * row_pitch / 2 - j * row_pitch for j in range(rows)]
        if entry.get("first_row") == "bottom":
            ys.reverse()
    if entry.get("centre") == "row" and len(ys) == 1:  # on the part of the drawing the pins sit in
        span = row_span(view, ys[0])
        if span:
            cx = (span[0] + span[1]) / 2 + dx
    xs = [cx - (cols - 1) * pitch / 2 + i * pitch for i in range(cols)]
    if (entry.get("pin1", "left") == "right") != upside_down:
        xs.reverse()
    centres = [(x, y) for y in ys for x in xs]
    if len(ys) > 1 and entry.get("numbering") == "zigzag":               # 1 over 2, then 3 over 4, ...
        centres = [centres[j * cols + i] for i in range(cols) for j in range(len(ys))]
    return centres[:pins]


def row_span(view: dict, y: float):
    """The leftmost and rightmost points at which the drawing's lines cross the height ``y``: where a
    cable barrel is, say, on a right-angle RF plug whose body reaches out to one side above it."""
    xs = []
    for group in ("sharp", "outline", "smooth"):
        for line in view.get(group, []):
            for (x0, y0), (x1, y1) in zip(line, line[1:]):
                if (y0 - y) * (y1 - y) <= 0 and y0 != y1:
                    xs.append(x0 + (x1 - x0) * (y - y0) / (y1 - y0))
    return (min(xs), max(xs)) if xs else None


# ---- connectors drawn from their dimensions ---------------------------------------------------
def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]


def dupont(entry: dict):
    """The 2.54 mm jumper-wire housing ("Dupont"), which has no single maker to take a model from:
    drawn from its standard dimensions. Returns a view and the pin centres.

    One row is seen from above, wires leaving at the bottom, each cavity with its latch window and,
    on a male end, its pin standing out of the top. Two or more rows are seen end on."""
    pins, rows, pitch = int(entry["pins"]), int(entry.get("rows", 1)), 2.54
    cols, w = -(-pins // rows), -(-pins // rows) * pitch
    xs = [pitch / 2 + i * pitch for i in range(cols)]
    if rows > 1:                                       # end on: a block of square cavities
        h = rows * pitch
        ys = [h - pitch / 2 - j * pitch for j in range(rows)]
        male = entry.get("gender") == "male"           # pins are drawn solid, sockets as open holes
        hole = 0.32 if male else 0.5
        sharp = [rect(x - hole, y - hole, x + hole, y + hole) for y in ys for x in xs]
        solid = sharp[:] if male else []
        sharp += [[(i * pitch, 0), (i * pitch, 0.5)] for i in range(1, cols)] + [[(i * pitch, h), (i * pitch, h - 0.5)] for i in range(1, cols)]
        centres = [(x, y) for y in ys for x in xs]
        if entry.get("numbering", "zigzag") == "zigzag":
            centres = [centres[j * cols + i] for i in range(cols) for j in range(rows)]
        return {"bbox": [0, 0, w, h], "outline": [rect(0, 0, w, h)], "sharp": sharp, "solid": solid}, centres
    body, top = 14.0, 14.0
    sharp = [[(i * pitch, 0), (i * pitch, body)] for i in range(1, cols)]
    sharp += [rect(x - 0.8, 8.6, x + 0.8, 11.4) for x in xs]                       # the latch windows
    sharp += [[(x - 0.45, 0), (x - 0.45, 1.2), (x + 0.45, 1.2), (x + 0.45, 0)] for x in xs]   # where the wire goes in
    if entry.get("gender") == "male":
        top = body + 6.0
        sharp += [[(x - 0.32, body), (x - 0.32, top - 0.5), (x, top), (x + 0.32, top - 0.5), (x + 0.32, body)] for x in xs]
    return {"bbox": [0, 0, w, top], "outline": [rect(0, 0, w, body)], "sharp": sharp}, [(x, 10.0) for x in xs]


def dupont_boxes(entry: dict) -> str:
    """That housing as solid boxes: x across, y towards the mating end, z up."""
    pins, rows, pitch = int(entry["pins"]), int(entry.get("rows", 1)), 2.54
    cols = -(-pins // rows)
    boxes = ["+0,0,0,%g,14,%g" % (cols * pitch, rows * pitch)]
    for j in range(rows):
        for i in range(cols):
            x, z = pitch / 2 + i * pitch, pitch / 2 + j * pitch
            boxes.append("-%g,-1,%g,0.9,3,0.9" % (x - 0.45, z - 0.45))                    # where the wire goes in
            if entry.get("gender") == "male":
                boxes.append("+%g,14,%g,0.64,6,0.64" % (x - 0.32, z - 0.32))
            else:
                boxes.append("-%g,11,%g,1,4,1" % (x - 0.5, z - 0.5))
            if j == rows - 1:
                boxes.append("-%g,8.6,%g,1.6,2.8,1" % (x - 0.8, rows * pitch - 0.5))     # the latch window
    return ";".join(boxes)


def housing(entry: dict):
    """A single-row crimp housing nobody publishes a model of, built as boxes from its dimensions:
    ``body_mm: [width, depth, height]`` (across the circuits, along the wire, and through). The
    picture is of that solid from above, wires leaving at the bottom, so this gives no view of its
    own, only where the pins are: on the lance windows."""
    pins, pitch = int(entry["pins"]), float(entry["pitch_mm"])
    w, d, _ = (float(v) for v in entry["body_mm"])
    xs = [w / 2 - (pins - 1) * pitch / 2 + i * pitch for i in range(pins)]
    if entry.get("pin1", "left") == "right":
        xs.reverse()
    return None, [(x, 0.73 * d) for x in xs]


def housing_boxes(entry: dict) -> str:
    """That housing as solid boxes: x across, y towards the mating end, z up."""
    pins, pitch = int(entry["pins"]), float(entry["pitch_mm"])
    w, d, h = (float(v) for v in entry["body_mm"])
    half = min(0.3 * pitch, 0.45)
    boxes = ["+0,0,0,%g,%g,%g" % (w, d, h)]
    for i in range(pins):
        x = w / 2 - (pins - 1) * pitch / 2 + i * pitch
        boxes.append("-%g,-1,%g,%g,%g,%g" % (x - half, 0.25 * h, 2 * half, 1 + 0.3 * d, 0.5 * h))        # where the wire goes in
        boxes.append("-%g,%g,%g,%g,%g,%g" % (x - half, 0.75 * d, 0.25 * h, 2 * half, 0.3 * d, 0.5 * h))  # the mating end
        boxes.append("-%g,%g,%g,%g,%g,%g" % (x - half, 0.62 * d, 0.8 * h, 2 * half, 0.22 * d, 0.3 * h))  # the lance window
    if entry.get("lock"):
        a = 0.5 * w - min(0.3 * w, 0.5 * (pins - 1) * pitch + 0.4 * pitch)
        boxes.append("+%g,%g,%g,%g,%g,%g" % (a, 0.24 * d, h, w - 2 * a, 0.28 * d, 0.18 * h))
    return ";".join(boxes)


DRAWN = {"dupont": dupont, "housing": housing, "dsub": dsub.face}
BOXES = {"dupont": dupont_boxes, "housing": housing_boxes, "dsub": dsub.solid}


def plain(entry: dict) -> dict:
    """Both views and the pin centres of a housing that is drawn without FreeCAD (crimp.py): seen from the front, and from a corner."""
    faces, centres = crimp.SOLIDS[entry["draw"]](entry)
    flat = dict(entry, view="top", looking="along" if int(entry.get("rows", 1)) > 1 else "across")
    return {"v": solids.seen(faces, view_spec(flat)), "iso": solids.seen(faces, iso_spec(flat)), "pins": centres}


# ---- the catalogue ---------------------------------------------------------------------------
def model_of(entry: dict, models: Path):
    names = [entry["file"]] if entry.get("file") else [stem + ext for stem in (str(entry.get("part", "")).replace("-", ""), str(entry.get("part", "")))
                                                                 for ext in (".stp", ".step", ".STEP", ".STP") if stem]
    for n in names:
        hits = list(models.rglob(n)) if n else []
        if hits:
            return hits[0]
    return None


def stretch_of(entry: dict, models: Path):
    """For an entry with no model of its own but ``from: {part, pins}``: that other circuit count's
    model, and how to make this one out of it (see fc_extract.py's KP_STRETCH)."""
    src = entry.get("from")
    model = model_of(src, models) if src else None
    if not model:
        return None, ""
    v, u = ([float(c) for c in t.split(",")] for t in view_spec(entry).split("/"))
    across = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    axis = u if int(entry.get("turns", 0)) % 2 else across            # the row runs across the finished picture
    cells = int(entry["pins"]) - int(src["pins"])
    return model, "%s,%d,%s" % (entry["pitch_mm"], cells, ",".join("%g" % c for c in axis)) if cells else ""


def style(entry: dict) -> dict:
    keep = ("id", "gender", "maker", "part", "family", "category", "cables", "impedance_ohm", "rows", "pitch_mm", "row_pitch_mm", "terminals", "mates", "prebuilt", "note", "source", "signals", "colors", "wirings", "pairs", "shield_pins", "cable_type")
    s = {"id": entry["id"], "model": entry["model"], "pincount": int(entry["pins"])}
    s.update({k: entry[k] for k in keep if entry.get(k) not in (None, "")})
    made = entry.get("from")
    if made and int(made["pins"]) != int(entry["pins"]):
        s["note"] = ("Picture made from the maker's %d-circuit model, with the middle repeated or cut by whole pitches. %s" % (made["pins"], s.get("note", ""))).strip()
    return s


DRAWING = ("image", "thumb", "image_size", "exit", "pin_at")   # what a build adds to an entry's words


def restyled(entry: dict, drawn: dict) -> dict:
    """The entry's words as the catalogue has them now, with the picture and pins of ``drawn``: its own
    from an earlier run, or, for a variant (``picture``), the entry it is drawn from."""
    s = style(entry)
    s.update({k: drawn[k] for k in DRAWING if k in drawn})
    if entry.get("picture"):
        same = "which differs only in the cable it takes" if entry.get("cables") else "whose face is the same"
        s["note"] = ("Drawn from %s, %s. %s" % (drawn.get("part", drawn["id"]), same, s.get("note", ""))).strip()
    return s


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("models", type=Path, help="folder holding the downloaded CAD models")
    ap.add_argument("--only", nargs="*", help="ids to (re)build; default all")
    ap.add_argument("--sheet", type=Path, help="write a review sheet with the pin marks")
    ap.add_argument("--views", help="draw all six views of this id into --sheet and stop")
    ap.add_argument("--catalogue", type=Path, default=HERE / "catalogue.yaml", help="another catalogue file, to try entries out")
    ap.add_argument("--out", type=Path, default=OUT, help="where the pictures and connectors.json go (default: the editor's library)")
    ap.add_argument("--jobs", type=int, default=1, help="models to read with FreeCAD at once (each takes up to 2 GB for a large one)")
    args = ap.parse_args(argv)
    catalogue = load(args.catalogue)
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    index = out / "connectors.json"
    built = {s["id"]: s for s in (json.loads(index.read_text(encoding="utf-8")) if index.exists() else [])}

    if args.views:
        entry = next(e for e in catalogue if e["id"] == args.views)
        views = extract(model_of(entry, args.models), {n: "%s/%s" % VIEWS[n] for n in VIEWS}, end=entry.get("end", ""), keep=entry.get("parts", ""), hlr=entry.get("hlr", ""))
        tiles = []
        for name, v in views.items():
            im = draw(v, Frame(v["bbox"], 0))
            ImageDraw.Draw(im).text((6, 4), name, fill="red")
            tiles.append(im)
        sheet(tiles, args.sheet or Path("views.png"), 3)
        return 0

    tiles, missing, failed = [], [], []
    chosen = [e for e in catalogue if not args.only or e["id"] in args.only]
    jobs, results = {}, {}                             # id: what to ask FreeCAD for, and what was drawn
    for entry in chosen:
        if entry.get("picture"):                       # shows another entry's picture: nothing to read
            continue
        model, stretch = (model_of(entry, args.models), "") if (entry.get("part") or entry.get("file")) and not entry.get("from") else (None, "")
        if not model:
            model, stretch = stretch_of(entry, args.models)
        if model:
            jobs[entry["id"]] = (model, {"v": view_spec(entry), "iso": iso_spec(entry)}, stretch, entry.get("end", ""), entry.get("parts", ""), entry.get("hlr", ""))
        elif entry.get("draw") in crimp.SOLIDS:
            results[entry["id"]] = plain(entry)
        elif entry.get("draw"):
            flat = dict(entry, view="0,1,0/0,0,1", looking="along") if int(entry.get("rows", 1)) > 1 else dict(entry, view="top")
            jobs[entry["id"]] = (BOXES[entry["draw"]](entry), {"iso": iso_spec(flat), "v": "%s/%s" % VIEWS["top"]}, "", "", "", "")
    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:       # each job is its own FreeCAD process
        running = {pool.submit(extract, *job): key for key, job in jobs.items()}
        for done, future in enumerate(as_completed(running), 1):
            key = running[future]
            try:
                results[key] = future.result()
            except Exception as e:                    # one bad model should not cost the whole run
                failed.append((key, str(e).splitlines()[0][:120]))
            if len(jobs) > 1:
                print("read     %-12s (%d of %d)" % (key, done, len(jobs)), flush=True)

    for entry in chosen:
        if entry["id"] in dict(failed):
            continue
        model = isinstance(jobs.get(entry["id"], (None,))[0], Path)
        same = built.get(entry.get("picture", ""), {})
        if entry.get("picture") and same.get("image"):  # the same part for another cable: its picture and pin
            built[entry["id"]] = restyled(entry, same)
            continue
        if entry["id"] not in results:
            missing.append(entry)
            s = style(entry)
            photo = ROOT / entry["photo"] if entry.get("photo") else None
            if photo and photo.exists():               # until there is a model: the photo, pins unmarked
                shutil.copyfile(photo, out / (entry["id"] + photo.suffix))
                s.update(image=entry["id"] + photo.suffix, image_size=list(Image.open(photo).size))
            built[entry["id"]] = s
            continue
        both = results[entry["id"]]
        if "pins" in both:
            view, iso, centres = both["v"], both["iso"], both["pins"]
        elif not model:
            view, centres = DRAWN[entry["draw"]](entry)
            iso, view = both["iso"], view or both["v"]
        else:
            view, iso = both["v"], both["iso"]
            centres = find_pins(entry, view) if entry.get("mark_pins", True) else []
        frame = Frame(view["bbox"], int(entry.get("turns", 0)))
        img = draw(view, frame)
        save(img, out / (entry["id"] + ".png"))
        save(thumb(iso), out / (entry["id"] + "-iso.png"))
        s = style(entry)
        s.update(thumb=entry["id"] + "-iso.png")
        s.update(image=entry["id"] + ".png", image_size=list(frame.size), exit=entry.get("exit", "down"),
                 pin_at={str(i + 1): frame.frac(x, y) for i, (x, y) in enumerate(centres)})
        built[entry["id"]] = s
        print("built    %-12s %-34s %dx%d" % (entry["id"], entry["model"][:34], *frame.size))
        if args.sheet:
            mark = img.copy()
            d = ImageDraw.Draw(mark)
            for pin, (u, v) in s["pin_at"].items():
                x, y = u * frame.size[0], v * frame.size[1]
                d.ellipse([x - 9, y - 9, x + 9, y + 9], outline=(91, 75, 255), width=3)
                d.text((x - 3 * len(pin), y - 5), pin, fill=(207, 68, 54))
            d.text((6, 4), "%s  %s %s" % (entry["id"], entry.get("maker", ""), entry.get("part", "")), fill=(207, 68, 54))
            tiles.append(mark)
            tiles.append(thumb(iso))
    redone = {e["id"] for e in chosen}
    for entry in catalogue:                            # the rest keep their pictures, with the catalogue's words as they are now
        if entry["id"] in built and entry["id"] not in redone:
            drawn = built.get(entry.get("picture", ""), {}) if entry.get("picture") else built[entry["id"]]
            built[entry["id"]] = restyled(entry, drawn or built[entry["id"]])
    order = [e["id"] for e in catalogue]
    index.write_text(json.dumps([built[i] for i in order if i in built], indent=1) + "\n", encoding="utf-8")
    for e in missing:
        print("no model %-12s %-34s %s" % (e["id"], e["model"][:34], e.get("part", "(no part number)")))
    for key, why in failed:
        print("FAILED   %-12s %s" % (key, why))
    if args.sheet and tiles:
        sheet(tiles, args.sheet, 4)
    return 0


def sheet(tiles, path: Path, per_row: int) -> None:
    cell = 330
    rows = -(-len(tiles) // per_row)
    page = Image.new("RGB", (cell * per_row, cell * rows), "white")
    for i, t in enumerate(tiles):
        t = t.copy()
        t.thumbnail((cell - 10, cell - 10))
        page.paste(t, ((i % per_row) * cell + 5, (i // per_row) * cell + 5))
    page.save(path)


if __name__ == "__main__":
    sys.exit(main())
