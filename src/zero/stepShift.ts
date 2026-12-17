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
 * Assemblies (parts placed by transformations) are moved differently (shiftAssembly): each part keeps
 * its own geometry, and only the placements that put the top-level parts and sub-assemblies into the
 * assembly move. A part used several times is stored once, so its points can't move instead.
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

// ---------- assemblies ----------

interface Entity {
  /** Offsets of the entity's body (after "#id =", up to its ";") in the file text. */
  start: number;
  end: number;
  body: string;
}

/** The DATA section's entities by id, and where the last one ends. Quotes and comments are skipped. */
function entities(text: string): { ents: Map<string, Entity>; last: number } {
  const ents = new Map<string, Entity>();
  let i = text.search(/\bDATA\s*;/);
  if (i < 0) return { ents, last: -1 };
  i = text.indexOf(';', i) + 1;
  let stmt = i;
  let last = -1;
  while (i < text.length) {
    const c = text[i];
    if (c === "'") {
      i = text.indexOf("'", i + 1);
      while (i >= 0 && text[i + 1] === "'") i = text.indexOf("'", i + 2);
      if (i < 0) break;
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i < 0) break;
      i += 1;
    } else if (c === ';') {
      const m = /^\s*#(\d+)\s*=\s*/.exec(text.slice(stmt, Math.min(i, stmt + 40)));
      if (m) {
        ents.set(m[1], { start: stmt + m[0].length, end: i, body: text.slice(stmt + m[0].length, i) });
        last = i + 1;
      } else if (/^\s*ENDSEC\s*$/i.test(text.slice(stmt, i))) break;
      stmt = i + 1;
    }
    i++;
  }
  return { ents, last };
}

/**
 * The top-level arguments of `NAME(...)` in an entity body, as written (trimmed), and where the call
 * starts and ends. `anywhere` finds it inside a complex entity too ("( A() NAME(...) B() )").
 */
