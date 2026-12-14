import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { decodeBase64url, encodeBase64url } from '../../src/codec/base64url';
import { buildContainer, parseContainer } from '../../src/codec/container';
import { CODEC, readHeader, writeHeader } from '../../src/codec/header';
import { bytesFromFragment, decodePackage, encodePackage, fragmentFor, manifestJson, parseManifest, PackageError, type PackageContent } from '../../src/codec/codec';
import { compressorsWith, type BrotliModule } from '../../src/codec/compressors';
import type { Manifest } from '../../src/store/state';

const brotli = createRequire(import.meta.url)('brotli-wasm') as BrotliModule;
const comp = compressorsWith(brotli);
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const golden = new URL('../../test-files/golden/', import.meta.url);

const manifest = (over: Partial<Manifest> = {}): Manifest => ({ v: 1, title: 'T', units: { display: 'mm', decimals: 3 }, files: [], views: [], callouts: [], replies: [], ...over });

describe('base64url', () => {
  it('round-trips every length and byte value, without padding', () => {
    for (let n = 0; n < 300; n++) {
      const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n * 11) & 255);
      const t = encodeBase64url(b);
      expect(t).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(t.length).toBe(Math.ceil((n * 4) / 3));
      expect(decodeBase64url(t)).toEqual(b);
    }
  });
  it('matches the RFC 4648 test vectors (url alphabet)', () => {
    const enc = (s: string) => encodeBase64url(new TextEncoder().encode(s));
    expect(['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar'].map(enc)).toEqual(['', 'Zg', 'Zm8', 'Zm9v', 'Zm9vYg', 'Zm9vYmE', 'Zm9vYmFy']);
    expect(encodeBase64url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
  });
  it('tolerates line breaks, spaces, padding and standard base64, and rejects junk', () => {
    expect(decodeBase64url('Zm9v\r\n YmFy==')).toEqual(new TextEncoder().encode('foobar'));
    expect(decodeBase64url('+/8')).toEqual(new Uint8Array([0xfb, 0xff]));
    expect(() => decodeBase64url('Zm9v%20')).toThrow(/character that doesn't belong/);
    expect(() => decodeBase64url('Zm9vY')).toThrow(/cut off/);
  });
});

