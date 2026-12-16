/**
 * Moving a STEP file's zero (owner, 2026-12-15): when the author sets the zero point, the STEP file
 * inside the part is changed so that point becomes its 0,0,0.
 *
 * Every 3D CARTESIAN_POINT of the geometry is shifted by the same amount, in the file's own length
 * unit: vertices, curve and surface placements, B-spline control points. Two kinds of point stay:
 *   - 2D points: positions on a surface (pcurves).
 *   - A representation's own coordinate system (an AXIS2_PLACEMENT_3D listed as an item of a
 *     *REPRESENTATION). OpenCascade applies it to the whole shape, so shifting it too moved the model
 *     twice; other readers ignore it. Left alone, both read the moved geometry the same way.
 * Assemblies (parts placed by transformations) aren't moved: their parts' placements would need
 * moving instead, which isn't supported yet; the caller keeps the zero as a setting.
 * Directions don't change. Nothing else in the file changes, byte for byte: colours, names, PMI and
 * the order of entities, so faces and edges keep their numbers and callouts stay on them.
 */
import type { FileUnits } from '../importers/stepModel';

/** Millimetres in one of the file's length units; null when the unit isn't known (the file isn't changed). */
export function mmPerUnit(units: FileUnits): number | null {
  switch (units) {
    case 'mm':
      return 1;
    case 'cm':
      return 10;
    case 'm':
      return 1000;
    case 'um':
      return 0.001;
    case 'in':
      return 25.4;
    case 'ft':
      return 304.8;
    default:
      return null;
  }
}

/** A number as a STEP REAL: always with a decimal point, exponent as E (e.g. "12.5", "0.", "-1.25E-07"). */
export function stepReal(x: number): string {
  if (!Number.isFinite(x)) throw new Error('not a finite number');
  // Rounding noise below this many significant digits isn't geometry.
  let s = String(Number(x.toPrecision(15)));
  if (s === '-0') s = '0';
  const e = s.search(/e/i);
  const mant = e < 0 ? s : s.slice(0, e);
  const exp = e < 0 ? '' : 'E' + s.slice(e + 1).replace(/^\+/, '');
  return (mant.includes('.') ? mant : mant + '.') + exp;
}

const POINT = /(#(\d+)\s*=\s*CARTESIAN_POINT\s*\(\s*'(?:[^']|'')*'\s*,\s*\()([^()]*)(\))/gi;
const REP_ITEMS = /#\d+\s*=\s*[A-Z0-9_]*REPRESENTATION\s*\(\s*'(?:[^']|'')*'\s*,\s*\(([^()]*)\)/gi;
const ASSEMBLY = /\b(?:ITEM_DEFINED_TRANSFORMATION|MAPPED_ITEM|NEXT_ASSEMBLY_USAGE_OCCURRENCE)\s*\(/i;

/** Does the file place parts by transformations (an assembly)? */
export const isAssembly = (text: string) => ASSEMBLY.test(text);

/** The points that locate a representation's own coordinate system (see above): never shifted. */
function frameOrigins(text: string): Set<string> {
  const items = new Set<string>();
  for (const m of text.matchAll(REP_ITEMS)) for (const id of m[1].match(/#\d+/g) ?? []) items.add(id.slice(1));
  const origins = new Set<string>();
  for (const id of items) {
    const m = new RegExp(`#${id}\\s*=\\s*AXIS2_PLACEMENT_3D\\s*\\(\\s*'(?:[^']|'')*'\\s*,\\s*#(\\d+)`, 'i').exec(text);
    if (m) origins.add(m[1]);
  }
  return origins;
}
const REAL = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/;

/**
 * Shifts every 3D CARTESIAN_POINT by `by` (in the file's length unit). Returns the new text and how
 * many points moved. `text` is the file decoded as latin1, so writing it back keeps every other byte.
 */
export function shiftStepPoints(text: string, by: [number, number, number]): { text: string; moved: number } {
  let moved = 0;
  const keep = frameOrigins(text);
  const out = text.replace(POINT, (whole, head: string, id: string, coords: string, tail: string) => {
    const parts = coords.split(',');
    if (keep.has(id) || parts.length !== 3 || !parts.every((p) => REAL.test(p))) return whole;
    moved++;
    return head + parts.map((p, i) => stepReal(parseFloat(p) + by[i])).join(',') + tail;
  });
  return { text: out, moved };
}

/**
 * Bytes <-> text one character per byte, without loss (STEP files are ISO 10303-21: 8-bit text). Not
 * TextDecoder('latin1'): browsers decode that as windows-1252, which maps 0x80–0x9F to other characters.
 */
export function latin1Text(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}
export function latin1Bytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}
