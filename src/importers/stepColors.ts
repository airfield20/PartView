/**
 * STEP surface colours, read straight from the file's entities (the OpenCascade build in the app has
 * no colour-aware reader). Pure functions: no worker or DOM globals, unit-tested in Node.
 *
 * A face's colour comes from a STYLED_ITEM (or OVER_RIDING_STYLED_ITEM) on the face itself, else on
 * its shell or solid. Faces are listed in shell order, which is the order OpenCascade's explorer
 * visits them; `assignColors` checks that order against the B-rep before using it.
 */
import type { FaceInfo, SurfaceParams } from '../geometry/brep';

type Value = number | string | null | { ref: number } | { enum: string } | { typed: string; args: Value[] } | Value[];
interface Simple {
  type: string;
  args: Value[];
}
type Entity = Simple | { complex: Simple[] };

/** Parse the DATA section into id → entity. Tolerant: skips anything it can't read. */
export function parseStepEntities(text: string): Map<number, Entity> {
  const start = text.indexOf('DATA;');
  const end = text.lastIndexOf('ENDSEC;');
  const data = start >= 0 ? text.slice(start + 5, end > start ? end : undefined) : '';
  const ents = new Map<number, Entity>();
  let i = 0;
  const n = data.length;
  const ws = () => {
    while (i < n) {
      const c = data.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9) i++;
      else if (c === 47 && data[i + 1] === '*') {
        const e = data.indexOf('*/', i + 2);
        i = e < 0 ? n : e + 2;
      } else break;
    }
  };
  const ident = () => {
    const s = i;
    while (i < n && /[A-Za-z0-9_]/.test(data[i])) i++;
    return data.slice(s, i);
  };
  const value = (): Value => {
    ws();
    const c = data[i];
    if (c === '(') return list();
    if (c === "'") {
      let s = '';
      i++;
      while (i < n) {
        if (data[i] === "'" && data[i + 1] === "'") {
          s += "'";
          i += 2;
        } else if (data[i] === "'") {
          i++;
          break;
        } else s += data[i++];
      }
      return s;
    }
    if (c === '#') {
      i++;
      return { ref: Number(ident()) };
    }
    if (c === '$' || c === '*') {
      i++;
      return null;
    }
    if (c === '.') {
      i++;
      const e = ident();
      i++;
      return { enum: e };
    }
    if (/[-+0-9]/.test(c)) {
      const s = i++;
      while (i < n && /[0-9.eE+-]/.test(data[i])) i++;
      return Number(data.slice(s, i));
    }
    if (/[A-Za-z]/.test(c)) {
      const t = ident();
      ws();
      return { typed: t, args: list() };
    }
    throw new Error('parse');
  };
  const list = (): Value[] => {
    i++;
    const out: Value[] = [];
    ws();
    if (data[i] === ')') {
      i++;
      return out;
    }
    for (;;) {
      out.push(value());
      ws();
      if (data[i] === ',') i++;
      else if (data[i] === ')') {
        i++;
        return out;
      } else throw new Error('parse');
    }
  };
  while (i < n) {
    ws();
    if (data[i] !== '#') {
      const semi = data.indexOf(';', i);
      if (semi < 0) break;
      i = semi + 1;
      continue;
    }
    const s = i;
    try {
      i++;
      const id = Number(ident());
      ws();
      i++; // =
      ws();
      if (data[i] === '(') {
        i++;
        const parts: Simple[] = [];
        for (;;) {
          ws();
          if (data[i] === ')') {
            i++;
            break;
          }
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
    } catch {
      const semi = data.indexOf(';', s);
      i = semi < 0 ? n : semi + 1;
    }
  }
  return ents;
}

const typesOf = (e: Entity | undefined): string[] => (!e ? [] : 'complex' in e ? e.complex.map((p) => p.type) : [e.type]);
const isRef = (v: Value): v is { ref: number } => !!v && typeof v === 'object' && 'ref' in v;

/** Named colours of DRAUGHTING_PRE_DEFINED_COLOUR (ISO 10303-46). */
const PREDEFINED: Record<string, [number, number, number]> = {
  red: [1, 0, 0],
  green: [0, 1, 0],
  blue: [0, 0, 1],
  yellow: [1, 1, 0],
  magenta: [1, 0, 1],
  cyan: [0, 1, 1],
  black: [0, 0, 0],
  white: [1, 1, 1],
};

export type RGB = [number, number, number];

/**
 * The first surface colour reachable from a style entity: walks PRESENTATION_STYLE_ASSIGNMENT →
 * SURFACE_STYLE_USAGE → SURFACE_SIDE_STYLE → … → COLOUR_RGB, skipping curve and point styles.
 */
function colourOf(ents: Map<number, Entity>, ref: number): RGB | null {
  // Front side (.POSITIVE. / .BOTH.) first; a back-side-only colour (.NEGATIVE.) only if there is nothing else.
  return colourWalk(ents, ref, new Set(), false) ?? colourWalk(ents, ref, new Set(), true);
}

function colourWalk(ents: Map<number, Entity>, ref: number, seen: Set<number>, allowBack: boolean): RGB | null {
  if (seen.has(ref) || seen.size > 64) return null;
  seen.add(ref);
  const e = ents.get(ref);
  if (!e) return null;
  const t = typesOf(e);
  if (t.some((x) => x === 'CURVE_STYLE' || x === 'POINT_STYLE' || x === 'TEXT_STYLE')) return null;
  if (!allowBack && t.includes('SURFACE_STYLE_USAGE')) {
    const side = ('complex' in e ? e.complex.find((x) => x.type === 'SURFACE_STYLE_USAGE')! : e).args[0];
    if (side && typeof side === 'object' && 'enum' in side && side.enum === 'NEGATIVE') return null;
  }
  if (t.includes('COLOUR_RGB')) {
    const p = 'complex' in e ? e.complex.find((x) => x.type === 'COLOUR_RGB')! : e;
    const [r, g, b] = p.args.slice(1).map(Number);
    return [r, g, b].every((v) => Number.isFinite(v)) ? [r, g, b] : null;
  }
  if (t.includes('DRAUGHTING_PRE_DEFINED_COLOUR')) {
    const p = 'complex' in e ? e.complex.find((x) => x.type === 'DRAUGHTING_PRE_DEFINED_COLOUR')! : e;
    return PREDEFINED[String(p.args[0]).toLowerCase()] ?? null;
  }
  const parts = 'complex' in e ? e.complex : [e];
  const walk = (v: Value): RGB | null => {
    if (isRef(v)) return colourWalk(ents, v.ref, seen, allowBack);
    if (Array.isArray(v)) {
      for (const x of v) {
        const c = walk(x);
        if (c) return c;
      }
    }
    return null;
  };
  for (const p of parts) {
    for (const a of p.args) {
      const c = walk(a);
      if (c) return c;
    }
  }
  return null;
}

const SURFACE_TYPE: Record<string, SurfaceParams['type']> = {
  PLANE: 'plane',
  CYLINDRICAL_SURFACE: 'cylinder',
  CONICAL_SURFACE: 'cone',
  SPHERICAL_SURFACE: 'sphere',
  TOROIDAL_SURFACE: 'torus',
  SURFACE_OF_REVOLUTION: 'revolution',
  SURFACE_OF_LINEAR_EXTRUSION: 'extrusion',
  OFFSET_SURFACE: 'offset',
};

export interface StepFaceColour {
  /** Surface type of the face's geometry, for checking the order against OpenCascade's faces. */
  type: SurfaceParams['type'];
  colour: RGB | null;
}

export interface StepColourInfo {
  /** Faces in shell order, each with its own or inherited colour. */
  faces: StepFaceColour[];
  /** Whether the file has any surface colour at all. */
  any: boolean;
}

export function readStepColours(text: string): StepColourInfo {
  if (!/COLOUR_RGB|DRAUGHTING_PRE_DEFINED_COLOUR/.test(text)) return { faces: [], any: false };
  const ents = parseStepEntities(text);
  // Styled items: target entity → colour. Overriding styles win over plain ones.
  const styled = new Map<number, RGB>();
  const overriding = new Map<number, RGB>();
  for (const e of ents.values()) {
    for (const p of 'complex' in e ? e.complex : [e]) {
      if (p.type !== 'STYLED_ITEM' && p.type !== 'OVER_RIDING_STYLED_ITEM') continue;
      const styles = p.args[1];
      const item = p.args[2];
      if (!isRef(item) || !Array.isArray(styles)) continue;
      let c: RGB | null = null;
      for (const s of styles) if (!c && isRef(s)) c = colourOf(ents, s.ref);
      if (c) (p.type === 'OVER_RIDING_STYLED_ITEM' ? overriding : styled).set(item.ref, c);
    }
  }
  const colourFor = (id: number) => overriding.get(id) ?? styled.get(id) ?? null;

  const faces: StepFaceColour[] = [];
  const shellsOf = (body: Simple): { shell: number; inherited: RGB | null }[] => {
    const own = null;
    if (body.type === 'MANIFOLD_SOLID_BREP' && isRef(body.args[1])) return [{ shell: body.args[1].ref, inherited: own }];
    if (body.type === 'BREP_WITH_VOIDS') {
      const out: { shell: number; inherited: RGB | null }[] = [];
      if (isRef(body.args[1])) out.push({ shell: body.args[1].ref, inherited: own });
      if (Array.isArray(body.args[2])) body.args[2].forEach((v) => isRef(v) && out.push({ shell: v.ref, inherited: own }));
      return out;
    }
    if (body.type === 'SHELL_BASED_SURFACE_MODEL' && Array.isArray(body.args[1])) {
      return body.args[1].filter(isRef).map((v) => ({ shell: v.ref, inherited: own }));
    }
    return [];
  };
  for (const [id, e] of ents) {
    if ('complex' in e) continue;
    const shells = shellsOf(e);
    if (!shells.length) continue;
    const bodyColour = colourFor(id);
    for (const { shell } of shells) {
      const se = ents.get(shell) as Simple | undefined;
      if (!se || !Array.isArray(se.args[1])) continue;
      const shellColour = colourFor(shell) ?? bodyColour;
      for (const fr of se.args[1]) {
        if (!isRef(fr)) continue;
        const f = ents.get(fr.ref) as Simple | undefined; // ADVANCED_FACE(name, bounds, geometry, same_sense)
        let type: SurfaceParams['type'] = 'other';
        const g = f && isRef(f.args[2]) ? ents.get(f.args[2].ref) : undefined;
        const gt = typesOf(g);
        type = gt.map((x) => SURFACE_TYPE[x]).find(Boolean) ?? (gt.some((x) => /B_SPLINE_SURFACE/.test(x)) ? 'bspline' : gt.includes('BEZIER_SURFACE') ? 'bezier' : 'other');
        faces.push({ type, colour: colourFor(fr.ref) ?? shellColour });
      }
    }
  }
  return { faces, any: styled.size + overriding.size > 0 };
}

/**
 * Per-face colours for OpenCascade's faces (rgb 0..1, or -1 for none), from the file's colours.
 * Uses the shell order when it matches the B-rep face for face (same count and surface types);
 * otherwise, if the whole file uses one colour, applies it everywhere; else returns no colours.
 */
export function assignColours(faces: FaceInfo[], info: StepColourInfo): { colours: Float32Array; method: 'order' | 'single' | 'none' } {
  const out = new Float32Array(faces.length * 3).fill(-1);
  if (!info.any) return { colours: out, method: 'none' };
  const sameOrder =
    info.faces.length === faces.length &&
    info.faces.every((f, i) => f.type === faces[i].surface.type || f.type === 'other' || faces[i].surface.type === 'other');
  if (sameOrder) {
    info.faces.forEach((f, i) => f.colour && out.set(f.colour, i * 3));
    return { colours: out, method: 'order' };
  }
  const distinct = new Set(info.faces.filter((f) => f.colour).map((f) => f.colour!.join(',')));
  if (distinct.size === 1) {
    const c = info.faces.find((f) => f.colour)!.colour!;
    for (let i = 0; i < faces.length; i++) out.set(c, i * 3);
    return { colours: out, method: 'single' };
  }
  return { colours: out, method: 'none' };
}
