"""
Coloured STEP test parts, and colour ground truth read back with OpenCascade's colour-aware
reader (STEPCAFControl / XCAF), for checking the app's own STEP colour reader.

Writes into test-files/:
  colored_block_AP214.step   block with a hole: blue body, red top face, green hole
  two_bodies_AP242.step      two solids with different body colours (orange box, purple cylinder)
and test-files/expected/<name>.colors.json: per face, in OpenCascade face order, [r, g, b] (0..1) or null.

Also: python tools/make_color_parts.py --truth <step folder> <output folder>
writes <name>.colors.json for any STEP files (used for the real-world check).
"""
import glob, json, os, sys
from OCP.STEPControl import STEPControl_Writer, STEPControl_AsIs, STEPControl_Reader
from OCP.STEPCAFControl import STEPCAFControl_Writer, STEPCAFControl_Reader
from OCP.Interface import Interface_Static
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool, XCAFDoc_ColorType
from OCP.Quantity import Quantity_Color, Quantity_TypeOfColor
from OCP.TopoDS import TopoDS_Shape
try:
    from OCP.collections import Sequence_TDF_Label as TDF_LabelSequence  # OCP 8
except ImportError:
    from OCP.TDF import TDF_LabelSequence
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_SOLID, TopAbs_SHELL
from OCP.TopoDS import TopoDS, TopoDS_Compound
from OCP.BRep import BRep_Builder
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Plane, GeomAbs_Cylinder
from OCP.gp import gp_Ax2, gp_Pnt, gp_Dir

STEPControl_Writer()
HERE = os.path.dirname(os.path.abspath(__file__))
FILES = os.path.join(HERE, "..", "test-files")
EXP = os.path.join(FILES, "expected")

RGB = Quantity_TypeOfColor.Quantity_TOC_RGB if hasattr(Quantity_TypeOfColor, "Quantity_TOC_RGB") else Quantity_TypeOfColor.Quantity_TOC_sRGB
SURF = XCAFDoc_ColorType.XCAFDoc_ColorSurf
GEN = XCAFDoc_ColorType.XCAFDoc_ColorGen


def tools(doc):
    st = getattr(XCAFDoc_DocumentTool, "ShapeTool_s", None) or XCAFDoc_DocumentTool.ShapeTool
    ct = getattr(XCAFDoc_DocumentTool, "ColorTool_s", None) or XCAFDoc_DocumentTool.ColorTool
    return st(doc.Main()), ct(doc.Main())


def color(r, g, b):
    # Linear RGB: what STEP COLOUR_RGB stores.
    return Quantity_Color(r, g, b, Quantity_TypeOfColor.Quantity_TOC_RGB)


def faces_of(shape):
    out, ex = [], TopExp_Explorer(shape, TopAbs_FACE)
    while ex.More():
        out.append(TopoDS.Face(ex.Current()))
        ex.Next()
    return out


def write_colored(name, entries, schema="AP214IS"):
    """entries: list of (shape, body_rgb, {face_predicate: rgb})."""
    doc = TDocStd_Document(TCollection_ExtendedString("XmlOcaf"))
    st, ct = tools(doc)
    for shape, body, face_colors in entries:
        lab = st.AddShape(shape, False)
        if body:
            ct.SetColor(lab, color(*body), SURF)
        for f in faces_of(shape):
            for pred, rgb in face_colors.items():
                if pred(f):
                    sub = st.AddSubShape(lab, f)
                    ct.SetColor(sub, color(*rgb), SURF)
    Interface_Static.SetCVal_s("write.step.unit", "MM")
    Interface_Static.SetCVal_s("write.step.schema", schema)
    w = STEPCAFControl_Writer()
    w.SetColorMode(True)
    w.Transfer(doc, STEPControl_AsIs)
    w.Write(os.path.join(FILES, name))


