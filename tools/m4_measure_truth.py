"""
M4 reference measurements: for each test part, pick faces, edges and vertices by their geometry and
compute the expected measurement with OpenCascade (OCP), independently of the app's code:
surface and curve parameters from BRepAdaptor, lengths from GCPnts, distances from gp and
BRepExtrema, extents from UV bounds. Each value is also checked against the part's design value.

Writes test-files/expected/measurements.json. Face refs are OpenCascade face indices (TopExp order,
the same ids the app uses); edges are given by their midpoint, vertices by their position.
Lengths in mm, angles in degrees.

Usage: /home/claude/ocpenv/bin/python tools/m4_measure_truth.py
"""
import json
import math
import os

from OCP.STEPControl import STEPControl_Reader
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_EDGE, TopAbs_VERTEX, TopAbs_REVERSED
from OCP.TopoDS import TopoDS
from OCP.BRepAdaptor import BRepAdaptor_Surface, BRepAdaptor_Curve
from OCP.BRep import BRep_Tool
from OCP.BRepTools import BRepTools
from OCP.BRepExtrema import BRepExtrema_DistShapeShape
from OCP.BRepBndLib import BRepBndLib
from OCP.Bnd import Bnd_Box
from OCP.GCPnts import GCPnts_AbscissaPoint
from OCP.GeomAbs import GeomAbs_Plane, GeomAbs_Cylinder, GeomAbs_Cone, GeomAbs_Sphere, GeomAbs_Torus, GeomAbs_Line, GeomAbs_Circle
from OCP.gp import gp_Pnt, gp_Lin

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = os.path.join(HERE, "..", "test-files")
IN = 25.4


def load(name):
    rd = STEPControl_Reader()
    assert rd.ReadFile(os.path.join(FILES, name)) == 1
    rd.TransferRoots()
    shape = rd.OneShape()
    faces, edges, verts = [], [], []
    ex = TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        faces.append(TopoDS.Face(ex.Current()))
        ex.Next()
    ex = TopExp_Explorer(shape, TopAbs_EDGE)
    while ex.More():
        edges.append(TopoDS.Edge(ex.Current()))
        ex.Next()
    ex = TopExp_Explorer(shape, TopAbs_VERTEX)
    while ex.More():
        verts.append(TopoDS.Vertex(ex.Current()))
        ex.Next()
    return shape, faces, edges, verts


def P(p):
    return [p.X(), p.Y(), p.Z()]


def close(a, b, tol=1e-6):
    return abs(a - b) <= tol


class Part:
    def __init__(self, name):
        self.name = name
        self.shape, self.faces, self.edges, self.verts = load(name)

    # ---- selectors
    def face(self, kind, pred=lambda s: True):
        hits = [i for i, f in enumerate(self.faces) if BRepAdaptor_Surface(f).GetType() == kind and pred(BRepAdaptor_Surface(f))]
        assert hits, f"{self.name}: no face matches"
        return hits[0]

    def edge(self, kind, pred=lambda c: True):
        for e in self.edges:
            c = BRepAdaptor_Curve(e)
            if c.GetType() == kind and pred(c):
                return e
        raise AssertionError(f"{self.name}: no edge matches")

    # ---- references the unit test resolves
    def face_ref(self, i):
        s = BRepAdaptor_Surface(self.faces[i])
        u0, u1, v0, v1 = BRepTools.UVBounds_s(self.faces[i])
        return {"kind": "face", "index": i, "point": P(s.Value((u0 + u1) / 2, (v0 + v1) / 2))}

    def edge_ref(self, e):
        c = BRepAdaptor_Curve(e)
        return {"kind": "edge", "near": P(c.Value((c.FirstParameter() + c.LastParameter()) / 2))}

    @staticmethod
    def vertex_ref(xyz):
        return {"kind": "vertex", "at": list(xyz)}

    # ---- truth helpers (OpenCascade, not the app's code)
    def surf(self, i):
        return BRepAdaptor_Surface(self.faces[i])

    def axis_extent(self, i):
        """Length of a cylinder face along its axis: its V range (V runs along the axis, in mm)."""
        _, _, v0, v1 = BRepTools.UVBounds_s(self.faces[i])
        return v1 - v0

    def face_distance(self, i, j):
        d = BRepExtrema_DistShapeShape(self.faces[i], self.faces[j])
        assert d.IsDone()
        return d.Value()

    def bbox(self):
        b = Bnd_Box()
        BRepBndLib.AddOptimal_s(self.shape, b, False, False)
        b.SetGap(0)
        lo, hi = b.CornerMin(), b.CornerMax()
        return [hi.X() - lo.X(), hi.Y() - lo.Y(), hi.Z() - lo.Z()]


