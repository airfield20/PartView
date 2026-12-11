/**
 * measure: measurement math (plan: measure module, created in M4).
 *
 * Pure functions over the B-rep data of one model: no three.js, no DOM, no store, so every
 * value is unit-tested in Node against OpenCascade reference values. All lengths in mm, angles in
 * radians; the ui formats them in the session's units.
 *
 * Exact wherever the picked items allow it: plane, axis, line, circle and vertex values come from
 * the B-rep, never from the display mesh. A value that has to use a picked point on a face is
 * flagged approximate.
 */
import type { EdgeInfo, FaceInfo, Geometry, Vec3 } from '../geometry/brep';
import {
  add,
  angleBetween,
  closestPointsOfLines,
  cross,
  dist,
  dot,
  len,
  mid,
  norm,
  parallel,
  perpendicular,
  pointLineDistance,
  projectToLine,
  projectToPlane,
  scale,
  sub,
} from './vec';

/** A picked face, edge or vertex (B-rep id) and the picked point on it, mm. */
export interface Ref {
  /** 'point': a kept construction point; `point` is its position. */
  kind: 'face' | 'edge' | 'vertex' | 'point';
  id: number;
  point: Vec3;
}

export type Quantity = 'length' | 'angle' | 'area' | 'point' | 'size3' | 'text' | 'count';

export interface Value {
  /** Stable key (tests and the result card use it), e.g. "diameter". */
  key: string;
  label: string;
  q: Quantity;
  v: number | Vec3 | string;
  /** Shown before the number: "Ø", "R". */
  prefix?: string;
  /** A coordinate along X (0), Y (1) or Z (2): shown from the zero point. */
  axis?: 0 | 1 | 2;
}

export type Dim =
  /** `axis`: a leg along X (0), Y (1) or Z (2), drawn red, green or blue. */
  | { t: 'linear'; a: Vec3; b: Vec3; label: Value; axis?: 0 | 1 | 2 }
  | { t: 'diameter'; center: Vec3; axis: Vec3; radius: number; label: Value }
  | { t: 'radius'; center: Vec3; axis: Vec3; radius: number; label: Value; toward?: Vec3 }
  | { t: 'angle'; at: Vec3; u: Vec3; v: Vec3; size: number; label: Value }
  | { t: 'point'; p: Vec3; label?: Value }
  | { t: 'axis'; a: Vec3; b: Vec3 }
  | { t: 'box'; min: Vec3; max: Vec3; labels: [Value, Value, Value] };

export interface Measurement {
  title: string;
  primary: Value;
  values: Value[];
  dims: Dim[];
  /** Uses a picked point on a face, so the value is only as exact as the pick. */
  approx?: boolean;
  note?: string;
}

const PAR_TOL = 1e-6; // radians: "parallel" for exact B-rep directions
const length = (key: string, label: string, v: number, prefix?: string): Value => ({ key, label, q: 'length', v, prefix });
const angleV = (key: string, label: string, v: number): Value => ({ key, label, q: 'angle', v });
const point = (key: string, label: string, v: Vec3): Value => ({ key, label, q: 'point', v });
const text = (key: string, label: string, v: string): Value => ({ key, label, q: 'text', v });

// ---------------------------------------------------------------- features

/** What a picked item is, geometrically, for measuring. */
export type Feature =
  | { k: 'plane'; origin: Vec3; normal: Vec3; face: FaceInfo }
  | {
      k: 'axis';
      point: Vec3;
      dir: Vec3;
      /** Cylinder or circle radius (absent for cones). */
      radius?: number;
      /** Concave (a hole, an inside fillet) rather than convex (a boss, a round). Null if unknown. */
      hole: boolean | null;
      /** End centres along the axis, for a cylinder or cone face. */
      ends?: [Vec3, Vec3];
      source: 'cylinder' | 'cone' | 'circle' | 'torus';
    }
  | { k: 'line'; a: Vec3; b: Vec3; dir: Vec3 }
  | { k: 'point'; p: Vec3; exact: boolean; what: string };

/** Outward normal points towards the axis: a hole, an inside fillet, a countersink. */
function concave(face: FaceInfo, axisPoint: Vec3, axisDir: Vec3): boolean | null {
  const s = face.sample;
  if (!s) return null;
  const radial = sub(s.point, projectToLine(s.point, axisPoint, axisDir));
  if (len(radial) < 1e-9) return null;
  return dot(radial, s.normal) < 0;
}

/** Points that bound a face, for its extent along an axis: circle centres, line ends, vertices. */
function boundaryPoints(geo: Geometry, face: FaceInfo): Vec3[] {
  const pts: Vec3[] = [];
  for (const id of face.edges) {
    const e = geo.edge(id);
    if (!e) continue;
    if (e.curve.type === 'circle') pts.push(e.curve.center);
    for (const v of e.vertices) {
      const vx = geo.vertex(v);
      if (vx) pts.push(vx.point);
    }
  }
  return pts;
}

/** The extent of a face along an axis: end centres and the length between them. */
function extentAlong(geo: Geometry, face: FaceInfo, q: Vec3, d: Vec3): [Vec3, Vec3] | undefined {
  const pts = boundaryPoints(geo, face);
  if (!pts.length) return undefined;
  const ts = pts.map((p) => dot(sub(p, q), d));
  return [add(q, scale(d, Math.min(...ts))), add(q, scale(d, Math.max(...ts)))];
}

