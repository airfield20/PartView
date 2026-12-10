/** Compressors for the codec: deflate-raw (native streams) and Brotli (brotli-wasm, given its module). */
import { CODEC } from './header';
import type { Compressor, Compressors } from './codec';

async function pipe(data: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>): Promise<Uint8Array> {
  const out = await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(out);
}

export const deflateRaw: Compressor = {
  compress: (d) => pipe(d, new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>),
  decompress: (d) => pipe(d, new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>),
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