cases = []


def case(part, tool, refs, expect, design, note=""):
    """expect: key -> truth value; design: key -> designed value. They must agree to 1e-6."""
    for k, v in design.items():
        assert close(expect[k], v, 1e-6), f"{part.name} {tool} {k}: OpenCascade {expect[k]} vs design {v}"
    cases.append({"file": part.name, "tool": tool, "refs": refs, "expect": {k: round(v, 9) for k, v in expect.items()}, "note": note})


def cyl_r(s):
    return s.Cylinder().Radius()


def cyl_axis(s):
    return s.Cylinder().Axis()


# ------------------------------------------------------------------ cube with hole (both schemas)
for name in ["cube_hole_AP214IS.step", "cube_hole_AP242DIS.step"]:
    p = Part(name)
    hole = p.face(GeomAbs_Cylinder)
    s = p.surf(hole)
    case(p, "hole", [p.face_ref(hole)], {"diameter": 2 * cyl_r(s), "depth": p.axis_extent(hole)}, {"diameter": 20, "depth": 50}, "20 mm through hole")
    case(p, "smart", [p.face_ref(hole)], {"diameter": 2 * cyl_r(s)}, {"diameter": 20}, "one tap on the hole")
    top_circle = p.edge(GeomAbs_Circle, lambda c: close(c.Circle().Location().Z(), 50))
    case(p, "smart", [p.edge_ref(top_circle)], {"diameter": 2 * BRepAdaptor_Curve(top_circle).Circle().Radius()}, {"diameter": 20}, "one tap on the hole's edge")
    x0 = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().X()), 1) and close(s.Plane().Location().X(), 0))
    x50 = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().X()), 1) and close(s.Plane().Location().X(), 50))
    y0 = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().Y()), 1) and close(s.Plane().Location().Y(), 0))
    case(p, "faces", [p.face_ref(x0), p.face_ref(x50)], {"distance": p.face_distance(x0, x50)}, {"distance": 50})
    line = p.edge(GeomAbs_Line, lambda c: close(c.Value(c.FirstParameter()).Z(), c.Value(c.LastParameter()).Z()) and close(c.Value(c.FirstParameter()).Z(), 0))
    case(p, "edge", [p.edge_ref(line)], {"length": GCPnts_AbscissaPoint.Length_s(BRepAdaptor_Curve(line))}, {"length": 50})
    case(p, "points", [Part.vertex_ref((0, 0, 0)), Part.vertex_ref((50, 50, 50))], {"distance": gp_Pnt(0, 0, 0).Distance(gp_Pnt(50, 50, 50))}, {"distance": 50 * math.sqrt(3)})
    plane_x0 = p.surf(x0).Plane()
    case(p, "axisFace", [p.face_ref(hole), p.face_ref(x0)], {"distance": plane_x0.Distance(gp_Lin(cyl_axis(s)))}, {"distance": 25})
    case(p, "axisFace", [p.face_ref(x0), p.face_ref(hole)], {"distance": plane_x0.Distance(gp_Lin(cyl_axis(s)))}, {"distance": 25}, "face first")
    ang = math.degrees(p.surf(x0).Plane().Axis().Direction().Angle(p.surf(y0).Plane().Axis().Direction()))
    case(p, "angle", [p.face_ref(x0), p.face_ref(y0)], {"angle": ang}, {"angle": 90})
    case(p, "box", [], dict(zip("xyz", p.bbox())), {"x": 50, "y": 50, "z": 50})
    centre = BRepAdaptor_Curve(top_circle).Circle().Location()
    d = gp_Pnt(0, 0, 0)
    case(p, "datum", [Part.vertex_ref((0, 0, 0)), p.edge_ref(top_circle)],
         {"dx": centre.X() - d.X(), "dy": centre.Y() - d.Y(), "dz": centre.Z() - d.Z(), "distance": d.Distance(centre)},
         {"dx": 25, "dy": 25, "dz": 50}, "corner datum to the hole centre")
    case(p, "datum", [p.face_ref(x0), Part.vertex_ref((50, 50, 50))], {"distance": plane_x0.Distance(gp_Pnt(50, 50, 50))}, {"distance": 50}, "face datum to a corner")