describe('header and container', () => {
  it('writes version 1, the codec and the flags in 2 bytes', () => {
    const h = writeHeader({ codec: CODEC.brotli, encrypted: false, hasImages: true });
    expect([...h]).toEqual([1, 0x21]);
    expect(readHeader(h)).toEqual({ version: 1, codec: 1, encrypted: false, hasImages: true });
  });
  it('refuses newer formats and unknown codecs with readable messages', () => {
    expect(() => readHeader(new Uint8Array([2, 0]))).toThrow(/newer version of the app/);
    expect(() => readHeader(new Uint8Array([1, 7]))).toThrow(/compression this viewer doesn't know/);
    expect(() => readHeader(new Uint8Array([1]))).toThrow(/cut off/);
  });
  it('container round-trips, little-endian lengths, and catches truncation', () => {
    const files = [new Uint8Array([1, 2, 3]), new Uint8Array(0), new Uint8Array(70000).fill(9)];
    const c = buildContainer('{"a":"ü"}', files);
    expect([...c.subarray(0, 4)]).toEqual([10, 0, 0, 0]);
    const back = parseContainer(c);
    expect(back.manifestJson).toBe('{"a":"ü"}');
    expect(back.files).toEqual(files);
    expect(() => parseContainer(c.subarray(0, c.length - 1))).toThrow(PackageError);
  });
});

describe('package encode and decode', () => {
  const step = new Uint8Array(readFileSync(new URL('../../test-files/cube_hole_AP214IS.step', import.meta.url)));
  const pkg: PackageContent = {
    manifest: manifest({
      title: 'Cube',
      units: { display: 'in', decimals: 4 },
      files: [
        { id: 'f0', name: 'cube.step', type: 'step', bytes: step.length, sha256: hex(step) },
        { id: 'f1', name: 'remote.step', type: 'step', bytes: 5, url: 'https://example.com/r.step', sha256: 'b'.repeat(64) },
      ],
      views: [{ name: 'Saved view', cam: [1, 2, 3], target: [0, 0, 0], ortho: true }],
    }),
    files: new Map([['f0', step]]),
  };

  for (const codec of [CODEC.deflate, CODEC.brotli]) {
    it(`round-trips with ${codec === CODEC.brotli ? 'Brotli' : 'deflate-raw'}`, async () => {
      const bytes = await encodePackage(pkg, { codec, quality: 11 }, comp);
      const frag = fragmentFor(bytes);
      expect(frag.startsWith('1.')).toBe(true);
      const { header, content } = await decodePackage(bytesFromFragment(`#${frag}`)!, comp);
      expect(header.codec).toBe(codec);
      expect(content.manifest).toEqual(pkg.manifest);
      expect(content.files.get('f0')).toEqual(step);
      expect(content.files.has('f1')).toBe(false);
    });
  }

  it('Brotli is smaller than deflate on STEP text (M0 decision)', async () => {
    const b = await encodePackage(pkg, { codec: CODEC.brotli, quality: 11 }, comp);
    const d = await encodePackage(pkg, { codec: CODEC.deflate }, comp);
    expect(b.length).toBeLessThan(d.length * 0.85);
  });

  it('the same package always encodes to the same text', async () => {
    const a = fragmentFor(await encodePackage(pkg, { codec: CODEC.brotli, quality: 11 }, comp));
    const b = fragmentFor(await encodePackage(structuredClone(pkg), { codec: CODEC.brotli, quality: 11 }, comp));
    expect(a).toBe(b);
  });

  it('refuses inconsistent packages when encoding', async () => {
    const wrong = { ...pkg, files: new Map([['f0', step.subarray(1)]]) };
    await expect(encodePackage(wrong, { codec: CODEC.deflate }, comp)).rejects.toThrow(/manifest says/);
  });

  it('a cut-off or altered link gives a readable message, never a crash', async () => {
    const frag = fragmentFor(await encodePackage(pkg, { codec: CODEC.brotli, quality: 11 }, comp));
    const cut = frag.slice(0, Math.floor(frag.length * 0.6));
    await expect(decodePackage(bytesFromFragment(cut)!, comp)).rejects.toThrow(/damaged or cut off/);
    const flipped = frag.slice(0, 40) + (frag[40] === 'A' ? 'B' : 'A') + frag.slice(41);
    await expect(decodePackage(bytesFromFragment(flipped)!, comp)).rejects.toThrow(PackageError);
  });

  it('fragments: only "#<version>.<payload>" is a package', () => {
    expect(bytesFromFragment('#section-2')).toBeNull();
    expect(bytesFromFragment('')).toBeNull();
    expect(() => bytesFromFragment('#2.AAAA')).toThrow(/newer version/);
  });
});

describe('manifest validation', () => {
  it('fills defaults for optional fields and keeps a fixed key order', () => {
    const m = parseManifest('{"v":1,"title":"","units":{"display":"cubits"},"files":[]}');
    expect(m).toEqual(manifest({ title: 'Untitled', units: { display: 'mm', decimals: 3 } }));
    expect(manifestJson(m)).toBe('{"v":1,"title":"Untitled","units":{"display":"mm","decimals":3},"files":[],"views":[],"callouts":[],"replies":[]}');
  });
  it('keeps "opens side by side" only with a print as the opening view', () => {
    const files = [
      { id: 'm', name: 'p.step', type: 'step', bytes: 1 },
      { id: 'd', name: 'p.pdf', type: 'pdf', bytes: 1 },
    ];
    const split = parseManifest(manifestJson(manifest({ files, defaultView: 'd', defaultSplit: true })));
    expect([split.defaultView, split.defaultSplit]).toEqual(['d', true]);
    // On the model, or with no opening view, it means nothing and isn't written.
    expect(manifestJson(manifest({ files, defaultView: 'model', defaultSplit: true }))).not.toContain('defaultSplit');
    expect(parseManifest(manifestJson(manifest({ files, defaultSplit: true }))).defaultSplit).toBeUndefined();
    // Older packages (no field) open as before.
    expect(parseManifest(manifestJson(manifest({ files, defaultView: 'd' }))).defaultSplit).toBeUndefined();
  });
  it('keeps "open in model only", and writes nothing without it', () => {
    const files = [{ id: 'm', name: 'p.step', type: 'step', bytes: 1 }];
    expect(parseManifest(manifestJson(manifest({ files, showcase: true }))).showcase).toBe(true);
    expect(manifestJson(manifest({ files }))).not.toContain('showcase');
    expect(parseManifest('{"v":1,"title":"t","units":{"display":"mm","decimals":3},"files":[],"showcase":"yes"}').showcase).toBeUndefined();
  });
  it('rejects broken entries and file links that aren\'t web addresses', () => {
    expect(() => parseManifest('not json')).toThrow(/can’t be read/);
    expect(() => parseManifest('{"v":2,"files":[]}')).toThrow(/version 2/);
    expect(() => parseManifest('{"v":1,"files":[{"id":"f0"}]}')).toThrow(/incomplete/);
    expect(() => parseManifest('{"v":1,"files":[{"id":"f0","name":"a","type":"step","bytes":1,"url":"javascript:alert(1)"}]}')).toThrow(/isn't a web address/);
    expect(() => parseManifest('{"v":1,"files":[{"id":"f0","name":"a","type":"step","bytes":1,"url":"data:,x"}]}')).toThrow(/isn't a web address/);
  });
  it('M13: keeps a linked file\'s exact link (relative or http/https) and its fingerprint', () => {
    for (const url of ['flange.step', 'prints/flange drawing.pdf', '../parts/a.step?v=2', 'http://example.com/a.step', 'https://example.com/a.step']) {
      const m = parseManifest(JSON.stringify({ v: 1, files: [{ id: 'f0', name: 'a.step', type: 'step', bytes: 5, url, fp: '5-1a2b' }] }));
      expect(m.files[0]).toEqual({ id: 'f0', name: 'a.step', type: 'step', bytes: 5, url, fp: '5-1a2b' });
      expect(JSON.parse(manifestJson(m)).files[0]).toEqual({ id: 'f0', name: 'a.step', type: 'step', bytes: 5, url, fp: '5-1a2b' });
    }
    // A fingerprint only means something on a linked file.
    expect(parseManifest('{"v":1,"files":[{"id":"f0","name":"a","type":"step","bytes":1,"fp":"1-ab"}]}').files[0].fp).toBeUndefined();
  });
});

describe('golden vectors: checked-in packages decode identically forever', () => {
  const index = JSON.parse(readFileSync(new URL('index.json', golden), 'utf8')) as Record<string, { textSha256: string; manifest: Manifest; files: Record<string, { bytes: number; sha256: string }> }>;
  const names = readdirSync(golden).filter((f) => f.endsWith('.txt')).map((f) => f.replace(/\.txt$/, ''));

  it('every vector file is in the index', () => {
    expect(names.sort()).toEqual(Object.keys(index).sort());
    expect(names.length).toBeGreaterThanOrEqual(4);
  });

  it.each(names)('%s', async (name) => {
    const text = readFileSync(new URL(`${name}.txt`, golden), 'utf8').trim();
    const want = index[name];
    // The vector itself must never be regenerated: its text is pinned by hash.
    expect(hex(new TextEncoder().encode(text))).toBe(want.textSha256);
    const { content } = await decodePackage(bytesFromFragment(text)!, comp);
    expect(content.manifest).toEqual(want.manifest);
    expect([...content.files.keys()].sort()).toEqual(Object.keys(want.files).sort());
    for (const [id, f] of Object.entries(want.files)) {
      expect(content.files.get(id)!.length).toBe(f.bytes);
      expect(hex(content.files.get(id)!)).toBe(f.sha256);
    }
  });
});
