import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ImporterRegistry, type Importer } from '../../src/importers/registry';
import { boot, detectSource, openFiles } from '../../src/boot/boot';
import { createStore } from '../../src/store/store';
import { fileContent } from '../../src/store/content';
import { CancelledError } from '../../src/workers/protocol';
import { fnv1a, hex32, sniff } from '../../src/workers/inspect';
import { formatBytes, formatExactBytes, formatInt, percent } from '../../src/ui/format';

const fake = (type: string, priority: number, handles: (n: string) => boolean, load?: Importer['load']): Importer => ({
  type,
  priority,
  canHandle: (n) => handles(n),
  load: load ?? (async (f) => ({ info: { bytes: f.size } })),
});

describe('ImporterRegistry', () => {
  it('picks the highest-priority importer that can handle the file', () => {
    const r = new ImporterRegistry();
    r.register(fake('file', -1000, () => true));
    r.register(fake('step', 10, (n) => /\.(step|stp)$/i.test(n)));
    expect(r.find('part.STEP', new Uint8Array())?.type).toBe('step');
    expect(r.find('print.pdf', new Uint8Array())?.type).toBe('file');
    expect(r.list().map((i) => i.type)).toEqual(['step', 'file']);
  });

  it('refuses duplicate types', () => {
    const r = new ImporterRegistry();
    r.register(fake('file', 0, () => true));
    expect(() => r.register(fake('file', 1, () => true))).toThrow(/already registered/);
  });

  it('returns undefined when nothing matches', () => {
    expect(new ImporterRegistry().find('x', new Uint8Array())).toBeUndefined();
  });
});

describe('boot', () => {
  it('detects package sources: script block wins, then fragment, else none', () => {
    expect(detectSource('', null)).toEqual({ kind: 'none' });
    expect(detectSource('#', '   ')).toEqual({ kind: 'none' });
    expect(detectSource('#1.abc', null)).toEqual({ kind: 'fragment', text: '1.abc' });
    expect(detectSource('#1.abc', ' 1.xyz ')).toEqual({ kind: 'script', text: '1.xyz' });
  });

  it('ignores a fragment that is not a package (an ordinary "#section")', async () => {
    const store = createStore();
    await boot({ store, importers: new ImporterRegistry() }, { hash: '#section-2' } as Location, { getElementById: () => null } as unknown as Document);
    expect(store.getState().tasks).toEqual([]);
    expect(store.getState().notices).toEqual([]);
  });

  it('opens files through the registry and records name, size and result', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(fake('file', 0, () => true));
    const bytes = readFileSync(new URL('../../test-files/cube_hole_AP214IS.step', import.meta.url));
    await openFiles([new File([bytes], 'cube_hole_AP214IS.step')], { store, importers });
    const s = store.getState();
    expect(s.manifest.files).toHaveLength(1);
    expect(s.manifest.files[0]).toMatchObject({ name: 'cube_hole_AP214IS.step', bytes: 19035, type: 'file' });
    expect(s.loaded[s.manifest.files[0].id]).toEqual({ status: 'ready', info: { bytes: 19035 } });
    expect(fileContent.get(s.manifest.files[0].id)?.size).toBe(19035);
    expect(s.tasks).toEqual([]);
  });

  it('reports a failure as a readable notice', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(
      fake('file', 0, () => true, async () => {
        throw new Error('nope');
      }),
    );
    await openFiles([new File(['abc'], 'bad.bin')], { store, importers });
    const s = store.getState();
    expect(s.loaded[s.manifest.files[0].id].status).toBe('error');
    expect(s.notices.map((n) => n.level)).toEqual(['error']);
    expect(s.notices[0].text).toContain('bad.bin');
  });

  it('keeps one active file: a new file replaces the open one', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(fake('file', 0, () => true));
    await openFiles([new File(['a'], 'first.step')], { store, importers });
    await openFiles([new File(['bb'], 'second.step')], { store, importers });
    const s = store.getState();
    expect(s.manifest.files.map((f) => f.name)).toEqual(['second.step']);
    expect(Object.keys(s.loaded)).toEqual([s.manifest.files[0].id]);
  });

  it('opens the first STEP file with its prints when several arrive at once, and says so (M9)', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(fake('file', 0, () => true));
    await openFiles([new File(['x'], 'print.pdf'), new File(['y'], 'part.STEP'), new File(['z'], 'other.stp')], { store, importers });
    const s = store.getState();
    expect(s.manifest.files.map((f) => f.name).sort()).toEqual(['part.STEP', 'print.pdf']);
    expect(s.notices[0].text).toBe('One part at a time: opened "part.STEP" with 1 print and ignored 1 other file.');
  });

  it('adds prints to the open part; a new STEP replaces the part and its prints (M9)', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(fake('file', 0, () => true));
    await openFiles([new File(['a'], 'one.step')], { store, importers });
    await openFiles([new File(['b'], 'sheet.pdf'), new File(['c'], 'photo.jpg')], { store, importers });
    expect(store.getState().manifest.files.map((f) => f.name)).toEqual(['one.step', 'sheet.pdf', 'photo.jpg']);
    await openFiles([new File(['d'], 'two.stp')], { store, importers });
    expect(store.getState().manifest.files.map((f) => f.name)).toEqual(['two.stp']);
  });

  it('opens prints alone, without a model (M9)', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(fake('file', 0, () => true));
    await openFiles([new File(['b'], 'sheet.dxf')], { store, importers });
    expect(store.getState().manifest.files.map((f) => f.name)).toEqual(['sheet.dxf']);
  });

  it('cancels a file that is still loading when it is replaced', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    let firstSignal: AbortSignal | null = null;
    importers.register(
      fake('file', 0, () => true, (f, _n, ctx) => {
        if (f.size === 1) {
          firstSignal = ctx.signal;
          return new Promise((_res, rej) => ctx.signal.addEventListener('abort', () => rej(new CancelledError())));
        }
        return Promise.resolve({ info: {} });
      }),
    );
    const slow = openFiles([new File(['a'], 'slow.step')], { store, importers });
    await new Promise((r) => setTimeout(r, 0));
    await openFiles([new File(['bb'], 'fast.step')], { store, importers });
    await slow;
    expect(firstSignal!.aborted).toBe(true);
    expect(store.getState().manifest.files.map((f) => f.name)).toEqual(['fast.step']);
  });

  it('marks a cancelled load as cancelled, without an error notice', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(
      fake('file', 0, () => true, async () => {
        throw new CancelledError();
      }),
    );
    await openFiles([new File(['x'], 'x.bin')], { store, importers });
    const s = store.getState();
    expect(s.loaded[s.manifest.files[0].id].status).toBe('cancelled');
    expect(s.notices).toEqual([]);
  });
});