# ------------------------------------------------------------------ flange
p = Part("flange_mm_AP242.step")
bolt = [i for i, f in enumerate(p.faces) if BRepAdaptor_Surface(f).GetType() == GeomAbs_Cylinder and close(cyl_r(BRepAdaptor_Surface(f)), 4)]
assert len(bolt) == 6
def centre_xy(i):
    l = cyl_axis(p.surf(i)).Location()
    return (l.X(), l.Y())
bolt.sort(key=lambda i: math.atan2(centre_xy(i)[1], centre_xy(i)[0]) % (2 * math.pi))
b0, b1 = bolt[0], bolt[1]
s0 = p.surf(b0)
case(p, "hole", [p.face_ref(b0)], {"diameter": 2 * cyl_r(s0), "depth": p.axis_extent(b0)}, {"diameter": 8, "depth": 10}, "bolt hole below its countersink")
la, lb = gp_Lin(cyl_axis(p.surf(b0))), gp_Lin(cyl_axis(p.surf(b1)))
case(p, "holes", [p.face_ref(b0), p.face_ref(b1)], {"distance": la.Distance(lb), "wall": la.Distance(lb) - 8}, {"distance": 37.5, "wall": 29.5}, "neighbouring bolt holes, 60 degrees apart on a 75 mm circle")
bore = p.face(GeomAbs_Cylinder, lambda s: close(cyl_r(s), 20))
case(p, "holes", [p.face_ref(bore), p.face_ref(b0)], {"distance": gp_Lin(cyl_axis(p.surf(bore))).Distance(la)}, {"distance": 37.5}, "bore to bolt hole")
case(p, "smart", [p.face_ref(bore)], {"diameter": 2 * cyl_r(p.surf(bore))}, {"diameter": 40}, "one tap on the bore")
csk = [i for i, f in enumerate(p.faces) if BRepAdaptor_Surface(f).GetType() == GeomAbs_Cone and close(BRepAdaptor_Surface(f).Cone().SemiAngle(), math.pi / 4) and math.hypot(*[BRepAdaptor_Surface(f).Cone().Location().X(), BRepAdaptor_Surface(f).Cone().Location().Y()]) > 30]
cs = csk[0]
cone = p.surf(cs).Cone()
# Large diameter where the countersink meets the top face (z = 12): radius grows 1:1 from 0 at z = 6.
apex_z = cone.Apex().Z()
case(p, "hole", [p.face_ref(cs)], {"includedAngle": math.degrees(2 * cone.SemiAngle()), "outerDiameter": 2 * (12 - apex_z) * math.tan(cone.SemiAngle())},
     {"includedAngle": 90, "outerDiameter": 12}, "90 degree countersink")