export function featureOf(geo: Geometry, ref: Ref): Feature | null {
  if (ref.kind === 'point') return { k: 'point', p: ref.point, exact: true, what: 'kept point' };
  if (ref.kind === 'vertex') {
    const v = geo.vertex(ref.id);
    return v ? { k: 'point', p: v.point, exact: true, what: 'corner' } : null;
  }
  if (ref.kind === 'edge') {
    const e = geo.edge(ref.id);
    if (!e) return null;
    const c = e.curve;
    if (c.type === 'line') return { k: 'line', a: c.start, b: c.end, dir: norm(sub(c.end, c.start)) };
    if (c.type === 'circle') {
      const face = geo.facesOfEdge(e.id).find((f) => f.surface.type === 'cylinder' || f.surface.type === 'cone');
      const hole = face ? concave(face, c.center, c.axisDir) : null;
      return { k: 'axis', point: c.center, dir: norm(c.axisDir), radius: c.radius, hole, source: 'circle' };
    }
    return { k: 'point', p: ref.point, exact: false, what: 'point on edge' };
  }
  const f = geo.face(ref.id);
  if (!f) return null;
  const s = f.surface;
  switch (s.type) {
    case 'plane': {
      // Outward normal: the surface normal, flipped for a reversed face.
      let n = norm(s.normal);
      if (f.sample) n = dot(n, f.sample.normal) < 0 ? scale(n, -1) : n;
      else if (f.reversed) n = scale(n, -1);
      return { k: 'plane', origin: s.origin, normal: n, face: f };
    }
    case 'cylinder': {
      const d = norm(s.axisDir);
      return { k: 'axis', point: s.axisPoint, dir: d, radius: s.radius, hole: concave(f, s.axisPoint, d), ends: extentAlong(geo, f, s.axisPoint, d), source: 'cylinder' };
    }
    case 'cone': {
      const d = norm(s.axisDir);
      return { k: 'axis', point: s.apex, dir: d, hole: concave(f, s.apex, d), ends: extentAlong(geo, f, s.apex, d), source: 'cone' };
    }
    case 'torus': {
      const d = norm(s.axisDir);
      return { k: 'axis', point: s.center, dir: d, hole: null, source: 'torus' };
    }
    case 'sphere':
      return { k: 'point', p: s.center, exact: true, what: 'sphere centre' };
    default:
      return { k: 'point', p: ref.point, exact: false, what: 'point on face' };
  }
}

/** A point to measure from: exact for corners, circle and hole centres, sphere centres; else the picked point. */
export function pointOf(geo: Geometry, ref: Ref): { p: Vec3; exact: boolean; what: string } | null {
  const f = featureOf(geo, ref);
  if (!f) return null;
  if (f.k === 'point') return f;
  if (f.k === 'axis' && f.source === 'circle') return { p: f.point, exact: true, what: 'circle centre' };
  if (f.k === 'axis' && f.ends && (f.source === 'cylinder' || f.source === 'cone')) {
    // The end centre nearest the pick: the centre of a hole's opening.
    const e = dist(ref.point, f.ends[0]) <= dist(ref.point, f.ends[1]) ? f.ends[0] : f.ends[1];
    return { p: e, exact: true, what: f.hole ? 'hole centre' : 'axis end' };
  }
  return { p: ref.point, exact: false, what: ref.kind === 'edge' ? 'point on edge' : 'point on face' };
}

// ---------------------------------------------------------------- distances between features

interface Gap {
  distance: number;
  /** Where to draw the dimension line. */
  a: Vec3;
  b: Vec3;
  how: string;
  approx?: boolean;
}

/** Shortest distance between two features where it is well defined, else null (then an angle applies). */
export function featureGap(fa: Feature, fb: Feature, near: { a: Vec3; b: Vec3 }): Gap | null {
  const asLine = (f: Feature) => (f.k === 'axis' ? { p: f.point, d: f.dir } : f.k === 'line' ? { p: f.a, d: f.dir } : null);
  if (fa.k === 'plane' && fb.k === 'plane') {
    if (!parallel(fa.normal, fb.normal, PAR_TOL)) return null;
    const d = Math.abs(dot(sub(fb.origin, fa.origin), fa.normal));
    const a = projectToPlane(near.a, fa.origin, fa.normal);
    return { distance: d, a, b: projectToPlane(a, fb.origin, fb.normal), how: 'between parallel faces' };
  }
  if (fa.k === 'plane' || fb.k === 'plane') {
    const swap = fb.k === 'plane';
    const pl = (swap ? fb : fa) as Extract<Feature, { k: 'plane' }>;
    const other = swap ? fa : fb;
    const nearOther = swap ? near.a : near.b;
    const line = asLine(other);
    let from: Vec3;
    let how: string;
    let approx = false;
    if (line) {
      if (Math.abs(dot(line.d, pl.normal)) > Math.sin(PAR_TOL)) return null; // axis crosses the plane
      from = projectToLine(nearOther, line.p, line.d);
      how = other.k === 'axis' ? 'from the axis to the face' : 'from the edge to the face';
    } else {
      const pt = other as Extract<Feature, { k: 'point' }>;
      from = pt.p;
      approx = !pt.exact;
      how = `from the ${pt.what} to the face`;
    }
    const d = Math.abs(dot(sub(from, pl.origin), pl.normal));
    const onPlane = projectToPlane(from, pl.origin, pl.normal);
    return swap ? { distance: d, a: from, b: onPlane, how, approx } : { distance: d, a: onPlane, b: from, how, approx };
  }
  const la = asLine(fa);
  const lb = asLine(fb);
  if (la && lb) {
    const c = closestPointsOfLines(la.p, la.d, lb.p, lb.d);
    if (c.parallel) {
      const a = projectToLine(near.a, la.p, la.d);
      return { distance: pointLineDistance(la.p, lb.p, lb.d), a, b: projectToLine(a, lb.p, lb.d), how: 'between parallel axes' };
    }
    return { distance: dist(c.a, c.b), a: c.a, b: c.b, how: 'shortest distance between the axes (they are not parallel)' };
  }
  if (la || lb) {
    const line = (la ?? lb)!;
    const pt = (la ? fb : fa) as Extract<Feature, { k: 'point' }>;
    const foot = projectToLine(pt.p, line.p, line.d);
    const d = dist(pt.p, foot);
    return la ? { distance: d, a: foot, b: pt.p, how: 'from the axis to the point', approx: !pt.exact } : { distance: d, a: pt.p, b: foot, how: 'from the point to the axis', approx: !pt.exact };
  }
  const pa = fa as Extract<Feature, { k: 'point' }>;
  const pb = fb as Extract<Feature, { k: 'point' }>;
  return { distance: dist(pa.p, pb.p), a: pa.p, b: pb.p, how: 'between the points', approx: !pa.exact || !pb.exact };
}

/** Direction of a feature for angles: plane normal, axis, or line direction. */
function directionOf(f: Feature): Vec3 | null {
  if (f.k === 'plane') return f.normal;
  if (f.k === 'axis') return f.dir;
  if (f.k === 'line') return f.dir;
  return null;
}

