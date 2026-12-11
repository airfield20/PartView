/**
 * Callouts (spec: Callouts, C-1 … C-8; plan M8). Pure data and helpers: no DOM, no viewer.
 *
 * A callout is a measurement turned into a numbered balloon, or a free note pinned to a point.
 * It keeps:
 *   - the picks it was measured from (B-rep ids and points), to redraw its dimension lines;
 *   - the measured value itself (C-8), so it reads correctly even if the geometry can't be found;
 *   - the camera view it was made in, so tapping it shows the part as its author saw it;
 *   - a note, an optional tolerance, a severity, and who added it.
 * Lengths are in mm and angles in radians, like everything in a package.
 */
import type { Measurement, Ref, Value } from '../measure/measure';

export type Vec3 = [number, number, number];

export interface CalloutView {
  cam: Vec3;
  target: Vec3;
  ortho: boolean;
}

export type Severity = 'info' | 'check' | 'critical';

/** C-3: ± (plus/minus from nominal) or limits (upper/lower), plus free text (thread, finish…). */
export interface Tolerance {
  kind: 'none' | 'pm' | 'limit';
  /** In the units of the callout's main value (mm, or radians for an angle). pm: +plus / −minus (both ≥ 0). limit: upper and lower. */
  plus?: number;
  minus?: number;
  upper?: number;
  lower?: number;
  spec?: string;
}

/** C-6: where a callout's balloon sits on a print: file id, page (1-based), point 0..1 from top left. */
export interface Pin {
  file: string;
  page: number;
  xy: [number, number];
  /** Where its balloon was dragged to, from xy, in page fractions (none: the balloon sits on the point). */
  off?: [number, number];
}

export interface Callout {
  /** Stable id, never reused in a package. */
  id: string;
  /** Balloon number, 1-based, in list order. */
  n: number;
  kind: 'measure' | 'note';
  /** Measuring tool id (tools registry) for a measurement callout. */
  tool?: string;
  refs: Ref[];
  /** Snapshot of the measurement (C-8): title, main value, other values. */
  value?: { title: string; primary: Value; values: Value[]; approx?: boolean };
  /** Where the balloon's leader points (mm). */
  anchor: Vec3;
  note: string;
  tol?: Tolerance;
  severity: Severity;
  view: CalloutView;
  /** Who added it: the designer, or the machinist (editing in View mode). */
  by: 'author' | 'machinist';
  /** C-6: its balloon on a print (M9). */
  pin?: Pin;
  /** The author's name for it (user request); none: its measurement type and value. */
  name?: string;
  /** Where its 3D balloon was dragged to: screen px from the anchor (none: up and to the right). */
  balloon?: [number, number];
  /** false: made on a print, with no place on the 3D model (anchor and view are placeholders). */
  on3d?: boolean;
  /** Its file changed and the author kept it (M13): shown as Outdated until edited or marked correct. */
  outdated?: boolean;
}

/** The callout has a balloon on the 3D model. */
export const isOn3d = (c: Callout) => c.on3d !== false;

/** Does the callout sit on this file: its 3D balloon on the model, or its pin on this print (M13)? */
export const calloutOnFile = (c: Callout, fileId: string, isModel: boolean) => (isModel ? isOn3d(c) : c.pin?.file === fileId);

export const NOTE_MAX = 500;

/** Where to anchor a balloon for a measurement: the middle of its first dimension, else its first pick. */
export function anchorFor(m: Measurement | null, picks: Ref[]): Vec3 {
  const d = m?.dims[0];
  if (d) {
    switch (d.t) {
      case 'linear':
        return mid(d.a, d.b);
      case 'diameter':
      case 'radius':
        return [...d.center] as Vec3;
      case 'angle':
        return [...d.at] as Vec3;
      case 'point':
        return [...d.p] as Vec3;
      case 'box':
        return [d.max[0], d.max[1], d.max[2]];
      case 'axis':
        return mid(d.a, d.b);
    }
  }
  return picks[0] ? ([...picks[0].point] as Vec3) : [0, 0, 0];
}

const mid = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