describe('file inspection helpers', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  it('sniffs common types', () => {
    const step = readFileSync(new URL('../../test-files/cube_hole_AP242DIS.step', import.meta.url));
    expect(sniff(new Uint8Array(step).subarray(0, 512))).toBe('step');
    expect(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10]))).toBe('png');
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniff(enc('%PDF-1.7'))).toBe('pdf');
    expect(sniff(enc('<?xml version="1.0"?>\n<!-- c -->\n<svg xmlns="x">'))).toBe('svg');
    expect(sniff(enc('  0\nSECTION\n  2\nHEADER'), 'a.dxf')).toBe('dxf');
    expect(sniff(enc('hello'))).toBe('unknown');
  });

  it('fingerprints incrementally, same as in one pass', () => {
    const all = enc('The quick brown fox');
    expect(fnv1a(all.subarray(5), fnv1a(all.subarray(0, 5)))).toBe(fnv1a(all));
    expect(hex32(fnv1a(new Uint8Array()))).toBe('811c9dc5');
  });
});

describe('format', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(19035)).toBe('18.6 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
    expect(formatExactBytes(19035)).toBe('19,035 bytes');
    expect(formatExactBytes(1)).toBe('1 byte');
    expect(formatExactBytes(1585512)).toBe('1,585,512 bytes');
  });
  it('groups thousands without Intl', () => {
    expect([0, 12, 999, 1000, 43212, 1234567, -1234].map(formatInt)).toEqual(['0', '12', '999', '1,000', '43,212', '1,234,567', '-1,234']);
  });
  it('computes percent', () => {
    expect(percent(5, 10)).toBe(50);
    expect(percent(5, null)).toBeNull();
    expect(percent(0, 0)).toBeNull();
  });
});