/** The size to draw angle arcs and markers at, from the model's bounding box. */
function markSize(geo: Geometry): number {
  const b = geo.bbox();
  return Math.max(dist(b.min, b.max) * 0.08, 1e-3);
}

// ---------------------------------------------------------------- single-pick measurements

/** M-1 Hole: a cylindrical or conical face, or a circular edge. */
export function holeMeasure(geo: Geometry, ref: Ref): Measurement | null {
  const f = featureOf(geo, ref);
  if (!f || f.k !== 'axis' || f.source === 'torus') return null;
  if (f.source === 'cone') return countersink(geo, ref, f);
  const r = f.radius!;
  const kind = f.hole === false ? 'Outside' : f.hole ? 'Hole' : f.source === 'circle' ? 'Circle' : 'Cylinder';
  const values: Value[] = [length('diameter', 'Diameter', 2 * r, 'Ø'), length('radius', 'Radius', r, 'R')];
  const dims: Dim[] = [];
  let at = f.point;
  if (f.ends) {
    const depth = dist(f.ends[0], f.ends[1]);
    values.push(length('depth', kind === 'Outside' ? 'Length' : 'Depth', depth));
    at = dist(ref.point, f.ends[0]) <= dist(ref.point, f.ends[1]) ? f.ends[0] : f.ends[1];
    const along = depth > 1e-9 ? norm(sub(f.ends[1], f.ends[0])) : f.dir;
    const ext = Math.max(r * 0.4, depth * 0.1);
    dims.push({ t: 'axis', a: sub(f.ends[0], scale(along, ext)), b: add(f.ends[1], scale(along, ext)) });
  }
  values.push(point('centre', kind === 'Circle' ? 'Centre' : 'Centre (end nearest the pick)', at), text('axis', 'Axis direction', fmtDir(f.dir)));
  const primary = values[0];
  dims.unshift({ t: 'diameter', center: at, axis: f.dir, radius: r, label: primary });
  return { title: `${kind} diameter`, primary, values, dims };
}

function countersink(geo: Geometry, ref: Ref, f: Extract<Feature, { k: 'axis' }>): Measurement {
  const face = geo.face(ref.id)!;
  const s = face.surface as { semiAngle: number };
  const radii = face.edges.map((id) => geo.edge(id)!.curve).filter((c) => c.type === 'circle').map((c) => (c as { radius: number }).radius);
  const included = 2 * Math.abs(s.semiAngle);
  const kind = f.hole === false ? 'Cone' : 'Countersink';
  const values: Value[] = [angleV('includedAngle', 'Included angle', included), angleV('halfAngle', 'Half angle', included / 2)];
  const dims: Dim[] = [];
  if (radii.length) {
    const big = Math.max(...radii);
    const small = Math.min(...radii);
    values.push(length('outerDiameter', 'Large diameter', 2 * big, 'Ø'));
    if (radii.length > 1 && small < big - 1e-9) values.push(length('innerDiameter', 'Small diameter', 2 * small, 'Ø'));
    const bigEdge = face.edges.map((id) => geo.edge(id)!).find((e) => e.curve.type === 'circle' && Math.abs((e.curve as { radius: number }).radius - big) < 1e-9);
    if (bigEdge && bigEdge.curve.type === 'circle') dims.push({ t: 'diameter', center: bigEdge.curve.center, axis: f.dir, radius: big, label: values[2] });
  }
  if (f.ends) values.push(length('depth', 'Depth', dist(f.ends[0], f.ends[1])));
  values.push(text('axis', 'Axis direction', fmtDir(f.dir)));
  return { title: `${kind} angle`, primary: values[0], values, dims };
}

/** M-3 Edge: length of a line, radius and length of an arc, diameter of a circle. */
export function edgeMeasure(geo: Geometry, ref: Ref): Measurement | null {
  if (ref.kind !== 'edge') return null;
  const e = geo.edge(ref.id);
  if (!e) return null;
  const c = e.curve;
  if (c.type === 'line') {
    const v = length('length', 'Length', e.length);
    const d = sub(c.end, c.start);
    return {
      title: 'Edge length',
      primary: v,
      // Signed: from the first point to the second (user request).
    values: [v, length('dx', 'ΔX', d[0]), length('dy', 'ΔY', d[1]), length('dz', 'ΔZ', d[2]), point('start', 'Start', c.start), point('end', 'End', c.end)],
      dims: [{ t: 'linear', a: c.start, b: c.end, label: v }],
    };
  }
  if (c.type === 'circle') {
    const full = Math.abs(c.arcAngle - 2 * Math.PI) < 1e-9;
    if (full) {
      const m = holeMeasure(geo, ref)!;
      m.values.push(length('length', 'Circumference', e.length));
      return { ...m, title: m.title.replace('diameter', 'diameter (circular edge)') };
    }
    const r = length('radius', 'Radius', c.radius, 'R');
    return addSharpCorner(geo, ref, {
      title: 'Arc',
      primary: r,
      values: [r, length('diameter', 'Diameter', 2 * c.radius, 'Ø'), angleV('arcAngle', 'Arc angle', c.arcAngle), length('length', 'Arc length', e.length), point('centre', 'Centre', c.center)],
      dims: [{ t: 'radius', center: c.center, axis: c.axisDir, radius: c.radius, label: r, toward: ref.point }],
    });
  }
  const v = length('length', 'Length', e.length);
  return { title: `Edge length (${c.type} curve)`, primary: v, values: [v], dims: [] };
}

