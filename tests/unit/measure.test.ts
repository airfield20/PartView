import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import initOpenCascade from 'replicad-opencascadejs';
import { extractStep } from '../../src/importers/occtExtract';
import type { StepModel } from '../../src/importers/stepModel';
import { Geometry, type Vec3 } from '../../src/geometry/brep';
import { TOOLS, applyPick, promptFor, resultFor, toolById, type ToolId } from '../../src/tools/registry';
import { boxCorners } from '../../src/measure/measure';
import { formatValue } from '../../src/ui/format';
import type { Measurement, Ref, Value } from '../../src/measure/measure';
import { demoModel } from '../../src/viewer/demoModel';

/* eslint-disable @typescript-eslint/no-explicit-any */
const dir = new URL('../../test-files/', import.meta.url);
const truth = JSON.parse(readFileSync(new URL('expected/measurements.json', dir), 'utf8')) as {
  cases: { file: string; tool: ToolId; refs: any[]; expect: Record<string, number>; note: string }[];
};

/** Spec acceptance: every result within 0.001 mm (and 0.001° for angles). */
const TOL = 0.001;

type Extracted = ReturnType<typeof extractStep>;
const models = new Map<string, Extracted>();
let oc: any;
async function model(name: string): Promise<Extracted> {
  oc ??= await (initOpenCascade as unknown as () => Promise<any>)();
  if (!models.has(name)) models.set(name, extractStep(oc, new Uint8Array(readFileSync(new URL(name, dir)))));
  return models.get(name)!;
}

const d2 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Turn a reference from the truth file into a pick, as a tap on the item would. */
function resolve(m: Extracted | StepModel, r: any): Ref {
  if (r.kind === 'face') return { kind: 'face', id: r.index, point: r.point };
  if (r.kind === 'vertex') {
    let best = -1;
    m.brep.vertices.forEach((v, i) => {
      if (best < 0 || d2(v.point, r.at) < d2(m.brep.vertices[best].point, r.at)) best = i;
    });
    expect(d2(m.brep.vertices[best].point, r.at)).toBeLessThan(1e-6);
    return { kind: 'vertex', id: best, point: m.brep.vertices[best].point };
  }
  // Edge: the drawn edge passing nearest the given point.
  let best = { d: Infinity, id: -1 };
  for (let i = 0; i < m.edgeOfSegment.length; i++) {
    const a: Vec3 = [m.edges[i * 6], m.edges[i * 6 + 1], m.edges[i * 6 + 2]];
    const b: Vec3 = [m.edges[i * 6 + 3], m.edges[i * 6 + 4], m.edges[i * 6 + 5]];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    const t = l2 ? Math.max(0, Math.min(1, ((r.near[0] - a[0]) * ab[0] + (r.near[1] - a[1]) * ab[1] + (r.near[2] - a[2]) * ab[2]) / l2)) : 0;
    const d = d2([a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]], r.near);
    if (d < best.d) best = { d, id: m.edgeOfSegment[i] };
  }
  expect(best.d).toBeLessThan(0.05);
  return { kind: 'edge', id: best.id, point: r.near };
}

/** A value by key, in mm or degrees. */
function valueOf(res: Measurement, key: string): number | undefined {
  const all: Value[] = [res.primary, ...res.values];
  if (res.primary.q === 'size3') {
    const s = res.primary.v as Vec3;
    if (key === 'x' || key === 'y' || key === 'z') return s['xyz'.indexOf(key)];
  }
  const v = all.find((x) => x.key === key);
  if (!v || typeof v.v !== 'number') return undefined;
  return v.q === 'angle' ? (v.v * 180) / Math.PI : v.v;
}

describe('measurements match OpenCascade reference values to 0.001 mm (M4 acceptance)', () => {
  it.each(truth.cases.map((c) => [`${c.file} · ${c.tool}${c.note ? ` · ${c.note}` : ''}`, c] as const))('%s', async (_name, c) => {
    const m = await model(c.file);
    const geo = new Geometry(m.brep);
    const tool = toolById(c.tool);
    // Through the same pick flow as the app: every pick must be accepted.
    let picks: Ref[] = [];
    for (const r of c.refs) {
      const next = applyPick(tool, geo, picks, resolve(m, r));
      expect(next.hint, `pick refused: ${next.hint}`).toBeNull();
      picks = next.picks;
    }
    expect(promptFor(tool, picks)).toBeNull();
    const res = resultFor(tool, geo, picks);
    expect(res).not.toBeNull();
    for (const [key, want] of Object.entries(c.expect)) {
      const got = valueOf(res!, key);
      expect(got, `${key} missing from "${res!.title}"`).toBeTypeOf('number');
      expect(Math.abs(got! - want), `${key}: got ${got}, want ${want}`).toBeLessThanOrEqual(TOL);
    }
    if (c.tool !== 'points') expect(res!.approx ?? false).toBe(false);
  });

  it('covers every measuring tool (M-1 to M-10 and smart pick)', () => {
    const used = new Set(truth.cases.map((c) => c.tool));
    // Note (C-5) measures nothing; Hole pattern is checked against the flange's designed bolt circle (Ø75, 6 × 60°) below.
    for (const t of TOOLS.filter((t) => t.id !== 'note' && t.id !== 'pattern' && t.id !== 'zero')) expect(used.has(t.id), t.id).toBe(true);
  });
});

