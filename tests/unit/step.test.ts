import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { StepImportError, checkStepHeader, detectStepUnits, displayUnitsFor, faceOfTriangle } from '../../src/importers/stepModel';
import { circle3, extractStep } from '../../src/importers/occtExtract';
import initOpenCascade from 'replicad-opencascadejs';

const dir = new URL('../../test-files/', import.meta.url);
const read = (n: string) => readFileSync(new URL(n, dir));
const text = (n: string) => read(n).toString('latin1');
/* eslint-disable @typescript-eslint/no-explicit-any */
const expected = (n: string) => JSON.parse(readFileSync(new URL(`expected/${n.replace('.step', '.json')}`, dir), 'utf8'));
/** Per-face ground truth from tools/m0_ground_truth.py (every corpus part has one). */
const geomTruth = (n: string) => JSON.parse(readFileSync(new URL(`expected/${n.replace('.step', '.geom.json')}`, dir), 'utf8'));
const hasSummary = (n: string) => existsSync(new URL(`expected/${n.replace('.step', '.json')}`, dir));

describe('STEP units', () => {
  it('reads the units of every corpus file', () => {
    expect(detectStepUnits(text('cube_hole_AP214IS.step'))).toBe('mm');
    expect(detectStepUnits(text('cube_hole_AP242DIS.step'))).toBe('mm');
    expect(detectStepUnits(text('bracket_inch_AP214.step'))).toBe('in');
    expect(detectStepUnits(text('flange_mm_AP242.step'))).toBe('mm');
    expect(detectStepUnits(text('shaft_mm_AP203.step'))).toBe('mm');
  });

  const ctx = (unitEntity: string, extra = '') =>
    `DATA;\n#1 = ( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((#2,#3)) REPRESENTATION_CONTEXT('','') );\n#2 = ${unitEntity};\n#3 = ( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) );\n${extra}ENDSEC;`;

  it('classifies SI prefixes and conversion-based units', () => {
    expect(detectStepUnits(ctx('( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )'))).toBe('mm');
    expect(detectStepUnits(ctx('( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.CENTI.,.METRE.) )'))).toBe('cm');
    expect(detectStepUnits(ctx('( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.) )'))).toBe('m');
    expect(detectStepUnits(ctx('( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MICRO.,.METRE.) )'))).toBe('um');
    expect(detectStepUnits(ctx("( CONVERSION_BASED_UNIT('FOOT',#9) LENGTH_UNIT() NAMED_UNIT(#8) )"))).toBe('ft');
    expect(detectStepUnits(ctx("( CONVERSION_BASED_UNIT( 'INCH', #9 )\n LENGTH_UNIT() NAMED_UNIT(#8) )"))).toBe('in');
  });

  it('uses the context unit, not another LENGTH_UNIT the file also defines', () => {
    // The inch file also defines millimetres (the base of the inch conversion); the context points at inches.
    const t = text('bracket_inch_AP214.step');
    expect(t.match(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/g)?.length).toBeGreaterThan(0);
    expect(detectStepUnits(t)).toBe('in');
  });

  it('falls back to the first LENGTH_UNIT, then unknown', () => {
    expect(detectStepUnits('#5 = ( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.CENTI.,.METRE.) );')).toBe('cm');
    expect(detectStepUnits('ISO-10303-21; nothing here')).toBe('unknown');
  });

  it('maps file units to display units', () => {
    expect(displayUnitsFor('in')).toBe('in');
    expect(displayUnitsFor('ft')).toBe('in');
    expect(displayUnitsFor('cm')).toBe('mm');
    expect(displayUnitsFor('unknown')).toBe('mm');
  });
});

describe('STEP header check', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  it('accepts a STEP header, with BOM or leading whitespace', () => {
    expect(() => checkStepHeader(enc('ISO-10303-21;\nHEADER;'), 20)).not.toThrow();
    expect(() => checkStepHeader(enc('﻿  \nISO-10303-21;'), 20)).not.toThrow();
  });
  it('rejects empty and non-STEP files with readable messages', () => {
    expect(() => checkStepHeader(new Uint8Array(), 0)).toThrow(new StepImportError('The file is empty.'));
    expect(() => checkStepHeader(enc('hello'), 5)).toThrow(/isn't a STEP file/);
  });
});

describe('helpers', () => {
  it('fits an exact circle through three points', () => {
    const c = circle3([10, 0, 5], [0, 10, 5], [-10, 0, 5]);
    expect(c.radius).toBeCloseTo(10, 12);
    c.center.forEach((v, i) => expect(v).toBeCloseTo([0, 0, 5][i], 12));
    expect(Math.abs(c.normal[2])).toBeCloseTo(1, 12);
  });

  it('finds the face of a triangle', () => {
    const starts = new Uint32Array([0, 2, 4, 52]);
    expect([0, 1, 2, 3, 51, 52, 200].map((t) => faceOfTriangle(starts, t))).toEqual([0, 0, 1, 1, 2, 3, 3]);
  });
});