/** M-7 Fillet: radius of a torus (rolling-ball fillet), cylinder, sphere face, or arc edge. */
export function filletMeasure(geo: Geometry, ref: Ref): Measurement | null {
  if (ref.kind === 'edge') {
    const e = geo.edge(ref.id);
    if (!e || e.curve.type !== 'circle') return null;
    const c = e.curve;
    const r = length('radius', 'Radius', c.radius, 'R');
    return addSharpCorner(geo, ref, { title: 'Radius (arc edge)', primary: r, values: [r, length('diameter', 'Diameter', 2 * c.radius, 'Ø'), angleV('arcAngle', 'Arc angle', c.arcAngle)], dims: [{ t: 'radius', center: c.center, axis: c.axisDir, radius: c.radius, label: r, toward: ref.point }] });
  }
  if (ref.kind !== 'face') return null;
  const f = geo.face(ref.id);
  if (!f) return null;
  const s = f.surface;
  if (s.type === 'torus') {
    const r = length('radius', 'Fillet radius', s.minorRadius, 'R');
    const conc = torusConcave(f, s);
    return {
      title: conc === false ? 'Round radius' : conc ? 'Fillet radius' : 'Torus radius',
      primary: r,
      values: [r, length('ringRadius', 'Ring radius', s.majorRadius), point('centre', 'Ring centre', s.center)],
      dims: [{ t: 'radius', center: tubeCentreNear(s, ref.point), axis: cross(norm(s.axisDir), norm(sub(ref.point, s.center))), radius: s.minorRadius, label: r, toward: ref.point }],
    };
  }
  if (s.type === 'cylinder') {
    const fe = featureOf(geo, ref) as Extract<Feature, { k: 'axis' }>;
    const r = length('radius', 'Radius', s.radius, 'R');
    const centre = projectToLine(ref.point, s.axisPoint, norm(s.axisDir));
    return addSharpCorner(geo, ref, {
      title: fe.hole ? 'Fillet radius (inside)' : fe.hole === false ? 'Round radius (outside)' : 'Radius',
      primary: r,
      values: [r, length('diameter', 'Diameter', 2 * s.radius, 'Ø'), text('axis', 'Axis direction', fmtDir(norm(s.axisDir)))],
      dims: [{ t: 'radius', center: centre, axis: norm(s.axisDir), radius: s.radius, label: r, toward: ref.point }],
    });
  }
  if (s.type === 'sphere') {
    const r = length('radius', 'Sphere radius', s.radius, 'R');
    return { title: 'Sphere radius', primary: r, values: [r, length('diameter', 'Diameter', 2 * s.radius, 'Ø'), point('centre', 'Centre', s.center)], dims: [{ t: 'radius', center: s.center, axis: perpendicular(norm(sub(ref.point, s.center))), radius: s.radius, label: r, toward: ref.point }] };
  }
  return null;
}

function tubeCentreNear(s: { center: Vec3; axisDir: Vec3; majorRadius: number }, p: Vec3): Vec3 {
  const d = norm(s.axisDir);
  const radial = norm(sub(projectToPlane(p, s.center, d), s.center));
  return add(s.center, scale(radial, s.majorRadius));
}

function torusConcave(f: FaceInfo, s: { center: Vec3; axisDir: Vec3; majorRadius: number }): boolean | null {
  if (!f.sample) return null;
  const c = tubeCentreNear(s, f.sample.point);
  return dot(sub(f.sample.point, c), f.sample.normal) < 0;
}

/** M-9 Bounding box: exact extents of the whole part. */
export function boundingBoxMeasure(geo: Geometry): Measurement {
  const { min, max } = geo.bbox();
  const size: Vec3 = sub(max, min);
  const x = length('x', 'X', size[0]);
  const y = length('y', 'Y', size[1]);
  const z = length('z', 'Z', size[2]);
  return {
    title: 'Bounding box',
    primary: { key: 'size', label: 'Size X × Y × Z', q: 'size3', v: size },
    values: [x, y, z, point('min', 'Min corner', min), point('max', 'Max corner', max), length('diagonal', 'Diagonal', len(size))],
    dims: [{ t: 'box', min, max, labels: [x, y, z] }],
  };
}

/** Smart pick: the most useful value for one tapped item (a hole's diameter, an edge's length, …). */
export function smartMeasure(geo: Geometry, ref: Ref): Measurement | null {
  if (ref.kind === 'vertex' || ref.kind === 'point') {
    const v = ref.kind === 'point' ? { point: ref.point } : geo.vertex(ref.id);
    if (!v) return null;
    const p = point('position', 'Position', v.point);
    const coord = (key: string, i: 0 | 1 | 2): Value => ({ ...length(key, key.toUpperCase(), v.point[i]), axis: i });
    return { title: ref.kind === 'point' ? 'Kept point' : 'Corner', primary: p, values: [p, coord('x', 0), coord('y', 1), coord('z', 2)], dims: [{ t: 'point', p: v.point }] };
  }
  if (ref.kind === 'edge') return edgeMeasure(geo, ref);
  const f = geo.face(ref.id);
  if (!f) return null;
  switch (f.surface.type) {
    case 'cylinder':
      // A quarter-round blend (fillet) reads better as a radius than a diameter.
      return isBlend(geo, f) ? filletMeasure(geo, ref) : holeMeasure(geo, ref);
    case 'cone':
      return holeMeasure(geo, ref);
    case 'torus':
    case 'sphere':
      return filletMeasure(geo, ref);
    case 'plane': {
      const fe = featureOf(geo, ref) as Extract<Feature, { k: 'plane' }>;
      const a: Value = { key: 'area', label: 'Area', q: 'area', v: f.area };
      return { title: 'Flat face', primary: a, values: [a, text('normal', 'Normal', fmtDir(fe.normal)), length('offset', 'Offset along normal', dot(fe.origin, fe.normal))], dims: [] };
    }
    default: {
      const a: Value = { key: 'area', label: 'Area', q: 'area', v: f.area };
      return { title: `Free-form face (${f.surface.type})`, primary: a, values: [a], dims: [] };
    }
  }
}

/** A cylinder face that doesn't go all the way round and meets its neighbours tangentially: a fillet. */
function isBlend(geo: Geometry, f: FaceInfo): boolean {
  const arcs = f.edges.map((id) => geo.edge(id)).filter((e): e is EdgeInfo => !!e && e.curve.type === 'circle');
  const fullCircle = arcs.some((e) => e.curve.type === 'circle' && Math.abs(e.curve.arcAngle - 2 * Math.PI) < 1e-6);
  const hasSeam = f.edges.some((id) => geo.edge(id)?.seam);
  return !fullCircle && !hasSeam && arcs.length > 0 && arcs.every((e) => e.curve.type === 'circle' && e.curve.arcAngle <= Math.PI / 2 + 1e-6);
}

// ---------------------------------------------------------------- two-pick measurements

