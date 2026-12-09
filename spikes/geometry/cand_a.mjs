/** Candidate A as a module: occt-import-js mesh faces + STEP surface reader, joined by order with a geometric check, then a geometric search fallback. */
import { createRequire } from 'node:module';
import { readFaces, distanceToSurface } from './stepSurfaces.mjs';
const require = createRequire(import.meta.url);
const ROOT = new URL('../..', import.meta.url).pathname;
let occt;
export const name = 'A: occt-import-js + STEP surface reader';

function meshFaces(r) {
  const out = [];
  for (const m of r.meshes ?? []) {
    const P = m.attributes.position.array, I = m.index.array;
    for (const f of m.brep_faces) {
      const verts = new Set(); let area = 0; const c = [0, 0, 0];
      for (let t = f.first; t <= f.last; t++) {
        const ids = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
        ids.forEach((x) => verts.add(x));
        const [A, B, D] = ids.map((x) => [P[x * 3], P[x * 3 + 1], P[x * 3 + 2]]);
        const u = B.map((v, k) => v - A[k]), v = D.map((x, k) => x - A[k]);
        const ar = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
        area += ar; for (let k = 0; k < 3; k++) c[k] += ((A[k] + B[k] + D[k]) / 3) * ar;
      }
      out.push({ area, centroid: area ? c.map((v) => v / area) : [0, 0, 0], points: [...verts].map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]) });
    }
  }
  return out;
}

const fit = (s, pts) => { let d = 0; for (const p of pts) { const x = distanceToSurface(s, p); if (Number.isNaN(x)) return NaN; if (x > d) d = x; } return d; };

export async function extract(bytes) {
  occt ??= await require(ROOT + '/node_modules/occt-import-js')();
  const t0 = performance.now();
  const step = readFaces(bytes.toString('latin1'));
  const readerMs = performance.now() - t0;
  const r = occt.ReadStepFile(new Uint8Array(bytes), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
  const mesh = meshFaces(r);
  const TOL = 1e-3;
  let byOrder = 0, bySearch = 0, unverified = 0, failed = 0;
  const faces = mesh.map((m, i) => {
    const s = step.faces[i];
    const d = s ? fit(s, m.points) : Infinity;
    if (s && d <= TOL) { byOrder++; return { type: s.type, params: s.params, area: m.area, centroid: m.centroid, how: 'order' }; }
    if (s && Number.isNaN(d)) { unverified++; return { type: s.type, params: s.params, area: m.area, centroid: m.centroid, how: 'order-unverified' }; }
    // Fallback: the analytic face whose surface the mesh vertices lie on.
    let best = null, bestD = Infinity;
    for (const c of step.faces) { const x = fit(c, m.points); if (x < bestD) { bestD = x; best = c; } }
    if (best && bestD <= TOL) { bySearch++; return { type: best.type, params: best.params, area: m.area, centroid: m.centroid, how: 'search' }; }
    failed++;
    return { type: 'unresolved', params: {}, area: m.area, centroid: m.centroid, how: 'failed' };
  });
  return { faces, meta: { stepFaces: step.faces.length, meshFaces: mesh.length, byOrder, bySearch, unverified, failed, readerMs: Math.round(readerMs), units: step.units.lengthUnit } };
}
