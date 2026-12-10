/**
 * Model produced by the STEP importer (display mesh + exact B-rep data), plus pure helpers.
 * No worker or DOM globals here, so everything runs in unit tests under Node.
 *
 * Coordinates are always millimetres: OpenCascade converts from the file's own units.
 * `fileUnits` records what the file declared, for the units badge.
 */
import type { BrepData } from '../geometry/brep';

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
  /** rgb per face in 0..1, or -1 where the file gives no colour. */
  faceColors: Float32Array;
  /** How colours were matched to faces: by face order, one colour for all, or none found/usable. */
  colourMethod?: 'order' | 'single' | 'none';
  /** B-rep edges as line segments on the mesh: 6 floats (two points) per segment, mm. Seams excluded. */
  edges: Float32Array;
  /** B-rep edge id of each segment in `edges` (for edge picking). */
  edgeOfSegment: Uint32Array;
  /** Exact geometry per face, edge and vertex (geometry module). Face i ↔ triangles of face i. */
  brep: BrepData;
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
