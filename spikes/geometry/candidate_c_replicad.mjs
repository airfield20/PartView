/**
 * Candidate C: replicad-opencascadejs (OpenCascade compiled to WASM with a broad API).
 * Reads STEP with STEPControl_Reader and queries each face with BRepAdaptor_Surface.
 */
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CORPUS, gt, score } from './corpus.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const require = createRequire(import.meta.url);
const pkgDir = '/home/claude/spike/node_modules/replicad-opencascadejs/dist/';
const t0 = performance.now();
const { default: init } = await import(pkgDir + 'replicad_single.js');
const oc = await init({ wasmBinary: readFileSync(pkgDir + 'replicad_single.wasm') });
const initMs = performance.now() - t0;

const P = (p) => [p.X(), p.Y(), p.Z()];
const T = oc.GeomAbs_SurfaceType;
const typeName = (t) =>
  t === T.GeomAbs_Plane ? 'plane' : t === T.GeomAbs_Cylinder ? 'cylinder' : t === T.GeomAbs_Cone ? 'cone' : t === T.GeomAbs_Sphere ? 'sphere' : t === T.GeomAbs_Torus ? 'torus' : t === T.GeomAbs_BSplineSurface ? 'bspline' : t === T.GeomAbs_BezierSurface ? 'bezier' : t === T.GeomAbs_SurfaceOfRevolution ? 'revolution' : 'other';

function params(s, type) {
  if (type === 'plane') { const p = s.Plane(); return { origin: P(p.Location()), normal: P(p.Axis().Direction()) }; }
  if (type === 'cylinder') { const c = s.Cylinder(); return { axisPoint: P(c.Location()), axisDir: P(c.Axis().Direction()), radius: c.Radius() }; }
  if (type === 'cone') { const c = s.Cone(); return { apex: P(c.Apex()), axisDir: P(c.Axis().Direction()), semiAngle: c.SemiAngle(), refRadius: c.RefRadius() }; }
  if (type === 'sphere') { const c = s.Sphere(); return { center: P(c.Location()), radius: c.Radius() }; }
  if (type === 'torus') { const c = s.Torus(); return { center: P(c.Location()), axisDir: P(c.Axis().Direction()), majorRadius: c.MajorRadius(), minorRadius: c.MinorRadius() }; }
  return {};
}

const rows = [];
const unbound = new Set();
for (const name of CORPUS) {
  const bytes = readFileSync(`${ROOT}/test-files/${name}.step`);
  const t1 = performance.now();
  oc.FS.writeFile('/in.step', bytes);
  const reader = new oc.STEPControl_Reader();
  reader.ReadFile('/in.step');
  reader.TransferRoots(new oc.Message_ProgressRange());
  const shape = reader.OneShape();
  const readMs = performance.now() - t1;
  const t2 = performance.now();
  const faces = [];
  const ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const f = oc.TopoDS.Face(ex.Current());
    const s = new oc.BRepAdaptor_Surface(f, true);
    const type = typeName(s.GetType());
    let prm = {};
    try {
      prm = params(s, type);
    } catch (e) {
      unbound.add(`${type}: ${String(e.message).split(':').slice(-1)[0].trim()}`);
    }
    faces.push({ type, params: prm });
    s.delete();
  }
  const queryMs = performance.now() - t2;
  // Display mesh with the same library, to see whether one WASM could do both jobs.
  const t3 = performance.now();
  const mesh = new oc.BRepMesh_IncrementalMesh(shape, 0.1, false, 0.5, false);
  mesh.delete();
  const meshMs = performance.now() - t3;
  const s = score(gt(ROOT, name), faces, faces.map((_, i) => i));
  rows.push({ name, ...s, readMs: Math.round(readMs), queryMs: Math.round(queryMs * 10) / 10, meshMs: Math.round(meshMs) });
  reader.delete();
}
console.log(JSON.stringify({ unbound: [...unbound], candidate: 'C replicad-opencascadejs 1.2.1 (single)', wasmBytes: statSync(pkgDir + 'replicad_single.wasm').size, initMs: Math.round(initMs), rows }, null, 1));
