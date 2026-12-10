/**
 * Writes the M5 golden test vectors: fixed packages whose encoded text is checked into the repo
 * and must decode identically forever (tests/unit/codec.test.ts). Run once; never regenerate a
 * vector that has shipped — add a new one instead.
 *
 *   npx vite-node scripts/make-golden.ts
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { encodePackage, fragmentFor, type PackageContent } from '../src/codec/codec';
import { CODEC } from '../src/codec/header';
import { compressorsWith, type BrotliModule } from '../src/codec/compressors';

const brotli = createRequire(import.meta.url)('brotli-wasm') as BrotliModule;
const comp = compressorsWith(brotli);
const dir = new URL('../test-files/golden/', import.meta.url);
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const cube = new Uint8Array(readFileSync(new URL('../test-files/cube_hole_AP214IS.step', import.meta.url)));
const note = new TextEncoder().encode('Ream after heat treat. Größe Ø 6,35 — ünïcödé ✓\n');

const vectors: { name: string; codec: number; quality?: number; pkg: PackageContent }[] = [
  {
    name: 'v1-deflate-empty',
    codec: CODEC.deflate,
    pkg: { manifest: { v: 1, title: 'Empty package', units: { display: 'in', decimals: 4 }, files: [], views: [], callouts: [], replies: [] }, files: new Map() },
  },
  {
    name: 'v1-deflate-cube',
    codec: CODEC.deflate,
    pkg: {
      manifest: {
        v: 1,
        title: 'cube_hole_AP214IS',
        units: { display: 'mm', decimals: 3 },
        files: [{ id: 'f0', name: 'cube_hole_AP214IS.step', type: 'step', bytes: cube.length, sha256: hex(cube) }],
        views: [{ name: 'Saved view', cam: [140.5, -140.5, 112.4], target: [25, 25, 25], ortho: true }],
        callouts: [],
        replies: [],
      },
      files: new Map([['f0', cube]]),
    },
  },
  {
    name: 'v1-brotli-cube',
    codec: CODEC.brotli,
    quality: 11,
    pkg: {
      manifest: {
        v: 1,
        title: 'Part 1234 Rev B',
        units: { display: 'in', decimals: 4 },
        files: [{ id: 'f0', name: 'cube_hole_AP214IS.step', type: 'step', bytes: cube.length, sha256: hex(cube) }],
        views: [{ name: 'Saved view', cam: [0, 0, 120], target: [0, 0, 0], ortho: false }],
        callouts: [],
        replies: [],
      },
      files: new Map([['f0', cube]]),
    },
  },
  {
    name: 'v1-brotli-url-and-text',
    codec: CODEC.brotli,
    quality: 11,
    pkg: {
      manifest: {
        v: 1,
        title: 'Referenced model, embedded note — ünïcödé',
        units: { display: 'mm', decimals: 2 },
        files: [
          { id: 'f0', name: 'big_part.step', type: 'step', bytes: 1630000, sha256: 'a'.repeat(64), url: 'https://example.github.io/parts/big_part.step' },
          { id: 'f1', name: 'note.txt', type: 'file', bytes: note.length, sha256: hex(note) },
        ],
        views: [],
        callouts: [],
        replies: [],
      },
      files: new Map([['f1', note]]),
    },
  },
];

const index: Record<string, unknown> = {};
for (const v of vectors) {
  const path = new URL(`${v.name}.txt`, dir);
  if (existsSync(path)) {
    console.log(`${v.name}: exists, kept (golden vectors never change)`);
  } else {
    const bytes = await encodePackage(v.pkg, { codec: v.codec as 0 | 1, quality: v.quality }, comp);
    writeFileSync(path, fragmentFor(bytes) + '\n');
    console.log(`${v.name}: wrote ${bytes.length} bytes`);
  }
  const text = readFileSync(path, 'utf8').trim();
  index[v.name] = {
    textSha256: hex(new TextEncoder().encode(text)),
    manifest: v.pkg.manifest,
    files: Object.fromEntries([...v.pkg.files].map(([id, b]) => [id, { bytes: b.length, sha256: hex(b) }])),
  };
}
writeFileSync(new URL('index.json', dir), JSON.stringify(index, null, 1) + '\n');
