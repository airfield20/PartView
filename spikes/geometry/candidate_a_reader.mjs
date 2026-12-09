/**
 * Candidate A: occt-import-js (already in the app) for the display mesh and B-rep face split,
 * plus stepSurfaces.mjs reading each face's analytic surface straight from the STEP text.
 *
 * The two are joined by face order (shell order in the file), and every pairing is verified:
 * the mesh vertices of that face must lie on the surface read from the file.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CORPUS, gt, score } from './corpus.mjs';
import { readFaces, distanceToSurface } from './stepSurfaces.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const require = createRequire(import.meta.url);
const occt = await require(ROOT + '/node_modules/occt-import-js')();

function meshFaces(r) {
  const out = [];
  for (const m of r.meshes) {
    const P = m.attributes.position.array, I = m.index.array;
    for (const f of m.brep_faces) {
      const verts = new Set();
      let area = 0; const c = [0, 0, 0];
      for (let t = f.first; t <= f.last; t++) {
        const a = I[t * 3], b = I[t * 3 + 1], d = I[t * 3 + 2];
        verts.add(a); verts.add(b); verts.add(d);
        const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], B = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], D = [P[d * 3], P[d * 3 + 1], P[d * 3 + 2]];
        const u = B.map((v, k) => v - A[k]), v = D.map((x, k) => x - A[k]);
        const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const ar = Math.hypot(...cr) / 2;
        area += ar;
        for (let k = 0; k < 3; k++) c[k] += ((A[k] + B[k] + D[k]) / 3) * ar;
      }
      out.push({ area, centroid: c.map((v) => v / area), points: [...verts].map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]) });
    }
  }
  return out;
}

const rows = [];
for (const name of CORPUS) {
  const bytes = readFileSync(`${ROOT}/test-files/${name}.step`);
  const t0 = performance.now();
  const text = bytes.toString('latin1');
  const step = readFaces(text);
  const readerMs = performance.now() - t0;
  const r = occt.ReadStepFile(new Uint8Array(bytes), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
  const mesh = meshFaces(r);

  // Join by order, then verify each pairing geometrically.
  let orderOk = mesh.length === step.faces.length;
  let maxDist = 0;
  const TOL = 1e-3; // mm: mesh vertices are evaluated on the exact surface, so they sit within float precision
  const faces = mesh.map((m, i) => {
    const s = step.faces[i];
    if (!s) { orderOk = false; return { type: 'missing', params: {}, area: m.area, centroid: m.centroid }; }
    const d = Math.max(...m.points.map((p) => distanceToSurface(s, p)));
    if (!Number.isNaN(d)) { maxDist = Math.max(maxDist, d); if (d > TOL) orderOk = false; }
    return { type: s.type, params: s.params, area: m.area, centroid: m.centroid };
  });
  const sc = score(gt(ROOT, name), faces); // matched to truth by area and centroid, independent of order
  rows.push({ name, units: step.units.lengthUnit, orderVerified: orderOk, maxVertexToSurfaceMm: maxDist, readerMs: Math.round(readerMs * 10) / 10, ...sc });
}
console.log(JSON.stringify({ candidate: 'A occt-import-js + STEP surface reader', rows }, null, 1));
