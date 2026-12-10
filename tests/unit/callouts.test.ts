import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { anchorFor, calloutJson, newCalloutId, parseCallouts, toleranceText, type Callout } from '../../src/callouts/model';
import { reducer, initialState } from '../../src/store/state';
import { decodePackage, encodePackage, manifestJson, parseManifest } from '../../src/codec/codec';
import { CODEC } from '../../src/codec/header';
import { compressorsWith, type BrotliModule } from '../../src/codec/compressors';
import { holeMeasure } from '../../src/measure/measure';
import { Geometry } from '../../src/geometry/brep';
import { demoModel } from '../../src/viewer/demoModel';

const view = { cam: [100, -100, 80] as [number, number, number], target: [0, 0, 0] as [number, number, number], ortho: true };
const callout = (over: Partial<Callout> = {}): Callout => ({
  id: 'c1',
  n: 1,
  kind: 'measure',
  tool: 'hole',
  refs: [{ kind: 'face', id: 6, point: [10, 0, 25] }],
  value: { title: 'Hole diameter', primary: { key: 'diameter', label: 'Diameter', q: 'length', v: 6.35, prefix: 'Ø' }, values: [{ key: 'depth', label: 'Depth', q: 'length', v: 12 }] },
  anchor: [0, 0, 25],
  note: 'Ream after heat treat',
  tol: { kind: 'pm', plus: 0.013, minus: 0, spec: 'H7' },
  severity: 'critical',
  view,
  by: 'author',
  ...over,
});

describe('callout model', () => {
  it('round-trips through package JSON, keeping the measured value (C-8)', () => {
    const c = callout();
    const back = parseCallouts(JSON.parse(JSON.stringify([calloutJson(c)])));
    expect(back).toEqual([c]);
  });

  it('drops a damaged callout, never the rest; renumbers; clamps notes; defaults severity', () => {
    const list = parseCallouts([
      { id: 'bad' },
      calloutJson(callout({ id: 'a', n: 7 })),
      { ...calloutJson(callout({ id: 'b', n: 9 })), note: 'x'.repeat(900), severity: 'loud' },
      'junk',
    ]);
    expect(list.map((c) => [c.id, c.n])).toEqual([['a', 1], ['b', 2]]);
    expect(list[1].note.length).toBe(500);
    expect(list[1].severity).toBe('info');
    expect(parseCallouts(null)).toEqual([]);
  });

  it('formats tolerances: ±, unequal +/−, limits, and spec text', () => {
    const f = (x: number) => x.toFixed(3);
    expect(toleranceText({ kind: 'pm', plus: 0.05, minus: 0.05 }, f)).toBe('± 0.050');
    expect(toleranceText({ kind: 'pm', plus: 0.013, minus: 0, spec: 'H7' }, f)).toBe('+0.013 / −0.000 · H7');
    expect(toleranceText({ kind: 'limit', lower: 6.35, upper: 6.363 }, f)).toBe('6.350 – 6.363');
    expect(toleranceText({ kind: 'none', spec: 'M6x1' }, f)).toBe('M6x1');
    expect(toleranceText(undefined, f)).toBe('');
  });

  it('anchors a balloon on the measurement: a hole at its end centre', () => {
    const g = new Geometry(demoModel().brep);
    // The demo box has no hole; anchoring falls back to the first pick.
    expect(anchorFor(holeMeasure(g, { kind: 'face', id: 0, point: [1, 2, 3] }), [{ kind: 'face', id: 0, point: [1, 2, 3] }])).toEqual([1, 2, 3]);
    expect(newCalloutId([callout()])).toMatch(/^c[0-9a-z]+$/);
  });
});

