import type { StepModel } from '../importers/stepModel';

/** Where the STEP worker gets the OpenCascade WASM (gzip-compressed either way). */
export interface WasmSource {
  /** Hosted build: URL of the .wasm.gz asset. */
  url?: string;
  /** Single-file build: gzip + base64 text from the page's <script id="occt-wasm"> block. */
  gzipBase64?: string;
  /** Web viewer: the WASM itself, downloaded from portable.parts and checked (src/web/pieces.ts). */
  wasm?: ArrayBuffer;
}

/** Operations offered by step.worker.ts. */
export type StepWorkerOps = {
  load: {
    /** `wasm` is sent with the first call to a worker only, then null: the worker keeps it. */
    payload: { file: Blob; name: string; wasm: WasmSource | null };
    result: StepModel;
  };
};
