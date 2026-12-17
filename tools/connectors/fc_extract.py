"""Run by FreeCAD's headless interpreter (FreeCADCmd), not by plain Python.

Reads a connector's CAD model and writes what the picture needs as JSON: for each requested view,
the visible edges after hidden-line removal, as polylines in the picture's own x/y, in millimetres.

Parameters come in environment variables, because FreeCADCmd's own argument handling gets in the way:
    KP_IN     the model (.stp/.step/.igs/.brep)
    KP_BOXES  instead of KP_IN: boxes to add (+) and cut away (-), "+x,y,z,dx,dy,dz;-..."
    KP_STRETCH  "pitch,cells,ax,ay,az": make a housing with more (or, negative, fewer) circuits out of
              this one, by repeating (or cutting out) one pitch of its middle along the given model axis
    KP_END    first | second: the model is a whole cable assembly, drawn as its two ends with a gap
              where the cable's length is left out; keep only the end on that side of the gap
    KP_OUT    the JSON file to write
    KP_VIEWS  "name=vx,vy,vz/ux,uy,uz;..." - for each view, the direction from the part towards the
              viewer and the direction that is up in the picture
"""
import json
import os

import FreeCAD as App
import Part
import TechDraw


def vec(text):
    return App.Vector(*[float(v) for v in text.split(",")])


def turned(shape, view, up):
    """The shape in the picture's frame: x to the right, y up, z towards the viewer."""
    view.normalize()
    right = up.cross(view)
    right.normalize()
    up = view.cross(right)
    m = App.Matrix(right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, view.x, view.y, view.z, 0, 0, 0, 0, 1)
    return shape.transformGeometry(m)


def polylines(shape, deflection):
    out = []
    for e in (shape.Edges if shape and not shape.isNull() else []):
        try:
            pts = e.discretize(Deflection=deflection)
        except Exception:
            continue
        if len(pts) > 1:
            out.append([[round(p.x, 4), round(p.y, 4)] for p in pts])
    return out


def one_end(shape, which):
    """One end of a cable assembly: the solids on one side of the middle of its length."""
    bb = shape.BoundBox
    i = max(range(3), key=lambda k: (bb.XLength, bb.YLength, bb.ZLength)[k])
    mid = (bb.XMin + bb.XMax, bb.YMin + bb.YMax, bb.ZMin + bb.ZMax)[i] / 2
    centre = lambda s: (s.BoundBox.Center.x, s.BoundBox.Center.y, s.BoundBox.Center.z)[i]
    kept = [s for s in shape.Solids if (centre(s) < mid) == (which == "first")]
    return Part.makeCompound(kept) if kept else shape


def stretched(shape, pitch, cells, axis):
    """The housing with ``cells`` more circuits (fewer if negative): its two ends are kept as they are
    and the middle, which repeats every pitch, is lengthened or shortened by whole pitches."""
    i = max(range(3), key=lambda k: abs(axis[k]))
    bb = shape.BoundBox
    lo, hi = [bb.XMin - 1, bb.YMin - 1, bb.ZMin - 1], [bb.XMax + 1, bb.YMax + 1, bb.ZMax + 1]

    def between(a, b):
        p, q = list(lo), list(hi)
        p[i], q[i] = a, b
        return shape.common(Part.makeBox(q[0] - p[0], q[1] - p[1], q[2] - p[2], App.Vector(*p)))

    def moved(piece, by):
        d = [0, 0, 0]
        d[i] = by
        piece = piece.copy()
        piece.translate(App.Vector(*d))
        return piece

    mid = (lo[i] + hi[i]) / 2
    if cells > 0:
        a = mid - pitch / 2
        cell = between(a, a + pitch)
        pieces = [between(lo[i], a)] + [moved(cell, k * pitch) for k in range(cells)] + [moved(between(a, hi[i]), cells * pitch)]
    else:
        a = mid + cells * pitch / 2
        pieces = [between(lo[i], a), moved(between(a - cells * pitch, hi[i]), cells * pitch)]
    try:
        whole = pieces[0].fuse(pieces[1:]).removeSplitter()
        if not whole.isNull() and whole.isValid():
            return whole
    except Exception:
        pass
    return Part.makeCompound(pieces)                   # the joins show as lines, but the picture is right


def main():
    if os.environ.get("KP_BOXES"):                     # a connector described as boxes: "+x,y,z,dx,dy,dz;-..."
        shape = None
        for item in os.environ["KP_BOXES"].split(";"):
            x, y, z, dx, dy, dz = [float(v) for v in item[1:].split(",")]
            box = Part.makeBox(dx, dy, dz, App.Vector(x, y, z))
            shape = box if shape is None else (shape.fuse(box) if item[0] == "+" else shape.cut(box))
        shape = shape.removeSplitter()
    else:
        shape = Part.Shape()
        shape.read(os.environ["KP_IN"])
    if shape.isNull():
        App.Console.PrintError("KP_ERR empty model\n")
        return
    if os.environ.get("KP_END"):
        shape = one_end(shape, os.environ["KP_END"])
    if os.environ.get("KP_STRETCH"):
        pitch, cells, *axis = [float(v) for v in os.environ["KP_STRETCH"].split(",")]
        shape = stretched(shape, pitch, int(cells), axis)
    result = {"solids": len(shape.Solids), "views": {}}
    for item in os.environ["KP_VIEWS"].split(";"):
        name, spec = item.split("=")
        view, up = [vec(t) for t in spec.split("/")]
        s = turned(shape, view, up)
        bb = s.BoundBox
        # projectEx gives (visible sharp, visible smooth, visible sewn, visible outline, visible iso, hidden...)
        groups = TechDraw.projectEx(s, App.Vector(0, 0, 1))
        deflection = max(bb.XLength, bb.YLength) / 2000.0
        result["views"][name] = {
            "bbox": [bb.XMin, bb.YMin, bb.XMax, bb.YMax],
            "depth": [bb.ZMin, bb.ZMax],
            "sharp": polylines(groups[0], deflection),
            "outline": polylines(groups[3], deflection),
            "smooth": polylines(groups[1], deflection),
        }
    with open(os.environ["KP_OUT"], "w") as f:
        json.dump(result, f)
    App.Console.PrintMessage("KP_OK\n")


main()