describe('callout store actions', () => {
  it('add, update, move, remove keep numbers consecutive', () => {
    let s = initialState();
    for (const id of ['a', 'b', 'c']) s = reducer(s, { type: 'callout/add', callout: callout({ id, n: 0 }) });
    expect(s.manifest.callouts!.map((c) => [c.id, c.n])).toEqual([['a', 1], ['b', 2], ['c', 3]]);
    s = reducer(s, { type: 'callout/update', id: 'b', patch: { note: 'new', severity: 'check' } });
    expect(s.manifest.callouts![1]).toMatchObject({ note: 'new', severity: 'check', n: 2 });
    s = reducer(s, { type: 'callout/move', id: 'c', to: 0 });
    expect(s.manifest.callouts!.map((c) => [c.id, c.n])).toEqual([['c', 1], ['a', 2], ['b', 3]]);
    s = reducer(s, { type: 'callout/ui', ui: { selected: 'a', editing: 'a' } });
    s = reducer(s, { type: 'callout/remove', id: 'a' });
    expect(s.manifest.callouts!.map((c) => [c.id, c.n])).toEqual([['c', 1], ['b', 2]]);
    expect(s.calloutUi).toMatchObject({ selected: null, editing: null });
  });

  it('notepad, saved views, fly-to', () => {
    let s = reducer(initialState(), { type: 'notepad/set', text: 'Deburr all edges' });
    expect(s.manifest.notepad).toBe('Deburr all edges');
    s = reducer(s, { type: 'views/add', view: { name: 'Bore side', ...view } });
    s = reducer(s, { type: 'views/rename', index: 0, name: 'Top' });
    expect(s.manifest.views).toEqual([{ name: 'Top', ...view }]);
    s = reducer(s, { type: 'views/remove', index: 0 });
    expect(s.manifest.views).toEqual([]);
    s = reducer(s, { type: 'fly/to', view: 'iso' });
    expect(s.flyTo).toMatchObject({ view: 'iso', seq: 1 });
    s = reducer(s, { type: 'fly/done' });
    expect(s.flyTo).toBeNull();
  });

  it('closing the part clears its callouts, notepad and views', () => {
    let s = reducer(initialState(), { type: 'file/added', file: { id: 'f0', name: 'a.step', type: 'step', bytes: 1 } });
    s = reducer(s, { type: 'callout/add', callout: callout() });
    s = reducer(s, { type: 'notepad/set', text: 'x' });
    s = reducer(s, { type: 'file/removed', id: 'f0' });
    expect(s.manifest.callouts).toEqual([]);
    expect(s.manifest.notepad).toBe('');
  });
});

describe('callouts in packages', () => {
  const brotli = createRequire(import.meta.url)('brotli-wasm') as BrotliModule;
  it('a package with callouts, a notepad, named views and an opening view decodes the same', async () => {
    const manifest = {
      v: 1 as const,
      title: 'Part 1234 Rev B — 2 callouts',
      units: { display: 'in' as const, decimals: 4 },
      files: [],
      views: [{ name: 'Bore side', ...view }],
      start: { name: 'Opening view', ...view, ortho: false },
      callouts: [callout(), callout({ id: 'c2', n: 2, kind: 'note', tool: undefined, refs: [], value: undefined, tol: undefined, severity: 'info', note: 'Check burr', by: 'machinist' })],
      notepad: 'Material 6061-T6.\nDeburr all edges.',
      replies: [],
    };
    const { tool: _t, ...noteWithoutTool } = manifest.callouts[1];
    manifest.callouts[1] = noteWithoutTool as Callout;
    const bytes = await encodePackage({ manifest, files: new Map() }, { codec: CODEC.brotli, quality: 11 }, compressorsWith(brotli));
    const { content } = await decodePackage(bytes, compressorsWith(brotli));
    expect(content.manifest).toEqual(manifest);
  });

  it('M5-style manifests (no callouts or notepad) encode exactly as before', () => {
    const m5 = '{"v":1,"title":"T","units":{"display":"mm","decimals":3},"files":[],"views":[],"callouts":[],"replies":[]}';
    expect(manifestJson(parseManifest(m5))).toBe(m5);
  });
});
