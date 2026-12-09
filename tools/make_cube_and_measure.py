import base64, re, sys, zlib
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.gp import gp_Ax2, gp_Pnt, gp_Dir
from OCP.STEPControl import STEPControl_Writer, STEPControl_AsIs
from OCP.Interface import Interface_Static

# 50 mm cube with a 20 mm diameter through hole along Z
box = BRepPrimAPI_MakeBox(50.0, 50.0, 50.0).Shape()
cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(25, 25, -1), gp_Dir(0, 0, 1)), 10.0, 52.0).Shape()
part = BRepAlgoAPI_Cut(box, cyl).Shape()

for schema in ["AP214IS", "AP242DIS"]:
    Interface_Static.SetCVal_s("write.step.schema", schema)
    w = STEPControl_Writer()
    w.Transfer(part, STEPControl_AsIs)
    w.Write(f"cube_hole_{schema}.step")

def minify(text):
    # drop header comments/whitespace and renumber entity ids densely
    data = text.split("DATA;", 1)[1].split("ENDSEC;", 1)[0]
    ents = [e.strip() for e in data.split(";") if e.strip()]
    ids = {}
    for i, e in enumerate(ents, 1):
        ids[e.split("=", 1)[0].strip()] = f"#{i}"
    out = []
    for e in ents:
        e = re.sub(r"\s+", "", e) if "'" not in e else re.sub(r"\s+(?=(?:[^']*'[^']*')*[^']*$)", "", e)
        e = re.sub(r"#\d+", lambda m: ids.get(m.group(0), m.group(0)), e)
        out.append(e)
    head = text.split("DATA;", 1)[0]
    return head + "DATA;\n" + ";\n".join(out) + ";\nENDSEC;\nEND-ISO-10303-21;\n"

def deflate_raw(b):
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(b) + c.flush()

try:
    import brotli
except ImportError:
    brotli = None

for schema in ["AP214IS", "AP242DIS"]:
    raw = open(f"cube_hole_{schema}.step", "rb").read()
    mini = minify(raw.decode()).encode()
    for label, b in [("original", raw), ("minified", mini)]:
        d = deflate_raw(b)
        row = [schema, label, len(b), len(d), len(base64.urlsafe_b64encode(d).rstrip(b"="))]
        if brotli:
            br = brotli.compress(b, quality=11)
            row += [len(br), len(base64.urlsafe_b64encode(br).rstrip(b"="))]
        print(*row, sep="\t")
