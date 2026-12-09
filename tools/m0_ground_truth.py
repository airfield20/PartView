"""
M0 geometry spike: ground truth for every face and edge of the STEP corpus.

For each test-files/*.step (except bad_*), reads the file with OpenCascade (as a CAD system would)
and writes test-files/expected/<name>.geom.json with, per face in TopExp order:
  type, surface parameters (mm, unit vectors, radians), area (mm^2), centroid (mm), orientation
and, per unique edge: type, length, circle centre/axis/radius where circular.

Also writes test-files/spike_mixed_mm.step: sphere, torus, B-spline loft and cylinder, plus a
body moved and rotated by a placement, to test surface types and transforms the other parts lack.

Usage: python tools/m0_ground_truth.py
"""
import glob, json, math, os
from OCP.STEPControl import STEPControl_Reader, STEPControl_Writer, STEPControl_AsIs
from OCP.Interface import Interface_Static
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_EDGE, TopAbs_REVERSED
from OCP.TopoDS import TopoDS, TopoDS_Compound
from OCP.BRep import BRep_Builder
from OCP.BRepAdaptor import BRepAdaptor_Surface, BRepAdaptor_Curve
from OCP.GeomAbs import (GeomAbs_Plane, GeomAbs_Cylinder, GeomAbs_Cone, GeomAbs_Sphere, GeomAbs_Torus,
                         GeomAbs_BezierSurface, GeomAbs_BSplineSurface, GeomAbs_SurfaceOfRevolution,
                         GeomAbs_SurfaceOfExtrusion, GeomAbs_OffsetSurface, GeomAbs_Line, GeomAbs_Circle,
                         GeomAbs_Ellipse, GeomAbs_BSplineCurve)
from OCP.GProp import GProp_GProps
from OCP.BRepGProp import BRepGProp
from OCP.BRepPrimAPI import BRepPrimAPI_MakeSphere, BRepPrimAPI_MakeTorus, BRepPrimAPI_MakeCylinder, BRepPrimAPI_MakeBox
from OCP.BRepOffsetAPI import BRepOffsetAPI_ThruSections
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeWire, BRepBuilderAPI_Transform
from OCP.gp import gp_Ax2, gp_Ax1, gp_Pnt, gp_Dir, gp_Circ, gp_Elips, gp_Trsf, gp_Vec

STEPControl_Writer()  # registers write.step.* parameters
HERE = os.path.dirname(os.path.abspath(__file__))
FILES = os.path.join(HERE, "..", "test-files")
EXP = os.path.join(FILES, "expected")

TYPE_NAMES = {
    GeomAbs_Plane: "plane", GeomAbs_Cylinder: "cylinder", GeomAbs_Cone: "cone", GeomAbs_Sphere: "sphere",
    GeomAbs_Torus: "torus", GeomAbs_BezierSurface: "bezier", GeomAbs_BSplineSurface: "bspline",
    GeomAbs_SurfaceOfRevolution: "revolution", GeomAbs_SurfaceOfExtrusion: "extrusion", GeomAbs_OffsetSurface: "offset",
}
CURVE_NAMES = {GeomAbs_Line: "line", GeomAbs_Circle: "circle", GeomAbs_Ellipse: "ellipse", GeomAbs_BSplineCurve: "bspline"}


def r(v, n=6):
    return round(float(v), n)


def pnt(p):
    return [r(p.X()), r(p.Y()), r(p.Z())]


def make_spike_part():
    """Sphere, torus, loft (B-spline) and a cylinder in a compound; the cylinder moved and rotated."""
    b = BRep_Builder()
    comp = TopoDS_Compound()
    b.MakeCompound(comp)
    b.Add(comp, BRepPrimAPI_MakeSphere(gp_Pnt(0, 0, 0), 15.0).Shape())
    b.Add(comp, BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(60, 0, 0), gp_Dir(0, 0, 1)), 20.0, 4.0).Shape())
    c1 = BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 60, 0), gp_Dir(0, 0, 1)), 10.0)).Edge()).Wire()
    c2 = BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(gp_Pnt(0, 60, 30), gp_Dir(0, 0, 1)), 16.0, 8.0)).Edge()).Wire()
    loft = BRepOffsetAPI_ThruSections(True, False)
    loft.AddWire(c1)
    loft.AddWire(c2)
    loft.Build()
    b.Add(comp, loft.Shape())
    # A 12 mm diameter cylinder, rotated 30 degrees about X and moved: tests placements.
    cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 6.0, 25.0).Shape()
    t = gp_Trsf()
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), math.radians(30))
    t2 = gp_Trsf()
    t2.SetTranslation(gp_Vec(60, 60, 5))
    b.Add(comp, BRepBuilderAPI_Transform(cyl, t2.Multiplied(t), True).Shape())
    Interface_Static.SetCVal_s("write.step.unit", "MM")
    Interface_Static.SetCVal_s("write.step.schema", "AP214IS")
    w = STEPControl_Writer()
    w.Transfer(comp, STEPControl_AsIs)
    w.Write(os.path.join(FILES, "spike_mixed_mm.step"))


