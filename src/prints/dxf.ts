/**
 * DXF prints (spec F-3; plan M9c). dxf-parser (MIT) reads the file; this module turns its entities
 * into a flat list of drawable, measurable shapes in drawing units, with blocks (INSERT) and
 * dimension blocks expanded. Drawn as SVG (crisp at every zoom); picked and measured here.
 *
 * Supported: LINE, LWPOLYLINE/POLYLINE (with bulges), CIRCLE, ARC, ELLIPSE, SPLINE (fit or control
 * points), POINT, SOLID, TEXT, MTEXT, INSERT (nested, scaled, rotated), DIMENSION (its block).
 * Not drawn: HATCH fills, images, 3D solids. Units: $INSUNITS (inches, mm, cm, m, ft); none = mm.
 */
import DxfParser from 'dxf-parser';

export type P2 = [number, number];

export type Shape =
  | { k: 'line'; a: P2; b: P2; dash: boolean; color: string }
  | { k: 'circle'; c: P2; r: number; dash: boolean; color: string }
  /** Counter-clockwise from a0 to a1 (radians). */
  | { k: 'arc'; c: P2; r: number; a0: number; a1: number; dash: boolean; color: string }
  | { k: 'poly'; pts: P2[]; closed: boolean; dash: boolean; color: string }
  | { k: 'text'; at: P2; h: number; rot: number; text: string; color: string; anchor: 'start' | 'middle' | 'end' }
  | { k: 'point'; at: P2; color: string };

export interface DxfDrawing {
  shapes: Shape[];
  /** Extents in drawing units: [minX, minY, maxX, maxY]. */
  box: [number, number, number, number];
  /** Millimetres per drawing unit. */
  mmPerUnit: number;
  unitName: string;
}

const UNITS: Record<number, [number, string]> = { 1: [25.4, 'in'], 2: [304.8, 'ft'], 4: [1, 'mm'], 5: [10, 'cm'], 6: [1000, 'm'] };

/** AutoCAD colour 7 (white/black) and near-white colours draw black on the white sheet. */
function cssColor(rgb: number | undefined, index: number | undefined): string {
  if (rgb === undefined || index === 7 || index === 0 || index === 256) return '#111';
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  if (r + g + b > 600) return '#111';
  // Darken light colours a little so they read on white.
  const k = r * 0.3 + g * 0.59 + b * 0.11 > 170 ? 0.6 : 1;
  return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
}

interface Xf {
  /** x' = a*x + c*y + e ; y' = b*x + d*y + f */
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}
const ID: Xf = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const ap = (t: Xf, x: number, y: number): P2 => [t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f];
const mul = (p: Xf, q: Xf): Xf => ({
  a: p.a * q.a + p.c * q.b,
  b: p.b * q.a + p.d * q.b,
  c: p.a * q.c + p.c * q.d,
  d: p.b * q.c + p.d * q.d,
  e: p.a * q.e + p.c * q.f + p.e,
  f: p.b * q.e + p.d * q.f + p.f,
});
const scaleOf = (t: Xf) => Math.sqrt(Math.abs(t.a * t.d - t.b * t.c));
const rotOf = (t: Xf) => Math.atan2(t.b, t.a);
const mirrored = (t: Xf) => t.a * t.d - t.b * t.c < 0;