/** M-2 Face to face (and M-5 axis to face, M-6 hole to hole, M-10 datum: same core). */
export function distanceMeasure(geo: Geometry, a: Ref, b: Ref, title = 'Distance'): Measurement | null {
  const fa = featureOf(geo, a);
  const fb = featureOf(geo, b);
  if (!fa || !fb) return null;
  const gap = featureGap(fa, fb, { a: a.point, b: b.point });
  if (!gap) return angleMeasure(geo, a, b, `${title}: not parallel`);
  const v = length('distance', 'Distance', gap.distance);
  const d = sub(gap.b, gap.a);
  const values: Value[] = [v, length('dx', 'ΔX', Math.abs(d[0])), length('dy', 'ΔY', Math.abs(d[1])), length('dz', 'ΔZ', Math.abs(d[2]))];
  // Two parallel holes: the wall between them too.
  if (fa.k === 'axis' && fb.k === 'axis' && fa.radius && fb.radius && parallel(fa.dir, fb.dir, PAR_TOL)) {
    values.push(length('wall', 'Edge to edge (wall)', gap.distance - fa.radius - fb.radius));
  }
  // Parallel faces with offset ends draw cleanly between the picks only when the dimension is short.
  return { title, primary: v, values, dims: [{ t: 'linear', a: gap.a, b: gap.b, label: v }], approx: gap.approx, note: `Measured ${gap.how}.` };
}

/** M-4 Point to point: corners, circle and hole centres exactly; other picks at the picked point. */
/**
 * The X, Y and Z legs from one point to another (user request): red along X, then green along Y,
 * then blue along Z, each with its own distance. Legs of zero length are left out.
 */
function deltaLegs(a: Vec3, b: Vec3): Dim[] {
  const out: Dim[] = [];
  let at: Vec3 = a;
  for (const i of [0, 1, 2] as const) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) continue;
    const next: Vec3 = [at[0], at[1], at[2]];
    next[i] = b[i];
    out.push({ t: 'linear', a: at, b: next, label: { ...length(`d${'xyz'[i]}`, `Δ${'XYZ'[i]}`, d), prefix: `Δ${'XYZ'[i]}` }, axis: i });
    at = next;
  }
  return out;
}

export function pointToPointMeasure(geo: Geometry, a: Ref, b: Ref): Measurement | null {
  const pa = pointOf(geo, a);
  const pb = pointOf(geo, b);
  if (!pa || !pb) return null;
  const v = length('distance', 'Distance', dist(pa.p, pb.p));
  const d = sub(pb.p, pa.p);
  const approx = !pa.exact || !pb.exact;
  return {
    title: 'Point to point',
    primary: v,
    // Signed: from the first point to the second (user request).
    values: [v, length('dx', 'ΔX', d[0]), length('dy', 'ΔY', d[1]), length('dz', 'ΔZ', d[2]), point('from', `From (${pa.what})`, pa.p), point('to', `To (${pb.what})`, pb.p)],
    dims: [...deltaLegs(pa.p, pb.p), { t: 'linear', a: pa.p, b: pb.p, label: v }, { t: 'point', p: pa.p }, { t: 'point', p: pb.p }],
    approx,
    note: approx ? 'A pick on a face or a curved edge uses the picked point. Pick corners, circular edges or holes for exact values.' : undefined,
  };
}

/** M-8 Angle between two faces, edges or axes (in any mix). */
export function angleMeasure(geo: Geometry, a: Ref, b: Ref, title = 'Angle'): Measurement | null {
  const fa = featureOf(geo, a);
  const fb = featureOf(geo, b);
  if (!fa || !fb) return null;
  const da = directionOf(fa);
  const db = directionOf(fb);
  if (!da || !db) return null;
  const between = angleBetween(da, db); // 0..π
  let ang: number;
  let how: string;
  const planes = (fa.k === 'plane' ? 1 : 0) + (fb.k === 'plane' ? 1 : 0);
  if (planes === 1) {
    // A line or axis and a plane: the angle between the line and the plane.
    ang = Math.abs(Math.PI / 2 - between);
    how = 'between the line and the face';
  } else {
    ang = Math.min(between, Math.PI - between);
    how = planes === 2 ? 'between the faces' : 'between the lines';
  }
  const v = angleV('angle', 'Angle', ang);
  const at = mid(a.point, b.point);
  let u = norm(da);
  let w = norm(db);
  if (planes === 2) {
    // Draw the angle between the faces themselves: their directions across the shared line.
    const l = cross(u, w);
    if (len(l) > 1e-9) {
      u = norm(cross(l, u));
      w = norm(cross(w, l));
    }
  } else if (planes === 1) {
    // The line, and its shadow on the face.
    const n = fa.k === 'plane' ? u : w;
    const d = fa.k === 'plane' ? w : u;
    const shadow = sub(d, scale(n, dot(d, n)));
    u = d;
    w = len(shadow) > 1e-9 ? norm(shadow) : perpendicular(n);
  }
  // Draw the arc that spans the reported angle (the acute one), not its supplement.
  if (Math.abs(angleBetween(u, w) - ang) > 1e-6) w = scale(w, -1);
  return {
    title,
    primary: v,
    values: [v, angleV('supplement', 'Supplement', Math.PI - ang)],
    dims: [{ t: 'angle', at, u, v: w, size: markSize(geo), label: v }],
    note: `Measured ${how}.${parallel(da, db, PAR_TOL) && planes !== 1 ? ' They are parallel.' : ''}`,
  };
}