let seq = 0;
/** A fresh id, unique within this session and across packages merged later. */
export function newCalloutId(existing: Callout[]): string {
  const used = new Set(existing.map((c) => c.id));
  let id: string;
  do id = `c${Date.now().toString(36)}${(seq++).toString(36)}`;
  while (used.has(id));
  return id;
}

/** Renumber in list order (1, 2, 3 …). */
export function renumber(list: Callout[]): Callout[] {
  return list.map((c, i) => (c.n === i + 1 ? c : { ...c, n: i + 1 }));
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const vec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

function parseValue(v: any): Value | null { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!v || typeof v.key !== 'string' || typeof v.label !== 'string' || typeof v.q !== 'string') return null;
  const ok = typeof v.v === 'number' || typeof v.v === 'string' || vec3(v.v);
  if (!ok) return null;
  const out: Value = { key: v.key, label: v.label, q: v.q, v: v.v };
  if (typeof v.prefix === 'string') out.prefix = v.prefix;
  return out;
}

/**
 * Callouts from a package, checked one by one: a damaged callout is dropped, never the package.
 * Numbers are made consecutive again.
 */
export function parseCallouts(raw: unknown): Callout[] {
  if (!Array.isArray(raw)) return [];
  const out: Callout[] = [];
  for (const c of raw as any[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!c || typeof c.id !== 'string' || (c.kind !== 'measure' && c.kind !== 'note')) continue;
    const pin = parsePin(c.pin);
    const on3d = c.on3d !== false || !pin;
    if (on3d && (!vec3(c.anchor) || !c.view || !vec3(c.view.cam) || !vec3(c.view.target))) continue;
    const view: CalloutView = c.view && vec3(c.view.cam) && vec3(c.view.target) ? { cam: c.view.cam, target: c.view.target, ortho: !!c.view.ortho } : { cam: [100, -100, 80], target: [0, 0, 0], ortho: true };
    const refs: Ref[] = Array.isArray(c.refs)
      ? c.refs
          .filter((r: any) => r && (r.kind === 'face' || r.kind === 'edge' || r.kind === 'vertex' || r.kind === 'point') && Number.isInteger(r.id) && vec3(r.point)) // eslint-disable-line @typescript-eslint/no-explicit-any
          .map((r: Ref) => ({ kind: r.kind, id: r.id, point: r.point }))
      : [];
    let value: Callout['value'];
    if (c.value && typeof c.value.title === 'string') {
      const primary = parseValue(c.value.primary);
      if (primary) value = { title: c.value.title, primary, values: (Array.isArray(c.value.values) ? c.value.values : []).map(parseValue).filter(Boolean) as Value[], ...(c.value.approx ? { approx: true } : {}) };
    }
    let tol: Tolerance | undefined;
    if (c.tol && (c.tol.kind === 'pm' || c.tol.kind === 'limit' || c.tol.kind === 'none')) {
      tol = { kind: c.tol.kind };
      for (const k of ['plus', 'minus', 'upper', 'lower'] as const) {
        const v = num(c.tol[k]);
        if (v !== undefined) tol[k] = v;
      }
      if (typeof c.tol.spec === 'string' && c.tol.spec) tol.spec = c.tol.spec.slice(0, 200);
    }
    out.push({
      id: c.id,
      n: 0,
      kind: c.kind,
      ...(typeof c.tool === 'string' ? { tool: c.tool } : {}),
      refs,
      ...(value ? { value } : {}),
      anchor: vec3(c.anchor) ? c.anchor : [0, 0, 0],
      note: typeof c.note === 'string' ? c.note.slice(0, NOTE_MAX) : '',
      ...(tol ? { tol } : {}),
      severity: c.severity === 'check' || c.severity === 'critical' ? c.severity : 'info',
      view,
      by: c.by === 'machinist' ? 'machinist' : 'author',
      ...(pin ? { pin } : {}),
      ...(typeof c.name === 'string' && c.name.trim() ? { name: c.name.trim().slice(0, NAME_MAX) } : {}),
      ...(pair(c.balloon, 4000) ? { balloon: [Math.round(c.balloon[0]), Math.round(c.balloon[1])] as [number, number] } : {}),
      ...(on3d ? {} : { on3d: false }),
      ...(c.outdated === true ? { outdated: true } : {}),
    });
  }
  return renumber(out);
}

