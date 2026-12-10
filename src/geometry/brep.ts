/**
 * geometry: exact B-rep data per face, edge and vertex (plan: geometry module, created in M3).
 * Pure data, no WebGL, no OpenCascade: the STEP worker extracts it once per file, and
 * everything that measures (M4) reads it from here. All lengths in mm, angles in radians.
 */

export type Vec3 = [number, number, number];

export type SurfaceType =
  | 'plane'
  | 'cylinder'
  | 'cone'
  | 'sphere'
  | 'torus'
  | 'bspline'
  | 'bezier'
  | 'revolution'
  | 'extrusion'
  | 'offset'
  | 'other';

export type SurfaceParams =
  | { type: 'plane'; origin: Vec3; normal: Vec3 }
  | { type: 'cylinder'; axisPoint: Vec3; axisDir: Vec3; radius: number }
  | { type: 'cone'; apex: Vec3; axisDir: Vec3; semiAngle: number }
  | { type: 'sphere'; center: Vec3; radius: number }
  | { type: 'torus'; center: Vec3; axisDir: Vec3; majorRadius: number; minorRadius: number }
  | { type: Exclude<SurfaceType, 'plane' | 'cylinder' | 'cone' | 'sphere' | 'torus'> };

export interface FaceInfo {
  id: number;
  surface: SurfaceParams;
  /** Exact face area, mm². */
  area: number;
  /** Outward orientation of the face relative to its surface (STEP same_sense / OCCT orientation). */
  reversed: boolean;
  /** Ids of the edges that bound the face. */
  edges: number[];
  /**
   * A point on the face (centre of its largest mesh triangle) and the outward normal there.
   * Tells a hole (normal towards the axis) from a boss, and an inside fillet from a round.
   */
  sample?: { point: Vec3; normal: Vec3 };
}

export type CurveType = 'line' | 'circle' | 'ellipse' | 'bspline' | 'bezier' | 'hyperbola' | 'parabola' | 'offset' | 'other';

export type CurveParams =
  | { type: 'line'; start: Vec3; end: Vec3 }
  | { type: 'circle'; center: Vec3; axisDir: Vec3; radius: number; /** Arc angle, radians; 2π for a full circle. */ arcAngle: number }
  | { type: 'ellipse'; center: Vec3; axisDir: Vec3; majorRadius: number; minorRadius: number }
  | { type: Exclude<CurveType, 'line' | 'circle' | 'ellipse'> };

export interface EdgeInfo {
  id: number;
  curve: CurveParams;
  /** Exact length, mm. */
  length: number;
  /** The faces this edge bounds (two for a manifold edge, one for a free edge). */
  faces: number[];
  /** Seam of a periodic face (e.g. the line along a cylinder): topology only, not drawn. */
  seam: boolean;
  /** Vertex ids at the ends (one for a closed edge such as a full circle). */
  vertices: number[];
}

export interface VertexInfo {
  id: number;
  point: Vec3;
  edges: number[];
}

export interface BrepData {
  faces: FaceInfo[];
  edges: EdgeInfo[];
  vertices: VertexInfo[];
  bbox: { min: Vec3; max: Vec3 };
}

/** Lookup service over one model's B-rep data (plan interface: face(id), edge(id), bbox()). */
export class Geometry {
  constructor(readonly data: BrepData) {}
  face(id: number): FaceInfo | undefined {
    return this.data.faces[id];
  }
  edge(id: number): EdgeInfo | undefined {
    return this.data.edges[id];
  }
  vertex(id: number): VertexInfo | undefined {
    return this.data.vertices[id];
  }
  bbox(): { min: Vec3; max: Vec3 } {
    return this.data.bbox;
  }
  /** Faces on either side of an edge. */
  facesOfEdge(id: number): FaceInfo[] {
    return (this.edge(id)?.faces ?? []).map((f) => this.data.faces[f]);
  }
}

/**
 * Fill FaceInfo.sample from the display mesh. Triangles are wound outward (reversed faces are
 * flipped at extraction), so the geometric normal of a triangle is the face's outward normal.
 */
export function addFaceSamples(
  faces: FaceInfo[],
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  faceFirstTri: ArrayLike<number>,
  faceTriCount: ArrayLike<number>,
): void {
  const P = (i: number): Vec3 => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
  for (const f of faces) {
    const first = faceFirstTri[f.id];
    const count = faceTriCount[f.id];
    let best = -1;
    let bestArea = 0;
    let bestN: Vec3 = [0, 0, 0];
    for (let t = first; t < first + count; t++) {
      const a = P(indices[t * 3]), b = P(indices[t * 3 + 1]), c = P(indices[t * 3 + 2]);
      const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const area = Math.hypot(n[0], n[1], n[2]);
      if (area > bestArea) {
        bestArea = area;
        best = t;
        bestN = [n[0] / area, n[1] / area, n[2] / area];
      }
    }
    if (best < 0) continue;
    const a = P(indices[best * 3]), b = P(indices[best * 3 + 1]), c = P(indices[best * 3 + 2]);
    f.sample = { point: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], normal: bestN };
  }
}

