"""
Make the M9 sample prints for the flange test part from the model itself (OpenCascade hidden-line
removal), so the drawings match the 3D model exactly:
  flange_drawing.pdf  two pages (A3): top and front views with dimensions; isometric view and notes
  flange_drawing.dxf  top and front views at 1:1 in mm (layers VISIBLE, HIDDEN, DIMS, TEXT)
  flange_print.jpg    page 1 as a scanned-looking image (150 dpi)
Run with the OCP venv:  /home/claude/ocpenv/bin/python tools/m9_make_prints.py
"""
import math, os, subprocess, sys
from OCP.STEPControl import STEPControl_Reader
from OCP.HLRBRep import HLRBRep_Algo, HLRBRep_HLRToShape
from OCP.HLRAlgo import HLRAlgo_Projector
from OCP.gp import gp_Ax2, gp_Pnt, gp_Dir
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_EDGE
from OCP.TopoDS import TopoDS
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.GCPnts import GCPnts_QuasiUniformDeflection
from OCP.Bnd import Bnd_Box
from OCP.GeomAbs import GeomAbs_Line, GeomAbs_Circle
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepLib import BRepLib

ROOT = os.path.join(os.path.dirname(__file__), '..', 'test-files')
OUT = os.path.join(ROOT, 'prints')
os.makedirs(OUT, exist_ok=True)

r = STEPControl_Reader()
assert r.ReadFile(os.path.join(ROOT, 'flange_mm_AP242.step')) == 1
r.TransferRoots()
shape = r.OneShape()
bb = Bnd_Box(); BRepBndLib.Add_s(shape, bb)
mn, mx_ = bb.CornerMin(), bb.CornerMax()
x0, y0, z0, x1, y1, z1 = mn.X(), mn.Y(), mn.Z(), mx_.X(), mx_.Y(), mx_.Z()
print('bbox', [round(v, 3) for v in (x0, y0, z0, x1, y1, z1)])

def typed(s):
    """Edges as DXF-ready primitives: ('line', a, b), ('circle', c, r), ('arc', c, r, a0deg, a1deg), ('poly', pts)."""
    out = []
    if s is None or s.IsNull():
        return out
    BRepLib.BuildCurves3d_s(s)
    ex = TopExp_Explorer(s, TopAbs_EDGE)
    while ex.More():
        e = TopoDS.Edge(ex.Current())
        c = BRepAdaptor_Curve(e)
        t = c.GetType()
        p0, p1 = c.Value(c.FirstParameter()), c.Value(c.LastParameter())
        if t == GeomAbs_Line:
            out.append(('line', (p0.X(), p0.Y()), (p1.X(), p1.Y())))
        elif t == GeomAbs_Circle:
            ci = c.Circle(); ctr = ci.Location(); r = ci.Radius()
            if abs(c.LastParameter() - c.FirstParameter() - 2 * math.pi) < 1e-6:
                out.append(('circle', (ctr.X(), ctr.Y()), r))
            else:
                a0 = math.degrees(math.atan2(p0.Y() - ctr.Y(), p0.X() - ctr.X()))
                a1 = math.degrees(math.atan2(p1.Y() - ctr.Y(), p1.X() - ctr.X()))
                # The arc runs counter-clockwise in the view when the circle's axis points at the viewer.
                if ci.Axis().Direction().Z() < 0:
                    a0, a1 = a1, a0
                out.append(('arc', (ctr.X(), ctr.Y()), r, a0, a1))
        else:
            d = GCPnts_QuasiUniformDeflection(c, 0.01)
            if d.IsDone():
                out.append(('poly', [(d.Value(i).X(), d.Value(i).Y()) for i in range(1, d.NbPoints() + 1)]))
        ex.Next()
    return out

def polylines(s):
    out = []
    if s is None or s.IsNull():
        return out
    BRepLib.BuildCurves3d_s(s)
    ex = TopExp_Explorer(s, TopAbs_EDGE)
    while ex.More():
        e = TopoDS.Edge(ex.Current())
        c = BRepAdaptor_Curve(e)
        d = GCPnts_QuasiUniformDeflection(c, 0.01)
        if d.IsDone() and d.NbPoints() >= 2:
            out.append([(d.Value(i).X(), d.Value(i).Y()) for i in range(1, d.NbPoints() + 1)])
        ex.Next()
    return out

def project(direction, xdir):
    algo = HLRBRep_Algo()
    algo.Add(shape)
    ax = gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(*direction), gp_Dir(*xdir))
    algo.Projector(HLRAlgo_Projector(ax))
    algo.Update(); algo.Hide()
    h = HLRBRep_HLRToShape(algo)
    vis = polylines(h.VCompound()) + polylines(h.OutLineVCompound()) + polylines(h.Rg1LineVCompound())
    hid = polylines(h.HCompound()) + polylines(h.OutLineHCompound())
    tv = typed(h.VCompound()) + typed(h.OutLineVCompound()) + typed(h.Rg1LineVCompound())
    th = typed(h.HCompound()) + typed(h.OutLineHCompound())
    TYPED[tuple(direction)] = (tv, th)
    return vis, hid

