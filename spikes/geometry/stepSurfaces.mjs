/**
 * Candidate A (part 1): a small reader of STEP (ISO 10303-21) entities that extracts each face's
 * analytic surface: plane, cylinder, cone, sphere, torus; free-form surfaces by type only.
 * Lengths are converted to mm and angles to radians using the file's own units.
 */

/** Parse the DATA section into Map<id, {type, args}> or {complex: [{type,args}...]}. */
export function parseStep(text) {
  const data = text.slice(text.indexOf('DATA;') + 5, text.lastIndexOf('ENDSEC;'));
  const ents = new Map();
  let i = 0;
  const n = data.length;
  const ws = () => {
    while (i < n) {
      const c = data[i];
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t') i++;
      else if (c === '/' && data[i + 1] === '*') i = data.indexOf('*/', i + 2) + 2;
      else break;
    }
  };
  const ident = () => {
    const s = i;
    while (i < n && /[A-Za-z0-9_]/.test(data[i])) i++;
    return data.slice(s, i);
  };
  function value() {
    ws();
    const c = data[i];
    if (c === '(') return list();
    if (c === "'") {
      let s = '';
      i++;
      for (;;) {
        if (data[i] === "'" && data[i + 1] === "'") { s += "'"; i += 2; continue; }
        if (data[i] === "'") { i++; break; }
        s += data[i++];
      }
      return s;
    }
    if (c === '#') { i++; return { ref: Number(ident()) }; }
    if (c === '$') { i++; return null; }
    if (c === '*') { i++; return '*'; }
    if (c === '.') { i++; const e = ident(); i++; return { enum: e }; }
    if (/[-+0-9]/.test(c)) {
      const s = i;
      i++;
      while (i < n && /[0-9.eE+\-]/.test(data[i])) i++;
      return Number(data.slice(s, i));
    }
    if (/[A-Za-z]/.test(c)) { const t = ident(); ws(); const args = list(); return { typed: t, args }; }
    throw new Error(`STEP parse error near "${data.slice(i, i + 30)}"`);
  }
  function list() {
    i++; // (
    const out = [];
    ws();
    if (data[i] === ')') { i++; return out; }
    for (;;) {
      out.push(value());
      ws();
      if (data[i] === ',') { i++; continue; }
      if (data[i] === ')') { i++; return out; }
      throw new Error(`STEP parse error in list near "${data.slice(i, i + 30)}"`);
    }
  }
  while (i < n) {
    ws();
    if (i >= n) break;
    if (data[i] !== '#') { i++; continue; }
    i++;
    const id = Number(ident());
    ws();
    i++; // =
    ws();
    if (data[i] === '(') {
      // complex entity: ( A(...) B(...) )
      i++;
      const parts = [];
      for (;;) {
        ws();
        if (data[i] === ')') { i++; break; }
        const t = ident();
        ws();
        parts.push({ type: t, args: list() });
      }
      ents.set(id, { complex: parts });
    } else {
      const t = ident();
      ws();
      ents.set(id, { type: t, args: list() });
    }
    ws();
    if (data[i] === ';') i++;
  }
  return ents;
}

const part = (e, type) => (e?.complex ? e.complex.find((p) => p.type === type) : e?.type === type ? e : null);
const typeOf = (e) => (e?.complex ? e.complex.map((p) => p.type) : [e?.type]);

/** Length scale to mm, and angle scale to radians, from the geometric context's units. */
export function fileUnits(ents) {
  let lengthToMm = 1, angleToRad = 1, lengthUnit = 'mm';
  const ctx = [...ents.values()].find((e) => part(e, 'GLOBAL_UNIT_ASSIGNED_CONTEXT'));
  const refs = ctx ? part(ctx, 'GLOBAL_UNIT_ASSIGNED_CONTEXT').args[0].map((r) => r.ref) : [];
  const siScale = (prefix) => ({ MILLI: 1, CENTI: 10, DECI: 100, KILO: 1e6, MICRO: 1e-3, NANO: 1e-6 })[prefix] ?? 1000;
  const factor = (e) => {
    // A CONVERSION_BASED_UNIT's factor: a measure-with-unit entity, e.g. LENGTH_MEASURE(25.4) times its base unit.
    const conv = part(e, 'CONVERSION_BASED_UNIT');
    if (!conv) return null;
    const m = ents.get(conv.args[1].ref);
    const mw = m.complex ? m.complex.find((p) => /MEASURE_WITH_UNIT/.test(p.type)) : m;
    const v = mw.args[0].typed ? mw.args[0].args[0] : mw.args[0];
    return { name: conv.args[0], value: v, base: ents.get(mw.args[1].ref) };
  };
  for (const r of refs) {
    const e = ents.get(r);
    if (part(e, 'LENGTH_UNIT')) {
      const si = part(e, 'SI_UNIT');
      if (si) { lengthToMm = siScale(si.args[0]?.enum); lengthUnit = si.args[0]?.enum ?? 'M'; }
      const f = factor(e);
      if (f) { const b = part(f.base, 'SI_UNIT'); lengthToMm = f.value * (b ? siScale(b.args[0]?.enum) : 1); lengthUnit = f.name; }
    }
    if (part(e, 'PLANE_ANGLE_UNIT')) {
      const f = factor(e);
      if (f) angleToRad = f.value; // e.g. DEGREE = 0.0174532925 rad
    }
  }
  return { lengthToMm, angleToRad, lengthUnit };
}

