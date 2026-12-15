import { decodeInWorker, encodeInWorker } from '../codec/client';
import { fragmentFor, manifestJson } from '../codec/codec';
import { brandJson, type Brand } from '../branding/brand';
import { MAX_UNPACKED } from '../codec/compressors';
import { fingerprint } from '../share/fingerprint';

async function readLinkedFile(url: string, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('The file link must use HTTP or HTTPS.');
  const response = await fetch(url, { credentials: 'omit', cache: 'no-cache' });
  if (!response.ok || !response.body) throw new Error('The file could not be loaded.');
  const sizeError = 'The complete part would exceed the 1 GB unpacked limit.';
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel();
    throw new Error(sizeError);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error(sizeError);
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

const sameBrand = (a: Brand | undefined, b: Brand | undefined) => JSON.stringify(brandJson(a) ?? null) === JSON.stringify(brandJson(b) ?? null);

/** The project's branding wins over the part's own (owner, 2026-12-15); null or undefined: keep the part's. */
function brandOverride(brand: Brand | null | undefined): Brand | undefined | null {
  if (brand == null) return null;
  return Object.keys(brand).length ? brand : undefined;
}

/** The stored package with the project's branding applied (linked files stay links). Unchanged when nothing differs. */
export async function brandedCloudFragment(bytes: Uint8Array, brand: Brand | null | undefined): Promise<string> {
  const fragment = fragmentFor(bytes);
  const override = brandOverride(brand);
  if (override === null) return fragment;
  const { manifest, files } = await decodeInWorker(fragment);
  if (sameBrand(manifest.brand, override)) return fragment;
  manifest.brand = override;
  return (await encodeInWorker(manifest, files)).fragment;
}

/** Preserve the stored package when its name, files and branding already match the share. */
export async function completeCloudFragment(bytes: Uint8Array, viewerUrl: string, title: string, brand?: Brand | null): Promise<string> {
  const fragment = fragmentFor(bytes);
  const { manifest, files } = await decodeInWorker(fragment);
  const linked = manifest.files.filter((file) => file.url);
  const override = brandOverride(brand);
  const rebrand = override !== null && !sameBrand(manifest.brand, override);
  if (!linked.length && manifest.title === title && !rebrand) return fragment;
  manifest.title = title;
  if (rebrand) manifest.brand = override ?? undefined;

  const totalBytes = () => files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  let remaining = MAX_UNPACKED - totalBytes();
  for (const file of linked) {
    try {
      const data = await readLinkedFile(new URL(file.url!, viewerUrl).href, remaining);
      if (file.fp && fingerprint(data) !== file.fp) throw new Error('The linked file has changed. Open the part in Author mode to review the change.');
      remaining -= data.byteLength;
      files.push({ id: file.id, bytes: data.buffer });
      file.url = undefined;
      file.fp = undefined;
      file.bytes = data.byteLength;
    } catch (err) {
      throw new Error('Couldn’t pack “' + file.name + '”. ' + (err instanceof Error ? err.message : String(err)));
    }
  }
  const encoded = await encodeInWorker(manifest, files);
  const overhead = 4 * (files.length + 1) + new TextEncoder().encode(manifestJson(encoded.manifest)).byteLength;
  if (totalBytes() + overhead > MAX_UNPACKED) throw new Error('The complete part would exceed the 1 GB unpacked limit.');
  return encoded.fragment;
}
