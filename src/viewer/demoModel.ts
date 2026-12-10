/**
 * The demo box as a real model: a 50 mm cube centred on the origin with full B-rep data
 * (6 plane faces, 12 line edges, 8 vertices), so picking, hover and the debug panel work on it
 * exactly as on an imported part. Built in JS; no OpenCascade needed at startup.
 */
import { addFaceSamples, type BrepData, type EdgeInfo, type FaceInfo, type Vec3, type VertexInfo } from '../geometry/brep';
import type { StepModel } from '../importers/stepModel';

const H = 25; // half size, mm

let cached: StepModel | null = null;

export function demoModel(): StepModel {
  if (cached) return cached;
  // Corners: index bits (x, y, z) → ±H.
  const corner = (i: number): Vec3 => [i & 1 ? H : -H, i & 2 ? H : -H, i & 4 ? H : -H];
  const vertices: VertexInfo[] = Array.from({ length: 8 }, (_, i) => ({ id: i, point: corner(i), edges: [] }));

  // Faces as (normal, four corners counter-clockwise seen from outside).
  const faceDefs: { n: Vec3; c: number[] }[] = [
    { n: [-1, 0, 0], c: [0, 4, 6, 2] },
    { n: [1, 0, 0], c: [1, 3, 7, 5] },
    { n: [0, -1, 0], c: [0, 1, 5, 4] },
    { n: [0, 1, 0], c: [2, 6, 7, 3] },
    { n: [0, 0, -1], c: [0, 2, 3, 1] },
    { n: [0, 0, 1], c: [4, 5, 7, 6] },
  ];

  const edges: EdgeInfo[] = [];
  const edgeKey = new Map<string, number>();
  const edgeId = (a: number, b: number, face: number): number => {
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    let id = edgeKey.get(k);
    if (id === undefined) {
      id = edges.length;
      const start = corner(Math.min(a, b));
      const end = corner(Math.max(a, b));
      edges.push({ id, curve: { type: 'line', start, end }, length: 2 * H, faces: [], seam: false, vertices: [Math.min(a, b), Math.max(a, b)] });
      vertices[a].edges.push(id);
      vertices[b].edges.push(id);
      edgeKey.set(k, id);
    }
    edges[id].faces.push(face);
    return id;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const faces: FaceInfo[] = faceDefs.map((f, fi) => {
    const base = positions.length / 3;
    for (const c of f.c) {
      positions.push(...corner(c));
      normals.push(...f.n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    const faceEdges = f.c.map((c, k) => edgeId(c, f.c[(k + 1) % 4], fi));
    const origin = corner(f.c[0]);
    return { id: fi, surface: { type: 'plane', origin, normal: f.n }, area: 4 * H * H, reversed: false, edges: faceEdges };
  });

  const seg: number[] = [];
  edges.forEach((e) => {
    const c = e.curve as { start: Vec3; end: Vec3 };
    seg.push(...c.start, ...c.end);
  });

  addFaceSamples(faces, positions, indices, faces.map((_, i) => i * 2), faces.map(() => 2));
  const brep: BrepData = { faces, edges, vertices, bbox: { min: [-H, -H, -H], max: [H, H, H] } };
  cached = {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    faceFirstTri: new Uint32Array(faces.map((_, i) => i * 2)),
    faceTriCount: new Uint32Array(faces.map(() => 2)),
    faceColors: new Float32Array(18).fill(-1),
    edges: new Float32Array(seg),
    edgeOfSegment: new Uint32Array(edges.map((e) => e.id)),
    bbox: brep.bbox,
    brep,
    fileUnits: 'mm',
    stats: { faces: 6, triangles: 12, edgeSegments: 12, meshes: 1 },
  };
  return cached;
}