/** Two finite numbers, each within ±limit. */
const pair = (v: any, limit: number): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((x: unknown) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= limit); // eslint-disable-line @typescript-eslint/no-explicit-any

function parsePin(p: any): Pin | undefined { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!p || typeof p.file !== 'string' || !Number.isInteger(p.page) || p.page < 1) return undefined;
  if (!Array.isArray(p.xy) || p.xy.length !== 2 || !p.xy.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))) return undefined;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const pin: Pin = { file: p.file, page: p.page, xy: [clamp(p.xy[0]), clamp(p.xy[1])] };
  if (pair(p.off, 2)) pin.off = [p.off[0], p.off[1]];
  return pin;
}

/** A callout as package JSON, with a fixed key order (deterministic packages). */
export function calloutJson(c: Callout): Record<string, unknown> {
  const o: Record<string, unknown> = { id: c.id, n: c.n, kind: c.kind };
  if (c.tool) o.tool = c.tool;
  o.refs = c.refs.map((r) => ({ kind: r.kind, id: r.id, point: r.point }));
  if (c.value) {
    const v = (x: Value) => ({ key: x.key, label: x.label, q: x.q, v: x.v, ...(x.prefix ? { prefix: x.prefix } : {}) });
    o.value = { title: c.value.title, primary: v(c.value.primary), values: c.value.values.map(v), ...(c.value.approx ? { approx: true } : {}) };
  }
  o.anchor = c.anchor;
  o.note = c.note;
  if (c.tol && c.tol.kind !== 'none') {
    const t: Record<string, unknown> = { kind: c.tol.kind };
    for (const k of ['plus', 'minus', 'upper', 'lower'] as const) if (c.tol[k] !== undefined) t[k] = c.tol[k];
    if (c.tol.spec) t.spec = c.tol.spec;
    o.tol = t;
  } else if (c.tol?.spec) {
    o.tol = { kind: 'none', spec: c.tol.spec };
  }
  o.severity = c.severity;
  o.view = { cam: c.view.cam, target: c.view.target, ortho: c.view.ortho };
  o.by = c.by;
  if (c.pin) o.pin = { file: c.pin.file, page: c.pin.page, xy: [round6(c.pin.xy[0]), round6(c.pin.xy[1])], ...(c.pin.off ? { off: [round6(c.pin.off[0]), round6(c.pin.off[1])] } : {}) };
  if (c.name) o.name = c.name;
  if (c.balloon) o.balloon = [Math.round(c.balloon[0]), Math.round(c.balloon[1])];
  if (c.on3d === false) o.on3d = false;
  if (c.outdated) o.outdated = true;
  return o;
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Callout title for lists and cards: "Hole diameter", or "Note". */
/** Longest callout name (characters). */
export const NAME_MAX = 60;

export function calloutTitle(c: Callout): string {
  return c.kind === 'note' ? 'Note' : c.value?.title ?? 'Measurement';
}

/**
 * Tolerance as text, in the given formatter's units: "+0.013 / −0.000", "6.350 – 6.363", plus spec.
 * `fmt` formats a bare number in the session units (no unit suffix).
 */
export function toleranceText(t: Tolerance | undefined, fmt: (mm: number) => string): string {
  if (!t) return '';
  const parts: string[] = [];
  if (t.kind === 'pm' && (t.plus !== undefined || t.minus !== undefined)) {
    if (t.plus !== undefined && t.minus !== undefined && Math.abs(t.plus - t.minus) < 1e-12) parts.push(`± ${fmt(t.plus)}`);
    else parts.push(`+${fmt(t.plus ?? 0)} / −${fmt(t.minus ?? 0)}`);
  }
  if (t.kind === 'limit' && (t.upper !== undefined || t.lower !== undefined)) parts.push(`${fmt(t.lower ?? 0)} – ${fmt(t.upper ?? 0)}`);
  if (t.spec) parts.push(t.spec);
  return parts.join(' · ');
}