/** M-10 Datum: the target's position relative to a datum point, plane or axis. */
export function datumMeasure(geo: Geometry, datum: Ref, target: Ref): Measurement | null {
  const fd = featureOf(geo, datum);
  if (!fd) return null;
  if (fd.k === 'plane' || (fd.k === 'axis' && fd.source !== 'circle') || fd.k === 'line') {
    const m = distanceMeasure(geo, datum, target, 'From datum');
    if (m && fd.k === 'plane') {
      // Signed: positive on the outward side of the datum face.
      const ft = featureOf(geo, target);
      const tp = ft && ft.k === 'plane' ? ft.origin : pointOf(geo, target)?.p;
      if (tp) m.values.splice(1, 0, length('signed', 'Signed (outward +)', dot(sub(tp, fd.origin), fd.normal)));
    }
    return m;
  }
  const dp = pointOf(geo, datum)!;
  const tp = pointOf(geo, target);
  if (!tp) return null;
  const d = sub(tp.p, dp.p);
  const v = length('distance', 'Distance', len(d));
  const approx = !dp.exact || !tp.exact;
  return {
    title: 'From datum',
    primary: v,
    values: [v, length('dx', 'X from datum', d[0]), length('dy', 'Y from datum', d[1]), length('dz', 'Z from datum', d[2]), point('datum', `Datum (${dp.what})`, dp.p), point('target', `Point (${tp.what})`, tp.p)],
    dims: [{ t: 'linear', a: dp.p, b: tp.p, label: v }, { t: 'point', p: dp.p }],
    approx,
  };
}

/** Describe a datum for the card: "Datum: plane face", "Datum: hole centre". */
export function datumLabel(geo: Geometry, datum: Ref): string {
  const f = featureOf(geo, datum);
  if (!f) return 'Datum';
  if (f.k === 'plane') return 'Datum: flat face';
  if (f.k === 'line') return 'Datum: straight edge';
  if (f.k === 'axis' && f.source !== 'circle') return 'Datum: axis';
  return `Datum: ${pointOf(geo, datum)?.what ?? 'point'}`;
}

/** (0.000, 0.000, 1.000) */
export function fmtDir(d: Vec3): string {
  return `(${d.map((x) => (Math.abs(x) < 5e-7 ? 0 : x).toFixed(3)).join(', ')})`;
}

// ---------------------------------------------------------------- hole patterns (user request)

export interface HolePattern {
  /** Hole centres in the pattern, 3D (on the picked hole's axis level), counter-clockwise about the axis. */
  centres: Vec3[];
  centre: Vec3;
  axis: Vec3;
  /** Bolt-circle radius and hole radius, mm. */
  radius: number;
  holeRadius: number;
  /** Angles between neighbours (radians), in order; equal spacing when all match. */
  gaps: number[];
  equal: boolean;
}

/**
 * The circular pattern a hole belongs to: every hole of the same size, with a parallel axis and
 * overlapping depth, whose centre lies on one circle with the picked hole. At least 3 holes.
 * Holes split into two half-cylinder faces count once.
 */
export function holePattern(geo: Geometry, ref: Ref): HolePattern | null {
  const f = featureOf(geo, ref);
  if (!f || f.k !== 'axis' || f.radius === undefined || f.source === 'torus' || f.source === 'cone') return null;
  const r0 = f.radius;
  const dir = f.dir;
  const tolR = Math.max(1e-6, r0 * 1e-6);
  // A plane basis across the axis.
  const u = norm(Math.abs(dir[0]) < 0.9 ? cross(dir, [1, 0, 0]) : cross(dir, [0, 1, 0]));
  const v = cross(dir, u);
  const to2 = (p: Vec3): [number, number] => [dot(p, u), dot(p, v)];
  const along = (p: Vec3) => dot(p, dir);
  // The picked hole's depth range, to keep holes at another level of the part out.
  const pickedEnds = f.ends ?? (f.source === 'circle' ? ([f.point, f.point] as [Vec3, Vec3]) : undefined);
  const range = (e: [Vec3, Vec3] | undefined, p: Vec3): [number, number] => {
    const a = e ? along(e[0]) : along(p);
    const b = e ? along(e[1]) : along(p);
    return [Math.min(a, b), Math.max(a, b)];
  };
  const [z0, z1] = range(pickedEnds, f.point);
  const size = Math.max(1e-3, dist(geo.bbox().min, geo.bbox().max));
  const tolP = size * 1e-7 + 1e-7;
  const holes: [number, number][] = [];
  for (const face of geo.data.faces) {
    if (face.surface.type !== 'cylinder') continue;
    const s = face.surface;
    if (Math.abs(s.radius - r0) > tolR || !parallel(s.axisDir, dir, 1e-5)) continue;
    const d = norm(s.axisDir);
    // The same kind as the picked one: holes with holes, pins with pins.
    const isHole = concave(face, s.axisPoint, d);
    if (f.hole !== null && isHole !== null && isHole !== f.hole) continue;
    const [a, b] = range(extentAlong(geo, face, s.axisPoint, d), s.axisPoint);
    if (pickedEnds && (b < z0 - tolP * 10 || a > z1 + tolP * 10)) continue;
    const c = to2(s.axisPoint);
    if (!holes.some((h) => Math.hypot(h[0] - c[0], h[1] - c[1]) <= tolP * 100)) holes.push(c);
  }
  const p0 = to2(f.point);
  let i0 = holes.findIndex((h) => Math.hypot(h[0] - p0[0], h[1] - p0[1]) <= tolP * 100);
  if (i0 < 0) {
    holes.push(p0);
    i0 = holes.length - 1;
  }
  if (holes.length < 3) return null;
  // Circles through the picked hole and two others (the nearest few, so big grids stay fast); keep the one most holes sit on.
  const others = holes.map((h, i) => ({ h, i, d: Math.hypot(h[0] - p0[0], h[1] - p0[1]) })).filter((o) => o.i !== i0).sort((a, b) => a.d - b.d).slice(0, 40);
  let best: { c: [number, number]; r: number; members: number[] } | null = null;
  for (let j = 0; j < others.length; j++)
    for (let k = j + 1; k < others.length; k++) {
      const a = p0;
      const b = others[j].h;
      const c = others[k].h;
      const dd = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
      if (Math.abs(dd) < 1e-12 * size * size) continue; // in a line
      const a2 = a[0] * a[0] + a[1] * a[1];
      const b2 = b[0] * b[0] + b[1] * b[1];
      const c2 = c[0] * c[0] + c[1] * c[1];
      const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / dd;
      const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / dd;
      const R = Math.hypot(a[0] - cx, a[1] - cy);
      if (R > size * 10) continue;
      const tol = Math.max(tolP * 100, R * 1e-6);
      const members = holes.map((_h, i) => i).filter((i) => Math.abs(Math.hypot(holes[i][0] - cx, holes[i][1] - cy) - R) <= tol);
      if (!best || members.length > best.members.length || (members.length === best.members.length && R < best.r)) best = { c: [cx, cy], r: R, members };
    }
  if (!best || best.members.length < 3) return null;
  const [cx, cy] = best.c;
  const level = along(f.ends ? (dist(ref.point, f.ends[0]) <= dist(ref.point, f.ends[1]) ? f.ends[0] : f.ends[1]) : f.point);
  const to3 = (x: number, y: number): Vec3 => add(add(scale(u, x), scale(v, y)), scale(dir, level));
  const angs = best.members.map((i) => Math.atan2(holes[i][1] - cy, holes[i][0] - cx)).sort((a, b) => a - b);
  const gaps = angs.map((a, i) => (i + 1 < angs.length ? angs[i + 1] - a : angs[0] + 2 * Math.PI - a));
  const equal = Math.max(...gaps) - Math.min(...gaps) <= 1e-5;
  return {
    centres: angs.map((a) => to3(cx + best!.r * Math.cos(a), cy + best!.r * Math.sin(a))),
    centre: to3(cx, cy),
    axis: dir,
    radius: best.r,
    holeRadius: r0,
    gaps,
    equal,
  };
}

