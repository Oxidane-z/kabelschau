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

Entries without a model show their ``photo`` meanwhile, with no pins marked, and are listed as missing. ``--views ID``
draws all six views of one model, to choose ``view`` for a new family. ``--sheet`` writes every
result with its pin marks on one page, to check by eye.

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
from pathlib import Path

import yaml
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "web" / "src" / "builtin"
SIDE = 640            # longer side of a picture, px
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


def extract(model: Path, views: dict) -> dict:
    """Run fc_extract.py on a model; ``views`` is ``{name: "v/u"}``."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "views.json"
        env = dict(os.environ, KP_IN=str(model), KP_OUT=str(out),
                   KP_VIEWS=";".join("%s=%s" % kv for kv in views.items()))
        run = subprocess.run([freecad(), str(HERE / "fc_extract.py")], env=env, capture_output=True, text=True)
        if not out.exists():
            raise RuntimeError("FreeCAD gave no result for %s:\n%s" % (model.name, (run.stdout + run.stderr)[-600:]))
        return json.loads(out.read_text())["views"]


def view_spec(entry: dict) -> str:
    v = entry.get("view", "top")
    if v in VIEWS:
        return "%s/%s" % VIEWS[v]
    return v                                           # "vx,vy,vz/ux,uy,uz" written out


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


def draw(view: dict, frame: Frame) -> Image.Image:
    img = Image.new("RGB", (frame.size[0] * SS, frame.size[1] * SS), "white")
    d = ImageDraw.Draw(img)
    for group, width in (("sharp", 1.3), ("outline", 2.2)):
        for line in view[group]:
            d.line([frame.px(x, y, SS) for x, y in line], fill=(29, 35, 42), width=max(1, round(width * SS)), joint="curve")
    return img.resize(frame.size, Image.LANCZOS)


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
    xs = [cx - (cols - 1) * pitch / 2 + i * pitch for i in range(cols)]
    if (entry.get("pin1", "left") == "right") != upside_down:
        xs.reverse()
    centres = [(x, y) for y in ys for x in xs]
    if len(ys) > 1 and entry.get("numbering") == "zigzag":               # 1 over 2, then 3 over 4, ...
        centres = [centres[j * cols + i] for i in range(cols) for j in range(len(ys))]
    return centres[:pins]


# ---- the catalogue ---------------------------------------------------------------------------
def model_of(entry: dict, models: Path):
    names = [entry["file"]] if entry.get("file") else [str(entry.get("part", "")).replace("-", "") + ext for ext in (".stp", ".step", ".STEP", ".STP")]
    for n in names:
        hits = list(models.rglob(n)) if n else []
        if hits:
            return hits[0]
    return None


def style(entry: dict) -> dict:
    keep = ("id", "maker", "part", "family", "rows", "pitch_mm", "row_pitch_mm", "terminal", "mates", "prebuilt", "note", "source")
    s = {"id": entry["id"], "model": entry["model"], "pincount": int(entry["pins"])}
    s.update({k: entry[k] for k in keep if entry.get(k) not in (None, "")})
    return s


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("models", type=Path, help="folder holding the downloaded CAD models")
    ap.add_argument("--only", nargs="*", help="ids to (re)build; default all")
    ap.add_argument("--sheet", type=Path, help="write a review sheet with the pin marks")
    ap.add_argument("--views", help="draw all six views of this id into --sheet and stop")
    args = ap.parse_args(argv)
    catalogue = yaml.safe_load((HERE / "catalogue.yaml").read_text(encoding="utf-8"))["connectors"]
    OUT.mkdir(parents=True, exist_ok=True)
    index = OUT / "connectors.json"
    built = {s["id"]: s for s in (json.loads(index.read_text(encoding="utf-8")) if index.exists() else [])}

    if args.views:
        entry = next(e for e in catalogue if e["id"] == args.views)
        views = extract(model_of(entry, args.models), {n: "%s/%s" % VIEWS[n] for n in VIEWS})
        tiles = []
        for name, v in views.items():
            im = draw(v, Frame(v["bbox"], 0))
            ImageDraw.Draw(im).text((6, 4), name, fill="red")
            tiles.append(im)
        sheet(tiles, args.sheet or Path("views.png"), 3)
        return 0

    tiles, missing = [], []
    for entry in catalogue:
        if args.only and entry["id"] not in args.only:
            continue
        model = model_of(entry, args.models)
        if not model:
            missing.append(entry)
            s = style(entry)
            photo = ROOT / entry["photo"] if entry.get("photo") else None
            if photo and photo.exists():               # until there is a model: the photo, pins unmarked
                shutil.copyfile(photo, OUT / (entry["id"] + photo.suffix))
                s.update(image=entry["id"] + photo.suffix, image_size=list(Image.open(photo).size))
            built[entry["id"]] = s
            continue
        view = extract(model, {"v": view_spec(entry)})["v"]
        frame = Frame(view["bbox"], int(entry.get("turns", 0)))
        img = draw(view, frame)
        img.save(OUT / (entry["id"] + ".png"), optimize=True)
        s = style(entry)
        s.update(image=entry["id"] + ".png", image_size=list(frame.size), exit=entry.get("exit", "down"),
                 pin_at={str(i + 1): frame.frac(x, y) for i, (x, y) in enumerate(find_pins(entry, view))})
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
    order = [e["id"] for e in catalogue]
    index.write_text(json.dumps([built[i] for i in order if i in built], indent=1) + "\n", encoding="utf-8")
    for e in missing:
        print("no model %-12s %-34s %s" % (e["id"], e["model"][:34], e.get("part", "(no part number)")))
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
