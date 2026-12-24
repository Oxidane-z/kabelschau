"""Run by FreeCAD's headless interpreter (FreeCADCmd), not by plain Python.

Reads a connector's CAD model and writes what the picture needs as JSON: for each requested view,
the visible edges after hidden-line removal, as polylines in the picture's own x/y, in millimetres.

Parameters come in environment variables, because FreeCADCmd's own argument handling gets in the way:
    KP_IN     the model (.stp/.step/.igs/.brep)
    KP_BOXES  instead of KP_IN: boxes to add (+) and cut away (-), "+x,y,z,dx,dy,dz;-...". Also a rod along y,
              "+rod x,y,z,length,radius", and a plate square to y with round corners, "+plate y,thickness,radius,x,z,x,z,...":
              the shape through the points (x, z), made larger by the radius all round
    KP_STRETCH  "pitch,cells,ax,ay,az": make a housing with more (or, negative, fewer) circuits out of
              this one, by repeating (or cutting out) one pitch of its middle along the given model axis
    KP_END    first | second: the model is a whole cable assembly, drawn as its two ends with a gap
              where the cable's length is left out; keep only the end on that side of the gap
    KP_KEEP   main: the model is a kit laid out side by side (an RF connector's body with its loose
              centre contact and crimp ferrule beside it); keep only the largest solid and what
              touches it
    KP_HLR    poly: hide lines on a triangulation of the model, not on its exact surfaces (much
              faster for a model with thousands of small faces, such as a knurled crimp barrel)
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


def once(shape):
    """The shape with each solid only once: some makers' models hold every solid twice, in the same
    place, which doubles the work of hiding lines and changes nothing in the picture."""
    seen, kept = set(), []
    for s in shape.Solids:
        b = s.BoundBox
        key = tuple(round(v, 3) for v in (s.Volume, b.XMin, b.YMin, b.ZMin, b.XMax, b.YMax, b.ZMax))
        if key not in seen:
            seen.add(key)
            kept.append(s)
    return Part.makeCompound(kept) if kept and len(kept) < len(shape.Solids) else shape


def main_part(shape):
    """The largest solid and every solid whose box meets its box: a kit drawn as it is assembled,
    without the loose pieces the maker laid out beside it."""
    solids = shape.Solids
    if len(solids) < 2:
        return shape
    big = max(solids, key=lambda s: s.Volume).BoundBox
    big.enlarge(0.05)
    return Part.makeCompound([s for s in solids if big.intersect(s.BoundBox)])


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


def poly_views(shape, specs):
    """The views by hiding lines on a triangulation of the model (TechDraw's "coarse view") instead
    of on its exact surfaces. A knurled RF crimp barrel has thousands of small faces, which the exact
    method takes a quarter of an hour per view over; this takes seconds, and at the size the picture
    is drawn the lines look the same. Every visible line comes back as one kind: there is no telling
    outline from edge, so the picture's outline is found again from the drawing (see build.py)."""
    doc = App.newDocument("kp")
    part = doc.addObject("Part::Feature", "Model")
    part.Shape = shape
    page = doc.addObject("TechDraw::DrawPage", "Page")
    template = doc.addObject("TechDraw::DrawSVGTemplate", "Template")
    template.Template = App.getResourceDir() + "Mod/TechDraw/Templates/ISO/A4_Landscape_blank.svg"
    page.Template = template
    made = {}
    for i, item in enumerate(specs.split(";")):
        name, spec = item.split("=")
        view, up = [vec(t) for t in spec.split("/")]
        view.normalize()
        right = up.cross(view)
        right.normalize()
        v = doc.addObject("TechDraw::DrawViewPart", "View%d" % i)
        page.addView(v)
        v.Source = [part]
        v.Direction, v.XDirection = view, right
        v.ScaleType, v.Scale = "Custom", 1.0
        v.CoarseView, v.SmoothVisible, v.SeamVisible = True, False, False
        made[name] = v
    doc.recompute()
    out = {}
    for name, v in made.items():
        edges = v.getVisibleEdges()
        size = max(1e-6, max((e.BoundBox.DiagonalLength for e in edges), default=1.0))
        lines = []
        for e in edges:                                # TechDraw counts y downwards: turn it back up
            try:
                pts = e.discretize(Deflection=size / 2000.0)
            except Exception:
                continue
            if len(pts) > 1:
                lines.append([[round(p.x, 4), round(-p.y, 4)] for p in pts])
        xs = [p[0] for line in lines for p in line] or [0.0]
        ys = [p[1] for line in lines for p in line] or [0.0]
        out[name] = {"bbox": [min(xs), min(ys), max(xs), max(ys)], "sharp": lines, "outline": [], "smooth": [], "coarse": True}
    App.closeDocument(doc.Name)
    return out


def piece(text):
    """One item of KP_BOXES, without its sign."""
    kind, _, numbers = text.rpartition(" ")
    v = [float(n) for n in numbers.split(",")]
    if kind == "rod":
        return Part.makeCylinder(v[4], v[3], App.Vector(*v[:3]), App.Vector(0, 1, 0))
    if kind == "plate":
        points = [App.Vector(x, v[0], z) for x, z in zip(v[3::2], v[4::2])]
        return Part.Face(Part.makePolygon(points + points[:1])).makeOffset2D(v[2]).extrude(App.Vector(0, v[1], 0))
    return Part.makeBox(*v[3:], App.Vector(*v[:3]))


def main():
    if os.environ.get("KP_BOXES"):                     # a connector described as boxes: "+x,y,z,dx,dy,dz;-..."
        shape = None
        for item in os.environ["KP_BOXES"].split(";"):
            box = piece(item[1:])
            shape = box if shape is None else (shape.fuse(box) if item[0] == "+" else shape.cut(box))
        shape = shape.removeSplitter()
    else:
        shape = Part.Shape()
        shape.read(os.environ["KP_IN"])
    if shape.isNull():
        App.Console.PrintError("KP_ERR empty model\n")
        return
    if shape.Solids:
        shape = once(shape)
    if os.environ.get("KP_END"):
        shape = one_end(shape, os.environ["KP_END"])
    if os.environ.get("KP_KEEP") == "main":
        shape = main_part(shape)
    if os.environ.get("KP_STRETCH"):
        pitch, cells, *axis = [float(v) for v in os.environ["KP_STRETCH"].split(",")]
        shape = stretched(shape, pitch, int(cells), axis)
    result = {"solids": len(shape.Solids), "views": {}}
    if os.environ.get("KP_HLR") == "poly":
        result["views"] = poly_views(shape, os.environ["KP_VIEWS"])
        with open(os.environ["KP_OUT"], "w") as f:
            json.dump(result, f)
        App.Console.PrintMessage("KP_OK\n")
        return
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