/** Points along a bulged polyline segment (bulge = tan(angle/4)). */
function bulgePoints(p: P2, q: P2, bulge: number, out: P2[]): void {
  const ang = 4 * Math.atan(bulge);
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (chord < 1e-12) return;
  const r = chord / (2 * Math.sin(Math.abs(ang) / 2));
  const mx = (p[0] + q[0]) / 2;
  const my = (p[1] + q[1]) / 2;
  const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) * Math.sign(bulge) * (Math.abs(ang) > Math.PI ? -1 : 1);
  const nx = -(q[1] - p[1]) / chord;
  const ny = (q[0] - p[0]) / chord;
  const cx = mx + nx * h;
  const cy = my + ny * h;
  const a0 = Math.atan2(p[1] - cy, p[0] - cx);
  const n = Math.max(4, Math.ceil((Math.abs(ang) / Math.PI) * 24));
  for (let i = 1; i < n; i++) {
    const a = a0 + (ang * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
}

/** Uniform B-spline or fit points, as a polyline. */
function splinePoints(e: any): P2[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (Array.isArray(e.fitPoints) && e.fitPoints.length >= 2) return e.fitPoints.map((p: any) => [p.x, p.y] as P2); // eslint-disable-line @typescript-eslint/no-explicit-any
  const cps: P2[] = (e.controlPoints ?? []).map((p: any) => [p.x, p.y] as P2); // eslint-disable-line @typescript-eslint/no-explicit-any
  const k: number[] = e.knotValues ?? [];
  const deg: number = e.degreeOfSplineCurve ?? 3;
  if (cps.length < 2 || k.length !== cps.length + deg + 1) return cps;
  const out: P2[] = [];
  const t0 = k[deg];
  const t1 = k[cps.length];
  const N = Math.max(16, cps.length * 8);
  for (let s = 0; s <= N; s++) {
    const t = Math.min(t1 - 1e-9, t0 + ((t1 - t0) * s) / N);
    let span = deg;
    while (span < cps.length - 1 && t >= k[span + 1]) span++;
    // de Boor
    const d: P2[] = [];
    for (let j = 0; j <= deg; j++) d.push([...cps[span - deg + j]] as P2);
    for (let r = 1; r <= deg; r++) {
      for (let j = deg; j >= r; j--) {
        const i = span - deg + j;
        const den = k[i + deg - r + 1] - k[i];
        const al = den === 0 ? 0 : (t - k[i]) / den;
        d[j] = [(1 - al) * d[j - 1][0] + al * d[j][0], (1 - al) * d[j - 1][1] + al * d[j][1]];
      }
    }
    out.push(d[deg]);
  }
  return out;
}

const MTEXT_CODES = /\\[ACcFfHhQTWp][^;]*;|\\[LlOoKk]|[{}]/g;

export function parseDxf(text: string): DxfDrawing {
  const parser = new DxfParser();
  const dxf: any = parser.parseSync(text); // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!dxf) throw new Error('no drawing found');
  const layers: Record<string, any> = dxf.tables?.layer?.layers ?? {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const blocks: Record<string, any> = dxf.blocks ?? {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const shapes: Shape[] = [];
  const dashed = (lt: unknown) => typeof lt === 'string' && /DASH|HIDDEN|CENTER|PHANTOM|DOT/i.test(lt);

  const walk = (ents: any[], t: Xf, depth: number, parentColor?: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (depth > 12) return;
    for (const e of ents ?? []) {
      const layer = layers[e.layer];
      if (layer && (layer.visible === false || layer.frozen)) continue;
      const byBlock = e.colorIndex === 0;
      const color = byBlock && parentColor ? parentColor : e.color !== undefined && e.colorIndex !== 256 ? cssColor(e.color, e.colorIndex) : cssColor(layer?.color, layer?.colorIndex);
      const dash = dashed(e.lineType && e.lineType !== 'BYLAYER' ? e.lineType : layer?.lineType);
      const s = scaleOf(t);
      switch (e.type) {
        case 'LINE':
          if (e.vertices?.length >= 2) shapes.push({ k: 'line', a: ap(t, e.vertices[0].x, e.vertices[0].y), b: ap(t, e.vertices[1].x, e.vertices[1].y), dash, color });
          break;
        case 'LWPOLYLINE':
        case 'POLYLINE': {
          const vs = (e.vertices ?? []).filter((v: any) => Number.isFinite(v.x) && Number.isFinite(v.y)); // eslint-disable-line @typescript-eslint/no-explicit-any
          if (vs.length < 2) break;
          const closed = !!e.shape || !!(e.closed);
          const raw: P2[] = [];
          const n = closed ? vs.length : vs.length - 1;
          raw.push([vs[0].x, vs[0].y]);
          for (let i = 0; i < n; i++) {
            const p = vs[i];
            const q = vs[(i + 1) % vs.length];
            if (p.bulge) bulgePoints([p.x, p.y], [q.x, q.y], p.bulge, raw);
            if (i < vs.length - 1 || !closed) raw.push([q.x, q.y]);
          }
          // A polyline of straight segments measures segment by segment.
          const hasBulge = vs.some((v: any) => v.bulge); // eslint-disable-line @typescript-eslint/no-explicit-any
          if (!hasBulge && vs.length <= 64) {
            const pts = vs.map((v: any) => ap(t, v.x, v.y)); // eslint-disable-line @typescript-eslint/no-explicit-any
            for (let i = 0; i < n; i++) shapes.push({ k: 'line', a: pts[i], b: pts[(i + 1) % pts.length], dash, color });
          } else shapes.push({ k: 'poly', pts: raw.map((p) => ap(t, p[0], p[1])), closed, dash, color });
          break;
        }
        case 'CIRCLE':
          shapes.push({ k: 'circle', c: ap(t, e.center.x, e.center.y), r: e.radius * s, dash, color });
          break;
        case 'ARC': {
          // dxf-parser gives radians. A mirrored transform reverses the direction.
          const rot = rotOf(t);
          let a0 = e.startAngle + rot;
          let a1 = e.endAngle + rot;
          if (mirrored(t)) [a0, a1] = [Math.PI - e.endAngle + rot, Math.PI - e.startAngle + rot];
          shapes.push({ k: 'arc', c: ap(t, e.center.x, e.center.y), r: e.radius * s, a0, a1, dash, color });
          break;
        }
        case 'ELLIPSE': {
          const c = e.center;
          const mx = e.majorAxisEndPoint.x;
          const my = e.majorAxisEndPoint.y;
          const ratio = e.axisRatio ?? 1;
          const u0 = e.startAngle ?? 0;
          let u1 = e.endAngle ?? Math.PI * 2;
          if (u1 <= u0) u1 += Math.PI * 2;
          const pts: P2[] = [];
          const N = 72;
          for (let i = 0; i <= N; i++) {
            const u = u0 + ((u1 - u0) * i) / N;
            const x = c.x + mx * Math.cos(u) - my * ratio * Math.sin(u);
            const y = c.y + my * Math.cos(u) + mx * ratio * Math.sin(u);
            pts.push(ap(t, x, y));
          }

          shapes.push({ k: 'poly', pts, closed: false, dash, color });
          break;
        }
        case 'SPLINE': {
          const pts = splinePoints(e).map((p) => ap(t, p[0], p[1]));
          if (pts.length >= 2) shapes.push({ k: 'poly', pts, closed: !!e.closed, dash, color });
          break;
        }
        case 'SOLID':
        case '3DFACE': {
          const pts = (e.points ?? e.vertices ?? []).map((p: any) => ap(t, p.x, p.y)); // eslint-disable-line @typescript-eslint/no-explicit-any
          if (pts.length >= 3) shapes.push({ k: 'poly', pts: e.type === 'SOLID' && pts.length === 4 ? [pts[0], pts[1], pts[3], pts[2]] : pts, closed: true, dash: false, color });
          break;
        }
        case 'POINT':
          // Dimension definition points are drawn by their block; skip them.
          if (e.layer !== 'Defpoints' && e.layer !== 'DEFPOINTS' && depth === 0) shapes.push({ k: 'point', at: ap(t, e.position.x, e.position.y), color });
          break;
        case 'TEXT':
        case 'MTEXT':
        case 'ATTRIB': {
          const p = e.type === 'MTEXT' ? e.position : e.startPoint ?? e.position;
          if (!p) break;
          const raw = String(e.text ?? '');
          const text = (e.type === 'MTEXT' ? raw.replace(/\\P/g, '\n').replace(MTEXT_CODES, '') : raw)
            .replace(/%%[cC]/g, 'Ø')
            .replace(/%%[dD]/g, '°')
            .replace(/%%[pP]/g, '±');
          const h = (e.textHeight ?? e.height ?? 2.5) * s;
          const rot = ((e.rotation ?? 0) * Math.PI) / 180 + rotOf(t);
          const halign = e.halign ?? (e.attachmentPoint ? ((e.attachmentPoint - 1) % 3) : 0);
          const at = e.type === 'TEXT' && halign && e.endPoint ? e.endPoint : p;
          // MTEXT: the insertion point is the top (1-3), middle (4-6) or bottom (7-9) of the text.
          const ap9 = e.type === 'MTEXT' ? (e.attachmentPoint ?? 1) : 7;
          const down = ap9 <= 3 ? h : ap9 <= 6 ? h / 2 : 0;
          const base = ap(t, at.x, at.y);
          const off: P2 = [Math.sin(rot) * down, -Math.cos(rot) * down];
          for (const [i, line] of text.split('\n').entries()) {
            shapes.push({
              k: 'text',
              at: [base[0] + off[0] + Math.sin(rot) * h * 1.4 * i, base[1] + off[1] - Math.cos(rot) * h * 1.4 * i],
              h,
              rot,
              text: line,
              color,
              anchor: halign === 1 ? 'middle' : halign === 2 ? 'end' : 'start',
            });
          }
          break;
        }
        case 'INSERT': {
          const b = blocks[e.name];
          if (!b) break;
          const sx = e.xScale ?? 1;
          const sy = e.yScale ?? 1;
          const r = ((e.rotation ?? 0) * Math.PI) / 180;
          const bp = b.position ?? { x: 0, y: 0 };
          const cols = Math.max(1, e.columnCount ?? 1);
          const rows = Math.max(1, e.rowCount ?? 1);
          for (let ci = 0; ci < cols; ci++)
            for (let ri = 0; ri < rows; ri++) {
              const ox = e.position.x + Math.cos(r) * (e.columnSpacing ?? 0) * ci - Math.sin(r) * (e.rowSpacing ?? 0) * ri;
              const oy = e.position.y + Math.sin(r) * (e.columnSpacing ?? 0) * ci + Math.cos(r) * (e.rowSpacing ?? 0) * ri;
              const local: Xf = { a: Math.cos(r) * sx, b: Math.sin(r) * sx, c: -Math.sin(r) * sy, d: Math.cos(r) * sy, e: ox, f: oy };
              const toBase: Xf = { ...ID, e: -bp.x, f: -bp.y };
              walk(b.entities, mul(t, mul(local, toBase)), depth + 1, color);
            }
          break;
        }
        case 'DIMENSION': {
          const b = blocks[e.block];
          if (b) walk(b.entities, t, depth + 1, color);
          break;
        }
      }
    }
  };
  walk(dxf.entities ?? [], ID, 0);
  if (shapes.length === 0) throw new Error('the drawing has nothing this viewer can draw');

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (p: P2) => {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
    x0 = Math.min(x0, p[0]);
    y0 = Math.min(y0, p[1]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  };
  for (const sh of shapes) {
    if (sh.k === 'line') (add(sh.a), add(sh.b));
    else if (sh.k === 'circle' || sh.k === 'arc') (add([sh.c[0] - sh.r, sh.c[1] - sh.r]), add([sh.c[0] + sh.r, sh.c[1] + sh.r]));
    else if (sh.k === 'poly') sh.pts.forEach(add);
    else if (sh.k === 'text') (add(sh.at), add([sh.at[0] + Math.cos(sh.rot) * sh.h * 0.6 * sh.text.length, sh.at[1] + Math.sin(sh.rot) * sh.h * 0.6 * sh.text.length + sh.h]));
    else add(sh.at);
  }
  const ins = Number(dxf.header?.$INSUNITS ?? 0);
  const [mmPerUnit, unitName] = UNITS[ins] ?? [1, 'mm'];
  return { shapes, box: [x0, y0, x1, y1], mmPerUnit, unitName };
}

/* ------------------------------------------------------------------------------------------------
 * Picking and measuring
 * ---------------------------------------------------------------------------------------------- */

export type DxfPick =
  | { kind: 'point'; p: P2; what: string }
  | { kind: 'line'; a: P2; b: P2; at: P2 }
  | { kind: 'circle'; c: P2; r: number; at: P2; full: boolean; a0?: number; a1?: number };

const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function closestOnSeg(p: P2, a: P2, b: P2): P2 {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return [a[0] + dx * t, a[1] + dy * t];
}

const onArc = (ang: number, a0: number, a1: number) => {
  const tau = Math.PI * 2;
  const n = (x: number) => ((x % tau) + tau) % tau;
  const span = n(a1 - a0) || tau;
  return n(ang - a0) <= span + 1e-9;
};

/**
 * What's under a point (drawing units), within `tol`: a snap point (end, centre) first, then the
 * nearest line, circle or arc.
 */
export function pickDxf(d: DxfDrawing, p: P2, tol: number): DxfPick | null {
  let best: { pick: DxfPick; d: number } | null = null;
  const consider = (pick: DxfPick, dd: number) => {
    if (dd <= tol && (!best || dd < best.d)) best = { pick, d: dd };
  };
  // Snap points get a slightly larger zone, then win ties.
  const snapTol = tol * 1.2;
  let snap: { pick: DxfPick; d: number } | null = null;
  const snapAt = (q: P2, what: string) => {
    const dd = dist(p, q);
    if (dd <= snapTol && (!snap || dd < snap.d)) snap = { pick: { kind: 'point', p: q, what }, d: dd };
  };
  for (const s of d.shapes) {
    if (s.k === 'line') {
      snapAt(s.a, 'End point');
      snapAt(s.b, 'End point');
      snapAt([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], 'Midpoint');
      const q = closestOnSeg(p, s.a, s.b);
      consider({ kind: 'line', a: s.a, b: s.b, at: q }, dist(p, q));
    } else if (s.k === 'circle' || s.k === 'arc') {
      snapAt(s.c, 'Centre');
      if (s.k === 'arc') {
        snapAt([s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)], 'End point');
        snapAt([s.c[0] + s.r * Math.cos(s.a1), s.c[1] + s.r * Math.sin(s.a1)], 'End point');
      }
      const ang = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
      if (s.k === 'arc' && !onArc(ang, s.a0, s.a1)) continue;
      const at: P2 = [s.c[0] + s.r * Math.cos(ang), s.c[1] + s.r * Math.sin(ang)];
      consider(s.k === 'circle' ? { kind: 'circle', c: s.c, r: s.r, at, full: true } : { kind: 'circle', c: s.c, r: s.r, at, full: false, a0: s.a0, a1: s.a1 }, Math.abs(dist(p, s.c) - s.r));
    } else if (s.k === 'poly') {
      for (let i = 0; i + 1 < s.pts.length; i++) {
        const q = closestOnSeg(p, s.pts[i], s.pts[i + 1]);
        consider({ kind: 'point', p: q, what: 'Point on curve' }, dist(p, q));
      }
    } else if (s.k === 'point') snapAt(s.at, 'Point');
  }
  return (snap as { pick: DxfPick } | null)?.pick ?? (best as { pick: DxfPick } | null)?.pick ?? null;
}

export interface PrintValue {
  key: string;
  label: string;
  q: 'length' | 'angle' | 'count';
  v: number;
  prefix?: string;
}

export interface PrintMeasurement {
  title: string;
  primary: PrintValue;
  values: PrintValue[];
  /** Lines to draw on the sheet (drawing units). */
  marks: { a: P2; b: P2 }[];
}

const len = (key: string, label: string, v: number, prefix?: string): PrintValue => ({ key, label, q: 'length', v, ...(prefix ? { prefix } : {}) });
const ang = (key: string, label: string, v: number): PrintValue => ({ key, label, q: 'angle', v });
const pointOf = (p: DxfPick): P2 => (p.kind === 'point' ? p.p : p.kind === 'circle' ? p.c : p.at);

/**
 * The circular pattern a circle belongs to on a DXF: circles of the same radius whose centres lie on
 * one circle with it (at least 3). Returns the bolt-circle centre and radius, the members and spacing.
 */
export function dxfPattern(d: DxfDrawing, c: P2, r: number): { centre: P2; radius: number; n: number; gaps: number[] } | null {
  const size = Math.max(d.box[2] - d.box[0], d.box[3] - d.box[1], 1e-9);
  const tol = size * 1e-6;
  const pts: P2[] = [];
  for (const s of d.shapes) if (s.k === 'circle' && Math.abs(s.r - r) <= Math.max(tol, r * 1e-6) && !pts.some((q) => dist(q, s.c) <= tol)) pts.push(s.c);
  if (pts.length < 3) return null;
  const others = pts.filter((q) => dist(q, c) > tol).sort((a, b) => dist(a, c) - dist(b, c)).slice(0, 40);
  let best: { centre: P2; radius: number; members: P2[] } | null = null;
  for (let i = 0; i < others.length; i++)
    for (let j = i + 1; j < others.length; j++) {
      const [a, b, e] = [c, others[i], others[j]];
      const dd = 2 * (a[0] * (b[1] - e[1]) + b[0] * (e[1] - a[1]) + e[0] * (a[1] - b[1]));
      if (Math.abs(dd) < 1e-12 * size * size) continue;
      const a2 = a[0] ** 2 + a[1] ** 2;
      const b2 = b[0] ** 2 + b[1] ** 2;
      const e2 = e[0] ** 2 + e[1] ** 2;
      const centre: P2 = [(a2 * (b[1] - e[1]) + b2 * (e[1] - a[1]) + e2 * (a[1] - b[1])) / dd, (a2 * (e[0] - b[0]) + b2 * (a[0] - e[0]) + e2 * (b[0] - a[0])) / dd];
      const R = dist(a, centre);
      if (R > size * 10) continue;
      const members = pts.filter((q) => Math.abs(dist(q, centre) - R) <= Math.max(tol, R * 1e-6));
      if (!best || members.length > best.members.length || (members.length === best.members.length && R < best.radius)) best = { centre, radius: R, members };
    }
  if (!best || best.members.length < 3) return null;
  const angs = best.members.map((q) => Math.atan2(q[1] - best!.centre[1], q[0] - best!.centre[0])).sort((x, y) => x - y);
  const gaps = angs.map((x, i) => (i + 1 < angs.length ? angs[i + 1] - x : angs[0] + 2 * Math.PI - x));
  return { centre: best.centre, radius: best.radius, n: best.members.length, gaps };
}

/** Measure one or two picks. Lengths come back in mm (k = mm per drawing unit); `d` finds hole patterns. */
export function measureDxf(picks: DxfPick[], k: number, d?: DxfDrawing): PrintMeasurement | null {
  if (picks.length === 1) {
    const p = picks[0];
    // A circle in a circular pattern: the pattern is the answer (user request: call out hole patterns).
    const pat = p.kind === 'circle' && p.full && d ? dxfPattern(d, p.c, p.r) : null;
    if (p.kind === 'circle' && pat) {
      const equal = Math.max(...pat.gaps) - Math.min(...pat.gaps) <= 1e-5;
      const values: PrintValue[] = [
        len('holeDiameter', 'Hole diameter', 2 * p.r * k, 'Ø'),
        { key: 'count', label: 'Holes', q: 'count', v: pat.n },
      ];
      if (equal) values.push(ang('pitchAngle', 'Angle between holes', pat.gaps[0]), len('pitch', 'Centre to centre (neighbours)', 2 * pat.radius * Math.sin(pat.gaps[0] / 2) * k));
      return {
        title: `${pat.n}× Ø${+(2 * p.r * k).toFixed(3)} hole pattern${equal ? ', equally spaced' : ''}`,
        primary: len('boltCircle', 'Bolt circle diameter', 2 * pat.radius * k, 'Ø'),
        values,
        marks: [{ a: pat.centre, b: p.c }],
      };
    }
    if (p.kind === 'line') {
      const L = dist(p.a, p.b);
      return { title: 'Line', primary: len('length', 'Length', L * k), values: [len('dx', 'ΔX', Math.abs(p.b[0] - p.a[0]) * k), len('dy', 'ΔY', Math.abs(p.b[1] - p.a[1]) * k), ang('angle', 'Angle to X', Math.atan2(Math.abs(p.b[1] - p.a[1]), Math.abs(p.b[0] - p.a[0])))], marks: [{ a: p.a, b: p.b }] };
    }
    if (p.kind === 'circle') {
      if (p.full) return { title: 'Circle', primary: len('diameter', 'Diameter', 2 * p.r * k, 'Ø'), values: [len('radius', 'Radius', p.r * k, 'R')], marks: [{ a: [p.c[0] - p.r, p.c[1]], b: [p.c[0] + p.r, p.c[1]] }] };
      const tau = Math.PI * 2;
      const span = ((((p.a1! - p.a0!) % tau) + tau) % tau) || tau;
      const values: PrintValue[] = [len('diameter', 'Diameter', 2 * p.r * k, 'Ø'), ang('sweep', 'Angle', span), len('arcLength', 'Arc length', p.r * span * k)];
      const marks = [{ a: p.c, b: p.at }];
      // A corner radius: where its tangent lines meet (the corner as programmed: two lines, then the radius).
      if (span < Math.PI - 1e-6) {
        const mid = p.a0! + span / 2;
        const dc = p.r / Math.cos(span / 2);
        const corner: P2 = [p.c[0] + dc * Math.cos(mid), p.c[1] + dc * Math.sin(mid)];
        const e1: P2 = [p.c[0] + p.r * Math.cos(p.a0!), p.c[1] + p.r * Math.sin(p.a0!)];
        const e2: P2 = [p.c[0] + p.r * Math.cos(p.a0! + span), p.c[1] + p.r * Math.sin(p.a0! + span)];
        values.push(
          len('cornerX', 'Sharp corner X', corner[0] * k),
          len('cornerY', 'Sharp corner Y', corner[1] * k),
          ang('cornerAngle', 'Angle between the lines', Math.PI - span),
          len('setback', 'Corner to start of radius', p.r * Math.tan(span / 2) * k),
        );
        marks.push({ a: e1, b: corner }, { a: e2, b: corner });
      }
      return { title: 'Arc', primary: len('radius', 'Radius', p.r * k, 'R'), values, marks };
    }
    return null;
  }
  if (picks.length !== 2) return null;
  const [p, q] = picks;
  if (p.kind === 'line' && q.kind === 'line') {
    const u: P2 = [p.b[0] - p.a[0], p.b[1] - p.a[1]];
    const v: P2 = [q.b[0] - q.a[0], q.b[1] - q.a[1]];
    const cross = u[0] * v[1] - u[1] * v[0];
    const lu = Math.hypot(...u);
    const lv = Math.hypot(...v);
    if (Math.abs(cross) / (lu * lv) < 1e-6) {
      // Parallel: the gap between them.
      const n: P2 = [-u[1] / lu, u[0] / lu];
      const g = (q.a[0] - p.a[0]) * n[0] + (q.a[1] - p.a[1]) * n[1];
      const from = p.at;
      const to: P2 = [from[0] + n[0] * g, from[1] + n[1] * g];
      return { title: 'Distance between lines', primary: len('distance', 'Distance', Math.abs(g) * k), values: [], marks: [{ a: from, b: to }] };
    }
    const a = Math.acos(Math.min(1, Math.abs(u[0] * v[0] + u[1] * v[1]) / (lu * lv)));
    return { title: 'Angle between lines', primary: ang('angle', 'Angle', a), values: [ang('supplement', 'Supplement', Math.PI - a)], marks: [] };
  }
  if (p.kind === 'circle' && q.kind === 'circle') {
    const cc = dist(p.c, q.c);
    return { title: 'Circle to circle', primary: len('centres', 'Centre to centre', cc * k), values: [len('dx', 'ΔX', Math.abs(q.c[0] - p.c[0]) * k), len('dy', 'ΔY', Math.abs(q.c[1] - p.c[1]) * k), len('edgeGap', 'Closest edges', Math.max(0, cc - p.r - q.r) * k)], marks: [{ a: p.c, b: q.c }] };
  }
  if ((p.kind === 'line') !== (q.kind === 'line') && (p.kind === 'line' || q.kind === 'line')) {
    const L = (p.kind === 'line' ? p : q) as Extract<DxfPick, { kind: 'line' }>;
    const o = pointOf(p.kind === 'line' ? q : p);
    const u: P2 = [L.b[0] - L.a[0], L.b[1] - L.a[1]];
    const lu = Math.hypot(...u);
    const n: P2 = [-u[1] / lu, u[0] / lu];
    const g = (o[0] - L.a[0]) * n[0] + (o[1] - L.a[1]) * n[1];
    return { title: 'Point to line', primary: len('distance', 'Distance', Math.abs(g) * k), values: [], marks: [{ a: o, b: [o[0] - n[0] * g, o[1] - n[1] * g] }] };
  }
  const a = pointOf(p);
  const b = pointOf(q);
  return { title: 'Point to point', primary: len('distance', 'Distance', dist(a, b) * k), values: [len('dx', 'ΔX', Math.abs(b[0] - a[0]) * k), len('dy', 'ΔY', Math.abs(b[1] - a[1]) * k)], marks: [{ a, b }] };
}
