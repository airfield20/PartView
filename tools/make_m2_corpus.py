"""
Generate the M2 STEP test corpus with OpenCascade (pip install cadquery-ocp).

Writes into test-files/:
  bracket_inch_AP214.step   L-bracket with holes and a fillet, written in INCH units
  flange_mm_AP242.step      flange: bolt circle, countersinks (cones), chamfer, bore
  shaft_mm_AP203.step       turned shaft: steps, groove, fillets (tori), AP203 schema
  plate_400_holes_mm.step   perforated plate, about 1 MB, for the load-time target
  bad_truncated.step        first half of the cube file (broken STEP)
  bad_not_step.step         plain text with a .step name
  bad_empty.step            zero bytes
and test-files/expected/<name>.json with units, B-rep face count and bounding box (mm).

Usage: python tools/make_m2_corpus.py
"""
import json, os
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder, BRepPrimAPI_MakeCone, BRepPrimAPI_MakeRevol
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCP.BRepFilletAPI import BRepFilletAPI_MakeFillet, BRepFilletAPI_MakeChamfer
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakePolygon, BRepBuilderAPI_MakeFace
from OCP.BRepBndLib import BRepBndLib
from OCP.Bnd import Bnd_Box
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_EDGE
from OCP.TopoDS import TopoDS
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Line
from OCP.gp import gp_Ax1, gp_Ax2, gp_Pnt, gp_Dir, gp_Vec, gp_Trsf
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.TopoDS import TopoDS_Compound
from OCP.BRep import BRep_Builder
from OCP.STEPControl import STEPControl_Writer, STEPControl_AsIs
from OCP.Interface import Interface_Static

# OCCT registers the write.step.* parameters when the first STEP writer is created;
# setting them before that is silently ignored.
STEPControl_Writer()

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "test-files")
EXP = os.path.join(OUT, "expected")
os.makedirs(EXP, exist_ok=True)


def cut(a, b):
    return BRepAlgoAPI_Cut(a, b).Shape()


def fuse(a, b):
    return BRepAlgoAPI_Fuse(a, b).Shape()


def cut_many(base, tools):
    comp = TopoDS_Compound()
    b = BRep_Builder()
    b.MakeCompound(comp)
    for t in tools:
        b.Add(comp, t)
    return BRepAlgoAPI_Cut(base, comp).Shape()


def cyl(x, y, z, r, h, d=(0, 0, 1)):
    return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z), gp_Dir(*d)), r, h).Shape()


def faces(shape):
    """Unique B-rep faces (a face can be visited more than once through shared shells)."""
    seen, e = [], TopExp_Explorer(shape, TopAbs_FACE)
    while e.More():
        f = e.Current()
        if not any(f.IsSame(x) for x in seen):
            seen.append(f)
        e.Next()
    return len(seen)


def read_back(path):
    from OCP.STEPControl import STEPControl_Reader
    r = STEPControl_Reader()
    r.ReadFile(path)
    r.TransferRoots()
    return r.OneShape()


def bbox(shape):
    b = Bnd_Box()
    b.SetGap(0.0)
    BRepBndLib.AddOptimal_s(shape, b, False, False)
    lo_, hi_ = b.CornerMin(), b.CornerMax()
    x0, y0, z0, x1, y1, z1 = lo_.X(), lo_.Y(), lo_.Z(), hi_.X(), hi_.Y(), hi_.Z()
    return [round(v, 3) for v in (x0, y0, z0)], [round(v, 3) for v in (x1, y1, z1)]


def write(shape, name, schema="AP214IS", unit="MM", note=""):
    Interface_Static.SetCVal_s("write.step.unit", unit)
    Interface_Static.SetCVal_s("write.step.schema", schema)
    assert Interface_Static.CVal_s("write.step.unit") == unit
    w = STEPControl_Writer()
    w.Transfer(shape, STEPControl_AsIs)
    path = os.path.join(OUT, name)
    w.Write(path)
    lo, hi = bbox(shape)
    exp = {
        "file": name,
        "schema": schema,
        "units": "in" if unit == "INCH" else "mm",
        # Counted from the written file, as any CAD system reading it would.
        "brepFaces": faces(read_back(path)),
        "bboxMm": {"min": lo, "max": hi, "size": [round(hi[i] - lo[i], 3) for i in range(3)]},
        "bytes": os.path.getsize(path),
        "note": note,
    }
    with open(os.path.join(EXP, name.replace(".step", ".json")), "w") as f:
        json.dump(exp, f, indent=2)
    print(f"{name:28s} {exp['bytes']:>9,} bytes  {exp['brepFaces']:>5} faces  size {exp['bboxMm']['size']}")


def edges_of(shape):
    out, e = [], TopExp_Explorer(shape, TopAbs_EDGE)
    while e.More():
        out.append(TopoDS.Edge(e.Current()))
        e.Next()
    return out


