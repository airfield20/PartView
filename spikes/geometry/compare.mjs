/**
 * M0 geometry spike: compare a candidate's per-face surface data with OpenCascade ground truth.
 * A candidate face: { type, params } with the same parameter names as tools/m0_ground_truth.py,
 * plus optional area/centroid used for matching when face order differs.
 */
/* Pure functions: runs in Node and in the browser (M0 device test page). */

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const len = (a) => Math.sqrt(dot(a, a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Angle between two directions, ignoring sign (axes), degrees. */
const axisAngleDeg = (a, b) => (Math.acos(Math.min(1, Math.abs(dot(a, b)) / (len(a) * len(b)))) * 180) / Math.PI;
/** Distance from point p to the line through q along d. */
const pointLine = (p, q, d) => len(cross(sub(p, q), d)) / len(d);

/** Returns { lengthErrMm, angleErrDeg, notes } between candidate and truth params for one face. */
export function paramError(type, c, t) {
  let L = 0, A = 0;
  const m = (v) => (L = Math.max(L, Math.abs(v)));
  const a = (v) => (A = Math.max(A, Math.abs(v)));
  switch (type) {
    case 'plane':
      a(axisAngleDeg(c.normal, t.normal));
      m(dot(sub(t.origin, c.origin), t.normal)); // same plane: offset along the normal
      break;
    case 'cylinder':
      m(c.radius - t.radius);
      a(axisAngleDeg(c.axisDir, t.axisDir));
      m(pointLine(t.axisPoint, c.axisPoint, c.axisDir));
      break;
    case 'cone':
      a(((Math.abs(c.semiAngle) - Math.abs(t.semiAngle)) * 180) / Math.PI);
      a(axisAngleDeg(c.axisDir, t.axisDir));
      m(len(sub(c.apex, t.apex)));
      break;
    case 'sphere':
      m(c.radius - t.radius);
      m(len(sub(c.center, t.center)));
      break;
    case 'torus':
      m(c.majorRadius - t.majorRadius);
      m(c.minorRadius - t.minorRadius);
      m(len(sub(c.center, t.center)));
      a(axisAngleDeg(c.axisDir, t.axisDir));
      break;
    default:
      break; // free-form: type only
  }
  return { lengthErrMm: L, angleErrDeg: A };
}

/**
 * Score a candidate for one file. `faces` in candidate order; `mapping[i]` = truth index for
 * candidate face i (if omitted, matched by area and centroid).
 */
export function score(truth, faces, mapping) {
  const map = mapping ?? matchByShape(truth.faces, faces);
  let typeOk = 0, maxL = 0, maxA = 0, unmatched = 0, missing = 0;
  const bad = [];
  faces.forEach((f, i) => {
    const ti = map[i];
    if (ti == null || ti < 0) { unmatched++; return; }
    const t = truth.faces[ti];
    if (f.type !== t.type) { bad.push(`face ${i}: type ${f.type} ≠ ${t.type}`); return; }
    typeOk++;
    const free = !['plane', 'cylinder', 'cone', 'sphere', 'torus'].includes(t.type);
    if (!free && (!f.params || Object.keys(f.params).length === 0)) { missing++; bad.push(`face ${i} (${t.type}): no parameters`); return; }
    const e = paramError(t.type, f.params, t.params);
    maxL = Math.max(maxL, e.lengthErrMm);
    maxA = Math.max(maxA, e.angleErrDeg);
    if (e.lengthErrMm > 1e-3 || e.angleErrDeg > 1e-3) bad.push(`face ${i} (${t.type}): ${e.lengthErrMm.toExponential(2)} mm, ${e.angleErrDeg.toExponential(2)}°`);
  });
  return { faces: faces.length, truthFaces: truth.faces.length, typeOk, unmatched, missing, maxLengthErrMm: maxL, maxAngleErrDeg: maxA, pass: missing === 0 && typeOk === truth.faces.length && faces.length === truth.faces.length && maxL <= 1e-3 && maxA <= 1e-3, bad: bad.slice(0, 6) };
}

/** Match candidate faces to truth faces by area and centroid (for candidates whose face order may differ). */
export function matchByShape(truthFaces, faces) {
  const used = new Set();
  return faces.map((f) => {
    if (!f.area || !f.centroid) return -1;
    let best = -1, bestD = Infinity;
    truthFaces.forEach((t, ti) => {
      if (used.has(ti)) return;
      const d = len(sub(f.centroid, t.centroid)) + Math.abs(f.area - t.area) / Math.max(1, t.area) * 10;
      if (d < bestD) { bestD = d; best = ti; }
    });
    if (best >= 0 && bestD < 0.5 + 0.02 * Math.sqrt(truthFaces[best].area)) { used.add(best); return best; }
    return -1;
  });
}
