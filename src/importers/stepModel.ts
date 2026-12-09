/**
 * Display model produced by the STEP importer, plus the pure helpers that build it.
 * No worker or DOM globals here, so everything runs in unit tests under Node.
 *
 * Coordinates are always millimetres: the importer asks OpenCascade to convert, whatever
 * the file's own units. `fileUnits` records what the file declared, for the units badge.
 */

export type FileUnits = 'mm' | 'cm' | 'm' | 'um' | 'in' | 'ft' | 'unknown';

export interface StepModel {
  /** xyz per vertex, mm. */
  positions: Float32Array;
  normals: Float32Array;
  /** Three vertex indices per triangle. */
  indices: Uint32Array;
  /** B-rep face i covers triangles faceFirstTri[i] … faceFirstTri[i] + faceTriCount[i] - 1. */
  faceFirstTri: Uint32Array;
  faceTriCount: Uint32Array;
  /** rgb per face in 0..1, or -1 where the file gives no color. */
  faceColors: Float32Array;
  /** Face-boundary edges as line segments: 6 floats (two points) per segment, mm. */
  edges: Float32Array;
  bbox: { min: [number, number, number]; max: [number, number, number] };
  fileUnits: FileUnits;
  stats: { faces: number; triangles: number; edgeSegments: number; meshes: number };
}

/** Readable import failure, shown to the user as is. */
export class StepImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StepImportError';
  }
}

/** Check the start of the file before spending time on the importer. */
export function checkStepHeader(head: Uint8Array, size: number): void {
  if (size === 0) throw new StepImportError('The file is empty.');
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head.subarray(0, 64)).replace(/^﻿/, '').trimStart();
  if (!text.startsWith('ISO-10303-21')) {
    throw new StepImportError(
      "This isn't a STEP file: it doesn't start with the ISO-10303-21 header. Export the part from your CAD system as STEP (AP203, AP214 or AP242).",
    );
  }
}

/**
 * Find the length unit the model's geometry context declares.
 * Looks for GLOBAL_UNIT_ASSIGNED_CONTEXT((#a,#b,#c)) and reads whichever referenced entity is a LENGTH_UNIT.
 * Falls back to the first LENGTH_UNIT entity in the file.
 */
export function detectStepUnits(text: string): FileUnits {
  const entity = (id: string): string | null => {
    const re = new RegExp(`(?:^|[;\\s])${id}\\s*=\\s*([\\s\\S]*?);\\s*(?=#\\d+\\s*=|ENDSEC)`, 'm');
    const m = re.exec(text);
    return m ? m[1].replace(/\s+/g, ' ') : null;
  };
  const classify = (e: string): FileUnits => {
    const conv = /CONVERSION_BASED_UNIT\s*\(\s*'([^']*)'/i.exec(e);
    if (conv) {
      const name = conv[1].toUpperCase();
      if (name.startsWith('INCH')) return 'in';
      if (name.startsWith('FOOT') || name.startsWith('FEET')) return 'ft';
      if (name.startsWith('MILLIMET')) return 'mm';
      return 'unknown';
    }
    const si = /SI_UNIT\s*\(\s*(\$|\.(\w+)\.)\s*,\s*\.METRE\.\s*\)/i.exec(e);
    if (si) {
      const prefix = (si[2] ?? '').toUpperCase();
      if (prefix === '') return 'm';
      if (prefix === 'MILLI') return 'mm';
      if (prefix === 'CENTI') return 'cm';
      if (prefix === 'MICRO') return 'um';
    }
    return 'unknown';
  };

  const ctx = /GLOBAL_UNIT_ASSIGNED_CONTEXT\s*\(\s*\(([^)]*)\)/i.exec(text);
  if (ctx) {
    for (const ref of ctx[1].split(',').map((s) => s.trim())) {
      const e = entity(ref);
      if (e && /LENGTH_UNIT/i.test(e)) return classify(e);
    }
  }
  const first = /=\s*(\([^;]*LENGTH_UNIT[^;]*);/i.exec(text);
  return first ? classify(first[1]) : 'unknown';
}

/** Units shown in the badge for a file's declared units. */
export function displayUnitsFor(u: FileUnits): 'mm' | 'in' {
  return u === 'in' || u === 'ft' ? 'in' : 'mm';
}

/**
 * Face-boundary edges: triangle edges shared by two different B-rep faces, or used by only
 * one triangle (open boundaries). Vertices are welded by position first, because OpenCascade
 * gives each face its own copy of a shared vertex. Seams inside one face are not drawn.
 */
