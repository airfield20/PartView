import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  StepImportError,
  checkStepHeader,
  detectStepUnits,
  displayUnitsFor,
  faceBoundaryEdges,
  faceOfTriangle,
  mergeMeshes,
  type OcctMesh,
} from '../../src/importers/stepModel';

const dir = new URL('../../test-files/', import.meta.url);
const read = (n: string) => readFileSync(new URL(n, dir));
const text = (n: string) => read(n).toString('latin1');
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

describe('mesh helpers', () => {
  // Two faces sharing an edge: a unit square split into two triangles, each its own face, with duplicated vertices.
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, /* face 1 */ 0, 0, 0, 1, 1, 0, 0, 1, 0]);
  const indices = new Uint32Array([0, 1, 2, 3, 4, 5]);

  it('draws face boundaries and outer edges, welding duplicate vertices', () => {
    const edges = faceBoundaryEdges(positions, indices, new Uint32Array([0, 1]));
    expect(edges.length / 6).toBe(5); // 4 outer edges + the diagonal between the two faces
  });

  it('hides edges inside one face', () => {
    const edges = faceBoundaryEdges(positions, indices, new Uint32Array([0, 0]));
    expect(edges.length / 6).toBe(4); // the diagonal is inside the face
  });

  it('merges meshes with offsets, face ranges and colors', () => {
    const m: OcctMesh = {
      attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] }, normal: { array: [0, 0, 1, 0, 0, 1, 0, 0, 1] } },
      index: { array: [0, 1, 2] },
      brep_faces: [{ first: 0, last: 0, color: null }],
    };
    const m2: OcctMesh = { ...m, attributes: { ...m.attributes, position: { array: [5, 5, 5, 6, 5, 5, 5, 6, 5] } }, color: [1, 0, 0] };
    const r = mergeMeshes([m, m2]);
    expect(Array.from(r.indices)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(Array.from(r.faceFirstTri)).toEqual([0, 1]);
    expect(Array.from(r.faceTriCount)).toEqual([1, 1]);
    expect(Array.from(r.faceColors)).toEqual([-1, -1, -1, 1, 0, 0]);
    expect(Array.from(r.triFace)).toEqual([0, 1]);
    expect(r.bbox).toEqual({ min: [0, 0, 0], max: [6, 6, 5] });
  });

  it('finds the face of a triangle', () => {
    const starts = new Uint32Array([0, 2, 4, 52]);
    expect([0, 1, 2, 3, 51, 52, 200].map((t) => faceOfTriangle(starts, t))).toEqual([0, 0, 1, 1, 2, 3, 3]);
  });
});

describe('OpenCascade import of the corpus (Node)', () => {
  const require = createRequire(import.meta.url);
  const files = readdirSync(dir).filter((n) => n.endsWith('.step') && !n.startsWith('bad_') && !n.startsWith('plate_'));

  it.each(files)('%s: B-rep face count (and bounding box where recorded) match the expected values', async (name) => {
    const occt = await require('occt-import-js')();
    const r = occt.ReadStepFile(new Uint8Array(read(name)), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.001,
      angularDeflection: 0.5,
    });
    expect(r.success).toBe(true);
    const merged = mergeMeshes(r.meshes);
    const truth = geomTruth(name);
    expect(merged.faceFirstTri.length).toBe(truth.faces.length);
    if (hasSummary(name)) {
      const exp = expected(name);
      expect(truth.faces.length).toBe(exp.brepFaces);
      const size = merged.bbox.max.map((v: number, i: number) => v - merged.bbox.min[i]);
      // Tessellation vertices lie on the surfaces, so the mesh box matches the exact box closely.
      size.forEach((v: number, i: number) => expect(v).toBeCloseTo(exp.bboxMm.size[i], 1));
    }
    const edges = faceBoundaryEdges(merged.positions, merged.indices, merged.triFace);
    expect(edges.length / 6).toBeGreaterThan(truth.faces.length / 2);
  }, 30_000);
});
