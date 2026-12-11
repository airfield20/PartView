/** M13: files by URL: fingerprints, links, changed files, Outdated callouts. */
import { describe, expect, it } from 'vitest';
import { fingerprint, linkOk, nameOfLink } from '../../src/share/fingerprint';
import { reducer, initialState, shownCallouts, type State } from '../../src/store/state';
import type { Callout } from '../../src/callouts/model';

const view = { cam: [100, -100, 80] as [number, number, number], target: [0, 0, 0] as [number, number, number], ortho: true };
const callout = (id: string, n: number, over: Partial<Callout> = {}): Callout => ({
  id,
  n,
  kind: 'note',
  refs: [],
  anchor: [0, 0, 0],
  note: '',
  severity: 'info',
  view,
  by: 'author',
  ...over,
});

describe('fingerprint', () => {
  it('is the size and a checksum; any change to the bytes changes it', () => {
    const a = new Uint8Array(1000).map((_, i) => (i * 7) & 255);
    const b = a.slice();
    b[500] ^= 1;
    expect(fingerprint(a)).toMatch(/^1000-[0-9a-f]+$/);
    expect(fingerprint(a)).toBe(fingerprint(a.slice()));
    expect(fingerprint(b)).not.toBe(fingerprint(a));
    expect(fingerprint(a.slice(0, 999))).not.toBe(fingerprint(a));
    expect(fingerprint(new Uint8Array())).toMatch(/^0-/);
  });
});

describe('links', () => {
  it('accepts relative and http(s) links exactly as typed, nothing else', () => {
    for (const ok of ['flange.step', 'prints/a b.pdf', '../x.step', '/parts/x.step', 'https://a.com/x.step', 'http://a.com/x.step', 'x.step?v=2']) expect(linkOk(ok)).toBe(true);
    for (const bad of ['', ' flange.step', 'flange.step ', 'javascript:alert(1)', 'data:,x', 'file:///c/x.step', 'ftp://a/x']) expect(linkOk(bad)).toBe(false);
  });
  it('names the file from the link', () => {
    expect(nameOfLink('flange.step')).toBe('flange.step');
    expect(nameOfLink('prints/flange%20rev%20B.pdf?v=3#p2')).toBe('flange rev B.pdf');
    expect(nameOfLink('https://a.com/parts/x.stp')).toBe('x.stp');
  });
});

describe('changed linked files and Outdated callouts', () => {
  const setup = (): State => {
    let s = initialState();
    s = reducer(s, { type: 'file/added', file: { id: 'm', name: 'flange.step', type: 'step', bytes: 10, url: 'flange.step', fp: '10-a' } });
    s = reducer(s, { type: 'file/added', file: { id: 'p', name: 'flange.pdf', type: 'pdf', bytes: 20, url: 'flange.pdf', fp: '20-b' } });
    s = reducer(s, {
      type: 'manifest/extras',
      views: [],
      callouts: [callout('a', 1), callout('b', 2, { on3d: false, pin: { file: 'p', page: 1, xy: [0.5, 0.5] } }), callout('c', 3, { pin: { file: 'p', page: 1, xy: [0.2, 0.2] } })],
      notepad: '',
      replies: [],
    });
    return s;
  };

  it('hides callouts on a changed file: the model hides 3D ones, a print hides the ones pinned on it', () => {
    let s = setup();
    expect(shownCallouts(s).map((c) => c.id)).toEqual(['a', 'b', 'c']);
    s = reducer(s, { type: 'file/changed', id: 'm', fp: '11-z' });
    expect(shownCallouts(s).map((c) => c.id)).toEqual(['b']);
    expect(shownCallouts(s)).toBe(shownCallouts(s)); // same array while nothing changes
    s = reducer(s, { type: 'file/changed', id: 'p', fp: '21-y' });
    expect(shownCallouts(s)).toEqual([]);
  });

  it('Use new file: records the new fingerprint, shows the callouts again, each marked Outdated', () => {
    let s = reducer(setup(), { type: 'file/changed', id: 'p', fp: '21-y' });
    s = reducer(s, { type: 'file/useNew', id: 'p' });
    expect(s.changed).toEqual({});
    expect(s.manifest.files.find((f) => f.id === 'p')!.fp).toBe('21-y');
    expect(shownCallouts(s).map((c) => [c.id, !!c.outdated])).toEqual([
      ['a', false],
      ['b', true],
      ['c', true],
    ]);
  });

  it('an Outdated callout stays so until edited or marked correct; dragging its balloon is not a fix', () => {
    let s = reducer(setup(), { type: 'file/changed', id: 'm', fp: '11-z' });
    s = reducer(s, { type: 'file/useNew', id: 'm' });
    const get = (id: string) => s.manifest.callouts!.find((c) => c.id === id)!;
    expect(get('a').outdated).toBe(true);
    s = reducer(s, { type: 'callout/update', id: 'a', patch: { balloon: [10, -20] } });
    expect(get('a').outdated).toBe(true);
    s = reducer(s, { type: 'callout/update', id: 'a', patch: { note: 'checked hole' } });
    expect(get('a').outdated).toBe(false);
    expect(get('c').outdated).toBe(true);
    s = reducer(s, { type: 'callout/update', id: 'c', patch: { outdated: false } });
    expect(get('c').outdated).toBe(false);
  });

  it('removing a changed file forgets it', () => {
    let s = reducer(setup(), { type: 'file/changed', id: 'p', fp: '21-y' });
    s = reducer(s, { type: 'file/removed', id: 'p' });
    expect(s.changed).toEqual({});
  });
});