top = p.face(GeomAbs_Plane, lambda s: close(s.Plane().Location().Z(), 12) or (close(abs(s.Plane().Axis().Direction().Z()), 1) and close(s.Value(0, 0).Z(), 12)))
bottom = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().Z()), 1) and close(s.Value(0, 0).Z(), 0))
case(p, "faces", [p.face_ref(top), p.face_ref(bottom)], {"distance": p.face_distance(top, bottom)}, {"distance": 12})
rim = p.face(GeomAbs_Cone, lambda s: close(math.hypot(s.Cone().Location().X(), s.Cone().Location().Y()), 0))
case(p, "smart", [p.face_ref(rim)], {"includedAngle": math.degrees(2 * p.surf(rim).Cone().SemiAngle())}, {"includedAngle": 90}, "1.5 mm x 45 degree rim chamfer")
case(p, "angle", [p.face_ref(top), p.face_ref(b0)], {"angle": 90 - math.degrees(p.surf(top).Plane().Axis().Direction().Angle(cyl_axis(s0).Direction()))}, {"angle": 90}, "hole axis to the top face")
case(p, "box", [], dict(zip("xyz", p.bbox())), {"x": 100, "y": 100, "z": 12})

# ------------------------------------------------------------------ inch bracket
p = Part("bracket_inch_AP214.step")
fil = p.face(GeomAbs_Cylinder, lambda s: close(cyl_r(s), 0.125 * IN))
case(p, "fillet", [p.face_ref(fil)], {"radius": cyl_r(p.surf(fil))}, {"radius": 0.125 * IN}, "inside fillet, 1/8 in")
case(p, "smart", [p.face_ref(fil)], {"radius": cyl_r(p.surf(fil))}, {"radius": 0.125 * IN}, "one tap on the fillet shows its radius")
holes = sorted([i for i, f in enumerate(p.faces) if BRepAdaptor_Surface(f).GetType() == GeomAbs_Cylinder and close(cyl_r(BRepAdaptor_Surface(f)), 0.125 * IN) and close(abs(cyl_axis(BRepAdaptor_Surface(f)).Direction().Z()), 1)],
               key=lambda i: cyl_axis(p.surf(i)).Location().Y())
assert len(holes) == 2
h0, h1 = holes
case(p, "hole", [p.face_ref(h0)], {"diameter": 2 * cyl_r(p.surf(h0)), "depth": p.axis_extent(h0)}, {"diameter": 0.25 * IN, "depth": 0.25 * IN})
case(p, "holes", [p.face_ref(h0), p.face_ref(h1)], {"distance": gp_Lin(cyl_axis(p.surf(h0))).Distance(gp_Lin(cyl_axis(p.surf(h1))))}, {"distance": 0.8 * IN})
back = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().X()), 1) and close(s.Value(0, 0).X(), 0))
case(p, "axisFace", [p.face_ref(h0), p.face_ref(back)], {"distance": p.surf(back).Plane().Distance(gp_Lin(cyl_axis(p.surf(h0))))}, {"distance": 2 * IN})
base_top = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().Z()), 1) and close(s.Value(0, 0).Z(), 0.25 * IN))
base_bot = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().Z()), 1) and close(s.Value(0, 0).Z(), 0))
upright_in = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().X()), 1) and close(s.Value(0, 0).X(), 0.25 * IN))
case(p, "faces", [p.face_ref(base_top), p.face_ref(base_bot)], {"distance": p.face_distance(base_top, base_bot)}, {"distance": 0.25 * IN})
ang = math.degrees(p.surf(base_top).Plane().Axis().Direction().Angle(p.surf(upright_in).Plane().Axis().Direction()))
case(p, "angle", [p.face_ref(base_top), p.face_ref(upright_in)], {"angle": min(ang, 180 - ang)}, {"angle": 90})
case(p, "box", [], dict(zip("xyz", p.bbox())), {"x": 3 * IN, "y": 2 * IN, "z": 1.5 * IN})

