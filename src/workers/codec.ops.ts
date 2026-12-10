import type { Manifest } from '../store/state';
import type { CodecId } from '../codec/header';
import type { WasmSource } from './step.ops';

export interface FileBytes {
  id: string;
  bytes: ArrayBuffer;
}

/** Operations offered by codec.worker.ts. `wasm` (Brotli) goes with the first call to a worker only. */
export type CodecWorkerOps = {
  encode: {
    payload: { manifest: Manifest; files: FileBytes[]; codec: CodecId; wasm: WasmSource | null };
    result: {
      /** "1.<base64url>" */
      fragment: string;
      packageBytes: number;
      /** The manifest as packed, with each embedded file's sha256 filled in. */
      manifest: Manifest;
      quality: number;
      /** Each embedded file's share of the compressed payload, bytes (estimates that add up to the payload). */
      breakdown: { id: string; bytes: number }[];
    };
  };
  /** The hosted site's export template, fetched here so its 11 MB never pass through the main thread. */
  template: {
    payload: { url: string };
    result: { blob: Blob; bodyEnd: number };
  };
  decode: {
    payload: { fragment: string; wasm: WasmSource | null };
    result: { manifest: Manifest; files: FileBytes[]; codec: CodecId; packageBytes: number };
  };
};