function call(body: string, name: string, anywhere = false): { args: string[]; start: number; end: number } | null {
  const m = new RegExp(anywhere ? `(?<![A-Z0-9_])${name}\\s*\\(` : `^\\s*${name}\\s*\\(`, 'i').exec(body);
  if (!m) return null;
  const out: string[] = [];
  let depth = 1;
  let from = m.index + m[0].length;
  for (let i = from; i < body.length; i++) {
    const c = body[i];
    if (c === "'") {
      i = body.indexOf("'", i + 1);
      while (i >= 0 && body[i + 1] === "'") i = body.indexOf("'", i + 2);
      if (i < 0) return null;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) {
      out.push(body.slice(from, i).trim());
      return { args: out, start: m.index + (anywhere ? 0 : m[0].search(/\S/)), end: i + 1 };
    } else if (c === ',' && depth === 1) {
      out.push(body.slice(from, i).trim());
      from = i + 1;
    }
  }
  return null;
}
const args = (body: string, name: string) => call(body, name)?.args ?? null;
const ref = (s: string | undefined) => /^#(\d+)$/.exec(s?.trim() ?? '')?.[1];
const refList = (s: string | undefined) => (s?.match(/#\d+/g) ?? []).map((r) => r.slice(1));

/** Why an assembly's zero can't be moved. */
export type AssemblyRefusal = 'own-shapes' | 'structure';

/**
 * Moves an assembly's zero by `by` (in the file's length unit): only the placements of its top-level
 * parts and sub-assemblies move, in the top level's own coordinates, so every part moves by `by` and
 * nothing inside any part changes. Both ways CAD programs place parts are handled:
 *   - assembly occurrences (NEXT_ASSEMBLY_USAGE_OCCURRENCE with an ITEM_DEFINED_TRANSFORMATION): the
 *     transformation's item on the top level's side moves;
 *   - mapped items (MAPPED_ITEM in the top level's representation, placing a REPRESENTATION_MAP): the
 *     item's target placement moves.
 * The top level is the product that is nobody's component (every product, in a file without
 * occurrences), less representations that are themselves placed by a map, plus representations tied
 * to it by a SHAPE_REPRESENTATION_RELATIONSHIP. A placement point shared with anything else isn't
 * edited: a moved copy is added at the end of the file and the placing entity points to it.
 * Refused: a top level with shapes of its own, or a structure this doesn't recognise. The caller checks
 * the result by opening it, as for single parts.
 */
export function shiftAssembly(text: string, by: [number, number, number]): { text: string; moved: number } | { refused: AssemblyRefusal } {
  const { ents, last } = entities(text);
  if (!ents.size || last < 0) return { refused: 'structure' };
  const bodyOf = (id: string | undefined) => (id ? ents.get(id)?.body ?? '' : '');
  const isA = (id: string | undefined, name: string) => new RegExp(`^\\s*${name}\\s*\\(`, 'i').test(bodyOf(id));

  const referrers = new Map<string, string[]>();
  const pdOfPds = new Map<string, string>();
  const repsOfPd = new Map<string, Set<string>>();
  const relating = new Map<string, string>(); // occurrence -> parent product definition
  const children = new Set<string>();
  const products = new Set<string>();
  const mappedReps = new Set<string>();
  const links: [string, string][] = []; // plain shape representation relationships
  for (const [id, e] of ents) {
    for (const r of e.body.match(/#\d+/g) ?? []) {
      const list = referrers.get(r.slice(1));
      if (list) list.push(id);
      else referrers.set(r.slice(1), [id]);
    }
    const nauo = args(e.body, 'NEXT_ASSEMBLY_USAGE_OCCURRENCE');
    if (nauo) {
      const [a, b] = [ref(nauo[3]), ref(nauo[4])];
      if (!a || !b) return { refused: 'structure' };
      relating.set(id, a);
      children.add(b);
      continue;
    }
    const pds = args(e.body, 'PRODUCT_DEFINITION_SHAPE');
    if (pds && ref(pds[2])) pdOfPds.set(id, ref(pds[2])!);
    const map = args(e.body, 'REPRESENTATION_MAP');
    if (map && ref(map[1])) mappedReps.add(ref(map[1])!);
    const srr = args(e.body, 'SHAPE_REPRESENTATION_RELATIONSHIP');
    if (srr && ref(srr[2]) && ref(srr[3])) links.push([ref(srr[2])!, ref(srr[3])!]);
  }
  for (const e of ents.values()) {
    const sdr = args(e.body, 'SHAPE_DEFINITION_REPRESENTATION');
    const pd = sdr && pdOfPds.get(ref(sdr[0]) ?? '');
    const rep = sdr && ref(sdr[1]);
    if (pd && rep) {
      products.add(pd);
      (repsOfPd.get(pd) ?? repsOfPd.set(pd, new Set()).get(pd)!).add(rep);
    }
  }
  const roots = new Set([...products].filter((p) => !children.has(p)));
  const topReps = new Set([...roots].flatMap((r) => [...(repsOfPd.get(r) ?? [])]).filter((r) => !mappedReps.has(r)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [a, b] of links)
      for (const [x, y] of [[a, b], [b, a]])
        if (topReps.has(x) && !topReps.has(y) && !mappedReps.has(y)) {
          topReps.add(y);
          grew = true;
        }
  }
  if (!topReps.size) return { refused: 'structure' };

  // What places the top-level parts: occurrences' transformations and mapped items.
  const moves: { ent: string; name: string; arg: number; placement: string }[] = [];
  const itemsOf = (rep: string) => refList(call(bodyOf(rep), '[A-Z0-9_]*REPRESENTATION')?.args[1]);
  for (const rep of topReps)
    for (const it of itemsOf(rep)) {
      if (isA(it, 'AXIS2_PLACEMENT_3D')) continue;
      const mi = call(bodyOf(it), 'MAPPED_ITEM', true);
      if (!mi) return { refused: 'own-shapes' }; // the top level holds shapes of its own
      // The target is the last argument: MAPPED_ITEM(name, map, target), or (map, target) inside a
      // complex entity, where the name belongs to REPRESENTATION_ITEM.
      const arg = mi.args.length - 1;
      const target = ref(mi.args[arg]);
      if (!target || !isA(target, 'AXIS2_PLACEMENT_3D')) return { refused: 'structure' };
      moves.push({ ent: it, name: 'MAPPED_ITEM', arg, placement: target });
    }
  for (const e of ents.values()) {
    const cdsr = args(e.body, 'CONTEXT_DEPENDENT_SHAPE_REPRESENTATION');
    if (!cdsr) continue;
    const nauo = pdOfPds.get(ref(cdsr[1]) ?? '');
    if (!nauo || !roots.has(relating.get(nauo) ?? '')) continue;
    const rel = bodyOf(ref(cdsr[0]));
    const reps = call(rel, 'REPRESENTATION_RELATIONSHIP', true)?.args;
    const t = ref(call(rel, 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION', true)?.args[0]);
    const [r1, r2] = [ref(reps?.[2]), ref(reps?.[3])];
    if (!r1 || !r2 || !t || topReps.has(r1) === topReps.has(r2)) return { refused: 'structure' };
    const arg = topReps.has(r1) ? 2 : 3;
    const placement = ref(args(bodyOf(t), 'ITEM_DEFINED_TRANSFORMATION')?.[arg]);
    if (!placement || !isA(placement, 'AXIS2_PLACEMENT_3D')) return { refused: 'structure' };
    moves.push({ ent: t, name: 'ITEM_DEFINED_TRANSFORMATION', arg, placement });
  }
  if (!moves.length) return { refused: 'structure' };

  const edits: { start: number; end: number; text: string }[] = [];
  const added: string[] = [];
  let nextId = Math.max(...[...ents.keys()].map(Number)) + 1;
  const rewrites = new Map<string, { name: string; args: string[] }>(); // placing entity -> its call, rewritten
  const shifted = (pt: string): string | null => {
    const c = args(bodyOf(pt), 'CARTESIAN_POINT')?.[1]?.replace(/^\(|\)$/g, '').split(',');
    if (!c || c.length !== 3 || !c.every((v) => REAL.test(v))) return null;
    return c.map((v, i) => stepReal(parseFloat(v) + by[i])).join(',');
  };
  for (const placement of new Set(moves.map((m) => m.placement))) {
    const a = args(bodyOf(placement), 'AXIS2_PLACEMENT_3D');
    const pt = ref(a?.[1]);
    const xyz = pt && shifted(pt);
    if (!a || !pt || !xyz) return { refused: 'structure' };
    const mine = moves.filter((m) => m.placement === placement);
    const ownRefs = (referrers.get(placement) ?? []).every(
      (r) => topReps.has(r) || (mine.some((m) => m.ent === r) && refList(bodyOf(r)).filter((x) => x === placement).length === 1),
    );
    if (ownRefs && (referrers.get(pt) ?? []).length === 1) {
      const e = ents.get(pt)!;
      edits.push({ start: e.start, end: e.end, text: e.body.replace(POINT_COORDS, (_w, head: string, _c: string, tail: string) => head + xyz + tail) });
      continue;
    }
    // Shared: add a moved copy and point this assembly's placing entities at it.
    const [p2, a2] = [nextId++, nextId++];
    added.push(`#${p2} = CARTESIAN_POINT('',(${xyz}));`, `#${a2} = AXIS2_PLACEMENT_3D(${a[0]},#${p2},${a.slice(2).join(',')});`);
    for (const m of mine) {
      const rw = rewrites.get(m.ent) ?? { name: m.name, args: call(bodyOf(m.ent), m.name, true)!.args };
      rw.args[m.arg] = `#${a2}`;
      rewrites.set(m.ent, rw);
    }
  }
  for (const [id, rw] of rewrites) {
    const e = ents.get(id)!;
    const c = call(e.body, rw.name, true)!;
    edits.push({ start: e.start + c.start, end: e.start + c.end, text: `${rw.name}(${rw.args.join(',')})` });
  }
  if (added.length) edits.push({ start: last, end: last, text: '\n' + added.join('\n') });
  let out = text;
  for (const ed of edits.sort((x, y) => y.start - x.start)) out = out.slice(0, ed.start) + ed.text + out.slice(ed.end);
  return { text: out, moved: new Set(moves.map((m) => m.placement)).size };
}
const POINT_COORDS = /^(\s*CARTESIAN_POINT\s*\(\s*'(?:[^']|'')*'\s*,\s*\()([^()]*)(\)\s*\)\s*)$/i;
