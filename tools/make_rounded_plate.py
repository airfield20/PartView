"""Test part for sharp corners: a 60 × 40 × 10 mm plate, its 4 vertical edges rounded R5. The sharp
corners are the box corners, (±30, ±20). Run with the OCP venv."""
import math, os
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox
from OCP.BRepFilletAPI import BRepFilletAPI_MakeFillet
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_EDGE
from OCP.TopoDS import TopoDS
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.GeomAbs import GeomAbs_Line
from OCP.gp import gp_Pnt
from OCP.STEPControl import STEPControl_Writer, STEPControl_AsIs
from OCP.Interface import Interface_Static

box = BRepPrimAPI_MakeBox(gp_Pnt(-30, -20, 0), 60, 40, 10).Shape()
mk = BRepFilletAPI_MakeFillet(box)
ex = TopExp_Explorer(box, TopAbs_EDGE)
seen = set()
while ex.More():
    e = TopoDS.Edge(ex.Current())
    c = BRepAdaptor_Curve(e)
    p0, p1 = c.Value(c.FirstParameter()), c.Value(c.LastParameter())
    if c.GetType() == GeomAbs_Line and abs(p0.X() - p1.X()) < 1e-9 and abs(p0.Y() - p1.Y()) < 1e-9:
        key = (round(p0.X(), 6), round(p0.Y(), 6))
        if key not in seen:
            seen.add(key)
            mk.Add(5.0, e)
    ex.Next()
shape = mk.Shape()
Interface_Static.SetCVal_s('write.step.unit', 'MM')
Interface_Static.SetCVal_s('write.step.schema', 'AP242DIS')
w = STEPControl_Writer()
w.Transfer(shape, STEPControl_AsIs)
out = os.path.join(os.path.dirname(__file__), '..', 'test-files', 'measure', 'rounded_plate_mm.step')
w.Write(out)
print('wrote', out, os.path.getsize(out))