describe('pick flow and results on the demo box (no OpenCascade)', () => {
  const m = demoModel();
  const geo = new Geometry(m.brep);
  const face = (n: Vec3) => m.brep.faces.find((f) => f.surface.type === 'plane' && d2((f.surface as any).normal, n) < 1e-9)!;
  const ref = (f: { id: number }, point: Vec3): Ref => ({ kind: 'face', id: f.id, point });
  const top = ref(face([0, 0, 1]), [0, 0, 25]);
  const bottom = ref(face([0, 0, -1]), [0, 0, -25]);
  const side = ref(face([1, 0, 0]), [25, 0, 0]);

  it('outward normals come from the mesh', () => {
    for (const f of m.brep.faces) expect(d2(f.sample!.normal, (f.surface as any).normal)).toBeLessThan(1e-9);
  });

  it('face to face: parallel faces give the distance, others the angle', () => {
    const t = toolById('faces');
    let s = applyPick(t, geo, [], top);
    expect(promptFor(t, s.picks)).toBe('Tap the second face');
    s = applyPick(t, geo, s.picks, bottom);
    expect(resultFor(t, geo, s.picks)!.primary.v).toBeCloseTo(50, 9);
    const angle = resultFor(t, geo, [top, side])!;
    expect(angle.primary.q).toBe('angle');
    expect(angle.primary.v).toBeCloseTo(Math.PI / 2, 12);
  });

  it('a pick after a finished result starts a new one; tapping empty space clears', () => {
    const t = toolById('faces');
    const s = applyPick(t, geo, [top, bottom], side);
    expect(s.picks).toEqual([side]);
    expect(applyPick(t, geo, [top], null).picks).toEqual([]);
  });

  it('a pick that does not fit is refused with a hint and keeps the picks', () => {
    const t = toolById('hole');
    const s = applyPick(t, geo, [], top);
    expect(s.picks).toEqual([]);
    expect(s.hint).toMatch(/isn’t round/);
  });

  it('datum stays while new targets are measured, and empty space keeps it', () => {
    const t = toolById('datum');
    const corner: Ref = { kind: 'vertex', id: 0, point: m.brep.vertices[0].point };
    const far: Ref = { kind: 'vertex', id: 7, point: m.brep.vertices[7].point };
    let s = applyPick(t, geo, [], corner);
    s = applyPick(t, geo, s.picks, far);
    const r = resultFor(t, geo, s.picks)!;
    expect(r.primary.v).toBeCloseTo(50 * Math.sqrt(3), 9);
    s = applyPick(t, geo, s.picks, top);
    expect(s.picks).toEqual([corner, top]);
    expect(applyPick(t, geo, s.picks, null).picks).toEqual([corner]);
  });

  it('smart pick on a corner, an edge and a face', () => {
    const t = toolById('smart');
    const v = resultFor(t, geo, [{ kind: 'vertex', id: 7, point: [25, 25, 25] }])!;
    expect(v.primary.q).toBe('point');
    const e = resultFor(t, geo, [{ kind: 'edge', id: 0, point: [0, 0, 0] }])!;
    expect(e.primary.key).toBe('length');
    expect(e.primary.v).toBeCloseTo(50, 9);
    const f = resultFor(t, geo, [top])!;
    expect(f.primary.v).toBeCloseTo(2500, 9);
  });

  it('point to point flags a pick on a face as approximate', () => {
    const r = resultFor(toolById('points'), geo, [top, { kind: 'vertex', id: 0, point: [-25, -25, -25] }])!;
    expect(r.approx).toBe(true);
  });

  it('bounding box needs no pick', () => {
    const t = toolById('box');
    expect(promptFor(t, [])).toBeNull();
    expect(resultFor(t, geo, [])!.primary.v).toEqual([50, 50, 50]);
  });
});

describe('picking the same item twice', () => {
  it('is refused with a hint', () => {
    const m = demoModel();
    const geo = new Geometry(m.brep);
    const r: Ref = { kind: 'face', id: 0, point: [-25, 0, 0] };
    const t = toolById('faces');
    const s = applyPick(t, geo, [r], r);
    expect(s.picks).toEqual([r]);
    expect(s.hint).toMatch(/already picked/);
  });
});

