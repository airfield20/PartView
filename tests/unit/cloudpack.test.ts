/** Cloud packing helpers: reading a .ppart.html's package, file types, loose-file checks, content keys. */
import { describe, expect, it } from 'vitest';
import { checkLooseFiles, contentKey, fileTypeOf, packageFromPpartHtml } from '../../src/cloud/pack';
import { fragmentFor } from '../../src/codec/codec';

describe('cloud packing', () => {
  it('reads the package out of a .ppart.html, with its title', () => {
    const bytes = new Uint8Array([1, 1, 9, 8, 7]);
    const html = `<!DOCTYPE html><html><head><title>3D Model Machinist View - Flange rev B</title></head><body><script type="application/octet-stream" id="pkg">${fragmentFor(bytes)}</script></body></html>`;
    const found = packageFromPpartHtml(html);
    expect([...found!.bytes]).toEqual([...bytes]);
    expect(found!.title).toBe('Flange rev B');
    expect(packageFromPpartHtml('<html><body>no part here</body></html>')).toBeNull();
  });

  it('knows the file types it can pack', () => {
    expect(['a.STEP', 'b.stp', 'c.pdf', 'd.dxf', 'e.png', 'f.jpeg', 'g.txt'].map(fileTypeOf)).toEqual(['step', 'step', 'pdf', 'dxf', 'image', 'image', null]);
  });

  it('checks loose files against the plan', () => {
    const f = (name: string, size: number) => new File([new Uint8Array(1)], name) as File & { size: number };
    const sized = (name: string, size: number) => Object.defineProperty(f(name, size), 'size', { value: size });
    const limits = { step: 50e6, pdf: 25e6, dxf: 25e6, image: 10e6 };
    expect(checkLooseFiles([sized('a.step', 1e6), sized('a.pdf', 1e6)], limits)).toEqual([]);
    expect(checkLooseFiles([sized('a.step', 1e6), sized('b.step', 1e6)], limits)[0]).toContain('one STEP model');
    expect(checkLooseFiles([sized('scan.png', 11e6)], limits)[0]).toContain('10 MB');
    expect(checkLooseFiles([sized('notes.txt', 10)], limits)[0]).toContain('not a STEP');
  });

  it('gives the same content key for the same files, and a different one when anything changes', async () => {
    const a = { name: 'a.step', bytes: new Uint8Array([1, 2, 3]) };
    const b = { name: 'a.pdf', bytes: new Uint8Array([4, 5]) };
    const k = await contentKey([a, b]);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(await contentKey([a, b])).toBe(k);
    expect(await contentKey([a, { ...b, bytes: new Uint8Array([4, 6]) }])).not.toBe(k);
    expect(await contentKey([{ ...a, name: 'renamed.step' }, b])).not.toBe(k);
  });
});
