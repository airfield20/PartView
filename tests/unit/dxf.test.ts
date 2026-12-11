import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { measureDxf, parseDxf, pickDxf } from '../../src/prints/dxf';

const flange = readFileSync(new URL('../../test-files/prints/flange_drawing.dxf', import.meta.url), 'utf8');

describe('DXF prints (M9c)', () => {
  const d = parseDxf(flange);

  it('reads the flange drawing: shapes, extents, mm units', () => {
    expect(d.unitName).toBe('mm');
    expect(d.mmPerUnit).toBe(1);
    expect(d.shapes.filter((s) => s.k === 'circle').length).toBeGreaterThanOrEqual(20);
    expect(d.shapes.some((s) => s.k === 'text' && s.text === 'TOP VIEW')).toBe(true);
    expect(d.box[0]).toBeLessThanOrEqual(-50);
    expect(d.box[2]).toBeGreaterThanOrEqual(50);
  });

  it('measures the outer circle, a bolt hole and the bore from the drawing (Ø100, Ø8, Ø40)', () => {
    const outer = pickDxf(d, [0, 50.2], 0.5)!;
    expect(measureDxf([outer], 1)!.primary.v).toBeCloseTo(100, 6);
    const bore = pickDxf(d, [0, 20.1], 0.3)!;
    expect(measureDxf([bore], 1)!.primary).toMatchObject({ key: 'diameter', prefix: 'Ø' });
    expect(measureDxf([bore], 1)!.primary.v).toBeCloseTo(40, 6);
    // A bolt hole: find a Ø8 circle and pick on its rim.
    const hole = d.shapes.find((s) => s.k === 'circle' && Math.abs(s.r - 4) < 1e-6) as { c: [number, number]; r: number };
    const m = measureDxf([pickDxf(d, [hole.c[0] + 4.05, hole.c[1]], 0.2)!], 1)!;
    expect(m.primary.v).toBeCloseTo(8, 6);
  });

  it('snaps to centres and measures centre to centre', () => {
    const holes = d.shapes.filter((s) => s.k === 'circle' && Math.abs(s.r - 4) < 1e-6) as { c: [number, number] }[];
    const a = pickDxf(d, holes[0].c, 0.5)!;
    expect(a.kind).toBe('point');
    const b = pickDxf(d, holes[1].c, 0.5)!;
    const m = measureDxf([a, b], 1)!;
    expect(m.title).toBe('Point to point');
    expect(m.primary.v).toBeCloseTo(Math.hypot(holes[0].c[0] - holes[1].c[0], holes[0].c[1] - holes[1].c[1]), 9);
  });

  it('converts inch drawings to mm, expands blocks and draws bulged polylines', () => {
    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'BLOCKS', '0', 'BLOCK', '8', '0', '2', 'B1', '70', '0', '10', '0', '20', '0', '30', '0', '3', 'B1',
      '0', 'LINE', '8', '0', '10', '0', '20', '0', '30', '0', '11', '1', '21', '0', '31', '0', '0', 'ENDBLK', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'INSERT', '8', '0', '2', 'B1', '10', '5', '20', '5', '30', '0', '41', '2', '42', '2', '50', '90',
      '0', 'LWPOLYLINE', '8', '0', '90', '2', '70', '0', '10', '0', '20', '0', '42', '1', '10', '2', '20', '0',
      '0', 'ENDSEC', '0', 'EOF', '',
    ].join('\n');
    const dd = parseDxf(dxf);
    expect(dd.mmPerUnit).toBe(25.4);
    const line = dd.shapes.find((s) => s.k === 'line') as { a: number[]; b: number[] };
    expect(line.a[0]).toBeCloseTo(5);
    expect(line.b[0]).toBeCloseTo(5);
    expect(line.b[1]).toBeCloseTo(7); // rotated 90°, scaled ×2
    const m = measureDxf([pickDxf(dd, [5, 5.4], 0.1)!], dd.mmPerUnit)!;
    expect(m.primary.v).toBeCloseTo(2 * 25.4, 9);
    const poly = dd.shapes.find((s) => s.k === 'poly') as { pts: number[][] };
    // A half circle from (0,0) to (2,0) with bulge 1: it passes 1 unit from the chord.
    expect(Math.max(...poly.pts.map((p) => Math.abs(p[1])))).toBeCloseTo(1, 1);
  });
});

describe('DXF hole patterns (user request)', () => {
  it('tapping a bolt hole on the flange DXF gives 6× Ø8 on Ø75, 60° apart', () => {
    const d = parseDxf(flange);
    const hole = d.shapes.find((s) => s.k === 'circle' && Math.abs(s.r - 4) < 1e-6 && Math.hypot(s.c[0], s.c[1]) < 40) as { c: [number, number] };
    const m = measureDxf([pickDxf(d, [hole.c[0] + 4.02, hole.c[1]], 0.1)!], 1, d)!;
    expect(m.title).toBe('6× Ø8 hole pattern, equally spaced');
    expect(m.primary.v).toBeCloseTo(75, 6);
    expect(m.values.find((v) => v.key === 'count')!.v).toBe(6);
    expect((m.values.find((v) => v.key === 'pitchAngle')!.v * 180) / Math.PI).toBeCloseTo(60, 6);
    // The bore (one circle of its size) stays a plain circle.
    expect(measureDxf([pickDxf(d, [0, 20.05], 0.1)!], 1, d)!.title).toBe('Circle');
  });
});

describe('DXF corner radii (user request)', () => {
  it('a 90° R5 arc gives its sharp corner, 90° between the lines, 5 to each tangent', () => {
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'ARC', '8', '0', '10', '25', '20', '15', '30', '0', '40', '5', '50', '0', '51', '90', '0', 'ENDSEC', '0', 'EOF', ''].join('\n');
    const d = parseDxf(dxf);
    const pick = pickDxf(d, [25 + 5 * Math.SQRT1_2, 15 + 5 * Math.SQRT1_2], 0.1)!;
    const m = measureDxf([pick], 1, d)!;
    const v = (key: string) => m.values.find((x) => x.key === key)!.v;
    expect(m.primary.v).toBeCloseTo(5, 9);
    expect(v('cornerX')).toBeCloseTo(30, 9);
    expect(v('cornerY')).toBeCloseTo(20, 9);
    expect((v('cornerAngle') * 180) / Math.PI).toBeCloseTo(90, 9);
    expect(v('setback')).toBeCloseTo(5, 9);
  });
});
