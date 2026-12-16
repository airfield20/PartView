/**
 * Main-thread side of the package codec: everything heavy happens in codec.worker.ts.
 * The Brotli WASM source (URL, or the single file's gzip + base64 block) goes with the first call.
 */
import CodecWorker from '../workers/codec.worker.ts?worker';
import brotliGzUrl from 'virtual:brotli-wasm';
import { WorkerClient, type Progress } from '../workers/protocol';
import type { CodecWorkerOps } from '../workers/codec.ops';
import type { WasmSource } from '../workers/step.ops';
import type { Manifest } from '../store/state';
import { CODEC, type CodecId } from './header';
import { pieceContent, WEB_VIEWER } from '../web/pieces';

let client: WorkerClient<CodecWorkerOps> | null = null;
let sent = false;

async function wasmSource(): Promise<WasmSource> {
  if (WEB_VIEWER) {
    const b = await pieceContent('brotli');
    return { wasm: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
  }
  if (brotliGzUrl) return { url: new URL(brotliGzUrl, document.baseURI).href };
  const text = document.getElementById('brotli-wasm')?.textContent?.trim();
  if (!text) throw new Error('This copy of the app is missing its package codec.');
  return { gzipBase64: text };
}

const worker = () => (client ??= new WorkerClient<CodecWorkerOps>(() => ((sent = false), new CodecWorker())));

async function wasmOnce(): Promise<WasmSource | null> {
  if (sent) return null;
  const w = await wasmSource();
  // Two calls may have waited for the same download: only the first sends it (the worker keeps it).
  if (sent) return null;
  sent = true;
  return w;
}

export interface EncodeResult {
  fragment: string;
  packageBytes: number;
  manifest: Manifest;
  quality: number;
  breakdown: { id: string; bytes: number }[];
}

export async function encodeInWorker(
  manifest: Manifest,
  files: { id: string; bytes: ArrayBuffer }[],
  opts: { codec?: CodecId; onProgress?: (p: Progress) => void; signal?: AbortSignal } = {},
): Promise<EncodeResult> {
  const w = worker();
  w.start();
  return w.call('encode', { manifest, files, codec: opts.codec ?? CODEC.brotli, wasm: await wasmOnce() }, { onProgress: opts.onProgress, signal: opts.signal, transfer: files.map((f) => f.bytes) });
}

export async function decodeInWorker(fragment: string, opts: { onProgress?: (p: Progress) => void; signal?: AbortSignal } = {}) {
  const w = worker();
  w.start();
  return w.call('decode', { fragment, wasm: await wasmOnce() }, opts);
}

/** The hosted export template, fetched in the codec worker (the main thread only gets a Blob handle). */
export async function templateInWorker(url: string): Promise<{ blob: Blob; bodyEnd: number }> {
  const w = worker();
  w.start();
  return w.call('template', { url });
}
