/**
 * site-src/tools/make-ppart.py, the script AI assistants use to make a Portable Part: it adds the part to
 * a viewer page exactly as the app does (src/share/webExport.ts withPackage), names web files
 * .web.ppart.html, and its package unpacks to the exact files (docs/ppf-spec.md).
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { withPackage } from '../../src/share/webExport';
import { exportFileName } from '../../src/share/htmlExport';

const SCRIPT = resolve('site-src/tools/make-ppart.py');
const STEP = resolve('test-files/cube_hole_AP214IS.step');
const PDF = resolve('test-files/prints/flange_drawing.pdf');
const VIEWER = '<!doctype html><html><head><title>viewer</title></head><body><div id="app"></div>\n<!-- Portable Parts web viewer -->\n</body></html>\n';

describe('make-ppart.py', () => {
  const out = mkdtempSync(join(tmpdir(), 'ppart-'));
  writeFileSync(join(out, 'viewer.html'), VIEWER);
  const run = (...extra: string[]) =>
    execFileSync('python3', ['-I', SCRIPT, STEP, PDF, '--title', 'Cube <rev B>', '--units', 'in', '--open-print', '--notes', 'Deburr all edges', '--viewer', join(out, 'viewer.html'), '--out', out, ...extra], { encoding: 'utf8' });
  const printedOffline = run();
  const printedWeb = run('--web');
  const offline = readFileSync(join(out, 'Cube rev B.ppart.html'), 'utf8');
  const web = readFileSync(join(out, 'Cube rev B.web.ppart.html'), 'utf8');
  const pkg = /<script type="application\/octet-stream" id="pkg">([^<]+)<\/script>/.exec(web)![1];

  it('adds the part to the viewer page as the app does, and names web files .web.ppart.html', () => {
    expect(web).toBe(withPackage(VIEWER, pkg));
    expect(offline).toBe(withPackage(VIEWER, pkg));
    expect(printedOffline).toContain('Offline file');
    expect(printedWeb).toContain('Web file');
    expect(exportFileName('Cube <rev B>', true)).toBe('Cube rev B.web.ppart.html');
    expect(exportFileName('Cube <rev B>')).toBe('Cube rev B.ppart.html');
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
    expect(printedWeb).toContain(`https://portable.parts/PortableParts.ppart.html#${pkg}`);
  });

  it('puts the package block only before the page’s last </body>', () => {
    expect(() => withPackage('<html></html>', '1.AQEb')).toThrow();
    expect(() => withPackage(VIEWER, '1.x</script>')).toThrow();
  });
});