TYPED = {}
views = {
    'TOP': project((0, 0, 1), (1, 0, 0)),
    'FRONT': project((0, -1, 0), (1, 0, 0)),
    'ISO': project((1, -1, 1), (1, 1, 0)),
}

def extent(vis):
    xs = [p[0] for pl in vis for p in pl]; ys = [p[1] for pl in vis for p in pl]
    return min(xs), min(ys), max(xs), max(ys)

for k, (v, h) in views.items():
    print(k, 'visible', len(v), 'hidden', len(h), 'extent', [round(a, 2) for a in extent(v)])

# ---- DXF (1:1 mm) ----
import ezdxf
doc = ezdxf.new('R2010', setup=True)
doc.units = ezdxf.units.MM
doc.header['$INSUNITS'] = 4
doc.layers.add('VISIBLE', color=7, lineweight=50)
doc.layers.add('HIDDEN', color=8, linetype='DASHED', lineweight=25)
doc.layers.add('DIMS', color=1)
doc.layers.add('TEXT', color=7)
msp = doc.modelspace()
W = x1 - x0
gap = 30
placements = {'TOP': (0, 0), 'FRONT': (0, -(y1 - y0) / 2 - gap - (z1 - z0) / 2)}
DIRS = {'TOP': (0, 0, 1), 'FRONT': (0, -1, 0)}
def put(prim, ox, oy, attrs):
    k = prim[0]
    if k == 'line':
        msp.add_line((prim[1][0] + ox, prim[1][1] + oy), (prim[2][0] + ox, prim[2][1] + oy), dxfattribs=attrs)
    elif k == 'circle':
        msp.add_circle((prim[1][0] + ox, prim[1][1] + oy), prim[2], dxfattribs=attrs)
    elif k == 'arc':
        msp.add_arc((prim[1][0] + ox, prim[1][1] + oy), prim[2], prim[3], prim[4], dxfattribs=attrs)
    else:
        msp.add_lwpolyline([(x + ox, y + oy) for x, y in prim[1]], dxfattribs=attrs)
seen = set()
for k, (ox, oy) in placements.items():
    tv, th = TYPED[DIRS[k]]
    for prim in tv:
        put(prim, ox, oy, {'layer': 'VISIBLE'})
    for prim in th:
        put(prim, ox, oy, {'layer': 'HIDDEN', 'linetype': 'DASHED'})
    ex = extent(views[k][0])
    msp.add_text(f'{k} VIEW', height=4, dxfattribs={'layer': 'TEXT'}).set_placement((ex[0] + ox, ex[1] + oy - 10))
DIMOV = {'dimtxt': 4, 'dimasz': 3, 'dimlfac': 1, 'dimtsz': 0, 'dimexe': 2, 'dimexo': 1.5, 'dimgap': 1, 'dimdec': 1, 'dimclrd': 5, 'dimclre': 5, 'dimclrt': 5}
tex = extent(views['TOP'][0])
d = msp.add_linear_dim(base=(0, tex[3] + 12), p1=(tex[0], 0), p2=(tex[2], 0), dimstyle='EZDXF', override=DIMOV, dxfattribs={'layer': 'DIMS'})
d.render()
fv = extent(views['FRONT'][0]); fo = placements['FRONT'][1]
d = msp.add_linear_dim(base=(fv[2] + 12, 0), p1=(fv[2], fv[1] + fo), p2=(fv[2], fv[3] + fo), angle=90, dimstyle='EZDXF', override=DIMOV, dxfattribs={'layer': 'DIMS'})
d.render()
msp.add_text('FLANGE  -  flange_mm_AP242  -  UNITS: mm  -  SCALE 1:1', height=5, dxfattribs={'layer': 'TEXT'}).set_placement((tex[0], fv[1] + fo - 30))
doc.saveas(os.path.join(OUT, 'flange_drawing.dxf'))

# ---- PDF (A3 landscape, 2 pages) ----
from reportlab.lib.pagesizes import A3, landscape
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm as MM
PW, PH = landscape(A3)
pdf = canvas.Canvas(os.path.join(OUT, 'flange_drawing.pdf'), pagesize=(PW, PH))
pdf.setTitle('Flange drawing'); pdf.setAuthor('CAD Share Viewer test files')

def frame(title, sheet):
    pdf.setLineWidth(1.2); pdf.rect(10 * MM, 10 * MM, PW - 20 * MM, PH - 20 * MM)
    tb_w, tb_h = 170 * MM, 32 * MM
    bx, by = PW - 10 * MM - tb_w, 10 * MM
    pdf.rect(bx, by, tb_w, tb_h)
    pdf.line(bx, by + 16 * MM, bx + tb_w, by + 16 * MM); pdf.line(bx + 110 * MM, by, bx + 110 * MM, by + tb_h)
    pdf.setFont('Helvetica-Bold', 14); pdf.drawString(bx + 4 * MM, by + 21 * MM, 'FLANGE  -  6 x Ø8 CSK')
    pdf.setFont('Helvetica', 9)
    pdf.drawString(bx + 4 * MM, by + 10 * MM, 'MATERIAL: 6061-T6 AL     FINISH: CLEAR ANODIZE')
    pdf.drawString(bx + 4 * MM, by + 4 * MM, 'UNLESS NOTED: X.X ±0.2   X.XX ±0.05   ANGLES ±0.5°')
    pdf.drawString(bx + 113 * MM, by + 21 * MM, 'DWG: FL-0242   REV B')
    pdf.drawString(bx + 113 * MM, by + 10 * MM, f'SCALE {title}   UNITS mm')
    pdf.drawString(bx + 113 * MM, by + 4 * MM, f'SHEET {sheet} OF 2')

