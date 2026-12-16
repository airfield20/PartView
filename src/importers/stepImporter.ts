/**
 * STEP importer: OpenCascade (replicad-opencascadejs build, LGPL-2.1) in a worker. Handles .step / .stp
 * files and any file that starts with the ISO-10303-21 header. Produces the display mesh and the exact
 * B-rep data together (M0 decision record).
 *
 * The WASM (22.9 MB, 7.2 MB gzip) is fetched only when the first STEP file is opened. In the hosted
 * build it's a separate, replaceable .wasm.gz file; the single-file build carries it as gzip + base64
 * in <script type="application/octet-stream" id="occt-wasm">.
 */
import StepWorker from '../workers/step.worker.ts?worker';
import wasmGzUrl from 'virtual:occt-wasm';
import { WorkerClient } from '../workers/protocol';
import type { StepWorkerOps, WasmSource } from '../workers/step.ops';
import type { Importer } from './registry';
import { displayUnitsFor } from './stepModel';
import { pieceContent, WEB_VIEWER } from '../web/pieces';

let client: WorkerClient<StepWorkerOps> | null = null;
/** Whether the current worker already has the WASM source. In the single-file build that is
 *  10 MB of base64 text, so it is sent once per worker rather than with every file. */
let urlSent = false;

async function wasmSource(): Promise<WasmSource> {
  if (WEB_VIEWER) {
    const b = await pieceContent('occt');
    return { wasm: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
  }
  if (wasmGzUrl) return { url: new URL(wasmGzUrl, document.baseURI).href };
  const text = document.getElementById('occt-wasm')?.textContent?.trim();
  if (!text) throw new Error('This copy of the app is missing its STEP importer.');
  return { gzipBase64: text };
}
const worker = () =>
  (client ??= new WorkerClient<StepWorkerOps>(
    () => {
      urlSent = false; // a fresh worker (first use, or after a cancel terminated the old one)
      return new StepWorker();
    },
    { terminateOnCancel: true },
  ));

const STEP_EXT = /\.(step|stp)$/i;

function isStepHeader(head: Uint8Array): boolean {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head.subarray(0, 64)).replace(/^﻿/, '').trimStart();
  return text.startsWith('ISO-10303-21');
}

export function createStepImporter(): Importer {
  return {
    type: 'step',
    priority: 10,
    canHandle: (name, head) => STEP_EXT.test(name) || isStepHeader(head),
    async load(file, name, ctx) {
      // Absolute URL, because the worker resolves relative URLs against its own (Blob) location.
      const w = worker();
      w.start(); // creates a fresh worker if a cancel terminated the last one, which resets urlSent
      const wasm = urlSent ? null : await wasmSource();
      const call = w.call('load', { file, name, wasm: urlSent ? null : wasm }, { onProgress: ctx.onProgress, signal: ctx.signal });
      urlSent = true;
      const model = await call;
      return {
        info: {
          detected: 'step',
          faces: model.stats.faces,
          edges: model.brep.edges.length,
          triangles: model.stats.triangles,
          fileUnits: model.fileUnits,
          colours: model.colourMethod ?? 'none',
        },
        model,
        displayUnits: displayUnitsFor(model.fileUnits),
      };
    },
  };
}