/** The flange's bolt circle: Ø75 (holes at R37.5, 60° apart; see tools/m9_make_prints.py output). */
const BOLT_CIRCLE = 75;

describe('hole patterns (user request)', () => {
  it('flange: tapping one bolt hole finds all 6, Ø8 on the bolt circle, 60° apart', async () => {
    const m = await model('flange_mm_AP242.step');
    const geo = new Geometry(m.brep);
    const holeFaces = m.brep.faces.filter((f) => f.surface.type === 'cylinder' && Math.abs((f.surface as { radius: number }).radius - 4) < 1e-9);
    expect(holeFaces.length).toBeGreaterThanOrEqual(6);
    const f = holeFaces[0];
    const res = resultFor(toolById('pattern'), geo, [{ kind: 'face', id: f.id, point: f.sample!.point }])!;
    expect(res.title).toBe('6× Ø8 hole pattern, equally spaced');
    expect(valueOf(res, 'count')).toBe(6);
    expect(valueOf(res, 'holeDiameter')).toBeCloseTo(8, 9);
    expect(valueOf(res, 'boltCircle')).toBeCloseTo(BOLT_CIRCLE, 6);
    expect(valueOf(res, 'pitchAngle')).toBeCloseTo(60, 6);
    expect(valueOf(res, 'pitch')).toBeCloseTo(BOLT_CIRCLE / 2, 6); // 6 holes: neighbours one radius apart
    // Every hole of the pattern gives the same answer.
    for (const h of holeFaces) expect(valueOf(resultFor(toolById('pattern'), geo, [{ kind: 'face', id: h.id, point: h.sample!.point }])!, 'boltCircle')).toBeCloseTo(BOLT_CIRCLE, 6);
  });

  it('a hole with no pattern is refused with a reason; the bore is not a pattern', async () => {
    const m = await model('flange_mm_AP242.step');
    const geo = new Geometry(m.brep);
    const bore = m.brep.faces.find((f) => f.surface.type === 'cylinder' && Math.abs((f.surface as { radius: number }).radius - 20) < 1e-9)!;
    expect(toolById('pattern').accept(geo, { kind: 'face', id: bore.id, point: bore.sample!.point }, [])).toMatch(/at least 3 holes/);
  });

  it('400-hole plate: answers quickly', async () => {
    const m = await model('plate_400_holes_mm.step');
    const geo = new Geometry(m.brep);
    const h = m.brep.faces.find((f) => f.surface.type === 'cylinder')!;
    const t = performance.now();
    resultFor(toolById('pattern'), geo, [{ kind: 'face', id: h.id, point: h.sample!.point }]);
    expect(performance.now() - t).toBeLessThan(400);
  });
});

describe('sharp corners of corner radii (user request: two lines, their intersection, then the radius)', () => {
  it('rounded plate: an R5 arc edge gives the sharp corner (30, 20), 90°, 5 mm to each tangent', async () => {
    const m = await model('measure/rounded_plate_mm.step');
    const geo = new Geometry(m.brep);
    const arc = m.brep.edges.find((e) => e.curve.type === 'circle' && (e.curve as any).center[0] > 0 && (e.curve as any).center[1] > 0 && (e.curve as any).center[2] > 5)!;
    expect(arc).toBeTruthy();
    const res = resultFor(toolById('smart'), geo, [{ kind: 'edge', id: arc.id, point: m.brep.vertices[arc.vertices[0]].point }])!;
    expect(res.title).toBe('Arc');
    expect(valueOf(res, 'radius')).toBeCloseTo(5, 9);
    const corner = [res.primary, ...res.values].find((v) => v.key === 'sharpCorner')!.v as number[];
    expect(corner[0]).toBeCloseTo(30, 9);
    expect(corner[1]).toBeCloseTo(20, 9);
    expect(corner[2]).toBeCloseTo(10, 9);
    expect(valueOf(res, 'cornerAngle')).toBeCloseTo(90, 9);
    expect(valueOf(res, 'setback')).toBeCloseTo(5, 9);
  });

  it('the fillet face (Smart pick and Fillet tool) gives the same corner', async () => {
    const m = await model('measure/rounded_plate_mm.step');
    const geo = new Geometry(m.brep);
    const face = m.brep.faces.find((f) => f.surface.type === 'cylinder' && f.sample!.point[0] < 0 && f.sample!.point[1] < 0)!;
    for (const tool of ['smart', 'fillet'] as const) {
      const res = resultFor(toolById(tool), geo, [{ kind: 'face', id: face.id, point: face.sample!.point }])!;
      expect(valueOf(res, 'radius')).toBeCloseTo(5, 9);
      const corner = [res.primary, ...res.values].find((v) => v.key === 'sharpCorner')!.v as number[];
      expect(corner[0]).toBeCloseTo(-30, 9);
      expect(corner[1]).toBeCloseTo(-20, 9);
    }
  });

  it('a full circle (a hole) has no corner', async () => {
    const m = await model('flange_mm_AP242.step');
    const geo = new Geometry(m.brep);
    const hole = m.brep.edges.find((e) => e.curve.type === 'circle' && Math.abs((e.curve as any).radius - 4) < 1e-9)!;
    const res = resultFor(toolById('smart'), geo, [{ kind: 'edge', id: hole.id, point: [0, 0, 0] }])!;
    expect([res.primary, ...res.values].some((v) => v.key === 'sharpCorner')).toBe(false);
  });
});