/** Hole pattern: "6× Ø8 on Ø75 bolt circle, 60° apart". */
export function holePatternMeasure(geo: Geometry, ref: Ref): Measurement | null {
  const p = holePattern(geo, ref);
  if (!p) return null;
  const n = p.centres.length;
  const f = featureOf(geo, ref);
  const kind = f && f.k === 'axis' && f.hole === false ? 'pin' : 'hole';
  const bc = length('boltCircle', 'Bolt circle diameter', 2 * p.radius, 'Ø');
  const values: Value[] = [
    bc,
    { key: 'count', label: kind === 'pin' ? 'Pins' : 'Holes', q: 'count', v: n },
    length('holeDiameter', kind === 'pin' ? 'Pin diameter' : 'Hole diameter', 2 * p.holeRadius, 'Ø'),
  ];
  const full = Math.abs(p.gaps.reduce((s, g) => s + g, 0) - 2 * Math.PI) < 1e-6;
  if (p.equal && full) {
    values.push(angleV('pitchAngle', 'Angle between holes', p.gaps[0]), length('pitch', 'Centre to centre (neighbours)', 2 * p.radius * Math.sin(p.gaps[0] / 2)), text('spacing', 'Spacing', 'Equal'));
  } else {
    values.push(text('spacing', 'Spacing', 'Not equal'), text('angles', 'Angles between neighbours', p.gaps.map((g) => `${((g * 180) / Math.PI).toFixed(2)}°`).join(', ')));
  }
  values.push(point('centre', 'Pattern centre', p.centre), text('axis', 'Axis direction', fmtDir(p.axis)));
  const dims: Dim[] = [{ t: 'diameter', center: p.centre, axis: p.axis, radius: p.radius, label: bc }, ...p.centres.map((c): Dim => ({ t: 'point', p: c }))];
  const title = `${n}× Ø${fmtNum(2 * p.holeRadius)} ${kind} pattern${p.equal && full ? ', equally spaced' : ''}`;
  return { title, primary: bc, values, dims };
}

const fmtNum = (v: number) => (Math.round(v * 1000) / 1000).toString();

// ---------------------------------------------------------------- sharp corners (user request)

export interface SharpCorner {
  /** Where the two straight edges (or the arc's tangent lines) meet: the corner as programmed. */
  corner: Vec3;
  /** The arc's ends (where it meets the lines). */
  t1: Vec3;
  t2: Vec3;
  /** Angle between the two lines, inside the corner. */
  angle: number;
  radius: number;
  centre: Vec3;
  /** The lines are the part's own edges (true), or the arc's tangents (false). */
  fromEdges: boolean;
}

/** Nearest point of line (p, d) to line (q, e); null when they're parallel. */
function lineMeet(p: Vec3, d: Vec3, q: Vec3, e: Vec3): Vec3 | null {
  const w = sub(p, q);
  const a = dot(d, d);
  const b = dot(d, e);
  const c = dot(e, e);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-12 * a * c) return null;
  const s = (b * dot(e, w) - c * dot(d, w)) / den;
  const t = (a * dot(e, w) - b * dot(d, w)) / den;
  return mid(add(p, scale(d, s)), add(q, scale(e, t)));
}

/**
 * The sharp corner of a corner radius, as a machinist programs it: two lines and their intersection,
 * then the radius. Uses the straight edges joining the arc's ends when there are two in its plane,
 * else the arc's tangent lines at its ends. None for a full circle or an arc of 180° or more.
 */
export function sharpCorner(geo: Geometry, edgeId: number): SharpCorner | null {
  const e = geo.edge(edgeId);
  if (!e || e.curve.type !== 'circle' || e.vertices.length < 2) return null;
  const c = e.curve;
  if (c.arcAngle >= Math.PI - 1e-6) return null;
  const axis = norm(c.axisDir);
  const ends = e.vertices.map((v) => geo.vertex(v)?.point).filter((p): p is Vec3 => !!p);
  if (ends.length < 2 || dist(ends[0], ends[1]) < 1e-9) return null;
  const [t1, t2] = ends;
  const tangent = (p: Vec3) => norm(cross(axis, sub(p, c.center)));
  // A straight edge at this end, lying in the arc's plane.
  const lineAt = (vid: number, p: Vec3): Vec3 | null => {
    for (const id of geo.vertex(vid)?.edges ?? []) {
      if (id === edgeId) continue;
      const n = geo.edge(id);
      if (!n || n.curve.type !== 'line') continue;
      const d = norm(sub(n.curve.end, n.curve.start));
      if (Math.abs(dot(d, axis)) > 1e-6) continue;
      if (dist(n.curve.start, p) > 1e-6 && dist(n.curve.end, p) > 1e-6) continue;
      return d;
    }
    return null;
  };
  const l1 = lineAt(e.vertices[0], t1);
  const l2 = lineAt(e.vertices[1], t2);
  const fromEdges = !!(l1 && l2);
  const d1 = fromEdges ? l1! : tangent(t1);
  const d2 = fromEdges ? l2! : tangent(t2);
  const corner = lineMeet(t1, d1, t2, d2);
  if (!corner) return null;
  // The inside angle: between the directions from the corner back to the arc's ends.
  const angle = angleBetween(sub(t1, corner), sub(t2, corner));
  return { corner, t1, t2, angle, radius: c.radius, centre: c.center, fromEdges };
}