def face_colors_truth(path):
    """Per-face surface colour, in the face order of the plain STEP reader the app mirrors."""
    rd = STEPCAFControl_Reader()
    rd.SetColorMode(True)
    assert rd.ReadFile(path) == 1
    doc = TDocStd_Document(TCollection_ExtendedString("XmlOcaf"))
    rd.Transfer(doc)
    st, ct = tools(doc)

    def get(shape):
        c = Quantity_Color()
        for t in (SURF, GEN):
            if ct.GetColor(shape, t, c):
                return [round(c.Red(), 4), round(c.Green(), 4), round(c.Blue(), 4)]
        return None

    plain = STEPControl_Reader()
    plain.ReadFile(path)
    plain.TransferRoots()
    root = plain.OneShape()
    labels = TDF_LabelSequence()
    st.GetFreeShapes(labels)
    xroots = []
    for i in range(labels.Length() if hasattr(labels, 'Length') else len(labels)):
        lab = labels.Value(i + 1) if hasattr(labels, 'Value') else labels[i]
        sh = TopoDS_Shape()
        st.GetShape_s(lab, sh)
        xroots.append(sh)
    # Colours live on the XCAF shapes. Walk them in the same order the plain reader's OneShape() uses
    # (free shapes in sequence), take each face's own colour, else its solid's or shell's, else the root's.
    from OCP.GProp import GProp_GProps
    from OCP.BRepGProp import BRepGProp
    def area(f):
        g = GProp_GProps()
        BRepGProp.SurfaceProperties_s(f, g)
        return g.Mass()
    xcols = []
    for r in xroots:
        parents = {}
        for ptype in (TopAbs_SOLID, TopAbs_SHELL):
            ex = TopExp_Explorer(r, ptype)
            while ex.More():
                body = ex.Current()
                bc = get(body)
                for f in faces_of(body):
                    parents.setdefault(f.TShape().__hash__(), bc)
                ex.Next()
        rc = get(r)
        for f in faces_of(r):
            xcols.append((area(f), get(f) or parents.get(f.TShape().__hash__()) or rc))
    plain_faces = faces_of(root)
    if len(plain_faces) != len(xcols):
        raise RuntimeError(f"face count differs: plain {len(plain_faces)} vs XCAF {len(xcols)}")
    for i, f in enumerate(plain_faces):
        if abs(area(f) - xcols[i][0]) > 1e-6 * max(1.0, area(f)):
            raise RuntimeError(f"face {i}: order differs between readers")
    return [c for _, c in xcols]


def write_truth(path, out_dir):
    name = os.path.splitext(os.path.basename(path))[0]
    cols = face_colors_truth(path)
    json.dump({"file": os.path.basename(path), "source": "OpenCascade STEPCAFControl (XCAF), surface colour per face", "faces": cols},
              open(os.path.join(out_dir, name + ".colors.json"), "w"))
    n = sum(1 for c in cols if c)
    print(f"{os.path.basename(path):44s} {len(cols):5d} faces, {n:5d} coloured, {len({tuple(c) for c in cols if c})} colours", flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--truth":
        for p in sorted(glob.glob(os.path.join(sys.argv[2], "*.st*p"))):
            try:
                write_truth(p, sys.argv[3])
            except Exception as e:
                print(os.path.basename(p), "FAILED", e)
        sys.exit(0)

    block = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(60, 40, 20).Shape(), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp_Dir(0, 0, 1)), 8, 22).Shape()).Shape()

    def is_top(f):
        s = BRepAdaptor_Surface(f)
        return s.GetType() == GeomAbs_Plane and abs(s.Plane().Location().Z() - 20) < 1e-6 and abs(abs(s.Plane().Axis().Direction().Z()) - 1) < 1e-9

    def is_cyl(f):
        return BRepAdaptor_Surface(f).GetType() == GeomAbs_Cylinder

    write_colored("colored_block_AP214.step", [(block, (0.27, 0.45, 0.70), {is_top: (0.85, 0.20, 0.20), is_cyl: (0.20, 0.70, 0.30)})])
    box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), 40, 30, 10).Shape()
    cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(70, 15, 0), gp_Dir(0, 0, 1)), 12, 30).Shape()
    write_colored("two_bodies_AP242.step", [(box, (0.95, 0.55, 0.10), {}), (cyl, (0.55, 0.30, 0.75), {})], "AP242DIS")
    for n in ("colored_block_AP214.step", "two_bodies_AP242.step"):
        write_truth(os.path.join(FILES, n), EXP)
