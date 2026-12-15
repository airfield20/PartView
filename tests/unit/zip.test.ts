import { describe, expect, it } from 'vitest';
import { crc32, zipBlobs } from '../../src/cloud/zip';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('zip writer', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes a zip that a standard reader opens, with folders and UTF-8 names', async () => {
    const zip = await zipBlobs([
      { name: 'Gearbox/Housing.ppart.html', blob: new Blob(['<html>housing</html>']) },
      { name: 'Bracket – rev B.ppart.html', blob: new Blob(['<html>bracket</html>']) },
    ]);
    const dir = mkdtempSync(join(tmpdir(), 'zip-'));
    writeFileSync(join(dir, 'all.zip'), new Uint8Array(await zip.arrayBuffer()));
    // Python's zipfile checks every entry's CRC and honours the UTF-8 flag, as Windows and macOS do.
    const out = execFileSync('python3', ['-I', '-c', 'import json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n: z.read(n).decode() for n in z.namelist()}))', join(dir, 'all.zip')], { encoding: 'utf8' });
    expect(JSON.parse(out)).toEqual({
      'Gearbox/Housing.ppart.html': '<html>housing</html>',
      'Bracket – rev B.ppart.html': '<html>bracket</html>',
    });
  });
});
