"""
A nested STEP assembly for testing moving an assembly's zero (src/zero/stepShift.ts shiftAssembly).

Writes test-files/nested_assembly_mm.step (AP214, mm):
  top level
    plate          a 100 x 60 x 8 plate with a hole, placed at (10, 20, 0)
    pin            a pin (D6 x 30), placed at (30, 40, 8)
    pin            the same pin again, placed turned 90 degrees about Z at (70, 40, 8)
    bracket (sub-assembly), placed at (120, 0, 0), turned 90 degrees about X
      block        a 20 x 20 x 40 block
      pin          the same pin, a third time, at (10, 10, 40)
The pin is stored once and placed three times, once inside the sub-assembly.

Needs OCP: pip install cadquery-ocp
"""
import os
from OCP.STEPCAFControl import STEPCAFControl_Writer
from OCP.STEPControl import STEPControl_AsIs
from OCP.Interface import Interface_Static
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.TDataStd import TDataStd_Name
from OCP.TopLoc import TopLoc_Location
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.gp import gp_Trsf, gp_Vec, gp_Ax1, gp_Ax2, gp_Pnt, gp_Dir
import math

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "test-files", "nested_assembly_mm.step")


def place(x, y, z, axis=None, deg=0.0):
    t = gp_Trsf()
    if axis:
        t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(*axis)), math.radians(deg))
    m = gp_Trsf()
    m.SetTranslation(gp_Vec(x, y, z))
    return TopLoc_Location(m.Multiplied(t))


def name(label, text):
    TDataStd_Name.Set_s(label, TCollection_ExtendedString(text))


doc = TDocStd_Document(TCollection_ExtendedString("XmlOcaf"))
shapes = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())

plate = BRepAlgoAPI_Cut(
    BRepPrimAPI_MakeBox(100, 60, 8).Shape(),
    BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(50, 30, -1), gp_Dir(0, 0, 1)), 10, 10).Shape(),
).Shape()
pin = BRepPrimAPI_MakeCylinder(3, 30).Shape()
block = BRepPrimAPI_MakeBox(20, 20, 40).Shape()

top = shapes.NewShape(); name(top, "top level")
bracket = shapes.NewShape(); name(bracket, "bracket")
plate_l = shapes.AddShape(plate, False); name(plate_l, "plate")
pin_l = shapes.AddShape(pin, False); name(pin_l, "pin")
block_l = shapes.AddShape(block, False); name(block_l, "block")

shapes.AddComponent(bracket, block_l, TopLoc_Location())
shapes.AddComponent(bracket, pin_l, place(10, 10, 40))
shapes.AddComponent(top, plate_l, place(10, 20, 0))
shapes.AddComponent(top, pin_l, place(30, 40, 8))
shapes.AddComponent(top, pin_l, place(70, 40, 8, (0, 0, 1), 90))
shapes.AddComponent(top, bracket, place(120, 0, 0, (1, 0, 0), 90))
shapes.UpdateAssemblies()

Interface_Static.SetCVal_s("write.step.schema", "AP214IS")
Interface_Static.SetCVal_s("write.step.unit", "MM")
w = STEPCAFControl_Writer()
w.Transfer(doc, STEPControl_AsIs)
assert int(w.Write(OUT)) == 1
print("wrote", os.path.relpath(OUT))