/** Values and lines for a sharp corner, added to an arc or fillet measurement. */
function withCorner(m: Measurement, k: SharpCorner): Measurement {
  m.values.push(
    point('sharpCorner', 'Sharp corner (where the lines meet)', k.corner),
    angleV('cornerAngle', 'Angle between the lines', k.angle),
    length('setback', 'Corner to start of radius', dist(k.corner, k.t1)),
    point('tangent1', 'Radius starts', k.t1),
    point('tangent2', 'Radius ends', k.t2),
  );
  if (dist(k.corner, k.t2) - dist(k.corner, k.t1) > 1e-6) m.values.push(length('setback2', 'Corner to end of radius', dist(k.corner, k.t2)));
  m.dims.push({ t: 'axis', a: k.t1, b: k.corner }, { t: 'axis', a: k.t2, b: k.corner }, { t: 'point', p: k.corner });
  if (!k.fromEdges) m.note = 'Sharp corner from the radius’s tangent lines.';
  return m;
}

/** The arc edge of a fillet face nearest a point (a cylinder fillet bounded by arcs). */
function arcOfFace(geo: Geometry, faceId: number, near: Vec3): number | null {
  const f = geo.face(faceId);
  if (!f) return null;
  let best: { id: number; d: number } | null = null;
  for (const id of f.edges) {
    const e = geo.edge(id);
    if (!e || e.curve.type !== 'circle' || e.curve.arcAngle >= Math.PI - 1e-6) continue;
    const d = Math.abs(dot(sub(near, e.curve.center), norm(e.curve.axisDir)));
    if (!best || d < best.d) best = { id, d };
  }
  return best?.id ?? null;
}

/** Add the sharp corner to an arc or fillet result when the pick has one. */
export function addSharpCorner(geo: Geometry, ref: Ref, m: Measurement | null): Measurement | null {
  if (!m) return m;
  const edgeId = ref.kind === 'edge' ? ref.id : ref.kind === 'face' && geo.face(ref.id)?.surface.type === 'cylinder' ? arcOfFace(geo, ref.id, ref.point) : null;
  if (edgeId === null) return m;
  const k = sharpCorner(geo, edgeId);
  return k ? withCorner(m, k) : m;
}

// ---------------------------------------------------------------- zero point (user request)

/** The middle of a face's outline (its extents), e.g. the centre of a rectangle or a ring. */
function faceCentre(geo: Geometry, face: FaceInfo): Vec3 | null {
  const pts = boundaryPoints(geo, face);
  if (pts.length === 0) return null;
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 3; i++) (lo[i] = Math.min(lo[i], p[i])), (hi[i] = Math.max(hi[i], p[i]));
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}

/**
 * A zero point from picks: a corner; the centre of a circle, hole or shaft (at the end nearest the
 * pick); the centre of a flat face; or where two straight edges meet (or come closest).
 */
export function zeroPoint(geo: Geometry, picks: Ref[]): { p: Vec3; label: string } | null {
  const [a, b] = picks;
  if (!a) return null;
  if (b) {
    const ea = geo.edge(a.id);
    const eb = geo.edge(b.id);
    if (!ea || !eb || ea.curve.type !== 'line' || eb.curve.type !== 'line') return null;
    const p = lineMeet(ea.curve.start, sub(ea.curve.end, ea.curve.start), eb.curve.start, sub(eb.curve.end, eb.curve.start));
    return p ? { p, label: 'Where two edges meet' } : null;
  }
  if (a.kind === 'point') return { p: a.point, label: 'Kept point' };
  if (a.kind === 'vertex') {
    const v = geo.vertex(a.id);
    return v ? { p: v.point, label: 'Corner' } : null;
  }
  const f = featureOf(geo, a);
  if (f && f.k === 'axis' && f.source !== 'torus') {
    const at = f.ends ? (dist(a.point, f.ends[0]) <= dist(a.point, f.ends[1]) ? f.ends[0] : f.ends[1]) : f.point;
    return { p: at, label: f.hole === false ? 'Shaft centre' : f.hole ? 'Hole centre' : 'Circle centre' };
  }
  if (f && f.k === 'plane') {
    const c = faceCentre(geo, f.face);
    return c ? { p: c, label: 'Face centre' } : null;
  }
  return null;
}

/** Is this pick one that needs a second edge (a straight edge: zero where two edges meet)? */
export const zeroNeedsSecond = (geo: Geometry, r: Ref) => r.kind === 'edge' && geo.edge(r.id)?.curve.type === 'line';

/** The part's box corners, named, for the zero point (default: X, Y and Z min). */
export function boxCorners(geo: Geometry): { key: string; label: string; p: Vec3 }[] {
  const { min, max } = geo.bbox();
  const out: { key: string; label: string; p: Vec3 }[] = [];
  for (const z of [0, 1]) for (const y of [0, 1]) for (const x of [0, 1]) {
    const name = (i: number, hi: number) => `${'XYZ'[i]} ${hi ? 'max' : 'min'}`;
    out.push({ key: `${x}${y}${z}`, label: `Box corner (${name(0, x)}, ${name(1, y)}, ${name(2, z)})`, p: [x ? max[0] : min[0], y ? max[1] : min[1], z ? max[2] : min[2]] });
  }
  out.push({ key: 'centre', label: 'Box centre', p: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  return out;
}

/** The result shown for the Zero tool: the point, in model coordinates and from the current zero. */
export function zeroMeasure(geo: Geometry, picks: Ref[]): Measurement | null {
  const z = zeroPoint(geo, picks);
  if (!z) return null;
  const p = point('zero', 'New zero', z.p);
  return { title: `Zero here: ${z.label.toLowerCase()}`, primary: p, values: [p, { ...length('x', 'X', z.p[0]), axis: 0 }, { ...length('y', 'Y', z.p[1]), axis: 1 }, { ...length('z', 'Z', z.p[2]), axis: 2 }], dims: [{ t: 'point', p: z.p }] };
}
