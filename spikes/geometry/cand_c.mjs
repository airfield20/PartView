/** Candidate C as a module: replicad-opencascadejs, STEPControl_Reader + BRepAdaptor_Surface per face. */
import { readFileSync } from 'node:fs';
const dir = '/home/claude/spike/node_modules/replicad-opencascadejs/dist/';
let oc;
export const name = 'C: replicad-opencascadejs';
const P = (p) => [p.X(), p.Y(), p.Z()];
const sub = (a, b) => a.map((v, k) => v - b[k]);
const add = (a, b) => a.map((v, k) => v + b[k]);
const mul = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));
/** Exact circle through three points: centre, radius, unit normal. */
function circle3(p1, p2, p3) {
  const a = sub(p1, p3), b = sub(p2, p3), axb = cross(a, b), d = 2 * dot(axb, axb);
  const c = add(p3, mul(cross(sub(mul(b, dot(a, a)), mul(a, dot(b, b))), axb), 1 / d));
  return { center: c, radius: norm(sub(p1, c)), normal: mul(axb, 1 / norm(axb)) };
}
/** Workaround for this build lacking gp_Cone/gp_Torus: evaluate exact surface points and solve. */
function coneFromPoints(s) {
  const v1 = s.FirstVParameter(), v2 = s.LastVParameter();
  const at = (u, v) => P(s.Value(u, v));
  const ring = (v) => circle3(at(0, v), at((2 * Math.PI) / 3, v), at((4 * Math.PI) / 3, v));
  const c1 = ring(v1), c2 = ring(v2);
  const axis = sub(c2.center, c1.center), h = norm(axis), dir = mul(axis, 1 / h);
  const semiAngle = Math.atan(Math.abs(c2.radius - c1.radius) / h);
  const apex = add(c1.center, mul(axis, -c1.radius / (c2.radius - c1.radius)));
  return { apex, axisDir: dir, semiAngle };
}
function torusFromPoints(s) {
  const at = (u, v) => P(s.Value(u, v));
  const ring = (v) => circle3(at(0, v), at((2 * Math.PI) / 3, v), at((4 * Math.PI) / 3, v));
  const outer = ring(0), inner = ring(Math.PI);
  return { center: outer.center, axisDir: outer.normal, majorRadius: (outer.radius + inner.radius) / 2, minorRadius: (outer.radius - inner.radius) / 2 };
}
export async function extract(bytes) {
  if (!oc) { const { default: init } = await import(dir + 'replicad_single.js'); oc = await init({ wasmBinary: readFileSync(dir + 'replicad_single.wasm') }); }
  const T = oc.GeomAbs_SurfaceType;
  const names = new Map([[T.GeomAbs_Plane, 'plane'], [T.GeomAbs_Cylinder, 'cylinder'], [T.GeomAbs_Cone, 'cone'], [T.GeomAbs_Sphere, 'sphere'], [T.GeomAbs_Torus, 'torus'], [T.GeomAbs_BSplineSurface, 'bspline'], [T.GeomAbs_BezierSurface, 'bezier'], [T.GeomAbs_SurfaceOfRevolution, 'revolution'], [T.GeomAbs_SurfaceOfExtrusion, 'extrusion'], [T.GeomAbs_OffsetSurface, 'offset']]);
  oc.FS.writeFile('/in.step', bytes);
  const rd = new oc.STEPControl_Reader();
  rd.ReadFile('/in.step');
  rd.TransferRoots(new oc.Message_ProgressRange());
  const shape = rd.OneShape();
  const faces = []; let missing = 0;
  const seen = [];
  const ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const f = oc.TopoDS.Face(ex.Current());
    if (seen.some((x) => x.IsSame(f))) continue;
    seen.push(f);
    const s = new oc.BRepAdaptor_Surface(f, true);
    const type = names.get(s.GetType()) ?? 'other';
    let params = {};
    try {
      if (type === 'plane') { const p = s.Plane(); params = { origin: P(p.Location()), normal: P(p.Axis().Direction()) }; }
      if (type === 'cylinder') { const c = s.Cylinder(); params = { axisPoint: P(c.Location()), axisDir: P(c.Axis().Direction()), radius: c.Radius() }; }
      if (type === 'sphere') { const c = s.Sphere(); params = { center: P(c.Location()), radius: c.Radius() }; }
      if (type === 'cone') params = coneFromPoints(s);
      if (type === 'torus') params = torusFromPoints(s);
    } catch { missing++; }
    const g = new oc.GProp_GProps();
    oc.BRepGProp.SurfaceProperties(f, g, false, false);
    faces.push({ type, params, area: g.Mass(), centroid: P(g.CentreOfMass()) });
    g.delete(); s.delete();
  }
  rd.delete();
  return { faces, meta: { missingTypes: missing } };
}
