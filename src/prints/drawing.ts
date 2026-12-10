/**
 * Drawings made from the model (plan M9d). A drawing is a small definition (which views, hidden
 * lines on or off), kept in the package as its own file (type "drawing") so it has a tab, can be
 * the machinist's opening view and travels with the part. Its views are drawn live from the 3D
 * model, so every line, corner and face can be picked and measured with the model's exact values.
 */
import type { StepModel } from '../importers/stepModel';

export type DrawingViewId = 'front' | 'top' | 'right' | 'left' | 'back' | 'bottom' | 'iso' | 'iso-back';

export interface DrawingViewDef {
  id: DrawingViewId;
  label: string;
  /** From the part towards the eye. */
  dir: [number, number, number];
}

export const DRAWING_VIEWS: DrawingViewDef[] = [
  { id: 'front', label: 'Front', dir: [0, -1, 0] },
  { id: 'top', label: 'Top', dir: [0, -1e-4, 1] },
  { id: 'right', label: 'Right', dir: [1, 0, 0] },
  { id: 'iso', label: 'Isometric', dir: [1, -1, 1] },
  { id: 'left', label: 'Left', dir: [-1, 0, 0] },
  { id: 'back', label: 'Back', dir: [0, 1, 0] },
  { id: 'bottom', label: 'Bottom', dir: [0, -1e-4, -1] },
  { id: 'iso-back', label: 'Isometric (back)', dir: [-1, 1, 1] },
];

export const viewDef = (id: string) => DRAWING_VIEWS.find((v) => v.id === id);

export interface DrawingDef {
  v: 1;
  kind: 'drawing';
  views: DrawingViewId[];
  hidden: boolean;
}

export const DRAWING_EXT = '.drawing.json';

export function drawingFile(def: DrawingDef, name: string): File {
  return new File([JSON.stringify(def)], `${name}${DRAWING_EXT}`, { type: 'application/json' });
}

export function parseDrawing(text: string): DrawingDef {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error("this drawing file isn't readable");
  }
  const d = o as Partial<DrawingDef>;
  if (!d || d.kind !== 'drawing' || !Array.isArray(d.views)) throw new Error("this isn't a drawing made by the viewer");
  const views = d.views.filter((v): v is DrawingViewId => !!viewDef(v)).slice(0, 8);
  if (views.length === 0) throw new Error('the drawing has no views');
  return { v: 1, kind: 'drawing', views, hidden: d.hidden !== false };
}

const norm = (d: readonly number[]): [number, number, number] => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / l, d[1] / l, d[2] / l];
};

/**
 * Silhouette lines seen from a direction: mesh edges between a triangle facing the eye and one
 * facing away (the outline of a cylinder seen side-on, which has no B-rep edge). Triangles are
 * joined by vertex position, so faces meshed separately still connect. Returns segments (6 floats each).
 */
export function silhouette(model: StepModel, dir: readonly number[]): Float32Array {
  const [dx, dy, dz] = norm(dir);
  const P = model.positions;
  const I = model.indices;
  const nTri = I.length / 3;
  // Which way each triangle faces.
  const facing = new Int8Array(nTri);
  for (let t = 0; t < nTri; t++) {
    const a = I[t * 3] * 3;
    const b = I[t * 3 + 1] * 3;
    const c = I[t * 3 + 2] * 3;
    const ux = P[b] - P[a];
    const uy = P[b + 1] - P[a + 1];
    const uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a];
    const vy = P[c + 1] - P[a + 1];
    const vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz);
    // Cosine to the eye; triangles seen edge-on (sides of a hole seen from above) count as neither.
    const d = nl > 0 ? (nx * dx + ny * dy + nz * dz) / nl : 0;
    facing[t] = d > 1e-3 ? 1 : d < -1e-3 ? -1 : 0;
  }
  // Vertex ids by position.
  const bbox = model.bbox;
  const size = Math.max(bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2], 1e-6);
  const q = 1e6 / size;
  const ids = new Map<string, number>();
  const vid = new Uint32Array(P.length / 3);
  for (let i = 0; i < vid.length; i++) {
    const k = `${Math.round(P[i * 3] * q)},${Math.round(P[i * 3 + 1] * q)},${Math.round(P[i * 3 + 2] * q)}`;
    let id = ids.get(k);
    if (id === undefined) ids.set(k, (id = ids.size));
    vid[i] = id;
  }
  const first = new Map<number, number>(); // edge key → first triangle (+1), or -1 once paired
  const out: number[] = [];
  const nV = ids.size;
  for (let t = 0; t < nTri; t++) {
    for (let e = 0; e < 3; e++) {
      const i0 = I[t * 3 + e];
      const i1 = I[t * 3 + ((e + 1) % 3)];
      const a = vid[i0];
      const b = vid[i1];
      if (a === b) continue;
      const key = a < b ? a * nV + b : b * nV + a;
      const o = first.get(key);
      if (o === undefined) first.set(key, t + 1);
      else if (o > 0) {
        first.set(key, -1);
        const f0 = facing[o - 1];
        const f1 = facing[t];
        // Front-facing next to back-facing, or next to edge-on (a mesh line exactly on the outline).
        if ((f0 === 1) !== (f1 === 1)) out.push(P[i0 * 3], P[i0 * 3 + 1], P[i0 * 3 + 2], P[i1 * 3], P[i1 * 3 + 1], P[i1 * 3 + 2]);
      }
    }
  }
  return new Float32Array(out);
}