def surface_params(s, kind):
    if kind == "plane":
        pl = s.Plane()
        return {"origin": pnt(pl.Location()), "normal": pnt(pl.Axis().Direction())}
    if kind == "cylinder":
        c = s.Cylinder()
        return {"axisPoint": pnt(c.Location()), "axisDir": pnt(c.Axis().Direction()), "radius": r(c.Radius())}
    if kind == "cone":
        c = s.Cone()
        return {"apex": pnt(c.Apex()), "axisDir": pnt(c.Axis().Direction()), "refRadius": r(c.RefRadius()),
                "semiAngle": r(c.SemiAngle(), 9), "location": pnt(c.Location())}
    if kind == "sphere":
        c = s.Sphere()
        return {"center": pnt(c.Location()), "radius": r(c.Radius())}
    if kind == "torus":
        c = s.Torus()
        return {"center": pnt(c.Location()), "axisDir": pnt(c.Axis().Direction()), "majorRadius": r(c.MajorRadius()),
                "minorRadius": r(c.MinorRadius())}
    return {}


def ground_truth(path):
    rd = STEPControl_Reader()
    assert rd.ReadFile(path) == 1, path
    rd.TransferRoots()
    shape = rd.OneShape()
    faces, seen = [], []
    ex = TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        f = TopoDS.Face(ex.Current())
        ex.Next()
        if any(f.IsSame(x) for x in seen):
            continue
        seen.append(f)
        s = BRepAdaptor_Surface(f, True)
        kind = TYPE_NAMES.get(s.GetType(), "other")
        g = GProp_GProps()
        BRepGProp.SurfaceProperties_s(f, g)
        faces.append({"index": len(faces), "type": kind, "params": surface_params(s, kind), "area": r(g.Mass(), 4),
                      "centroid": pnt(g.CentreOfMass()), "reversed": f.Orientation() == TopAbs_REVERSED})
    edges, seen_e = [], []
    ex = TopExp_Explorer(shape, TopAbs_EDGE)
    while ex.More():
        e = TopoDS.Edge(ex.Current())
        ex.Next()
        if any(e.IsSame(x) for x in seen_e):
            continue
        seen_e.append(e)
        c = BRepAdaptor_Curve(e)
        kind = CURVE_NAMES.get(c.GetType(), "other")
        g = GProp_GProps()
        BRepGProp.LinearProperties_s(e, g)
        item = {"index": len(edges), "type": kind, "length": r(g.Mass(), 5)}
        if kind == "circle":
            ci = c.Circle()
            item.update({"center": pnt(ci.Location()), "axisDir": pnt(ci.Axis().Direction()), "radius": r(ci.Radius())})
        edges.append(item)
    return {"faces": faces, "edges": edges}


def write_truth(path, out_dir):
    name = os.path.basename(path)
    gt = ground_truth(path)
    out = os.path.join(out_dir, os.path.splitext(name)[0] + ".geom.json")
    json.dump({"file": name, "source": "OpenCascade (OCP) BRepAdaptor, units mm", **gt}, open(out, "w"), indent=1)
    kinds = {}
    for f in gt["faces"]:
        kinds[f["type"]] = kinds.get(f["type"], 0) + 1
    print(f"{name:40s} {len(gt['faces']):5d} faces {kinds}  {len(gt['edges'])} edges", flush=True)


if __name__ == "__main__":
    import sys
    if len(sys.argv) == 3:  # python m0_ground_truth.py <step folder> <output folder>
        for path in sorted(glob.glob(os.path.join(sys.argv[1], "*.st*p"))):
            try:
                write_truth(path, sys.argv[2])
            except Exception as e:  # unreadable by OpenCascade too
                print(f"{os.path.basename(path):40s} FAILED in OpenCascade: {e}", flush=True)
    else:
        make_spike_part()
        for path in sorted(glob.glob(os.path.join(FILES, "*.step"))):
            if not os.path.basename(path).startswith("bad_"):
                write_truth(path, EXP)