/** Same comparison as the M0 spike: max length error (mm) and angle error (degrees) for one face. */
function faceError(type: string, c: any, t: any): { L: number; A: number } {
  const sub = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
  const len = (a: number[]) => Math.sqrt(dot(a, a));
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const axisDeg = (a: number[], b: number[]) => (Math.acos(Math.min(1, Math.abs(dot(a, b)) / (len(a) * len(b)))) * 180) / Math.PI;
  const pointLine = (p: number[], q: number[], d: number[]) => len(cross(sub(p, q), d)) / len(d);
  switch (type) {
    case 'plane': return { L: Math.abs(dot(sub(t.origin, c.origin), t.normal)), A: axisDeg(c.normal, t.normal) };
    case 'cylinder': return { L: Math.max(Math.abs(c.radius - t.radius), pointLine(t.axisPoint, c.axisPoint, c.axisDir)), A: axisDeg(c.axisDir, t.axisDir) };
    case 'cone': return { L: len(sub(c.apex, t.apex)), A: Math.max(Math.abs(c.semiAngle - Math.abs(t.semiAngle)) * 180 / Math.PI, axisDeg(c.axisDir, t.axisDir)) };
    case 'sphere': return { L: Math.max(Math.abs(c.radius - t.radius), len(sub(c.center, t.center))), A: 0 };
    case 'torus': return { L: Math.max(Math.abs(c.majorRadius - t.majorRadius), Math.abs(c.minorRadius - t.minorRadius), len(sub(c.center, t.center))), A: axisDeg(c.axisDir, t.axisDir) };
    default: return { L: 0, A: 0 };
  }
}

describe('OpenCascade extraction of the corpus (Node, same code as the STEP worker)', () => {
  const files = readdirSync(dir).filter((n) => n.endsWith('.step') && !n.startsWith('bad_') && !n.startsWith('plate_'));
  let oc: any;
  const ensure = async () => (oc ??= await (initOpenCascade as unknown as () => Promise<any>)());

  it.each(files)('%s: faces, surfaces and edges match the ground truth', async (name) => {
    const truth = geomTruth(name);
    const m = extractStep(await ensure(), new Uint8Array(read(name)));
    const b = m.brep;

    // Faces: same count, same type in the same (OpenCascade) order, exact parameters.
    expect(b.faces.length).toBe(truth.faces.length);
    let worstL = 0, worstA = 0;
    b.faces.forEach((f, i) => {
      expect(f.surface.type, `face ${i}`).toBe(truth.faces[i].type);
      const e = faceError(f.surface.type, f.surface, truth.faces[i].params);
      worstL = Math.max(worstL, e.L);
      worstA = Math.max(worstA, e.A);
      expect(f.area).toBeCloseTo(truth.faces[i].area, 2);
    });
    expect(worstL).toBeLessThan(1e-3);
    expect(worstA).toBeLessThan(1e-3);

    // Edges: circle radii and line lengths match (as multisets).
    const sortNum = (a: number[]) => a.map((v) => +v.toFixed(4)).sort((x, y) => x - y);
    const circles = b.edges.filter((e) => e.curve.type === 'circle').map((e) => (e.curve as { radius: number }).radius);
    const truthCircles = truth.edges.filter((e: any) => e.type === 'circle').map((e: any) => e.radius);
    expect(sortNum(circles)).toEqual(sortNum(truthCircles));
    const lines = b.edges.filter((e) => e.curve.type === 'line').map((e) => e.length);
    const truthLines = truth.edges.filter((e: any) => e.type === 'line').map((e: any) => e.length);
    expect(sortNum(lines)).toEqual(sortNum(truthLines));

    // Mesh and B-rep agree: every face has triangles, and the triangle ranges cover the mesh.
    const tris = Array.from(m.faceTriCount).reduce((a, v) => a + v, 0);
    expect(tris).toBe(m.indices.length / 3);
    expect(Array.from(m.faceTriCount).every((n) => n > 0)).toBe(true);
    // Every drawn segment belongs to a real, non-seam edge.
    expect(m.edgeOfSegment.length).toBe(m.edges.length / 6);
    expect(Array.from(m.edgeOfSegment).every((id) => !b.edges[id].seam)).toBe(true);
    if (hasSummary(name)) {
      const size = b.bbox.max.map((v, i) => v - b.bbox.min[i]);
      // Exact B-rep box: matches the CAD bounding box to 1e-6 mm.
      size.forEach((v, i) => expect(Math.abs(v - expected(name).bboxMm.size[i])).toBeLessThan(1e-6));
    }
  }, 60_000);

  it('cube with hole: 8 corners, 12 straight edges, the hole as two full circles of radius 10, every edge between two faces', async () => {
    const b = extractStep(await ensure(), new Uint8Array(read('cube_hole_AP214IS.step'))).brep;
    const corners = b.vertices.filter((v) => v.point.every((c) => Math.abs(c) < 1e-9 || Math.abs(c - 50) < 1e-9));
    expect(corners.length).toBe(8);
    const lines = b.edges.filter((e) => e.curve.type === 'line' && !e.seam);
    expect(lines.length).toBe(12);
    lines.forEach((e) => expect(e.length).toBeCloseTo(50, 9));
    const circles = b.edges.filter((e) => e.curve.type === 'circle');
    expect(circles.length).toBe(2);
    circles.forEach((e) => {
      expect((e.curve as { radius: number }).radius).toBeCloseTo(10, 9);
      expect((e.curve as { arcAngle: number }).arcAngle).toBeCloseTo(2 * Math.PI, 9);
      expect(e.length).toBeCloseTo(20 * Math.PI, 9);
    });
    b.edges.filter((e) => !e.seam).forEach((e) => expect(e.faces.length).toBe(2));
    const hole = b.faces.find((f) => f.surface.type === 'cylinder')!;
    expect((hole.surface as { radius: number }).radius).toBeCloseTo(10, 9);
    expect(hole.edges.map((id) => b.edges[id].curve.type).sort()).toEqual(['circle', 'circle', 'line']); // 2 rims + seam
  }, 60_000);

  it('reports damaged files with a readable error', async () => {
    expect(() => extractStep(oc, new Uint8Array(read('bad_truncated.step')))).toThrow(/damaged or incomplete/);
  }, 60_000);
});
