/// <reference lib="webworker" />
/**
 * Codec worker (M5): packs and unpacks packages off the main thread (spec: the main thread never
 * does heavy work). Brotli comes from brotli-wasm, started on first use; deflate-raw is native.
 */
import initBrotli, { BrotliStreamResultCode, DecompressStream, compress } from 'brotli-wasm-web';
import { serve, type OpContext, type Port } from './protocol';
import type { CodecWorkerOps } from './codec.ops';
import type { WasmSource } from './step.ops';
import { wasmBytes } from './wasmLoad';
import { bytesFromFragment, decodePackage, encodePackage, fragmentFor, manifestJson, PackageError } from '../codec/codec';
import { CODEC } from '../codec/header';
import { brotliDecompressCapped, compressorsWith } from '../codec/compressors';

let brotli: Promise<void> | null = null;
let source: WasmSource | null = null;

function startBrotli(src: WasmSource | null, ctx: OpContext): Promise<void> {
  if (src) source = src;
  if (!brotli) {
    const from = source;
    brotli = (async () => {
      if (!from) throw new Error('The package codec has no WASM to start from.');
      ctx.progress('Starting codec', 0, null);
      await initBrotli(await wasmBytes(from, 'package codec'));
    })();
    brotli.catch(() => (brotli = null));
  }
  return brotli;
}

// Decompression streams and stops past MAX_UNPACKED, so a crafted package can't exhaust memory.
const streamMod = { DecompressStream, codes: { success: BrotliStreamResultCode.ResultSuccess, needsMoreInput: BrotliStreamResultCode.NeedsMoreInput } };
const comp = () => compressorsWith({ compress, decompress: (b) => brotliDecompressCapped(streamMod, b) });

async function sha256(b: Uint8Array): Promise<string | undefined> {
  if (!crypto?.subtle) return undefined; // not a secure context: the hash is optional
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Brotli quality (M0): 11 when the package could fit a link, 9 above that (q11 gets slow on big files). */
const LINK_SIZED = 400 * 1024;

serve<CodecWorkerOps>(self as unknown as Port, {
  async encode({ manifest, files, codec, wasm }, ctx) {
    if (codec === CODEC.brotli) await startBrotli(wasm, ctx);
    const bytes = new Map(files.map((f) => [f.id, new Uint8Array(f.bytes)]));
    const m = structuredClone(manifest);
    for (const f of m.files) {
      const b = bytes.get(f.id);
      if (b && !f.url) f.sha256 = (await sha256(b)) ?? f.sha256;
    }
    const raw = files.reduce((s, f) => s + f.bytes.byteLength, 0);
    const quality = raw <= LINK_SIZED ? 11 : 9;
    ctx.progress('Compressing', 0, raw);
    const pkg = await encodePackage({ manifest: m, files: bytes }, { codec, quality }, comp());
    ctx.throwIfCancelled();
    // Breakdown: compress each part alone (fast setting), then scale the shares to the real payload.
    const c = comp()[codec]!;
    const fast = codec === CODEC.brotli ? 5 : 6;
    const parts = [{ id: '(manifest)', bytes: (await c.compress(new TextEncoder().encode(manifestJson(m)), fast)).length }];
    for (const f of m.files) {
      const b = bytes.get(f.id);
      if (b && !f.url) parts.push({ id: f.id, bytes: (await c.compress(b, fast)).length });
    }
    const sum = parts.reduce((s, p) => s + p.bytes, 0) || 1;
    const breakdown = parts.map((p) => ({ id: p.id, bytes: Math.round((p.bytes / sum) * pkg.length) }));
    ctx.progress('Compressing', raw, raw);
    return { fragment: fragmentFor(pkg), packageBytes: pkg.length, manifest: m, quality, breakdown };
  },

  async template({ url }) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`the app's export template is missing (HTTP ${r.status})`);
    const blob = await r.blob();
    // The last </body>, found in the tail (plain ASCII there, so character and byte offsets agree).
    const tailStart = Math.max(0, blob.size - 4096);
    const tail = await blob.slice(tailStart).text();
    const at = tail.lastIndexOf('</body>');
    // A Pages fallback can return the online viewer with HTTP 200.
    if (at < 0 || !tail.includes('Portable Parts export template')) throw new Error("the app's offline export template is missing or damaged");
    return { blob, bodyEnd: tailStart + at };
  },

  async decode({ fragment, wasm }, ctx) {
    const pkg = bytesFromFragment(fragment);
    if (!pkg) throw new PackageError("This link doesn't hold a package.");
    if ((pkg[1] & 0x0f) === CODEC.brotli) await startBrotli(wasm, ctx);
    ctx.progress('Decompressing', 0, pkg.length);
    const { header, content } = await decodePackage(pkg, comp());
    const files = [...content.files].map(([id, b]) => ({ id, bytes: b.slice().buffer as ArrayBuffer }));
    ctx.transfer(...files.map((f) => f.bytes));
    return { manifest: content.manifest, files, codec: header.codec, packageBytes: pkg.length };
  },
});