/** Every face of every shell, in the order shells and their face lists appear in the file. */
export function readFaces(text) {
  const ents = parseStep(text);
  const u = fileUnits(ents);
  const L = u.lengthToMm, A = u.angleToRad;
  const pt = (ref) => ents.get(ref).args[1].map((v) => v * L);
  const dir = (ref) => { const d = ents.get(ref).args[1]; const l = Math.hypot(...d); return d.map((v) => v / l); };
  const placement = (ref) => {
    const p = ents.get(ref).args;
    return { origin: pt(p[1].ref), z: p[2] ? dir(p[2].ref) : [0, 0, 1] };
  };
  const surface = (ref) => {
    const e = ents.get(ref);
    const t = typeOf(e);
    if (e.type === 'PLANE') { const p = placement(e.args[1].ref); return { type: 'plane', params: { origin: p.origin, normal: p.z } }; }
    if (e.type === 'CYLINDRICAL_SURFACE') { const p = placement(e.args[1].ref); return { type: 'cylinder', params: { axisPoint: p.origin, axisDir: p.z, radius: e.args[2] * L } }; }
    if (e.type === 'CONICAL_SURFACE') {
      const p = placement(e.args[1].ref);
      const r = e.args[2] * L, ang = e.args[3] * A;
      const apex = p.origin.map((v, k) => v - p.z[k] * (r / Math.tan(ang)));
      return { type: 'cone', params: { apex, axisDir: p.z, semiAngle: ang, refRadius: r } };
    }
    if (e.type === 'SPHERICAL_SURFACE') { const p = placement(e.args[1].ref); return { type: 'sphere', params: { center: p.origin, radius: e.args[2] * L } }; }
    if (e.type === 'TOROIDAL_SURFACE') { const p = placement(e.args[1].ref); return { type: 'torus', params: { center: p.origin, axisDir: p.z, majorRadius: e.args[2] * L, minorRadius: e.args[3] * L } }; }
    if (t.some((x) => /B_SPLINE_SURFACE|RATIONAL_B_SPLINE/.test(x))) return { type: 'bspline', params: {} };
    if (t.includes('BEZIER_SURFACE')) return { type: 'bezier', params: {} };
    if (e.type === 'SURFACE_OF_REVOLUTION') return { type: 'revolution', params: {} };
    if (e.type === 'SURFACE_OF_LINEAR_EXTRUSION') return { type: 'extrusion', params: {} };
    if (e.type === 'OFFSET_SURFACE') return { type: 'offset', params: {} };
    return { type: 'other', params: {}, stepType: t.join('+') };
  };
  const faces = [];
  const shells = [];
  for (const [id, e] of ents) {
    if (e.type === 'MANIFOLD_SOLID_BREP') shells.push(e.args[1].ref);
    if (e.type === 'BREP_WITH_VOIDS') shells.push(e.args[1].ref, ...e.args[2].map((r) => r.ref));
    if (e.type === 'SHELL_BASED_SURFACE_MODEL') shells.push(...e.args[1].map((r) => r.ref));
    void id;
  }
  for (const s of shells) {
    for (const fr of ents.get(s).args[1]) {
      const f = ents.get(fr.ref); // ADVANCED_FACE(name, bounds, geometry, same_sense)
      faces.push({ stepId: fr.ref, ...surface(f.args[2].ref) });
    }
  }
  return { units: u, faces };
}

/** Distance from a point to a surface (mm). NaN for free-form types. */
export function distanceToSurface(s, p) {
  const sub = (a, b) => a.map((v, k) => v - b[k]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => Math.sqrt(dot(a, a));
  const q = s.params;
  switch (s.type) {
    case 'plane': return Math.abs(dot(sub(p, q.origin), q.normal));
    case 'cylinder': { const v = sub(p, q.axisPoint); const a = dot(v, q.axisDir); return Math.abs(Math.sqrt(Math.max(0, dot(v, v) - a * a)) - q.radius); }
    case 'sphere': return Math.abs(norm(sub(p, q.center)) - q.radius);
    case 'cone': {
      const v = sub(p, q.apex); const h = dot(v, q.axisDir); const rr = Math.sqrt(Math.max(0, dot(v, v) - h * h));
      // distance from (h, rr) to the generator line through the apex at the semi-angle (either nappe)
      const c = Math.cos(q.semiAngle), sn = Math.sin(q.semiAngle);
      return Math.min(Math.abs(rr * c - h * sn), Math.abs(rr * c + h * sn));
    }
    case 'torus': {
      const v = sub(p, q.center); const h = dot(v, q.axisDir); const rr = Math.sqrt(Math.max(0, dot(v, v) - h * h));
      return Math.abs(Math.hypot(rr - q.majorRadius, h) - q.minorRadius);
    }
    default: return NaN;
  }
}
