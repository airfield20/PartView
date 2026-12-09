/// <reference lib="webworker" />
/**
 * M1 stub importer worker: reads a file in chunks off the main thread, reporting
 * progress, and returns its size, a fingerprint and a sniffed type.
 * M2 adds the STEP (OCCT WASM) worker on the same protocol.
 */
import { serve, type Port } from './protocol';
import { fnv1a, hex32, sniff } from './inspect';
import type { FileWorkerOps } from './file.ops';

const CHUNK = 1 << 20; // 1 MiB

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

serve<FileWorkerOps>(self as unknown as Port, {
  async inspect({ file, name, slowMsPerChunk }, ctx) {
    const total = file.size;
    // Small files are read in ~20 slices when slowed, so the loading animation is visible.
    const chunk = slowMsPerChunk ? Math.max(1, Math.ceil(total / 20)) : CHUNK;
    let hash = 0x811c9dc5;
    let head = new Uint8Array(0);
    ctx.progress('Reading', 0, total);
    for (let offset = 0; offset < total; offset += chunk) {
      ctx.throwIfCancelled();
      const part = new Uint8Array(await file.slice(offset, offset + chunk).arrayBuffer());
      if (offset === 0) head = part.slice(0, 512);
      hash = fnv1a(part, hash);
      if (slowMsPerChunk) await sleep(slowMsPerChunk);
      ctx.progress('Reading', Math.min(total, offset + part.length), total);
    }
    ctx.throwIfCancelled();
    return { bytes: total, fingerprint: hex32(hash), detected: sniff(head, name) };
  },
});