# ------------------------------------------------------------------ shaft (revolved about X)
p = Part("shaft_mm_AP203.step")
tor = p.face(GeomAbs_Torus)
case(p, "fillet", [p.face_ref(tor)], {"radius": p.surf(tor).Torus().MinorRadius()}, {"radius": 1}, "1 mm fillet at a shoulder")
case(p, "smart", [p.face_ref(tor)], {"radius": p.surf(tor).Torus().MinorRadius()}, {"radius": 1}, "one tap on the fillet")
journal = p.face(GeomAbs_Cylinder, lambda s: close(cyl_r(s), 15) and p.faces and True)
# the 15 mm radius section between x = 30 and 70 (there are two; pick the one ending at x = 70)
cands = [i for i, f in enumerate(p.faces) if BRepAdaptor_Surface(f).GetType() == GeomAbs_Cylinder and close(cyl_r(BRepAdaptor_Surface(f)), 15)]
def xrange(i):
    b = Bnd_Box()
    BRepBndLib.AddOptimal_s(p.faces[i], b, False, False)
    return b.CornerMin().X(), b.CornerMax().X()
journal = [i for i in cands if close(xrange(i)[1], 70, 1e-6)][0]
case(p, "hole", [p.face_ref(journal)], {"diameter": 2 * cyl_r(p.surf(journal)), "depth": p.axis_extent(journal)}, {"diameter": 30, "depth": 40}, "shaft section: diameter and length")
g70 = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().X()), 1) and close(s.Plane().Location().X(), 70) or close(s.Value(0, 0).X(), 70) and close(abs(s.Plane().Axis().Direction().X()), 1))
g75 = p.face(GeomAbs_Plane, lambda s: close(abs(s.Plane().Axis().Direction().X()), 1) and close(s.Value(0, 0).X(), 75))
case(p, "faces", [p.face_ref(g70), p.face_ref(g75)], {"distance": p.face_distance(g70, g75)}, {"distance": 5}, "groove width")
end = p.edge(GeomAbs_Circle, lambda c: close(c.Circle().Location().X(), 140))
case(p, "edge", [p.edge_ref(end)], {"diameter": 2 * BRepAdaptor_Curve(end).Circle().Radius()}, {"diameter": 16}, "circular edge at the end")
case(p, "box", [], dict(zip("xyz", p.bbox())), {"x": 140, "y": 30, "z": 30})

# ------------------------------------------------------------------ mixed surfaces (sphere, torus, moved cylinder)
p = Part("spike_mixed_mm.step")
sph = p.face(GeomAbs_Sphere)
case(p, "fillet", [p.face_ref(sph)], {"radius": p.surf(sph).Sphere().Radius()}, {"radius": 15}, "sphere")
tor = p.face(GeomAbs_Torus)
case(p, "smart", [p.face_ref(tor)], {"radius": p.surf(tor).Torus().MinorRadius()}, {"radius": 4}, "torus tube")
rc = p.face(GeomAbs_Cylinder, lambda s: close(cyl_r(s), 6))
case(p, "hole", [p.face_ref(rc)], {"diameter": 2 * cyl_r(p.surf(rc)), "depth": p.axis_extent(rc)}, {"diameter": 12, "depth": 25}, "cylinder rotated 30 degrees and moved")
cap = p.face(GeomAbs_Plane, lambda s: s.Plane().Axis().Direction().Angle(cyl_axis(p.surf(rc)).Direction()) < 1e-6 or s.Plane().Axis().Direction().Angle(cyl_axis(p.surf(rc)).Direction()) > math.pi - 1e-6)
ang = math.degrees(p.surf(cap).Plane().Axis().Direction().Angle(cyl_axis(p.surf(rc)).Direction()))
case(p, "angle", [p.face_ref(rc), p.face_ref(cap)], {"angle": abs(90 - ang)}, {"angle": 90}, "moved cylinder's axis to its end face")

out = os.path.join(FILES, "expected", "measurements.json")
with open(out, "w") as f:
    json.dump({"source": "OpenCascade (OCP), tools/m4_measure_truth.py", "units": "mm, degrees", "cases": cases}, f, indent=1)
print(f"{len(cases)} cases -> {out}")
