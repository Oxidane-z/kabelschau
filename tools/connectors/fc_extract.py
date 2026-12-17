"""Run by FreeCAD's headless interpreter (FreeCADCmd), not by plain Python.

Reads a connector's CAD model and writes what the picture needs as JSON: for each requested view,
the visible edges after hidden-line removal, as polylines in the picture's own x/y, in millimetres.

Parameters come in environment variables, because FreeCADCmd's own argument handling gets in the way:
    KP_IN     the model (.stp/.step/.igs/.brep)
    KP_BOXES  instead of KP_IN: boxes to add (+) and cut away (-), "+x,y,z,dx,dy,dz;-..."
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