// ---------- readable descriptions (debug panel; M4 builds measurements on the same data) ----------

const fmt = (n: number, d = 3) => (Object.is(Math.round(n * 10 ** d), -0) ? 0 : n).toFixed(d);
const vec = (v: Vec3, d = 3) => `(${v.map((x) => fmt(Math.abs(x) < 0.5 * 10 ** -d ? 0 : x, d)).join(', ')})`;
const deg = (rad: number) => (rad * 180) / Math.PI;

export interface Line {
  label: string;
  value: string;
}

/** Headline and detail lines for a face, e.g. "cylinder, radius 10.000 mm". */
export function describeFace(f: FaceInfo): { headline: string; lines: Line[] } {
  const s = f.surface;
  const lines: Line[] = [];
  let headline: string = s.type;
  switch (s.type) {
    case 'plane':
      headline = `plane, normal ${vec(s.normal)}`;
      lines.push({ label: 'Normal', value: vec(s.normal) }, { label: 'Point on plane', value: `${vec(s.origin)} mm` });
      break;
    case 'cylinder':
      headline = `cylinder, radius ${fmt(s.radius)} mm`;
      lines.push(
        { label: 'Radius', value: `${fmt(s.radius)} mm` },
        { label: 'Diameter', value: `${fmt(s.radius * 2)} mm` },
        { label: 'Axis direction', value: vec(s.axisDir) },
        { label: 'Point on axis', value: `${vec(s.axisPoint)} mm` },
      );
      break;
    case 'cone':
      headline = `cone, included angle ${fmt(deg(s.semiAngle) * 2)}°`;
      lines.push(
        { label: 'Half angle', value: `${fmt(deg(s.semiAngle))}°` },
        { label: 'Included angle', value: `${fmt(deg(s.semiAngle) * 2)}°` },
        { label: 'Apex', value: `${vec(s.apex)} mm` },
        { label: 'Axis direction', value: vec(s.axisDir) },
      );
      break;
    case 'sphere':
      headline = `sphere, radius ${fmt(s.radius)} mm`;
      lines.push({ label: 'Radius', value: `${fmt(s.radius)} mm` }, { label: 'Centre', value: `${vec(s.center)} mm` });
      break;
    case 'torus':
      headline = `torus, tube radius ${fmt(s.minorRadius)} mm`;
      lines.push(
        { label: 'Tube radius (fillet)', value: `${fmt(s.minorRadius)} mm` },
        { label: 'Ring radius', value: `${fmt(s.majorRadius)} mm` },
        { label: 'Centre', value: `${vec(s.center)} mm` },
        { label: 'Axis direction', value: vec(s.axisDir) },
      );
      break;
    default:
      headline = `${s.type} surface (free-form)`;
  }
  lines.push({ label: 'Area', value: `${fmt(f.area)} mm²` }, { label: 'Bounding edges', value: String(f.edges.length) });
  return { headline, lines };
}

export function describeEdge(e: EdgeInfo): { headline: string; lines: Line[] } {
  const c = e.curve;
  const lines: Line[] = [];
  let headline: string = `${c.type} edge, length ${fmt(e.length)} mm`;
  switch (c.type) {
    case 'line':
      headline = `line, length ${fmt(e.length)} mm`;
      lines.push({ label: 'Start', value: `${vec(c.start)} mm` }, { label: 'End', value: `${vec(c.end)} mm` });
      break;
    case 'circle': {
      const full = Math.abs(c.arcAngle - 2 * Math.PI) < 1e-9;
      headline = full ? `circle, radius ${fmt(c.radius)} mm` : `arc, radius ${fmt(c.radius)} mm, ${fmt(deg(c.arcAngle))}°`;
      lines.push(
        { label: 'Radius', value: `${fmt(c.radius)} mm` },
        { label: 'Diameter', value: `${fmt(c.radius * 2)} mm` },
        { label: 'Centre', value: `${vec(c.center)} mm` },
        { label: 'Axis direction', value: vec(c.axisDir) },
        { label: 'Arc angle', value: `${fmt(deg(c.arcAngle))}°` },
      );
      break;
    }
    case 'ellipse':
      lines.push({ label: 'Radii', value: `${fmt(c.majorRadius)} / ${fmt(c.minorRadius)} mm` }, { label: 'Centre', value: `${vec(c.center)} mm` });
      break;
  }
  lines.push({ label: 'Length', value: `${fmt(e.length)} mm` }, { label: 'Faces', value: e.faces.join(', ') });
  return { headline, lines };
}

export function describeVertex(v: VertexInfo): { headline: string; lines: Line[] } {
  return {
    headline: `vertex ${vec(v.point)} mm`,
    lines: [
      { label: 'X', value: `${fmt(v.point[0])} mm` },
      { label: 'Y', value: `${fmt(v.point[1])} mm` },
      { label: 'Z', value: `${fmt(v.point[2])} mm` },
      { label: 'Edges', value: String(v.edges.length) },
    ],
  };
}
