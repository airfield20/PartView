/**
 * Decompression bombs (cloud plan §3): unpacking stops past a size limit instead of filling memory.
 */
import { describe, expect, it } from 'vitest';
import { deflateRawSync, brotliCompressSync } from 'node:zlib';
import { brotliDecompressCapped, inflateCapped } from '../../src/codec/compressors';
// @ts-expect-error brotli-wasm's Node build has no type declarations at this path
import { BrotliStreamResultCode, DecompressStream } from '../../node_modules/brotli-wasm/index.node.js';

const zeros = new Uint8Array(4 * 1024 * 1024); // packs down to a few KB
const streamMod = { DecompressStream, codes: { success: BrotliStreamResultCode.ResultSuccess, needsMoreInput: BrotliStreamResultCode.NeedsMoreInput } };

describe('decompression limit', () => {
  it('deflate-raw: unpacks under the limit, refuses past it', async () => {
    const packed = new Uint8Array(deflateRawSync(zeros));
    expect(packed.length).toBeLessThan(10_000);
    expect((await inflateCapped(packed, 8 * 1024 * 1024)).length).toBe(zeros.length);
    await expect(inflateCapped(packed, 1024 * 1024)).rejects.toThrow(/unpacks to more than/);
  });

  it('Brotli: unpacks under the limit, refuses past it, and reports a cut-off package', () => {
    const packed = new Uint8Array(brotliCompressSync(zeros));
    expect(brotliDecompressCapped(streamMod as never, packed, 8 * 1024 * 1024).length).toBe(zeros.length);
    expect(() => brotliDecompressCapped(streamMod as never, packed, 1024 * 1024)).toThrow(/unpacks to more than/);
    // Varied text, so the packed form is long enough to cut in the middle.
    const text = new TextEncoder().encode(Array.from({ length: 4000 }, (_, i) => `line ${i} ${(i * 7919) % 104729}`).join('\n'));
    const full = new Uint8Array(brotliCompressSync(text));
    expect(full.length).toBeGreaterThan(400);
    const cut = full.subarray(0, Math.floor(full.length / 2));
    expect(() => brotliDecompressCapped(streamMod as never, cut, 8 * 1024 * 1024)).toThrow(/ends early|damaged/);
  });
});
