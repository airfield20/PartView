/** WASM bytes for a worker, from a URL (hosted) or a gzip + base64 block (single file). */
import type { WasmSource } from './step.ops';

export async function gunzip(bytes: Uint8Array): Promise<ArrayBuffer> {
  return new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function wasmBytes(src: WasmSource, what: string): Promise<ArrayBuffer> {
  if (src.wasm) return src.wasm;
  if (src.gzipBase64) {
    const bin = Uint8Array.from(atob(src.gzipBase64), (c) => c.charCodeAt(0));
    return gunzip(bin);
  }
  const res = await fetch(src.url!);
  if (!res.ok) throw new Error(`Couldn't load the ${what} (HTTP ${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Some servers mark the file gzip-encoded, and the browser has already unpacked it: check the magic bytes.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return gunzip(bytes);
  if (bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d) return bytes.buffer as ArrayBuffer;
  throw new Error(`The ${what}'s file is damaged.`);
}
