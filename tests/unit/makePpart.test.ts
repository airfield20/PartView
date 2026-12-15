/**
 * site-src/tools/make-ppart.py, the script AI agents use to make a Portable Part: its small file is the
 * app's own (src/share/smallExport.ts), and its package unpacks to the exact files (docs/ppf-spec.md).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { smallHtml } from '../../src/share/smallExport';

const SCRIPT = resolve('site-src/tools/make-ppart.py');
const STEP = resolve('test-files/cube_hole_AP214IS.step');
const PDF = resolve('test-files/prints/flange_drawing.pdf');

describe('make-ppart.py', () => {
  const out = mkdtempSync(join(tmpdir(), 'ppart-'));
  const printed = execFileSync('python3', ['-I', SCRIPT, STEP, PDF, '--web', '--title', 'Cube <rev B>', '--units', 'in', '--open-print', '--notes', 'Deburr all edges', '--out', out], { encoding: 'utf8' });
  const small = readFileSync(join(out, 'Cube rev B.web.ppart.html'), 'utf8');
  const pkg = /<script type="application\/octet-stream" id="pkg">([^<]+)<\/script>/.exec(small)![1];

  it('writes the same web file as the app, named .web.ppart.html', () => {
    expect(small).toBe(smallHtml(pkg, 'Cube <rev B>'));
  });

  it('packs the files exactly, with raw deflate (codec 0)', () => {
    const bytes = Buffer.from(pkg.slice(2), 'base64url');
    expect([bytes[0], bytes[1]]).toEqual([1, 0]);
    const c = inflateRawSync(bytes.subarray(2));
    const mlen = c.readUInt32LE(0);
    const manifest = JSON.parse(c.subarray(4, 4 + mlen).toString('utf8'));
    expect(manifest).toMatchObject({ v: 1, title: 'Cube <rev B>', units: { display: 'in', decimals: 3 }, notepad: 'Deburr all edges', defaultView: 'f1', defaultSplit: true, views: [], callouts: [], replies: [] });
    expect(manifest.files.map((f: { name: string; type: string }) => [f.name, f.type])).toEqual([['cube_hole_AP214IS.step', 'step'], ['flange_drawing.pdf', 'pdf']]);
    let at = 4 + mlen;
    for (const [i, path] of [STEP, PDF].entries()) {
      const len = c.readUInt32LE(at);
      expect(len).toBe(manifest.files[i].bytes);
      expect(c.subarray(at + 4, at + 4 + len).equals(readFileSync(path))).toBe(true);
      at += 4 + len;
    }
    expect(at).toBe(c.length);
    expect(printed).toContain(`https://portable.parts/PortableParts.ppart.html#${pkg}`);
  });
});
