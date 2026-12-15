/** Compressors for the codec: deflate-raw (native streams) and Brotli (brotli-wasm, given its module). */
import { CODEC, PackageError } from './header';
import type { Compressor, Compressors } from './codec';

/**
 * The most a package may unpack to (cloud plan §3). A tiny package can be crafted to unpack to
 * gigabytes (a "decompression bomb"); unpacking stops at this size and the package is reported
 * as damaged. Real parts are far smaller.
 */
export const MAX_UNPACKED = 1024 ** 3;

export function tooBig(): PackageError {
  return new PackageError(`The package is damaged: it unpacks to more than ${MAX_UNPACKED / 1024 ** 3} GB.`);
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** deflate-raw decompression that stops once the output passes `cap` bytes. */
export async function inflateCapped(data: Uint8Array, cap = MAX_UNPACKED): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      await reader.cancel();
      throw tooBig();
    }
    chunks.push(value);
  }
  return concat(chunks, total);
}

/** The parts of brotli-wasm's streaming decompressor used here. */
export interface BrotliStreamModule {
  DecompressStream: new () => { decompress(input: Uint8Array, outputSize: number): { buf: Uint8Array; code: number; input_offset: number; free?(): void }; free?(): void };
  /** BrotliStreamResultCode: ResultSuccess, NeedsMoreInput. */
  codes: { success: number; needsMoreInput: number };
}

/** Brotli decompression that stops once the output passes `cap` bytes. */
export function brotliDecompressCapped(mod: BrotliStreamModule, data: Uint8Array, cap = MAX_UNPACKED): Uint8Array {
  const ds = new mod.DecompressStream();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let offset = 0;
  try {
    for (;;) {
      const r = ds.decompress(data.subarray(offset), 1 << 20);
      const { buf, code, input_offset } = r;
      r.free?.();
      offset += input_offset;
      if (buf.length) {
        total += buf.length;
        if (total > cap) throw tooBig();
        chunks.push(buf.slice());
      }
      if (code === mod.codes.success) break;
      if (code === mod.codes.needsMoreInput && offset >= data.length) throw new PackageError('The package is damaged: it ends early.');
    }
  } finally {
    ds.free?.();
  }
  return concat(chunks, total);
}

async function pipe(data: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>): Promise<Uint8Array> {
  const out = await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(out);
}

export const deflateRaw: Compressor = {
  compress: (d) => pipe(d, new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>),
  decompress: (d) => inflateCapped(d),
};

export interface BrotliModule {
  compress(buf: Uint8Array, options?: { quality?: number }): Uint8Array;
  decompress(buf: Uint8Array): Uint8Array;
}

export function brotliFrom(mod: BrotliModule): Compressor {
  return {
    compress: async (d, quality) => mod.compress(d, { quality }),
    decompress: async (d) => mod.decompress(d),
  };
}

export function compressorsWith(brotli: BrotliModule | null): Compressors {
  return brotli ? { [CODEC.deflate]: deflateRaw, [CODEC.brotli]: brotliFrom(brotli) } : { [CODEC.deflate]: deflateRaw };
}