describe('zero point (user request)', () => {
  it('a corner, a hole centre, a face centre, two edges meeting; the box corners', async () => {
    const m = await model('measure/rounded_plate_mm.step');
    const geo = new Geometry(m.brep);
    const zero = toolById('zero');
    // A straight top edge along X at y = -20, z = 10, and one along Y at x = 30: they meet at the sharp corner.
    const lineAlong = (axis: 0 | 1, at: [number, number]) =>
      m.brep.edges.find((e) => {
        if (e.curve.type !== 'line') return false;
        const { start: a, end: b } = e.curve as any;
        const o = axis === 0 ? 1 : 0;
        return Math.abs(a[axis] - b[axis]) > 1 && Math.abs(a[o] - at[0]) < 1e-6 && Math.abs(a[2] - at[1]) < 1e-6;
      })!;
    const ex = lineAlong(0, [-20, 10]);
    const ey = lineAlong(1, [30, 10]);
    const first = { kind: 'edge' as const, id: ex.id, point: (ex.curve as any).start };
    expect(promptFor(zero, [first], geo)).toMatch(/second straight edge/);
    const res = resultFor(zero, geo, [first, { kind: 'edge', id: ey.id, point: (ey.curve as any).start }])!;
    expect(res.title).toBe('Zero here: where two edges meet');
    const p = res.primary.v as number[];
    expect(p[0]).toBeCloseTo(30, 9);
    expect(p[1]).toBeCloseTo(-20, 9);
    expect(p[2]).toBeCloseTo(10, 9);
    // The top face: its centre.
    const top = m.brep.faces.find((f) => f.surface.type === 'plane' && f.sample!.point[2] > 9.9)!;
    const fc = resultFor(zero, geo, [{ kind: 'face', id: top.id, point: top.sample!.point }])!;
    expect(fc.title).toBe('Zero here: face centre');
    expect((fc.primary.v as number[]).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 10]);
    // Box corners: the default is X, Y and Z min.
    expect(boxCorners(geo)[0].p).toEqual([-30, -20, 0]);
  });

  it('points and coordinates are shown from the zero', () => {
    const u = { display: 'mm' as const, decimals: 3, origin: [-30, -20, 0] as [number, number, number] };
    expect(formatValue({ key: 'c', label: '', q: 'point', v: [30, 20, 10] }, u)).toBe('(60.000, 40.000, 10.000) mm');
    expect(formatValue({ key: 'x', label: '', q: 'length', v: 30, axis: 0 }, u)).toBe('60.000 mm');
    expect(formatValue({ key: 'd', label: '', q: 'length', v: 30 }, u)).toBe('30.000 mm'); // a distance stays a distance
  });
});

describe('kept points and X/Y/Z legs (user request)', () => {
  it('point to point from a kept point (a sharp corner) to a corner: the legs along X, Y, Z', async () => {
    const m = await model('measure/rounded_plate_mm.step');
    const geo = new Geometry(m.brep);
    // The kept sharp corner (30, −20, 10) and the top vertex where the R5 at (−30, 20) starts.
    const v = m.brep.vertices.find((x) => Math.abs(x.point[0] + 30) < 1e-6 && Math.abs(x.point[1] - 15) < 1e-6 && x.point[2] > 9)!;
    const res = resultFor(toolById('points'), geo, [
      { kind: 'point', id: 0, point: [30, -20, 10] },
      { kind: 'vertex', id: v.id, point: v.point },
    ])!;
    expect(valueOf(res, 'dx')).toBeCloseTo(-60, 9); // signed: from the first point to the second
    expect(valueOf(res, 'dy')).toBeCloseTo(35, 9);
    expect(valueOf(res, 'dz')).toBeCloseTo(0, 9);
    const legs = res.dims.filter((d) => d.t === 'linear' && d.axis !== undefined) as any[];
    expect(legs.map((l) => l.axis)).toEqual([0, 1]); // no Z leg: same height
    expect(legs[0].label.prefix).toBe('ΔX');
    expect(legs[1].b).toEqual(v.point); // the legs end at the second point
    expect(res.approx).toBeFalsy(); // a kept point is exact
  });
});
