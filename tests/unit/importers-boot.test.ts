import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ImporterRegistry, type Importer } from '../../src/importers/registry';
import { detectSource, openFiles, openPackage, PackageNotSupportedError } from '../../src/boot/boot';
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

  it('openPackage is the single entry point and says packages arrive in M5', async () => {
    await expect(openPackage(new Uint8Array(), { store: createStore(), importers: new ImporterRegistry() })).rejects.toBeInstanceOf(
      PackageNotSupportedError,
    );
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

  it('reports failures as a notice and keeps other files loading', async () => {
    const store = createStore();
    const importers = new ImporterRegistry();
    importers.register(
      fake('file', 0, () => true, async (f) => {
        if (f.size === 3) throw new Error('nope');
        return { info: {} };
      }),
    );
    await openFiles([new File(['abc'], 'bad.bin'), new File(['abcd'], 'good.bin')], { store, importers });
    const s = store.getState();
    const statuses = s.manifest.files.map((f) => s.loaded[f.id].status);
    expect(statuses).toEqual(['error', 'ready']);
    expect(s.notices.map((n) => n.level)).toEqual(['error']);
    expect(s.notices[0].text).toContain('bad.bin');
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
