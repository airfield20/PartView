/// <reference lib="webworker" />
/**
 * M0 geometry spike worker: candidate C (replicad-opencascadejs) reads a STEP file and reports
 * each B-rep face's exact surface. Cone and torus parameters are recovered exactly from surface
 * points, because this build of OpenCascade has no gp_Cone / gp_Torus bindings.
 */
// @ts-expect-error untyped ESM glue
import init from 'replicad-opencascadejs';

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3) => Math.sqrt(dot(a, a));

function circle3(p1: V3, p2: V3, p3: V3) {
  const a = sub(p1, p3), b = sub(p2, p3), axb = cross(a, b), d = 2 * dot(axb, axb);
  const c = add(p3, mul(cross(sub(mul(b, dot(a, a)), mul(a, dot(b, b))), axb), 1 / d));
  return { center: c, radius: norm(sub(p1, c)), normal: mul(axb, 1 / norm(axb)) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let oc: any = null;

async function start(wasmB64: string) {
  const t0 = performance.now();
  const bin = Uint8Array.from(atob(wasmB64), (c) => c.charCodeAt(0));
  const gz = new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip')));
  const wasmBinary = await gz.arrayBuffer();
  const t1 = performance.now();
  // This Emscripten build has no wasmBinary option; instantiateWasm lets us hand it the bytes.
  oc = await init({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      WebAssembly.instantiate(wasmBinary, imports).then((r) => done(r.instance));
      return {};
    },
  });
  const t2 = performance.now();
  return { decompressMs: Math.round(t1 - t0), instantiateMs: Math.round(t2 - t1), wasmBytes: wasmBinary.byteLength };
}

function analyze(bytes: ArrayBuffer) {
  const P = (p: { X(): number; Y(): number; Z(): number }): V3 => [p.X(), p.Y(), p.Z()];
  const T = oc.GeomAbs_SurfaceType;
  const names = new Map<unknown, string>([
    [T.GeomAbs_Plane, 'plane'], [T.GeomAbs_Cylinder, 'cylinder'], [T.GeomAbs_Cone, 'cone'], [T.GeomAbs_Sphere, 'sphere'],
    [T.GeomAbs_Torus, 'torus'], [T.GeomAbs_BSplineSurface, 'bspline'], [T.GeomAbs_BezierSurface, 'bezier'],
    [T.GeomAbs_SurfaceOfRevolution, 'revolution'], [T.GeomAbs_SurfaceOfExtrusion, 'extrusion'], [T.GeomAbs_OffsetSurface, 'offset'],
  ]);
  const t0 = performance.now();
  oc.FS.writeFile('/in.step', new Uint8Array(bytes));
  const rd = new oc.STEPControl_Reader();
  const status = rd.ReadFile('/in.step');
  rd.TransferRoots(new oc.Message_ProgressRange());
  const shape = rd.OneShape();
  const t1 = performance.now();
  const faces: { type: string; params: Record<string, unknown>; area: number; centroid: V3 }[] = [];
  const ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) {
    const f = oc.TopoDS.Face(ex.Current());
    const s = new oc.BRepAdaptor_Surface(f, true);
    const type = names.get(s.GetType()) ?? 'other';
    let params: Record<string, unknown> = {};
    const at = (u: number, v: number): V3 => P(s.Value(u, v));
    const ring = (v: number) => circle3(at(0, v), at((2 * Math.PI) / 3, v), at((4 * Math.PI) / 3, v));
    if (type === 'plane') { const p = s.Plane(); params = { origin: P(p.Location()), normal: P(p.Axis().Direction()) }; }
    if (type === 'cylinder') { const c = s.Cylinder(); params = { axisPoint: P(c.Location()), axisDir: P(c.Axis().Direction()), radius: c.Radius() }; }
    if (type === 'sphere') { const c = s.Sphere(); params = { center: P(c.Location()), radius: c.Radius() }; }
    if (type === 'cone') {
      const c1 = ring(s.FirstVParameter()), c2 = ring(s.LastVParameter());
      const axis = sub(c2.center, c1.center), h = norm(axis);
      params = {
        apex: add(c1.center, mul(axis, -c1.radius / (c2.radius - c1.radius))),
        axisDir: mul(axis, 1 / h),
        semiAngle: Math.atan(Math.abs(c2.radius - c1.radius) / h),
      };
    }
    if (type === 'torus') {
      const o = ring(0), i = ring(Math.PI);
      params = { center: o.center, axisDir: o.normal, majorRadius: (o.radius + i.radius) / 2, minorRadius: (o.radius - i.radius) / 2 };
    }
    const g = new oc.GProp_GProps();
    oc.BRepGProp.SurfaceProperties(f, g, false, false);
    faces.push({ type, params, area: g.Mass(), centroid: P(g.CentreOfMass()) });
    g.delete();
    s.delete();
  }
  const t2 = performance.now();
  rd.delete();
  return { status: String(status?.value ?? status), faces, readMs: Math.round(t1 - t0), queryMs: Math.round(t2 - t1), heapBytes: oc.wasmMemory?.buffer?.byteLength ?? 0 };
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, op } = ev.data;
  try {
    const value = op === 'start' ? await start(ev.data.wasmB64) : analyze(ev.data.bytes);
    (self as unknown as Worker).postMessage({ id, value });
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, error: String((e as Error)?.message ?? e) });
  }
};