def draw_view(k, cx, cy, s, label):
    vis, hid = views[k]
    ex = extent(vis); mx = (ex[0] + ex[2]) / 2; my = (ex[1] + ex[3]) / 2
    T = lambda p: (cx + (p[0] - mx) * s * MM, cy + (p[1] - my) * s * MM)
    pdf.setDash(4, 3); pdf.setLineWidth(0.5); pdf.setStrokeGray(0.35)
    for pl in hid:
        pth = pdf.beginPath(); pth.moveTo(*T(pl[0])); [pth.lineTo(*T(p)) for p in pl[1:]]; pdf.drawPath(pth)
    pdf.setDash(); pdf.setLineWidth(1.1); pdf.setStrokeGray(0)
    for pl in vis:
        pth = pdf.beginPath(); pth.moveTo(*T(pl[0])); [pth.lineTo(*T(p)) for p in pl[1:]]; pdf.drawPath(pth)
    pdf.setFont('Helvetica-Bold', 11)
    pdf.drawCentredString(cx, cy - (ex[3] - ex[1]) / 2 * s * MM - 12 * MM, label)
    return T, ex

def hdim(T, a, b, y, text, off):
    (ax, ay), (bx_, _) = T(a), T(b)
    yy = T((0, y))[1] + off
    pdf.setLineWidth(0.4); pdf.setStrokeColorRGB(0.1, 0.25, 0.6); pdf.setFillColorRGB(0.1, 0.25, 0.6)
    pdf.line(ax, ay, ax, yy + 2 * MM); pdf.line(bx_, ay, bx_, yy + 2 * MM); pdf.line(ax, yy, bx_, yy)
    for x, dx in ((ax, 1), (bx_, -1)):
        p = pdf.beginPath(); p.moveTo(x, yy); p.lineTo(x + dx * 3 * MM, yy + 1 * MM); p.lineTo(x + dx * 3 * MM, yy - 1 * MM); p.close(); pdf.drawPath(p, fill=1, stroke=0)
    pdf.setFont('Helvetica', 11); pdf.drawCentredString((ax + bx_) / 2, yy + 1.5 * MM, text)
    pdf.setStrokeGray(0); pdf.setFillGray(0)

s = 1.6
frame('1.6:1', 1)
T, ex = draw_view('TOP', PW * 0.32, PH * 0.56, s, 'TOP VIEW')
hdim(T, (ex[0], ex[3]), (ex[2], ex[3]), ex[3], f'Ø{ex[2]-ex[0]:.1f}', 10 * MM)
T2, ex2 = draw_view('FRONT', PW * 0.72, PH * 0.62, s, 'FRONT VIEW')
hdim(T2, (ex2[0], ex2[3]), (ex2[2], ex2[3]), ex2[3], f'{ex2[2]-ex2[0]:.1f}', 10 * MM)
pdf.setFont('Helvetica', 10)
pdf.drawString(PW * 0.62, PH * 0.38, f'OVERALL HEIGHT {ex2[3]-ex2[1]:.1f}')
pdf.drawString(PW * 0.62, PH * 0.38 - 14, '6 x Ø8 THRU, CSK 90° x Ø12 (EQ SP)')
pdf.drawString(PW * 0.62, PH * 0.38 - 28, 'BREAK ALL SHARP EDGES 0.2 MAX')
pdf.showPage()
frame('1:1', 2)
draw_view('ISO', PW * 0.32, PH * 0.55, 1.6, 'ISOMETRIC VIEW (REFERENCE)')
pdf.setFont('Helvetica-Bold', 13); pdf.drawString(PW * 0.6, PH * 0.78, 'NOTES')
pdf.setFont('Helvetica', 11)
notes = ['1. DEBURR ALL HOLES BOTH SIDES.', '2. COUNTERSINKS ON TOP FACE ONLY.', '3. FLATNESS OF BOTTOM FACE 0.05.',
         '4. INSPECT HOLE POSITIONS ON CMM, REPORT FIRST ARTICLE.', '5. PART MARK "FL-0242 B" WITH 3 mm CHARACTERS.']
for i, n in enumerate(notes):
    pdf.drawString(PW * 0.6, PH * 0.78 - (i + 1) * 20, n)
pdf.showPage(); pdf.save()

subprocess.run(['pdftoppm', '-f', '1', '-l', '1', '-r', '150', '-jpeg', '-jpegopt', 'quality=82', '-singlefile',
                os.path.join(OUT, 'flange_drawing.pdf'), os.path.join(OUT, 'flange_print')], check=True)
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)))
