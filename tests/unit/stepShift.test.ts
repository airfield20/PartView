import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAssembly, latin1Bytes, latin1Text, mmPerUnit, shiftAssembly, shiftStepPoints, stepReal } from '../../src/zero/stepShift';
import { initialState, reducer } from '../../src/store/state';

const POINTS = /CARTESIAN_POINT\s*\(\s*'(?:[^']|'')*'\s*,\s*\(([^()]*)\)\s*\)/gi;
const coords = (text: string) => [...text.matchAll(POINTS)].map((m) => m[1].split(',').map(Number));

describe('moving a STEP file’s zero', () => {
  it('writes STEP reals', () => {
    expect(stepReal(12.5)).toBe('12.5');
    expect(stepReal(0)).toBe('0.');
    expect(stepReal(-0)).toBe('0.');
    expect(stepReal(-3)).toBe('-3.');
    expect(stepReal(1.25e-7)).toBe('1.25E-7');
    expect(stepReal(10.000000000000002)).toBe('10.');
  });

  it('knows the length units', () => {
    expect(mmPerUnit('in')).toBe(25.4);
    expect(mmPerUnit('mm')).toBe(1);
    expect(mmPerUnit('unknown')).toBeNull();
  });

  it('shifts every 3D point and leaves 2D points and everything else as they were', () => {
    const text = [
      "#1=CARTESIAN_POINT('',(10.,20.,30.));",
      "#2=CARTESIAN_POINT('a ''quoted'' name',(-1.5E+01, 2.,\n 0.));",
      "#3=CARTESIAN_POINT('',(0.25,0.75));",
      "#4=DIRECTION('',(0.,0.,1.));",
      "#5=COLOUR_RGB('',0.8,0.1,0.1);",
    ].join('\n');
    const { text: out, moved } = shiftStepPoints(text, [-10, -20, -30]);
    expect(moved).toBe(2);
    expect(out).toContain("#1=CARTESIAN_POINT('',(0.,0.,0.));");
    expect(out).toContain("#2=CARTESIAN_POINT('a ''quoted'' name',(-25.,-18.,-30.));");
    expect(out).toContain("#3=CARTESIAN_POINT('',(0.25,0.75));");
    expect(out).toContain("#4=DIRECTION('',(0.,0.,1.));");
    expect(out).toContain("#5=COLOUR_RGB('',0.8,0.1,0.1);");
  });

  for (const name of ['cube_hole_AP214IS.step', 'bracket_inch_AP214.step', 'colored_block_AP214.step', 'two_bodies_AP242.step', 'flange_mm_AP242.step', 'showcase/nist_ftc_10_housing.step']) {
    it(`${name}: its geometry moves by exactly the shift; its frame and everything else stay`, () => {
      const bytes = readFileSync(resolve('test-files', name));
      const text = latin1Text(bytes);
      expect(latin1Bytes(text)).toEqual(new Uint8Array(bytes)); // lossless round trip
      expect(isAssembly(text)).toBe(false);
      const by: [number, number, number] = [-12.5, 3.25, -0.5];
      const { text: out, moved } = shiftStepPoints(text, by);
      const before = coords(text).filter((c) => c.length === 3);
      const after = coords(out).filter((c) => c.length === 3);
      let kept = 0;
      after.forEach((c, i) => {
        if (c.every((v, k) => v === before[i][k])) kept++;
        else c.forEach((v, k) => expect(v).toBeCloseTo(before[i][k] + by[k], 9));
      });
      expect(moved).toBe(before.length - kept);
      expect(kept).toBeLessThanOrEqual(2); // only the representations' own coordinate systems
      expect(coords(out).filter((c) => c.length === 2)).toEqual(coords(text).filter((c) => c.length === 2));
      // Outside the points, the file is byte for byte the same.
      expect(out.replace(POINTS, 'P')).toBe(text.replace(POINTS, 'P'));
    });
  }

  it('leaves a representation’s own coordinate system where it is (OpenCascade applies it to the shape)', () => {
    const text = readFileSync(resolve('test-files/bracket_inch_AP214.step'), 'latin1');
    const out = shiftStepPoints(text, [5, 5, 5]).text;
    expect(out).toContain("#12 = CARTESIAN_POINT('',(0.,0.,0.));"); // #11, an item of #10 ADVANCED_BREP_SHAPE_REPRESENTATION
  });

  it('recognises assemblies', () => {
    for (const name of ['spike_mixed_mm.step', 'showcase/rebot_rotator_link.step', 'nested_assembly_mm.step', 'mapped_assembly_mm.step']) expect(isAssembly(readFileSync(resolve('test-files', name), 'latin1'))).toBe(true);
  });

  // Checked with OpenCascade (tools/make_nested_assembly.py notes): every vertex of the moved files
  // read back moved by exactly the shift.
  const asmBy: [number, number, number] = [-12.5, 3.25, -40];
  for (const [name, top] of [['spike_mixed_mm.step', 4], ['showcase/rebot_rotator_link.step', 6], ['nested_assembly_mm.step', 4], ['mapped_assembly_mm.step', 4]] as const) {
    it(`${name}: only the top-level placements move; the parts inside are byte for byte the same`, () => {
      const text = readFileSync(resolve('test-files', name), 'latin1');
      const r = shiftAssembly(text, asmBy);
      if (!('text' in r)) throw new Error(r.refused);
      expect(r.moved).toBe(top);
      const before = coords(text);
      const after = coords(r.text);
      expect(after.length).toBe(before.length); // nothing added: the placement points weren't shared
      const changed = after.map((c, i) => (c.every((v, k) => v === before[i][k]) ? null : i)).filter((i) => i !== null);
      expect(changed.length).toBe(top);
      for (const i of changed) after[i!].forEach((v, k) => expect(v).toBeCloseTo(before[i!][k] + asmBy[k], 9));
      expect(r.text.replace(POINTS, 'P')).toBe(text.replace(POINTS, 'P'));
    });
  }

  it('nested_assembly_mm.step: the sub-assembly’s own placements and the reused pin stay', () => {
    const text = readFileSync(resolve('test-files/nested_assembly_mm.step'), 'latin1');
    const r = shiftAssembly(text, asmBy) as { text: string };
    const point = (t: string, placement: string) => {
      const pt = new RegExp(`#${placement} = AXIS2_PLACEMENT_3D\\('',#(\\d+)`).exec(t)![1];
      return new RegExp(`#${pt} = CARTESIAN_POINT\\('',\\(([^)]*)\\)`).exec(t)![1];
    };
    for (const inner of ['600', '604']) expect(point(r.text, inner)).toBe(point(text, inner)); // inside the bracket
    expect(point(r.text, '27')).not.toBe(point(text, '27')); // the bracket's own placement
  });

  it('adds a moved copy when a placement point is shared, and points the transformation at it', () => {
    const text = readFileSync(resolve('test-files/nested_assembly_mm.step'), 'latin1').replace("#466 = ITEM_DEFINED_TRANSFORMATION('','',#11,#15);", "#466 = ITEM_DEFINED_TRANSFORMATION('','',#11,#11);");
    const r = shiftAssembly(text, asmBy) as { text: string; moved: number };
    expect(r.moved).toBe(4);
    expect(r.text).toContain("#12 = CARTESIAN_POINT('',(0.,0.,0.));"); // #11 is every part's own frame: untouched
    expect(r.text).toContain("#466 = ITEM_DEFINED_TRANSFORMATION('','',#11,#974)");
    expect(r.text).toMatch(/#973 = CARTESIAN_POINT\('',\(-12\.5,3\.25,-40\.\)\);\n#974 = AXIS2_PLACEMENT_3D\('',#973,#13,#14\);\s*ENDSEC;/);
  });

  it('mapped_assembly_mm.step: mapped items move by their targets, the sub-assembly by its occurrence', () => {
    const text = readFileSync(resolve('test-files/mapped_assembly_mm.step'), 'latin1');
    const r = shiftAssembly(text, asmBy) as { text: string };
    expect(r.text).toContain("#24 = CARTESIAN_POINT('',(57.5,43.25,-32.));"); // a pin's target, (70,40,8)
    expect(r.text).toContain("#28 = CARTESIAN_POINT('',(107.5,3.25,-40.));"); // the sub-assembly, (120,0,0)
    expect(r.text).toContain('#978 = MAPPED_ITEM(\'\',#977,#23);'); // the item itself is unchanged
  });

  it('reads a mapped item written as a complex entity, and points it at a moved copy when its target is shared', () => {
    const text = readFileSync(resolve('test-files/mapped_assembly_mm.step'), 'latin1');
    const complex = text.replace("#978 = MAPPED_ITEM('',#977,#23);", "#978 = ( GEOMETRIC_REPRESENTATION_ITEM() MAPPED_ITEM(#977,#23) REPRESENTATION_ITEM('') );");
    expect((shiftAssembly(complex, asmBy) as { text: string }).text).toContain("#24 = CARTESIAN_POINT('',(57.5,43.25,-32.));");
    const shared = text.replace("#978 = MAPPED_ITEM('',#977,#23);", "#978 = ( GEOMETRIC_REPRESENTATION_ITEM() MAPPED_ITEM(#977,#11) REPRESENTATION_ITEM('') );");
    const out = (shiftAssembly(shared, asmBy) as { text: string }).text;
    expect(out).toContain("#12 = CARTESIAN_POINT('',(0.,0.,0.));");
    expect(out).toMatch(/#978 = \( GEOMETRIC_REPRESENTATION_ITEM\(\) MAPPED_ITEM\(#977,#(\d+)\) REPRESENTATION_ITEM\(''\) \);/);
    const copy = /MAPPED_ITEM\(#977,#(\d+)\)/.exec(out)![1];
    expect(out).toContain(`#${copy} = AXIS2_PLACEMENT_3D('',#${Number(copy) - 1},#13,#14);`);
    expect(out).toContain(`#${Number(copy) - 1} = CARTESIAN_POINT('',(-12.5,3.25,-40.));`);
  });

  it('refuses a top level with shapes of its own', () => {
    const text = readFileSync(resolve('test-files/spike_mixed_mm.step'), 'latin1');
    expect(shiftAssembly(text.replace("#10 = SHAPE_REPRESENTATION('',(#11,#15,", "#10 = SHAPE_REPRESENTATION('',(#11,#45,#15,"), asmBy)).toEqual({ refused: 'own-shapes' });
  });

  it('moves everything the part keeps in model coordinates (store)', () => {
    const anchor: [number, number, number] = [10, 10, 10];
    const callout = { id: 'c1', n: 1, kind: 'note' as const, refs: [{ kind: 'face' as const, id: 3, point: anchor }], anchor, note: '', severity: 'info' as const, view: { cam: [100, 0, 0] as [number, number, number], target: anchor, ortho: true }, by: 'author' as const };
    const onPrint = { ...callout, id: 'c2', n: 2, on3d: false };
    let s = reducer(initialState(), { type: 'file/added', file: { id: 'f0', name: 'a.step', type: 'step', bytes: 100, sha256: 'x' } });
    s = { ...s, manifest: { ...s.manifest, callouts: [callout, onPrint], views: [{ name: 'Front', cam: [0, -100, 0], target: [0, 0, 0], ortho: true }] }, kept: [{ id: 1, p: [1, 2, 3], label: 'k' }], section: { mode: 'z', n: [0, 0, 1], d: 5, ref: 0, flip: false } };
    s = reducer(s, { type: 'zero/moved', id: 'f0', by: [1, 2, 3], bytes: 101, origin: { p: [0, 0, 0], label: 'Corner' }, view: null });
    expect(s.manifest.callouts![0].anchor).toEqual([9, 8, 7]);
    expect(s.manifest.callouts![0].refs[0].point).toEqual([9, 8, 7]);
    expect(s.manifest.callouts![0].view.cam).toEqual([99, -2, -3]);
    expect(s.manifest.callouts![1]).toEqual(onPrint); // made on a print: no place on the model
    expect(s.manifest.views![0].cam).toEqual([-1, -102, -3]);
    expect(s.kept[0].p).toEqual([0, 0, 0]);
    expect(s.section!.d).toBe(2);
    expect(s.manifest.origin).toEqual({ p: [0, 0, 0], label: 'Corner' });
    expect(s.manifest.files[0]).toMatchObject({ bytes: 101, sha256: undefined });
    expect(s.modelRev).toBe(1);
  });
});