# 1. L-bracket, 3 x 2 x 1.5 in, two 0.25 in holes, inside fillet; written in inches.
IN = 25.4
base = BRepPrimAPI_MakeBox(3 * IN, 2 * IN, 0.25 * IN).Shape()
upright = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 0.25 * IN, 2 * IN, 1.5 * IN).Shape()
bracket = fuse(base, upright)
fil = BRepFilletAPI_MakeFillet(bracket)
for ed in edges_of(bracket):
    c = BRepAdaptor_Curve(ed)
    if c.GetType() == GeomAbs_Line:
        p = c.Value((c.FirstParameter() + c.LastParameter()) / 2)
        d = c.Line().Direction()
        # the inside corner edge runs along Y at x = 0.25 in, z = 0.25 in
        if abs(d.Y()) > 0.99 and abs(p.X() - 0.25 * IN) < 1e-6 and abs(p.Z() - 0.25 * IN) < 1e-6:
            fil.Add(0.125 * IN, ed)
bracket = fil.Shape()
bracket = cut_many(bracket, [cyl(2.0 * IN, 0.6 * IN, -1, 0.125 * IN, 0.25 * IN + 2), cyl(2.0 * IN, 1.4 * IN, -1, 0.125 * IN, 0.25 * IN + 2)])
write(bracket, "bracket_inch_AP214.step", "AP214IS", "INCH", "3 x 2 x 1.5 in L-bracket; file units are inches")

# 2. Flange: 100 mm disk, 12 mm thick, 40 mm bore, 6 x 8 mm holes on a 75 mm circle with 90-degree countersinks, chamfered rim.
flange = cyl(0, 0, 0, 50, 12)
cham = BRepFilletAPI_MakeChamfer(flange)
for ed in edges_of(flange):
    c = BRepAdaptor_Curve(ed)
    if c.GetType() == GeomAbs_Circle and abs(c.Circle().Location().Z() - 12) < 1e-6:
        cham.Add(1.5, ed)
flange = cham.Shape()
tools = [cyl(0, 0, -1, 20, 14)]
import math
for i in range(6):
    a = i * math.pi / 3
    x, y = 37.5 * math.cos(a), 37.5 * math.sin(a)
    # Fuse each hole with its countersink first: overlapping tools in one boolean give bad faces.
    tools.append(fuse(cyl(x, y, -1, 4, 14), BRepPrimAPI_MakeCone(gp_Ax2(gp_Pnt(x, y, 6), gp_Dir(0, 0, 1)), 0.0, 8.0, 8.0).Shape()))
flange = cut_many(flange, tools)
write(flange, "flange_mm_AP242.step", "AP242DIS", "MM", "100 mm flange, bolt circle with countersinks")

# 3. Turned shaft revolved about X: steps, a groove, fillets; AP203.
profile = [(0, 0), (0, 10), (30, 10), (30, 15), (70, 15), (70, 12.5), (75, 12.5), (75, 15), (110, 15), (110, 8), (140, 8), (140, 0)]
poly = BRepBuilderAPI_MakePolygon()
for x, r in profile:
    poly.Add(gp_Pnt(x, 0, r))
poly.Close()
face = BRepBuilderAPI_MakeFace(poly.Wire()).Face()
shaft = BRepPrimAPI_MakeRevol(face, gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0))).Shape()
fil = BRepFilletAPI_MakeFillet(shaft)
for ed in edges_of(shaft):
    c = BRepAdaptor_Curve(ed)
    if c.GetType() == GeomAbs_Circle:
        x = c.Circle().Location().X()
        r = c.Circle().Radius()
        if (abs(x - 30) < 1e-6 and abs(r - 10) < 1e-6) or (abs(x - 110) < 1e-6 and abs(r - 8) < 1e-6):
            fil.Add(1.0, ed)
shaft = fil.Shape()
write(shaft, "shaft_mm_AP203.step", "AP203", "MM", "140 mm turned shaft with groove and fillets")

# 4. Perforated plate: 400 x 400 x 6 mm, 20 x 20 grid of 8 mm holes (about 1 MB of STEP).
plate = BRepPrimAPI_MakeBox(400, 400, 6).Shape()
holes = [cyl(10 + 20 * i, 10 + 20 * j, -1, 4, 8) for i in range(20) for j in range(20)]
plate = cut_many(plate, holes)
write(plate, "plate_400_holes_mm.step", "AP214IS", "MM", "about 1 MB STEP for the 5 s load-time target")

# 5. Bad files.
cube = open(os.path.join(OUT, "cube_hole_AP214IS.step"), "rb").read()
open(os.path.join(OUT, "bad_truncated.step"), "wb").write(cube[: len(cube) // 2])
open(os.path.join(OUT, "bad_not_step.step"), "w").write("This is not a STEP file.\nIt only has a .step name.\n")
open(os.path.join(OUT, "bad_empty.step"), "wb").write(b"")

# Expected values for the original cube too.
for name in ["cube_hole_AP214IS.step", "cube_hole_AP242DIS.step"]:
    exp = {
        "file": name,
        "units": "mm",
        "brepFaces": 7,
        "bboxMm": {"min": [0, 0, 0], "max": [50, 50, 50], "size": [50, 50, 50]},
        "bytes": os.path.getsize(os.path.join(OUT, name)),
        "note": "50 mm cube, 20 mm through hole along Z",
    }
    with open(os.path.join(EXP, name.replace(".step", ".json")), "w") as f:
        json.dump(exp, f, indent=2)
print("bad files written")
