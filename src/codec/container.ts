/**
 * Container (spec: Encoding pipeline, step 1):
 *   [u32 manifest length][manifest UTF-8 JSON] then, for each embedded file in manifest order,
 *   [u32 length][bytes]. Lengths are little-endian unsigned 32-bit.
 * Files referenced by URL have no bytes in the container.
 */
import { PackageError } from './header';

export function buildContainer(manifestJson: string, files: Uint8Array[]): Uint8Array {
  const m = new TextEncoder().encode(manifestJson);
  const total = 4 + m.length + files.reduce((s, f) => s + 4 + f.length, 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  let o = 0;
  dv.setUint32(o, m.length, true);
  out.set(m, (o += 4));
  o += m.length;
  for (const f of files) {
    dv.setUint32(o, f.length, true);
    out.set(f, (o += 4));
    o += f.length;
  }
  return out;
}

export function parseContainer(bytes: Uint8Array): { manifestJson: string; files: Uint8Array[] } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const take = (o: number): [Uint8Array, number] => {
    if (o + 4 > bytes.length) throw new PackageError('The package is damaged: it ends early.');
    const n = dv.getUint32(o, true);
    if (o + 4 + n > bytes.length) throw new PackageError('The package is damaged: a part of it is missing.');
    return [bytes.subarray(o + 4, o + 4 + n), o + 4 + n];
  };
  let [m, o] = take(0);
  const manifestJson = new TextDecoder('utf-8', { fatal: true }).decode(m);
  const files: Uint8Array[] = [];
  while (o < bytes.length) {
    let f: Uint8Array;
    [f, o] = take(o);
    files.push(f);
  }
  return { manifestJson, files };
}