export function faceBoundaryEdges(
  positions: Float32Array,
  indices: Uint32Array,
  triFace: Uint32Array,
  onProgress?: (done: number, total: number) => void,
): Float32Array {
  const vcount = positions.length / 3;
  const weld = new Uint32Array(vcount);
  const keyToId = new Map<string, number>();
  const q = (v: number) => Math.round(v * 1e4); // 0.1 µm grid
  for (let i = 0; i < vcount; i++) {
    const k = `${q(positions[i * 3])},${q(positions[i * 3 + 1])},${q(positions[i * 3 + 2])}`;
    let id = keyToId.get(k);
    if (id === undefined) {
      id = i;
      keyToId.set(k, i);
    }
    weld[i] = id;
  }

  // Per undirected welded edge: the first face seen, use count, and whether faces differ.
  const firstFace = new Map<number, number>();
  const count = new Map<number, number>();
  const boundary = new Set<number>();
  const tris = indices.length / 3;
  for (let t = 0; t < tris; t++) {
    const f = triFace[t];
    for (let e = 0; e < 3; e++) {
      const a = weld[indices[t * 3 + e]];
      const b = weld[indices[t * 3 + ((e + 1) % 3)]];
      if (a === b) continue; // degenerate
      const key = a < b ? a * vcount + b : b * vcount + a;
      const seen = firstFace.get(key);
      if (seen === undefined) {
        firstFace.set(key, f);
        count.set(key, 1);
      } else {
        count.set(key, count.get(key)! + 1);
        if (seen !== f) boundary.add(key);
      }
    }
    if (onProgress && t % 20000 === 0) onProgress(t, tris);
  }

  const out: number[] = [];
  for (const [key, n] of count) {
    if (n !== 1 && !boundary.has(key)) continue;
    const a = Math.floor(key / vcount);
    const b = key - a * vcount;
    out.push(
      positions[a * 3],
      positions[a * 3 + 1],
      positions[a * 3 + 2],
      positions[b * 3],
      positions[b * 3 + 1],
      positions[b * 3 + 2],
    );
  }
  onProgress?.(tris, tris);
  return new Float32Array(out);
}

/** Shape of one mesh as occt-import-js returns it. */
export interface OcctMesh {
  attributes: { position: { array: ArrayLike<number> }; normal?: { array: ArrayLike<number> } };
  index: { array: ArrayLike<number> };
  color?: [number, number, number];
  brep_faces: { first: number; last: number; color: [number, number, number] | null }[];
}

/** Merge occt-import-js meshes into one StepModel (edges and units filled in by the caller). */
export function mergeMeshes(meshes: OcctMesh[]): Omit<StepModel, 'edges' | 'fileUnits' | 'stats'> & { triFace: Uint32Array } {
  let vtotal = 0;
  let itotal = 0;
  let ftotal = 0;
  for (const m of meshes) {
    vtotal += m.attributes.position.array.length;
    itotal += m.index.array.length;
    ftotal += m.brep_faces.length;
  }
  const positions = new Float32Array(vtotal);
  const normals = new Float32Array(vtotal);
  const indices = new Uint32Array(itotal);
  const faceFirstTri = new Uint32Array(ftotal);
  const faceTriCount = new Uint32Array(ftotal);
  const faceColors = new Float32Array(ftotal * 3).fill(-1);
  const triFace = new Uint32Array(itotal / 3);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];

  let vOff = 0; // floats
  let iOff = 0; // indices
  let fOff = 0; // faces
  for (const m of meshes) {
    const pos = m.attributes.position.array;
    const nrm = m.attributes.normal?.array;
    const idx = m.index.array;
    positions.set(pos as ArrayLike<number>, vOff);
    if (nrm) normals.set(nrm as ArrayLike<number>, vOff);
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = pos[i + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    }
    const base = vOff / 3;
    for (let i = 0; i < idx.length; i++) indices[iOff + i] = idx[i] + base;
    const triBase = iOff / 3;
    m.brep_faces.forEach((f, j) => {
      const fi = fOff + j;
      faceFirstTri[fi] = triBase + f.first;
      faceTriCount[fi] = f.last - f.first + 1;
      const c = f.color ?? m.color ?? null;
      if (c) faceColors.set(c, fi * 3);
      for (let t = f.first; t <= f.last; t++) triFace[triBase + t] = fi;
    });
    vOff += pos.length;
    iOff += idx.length;
    fOff += m.brep_faces.length;
  }
  return { positions, normals, indices, faceFirstTri, faceTriCount, faceColors, triFace, bbox: { min, max } };
}

/** Which B-rep face a triangle belongs to (binary search over face starts). */
export function faceOfTriangle(faceFirstTri: Uint32Array, tri: number): number {
  let lo = 0;
  let hi = faceFirstTri.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (faceFirstTri[mid] <= tri) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
