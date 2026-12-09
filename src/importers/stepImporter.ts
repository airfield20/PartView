/**
 * STEP importer (M2): OpenCascade WASM in a worker. Handles .step / .stp files and any
 * file that starts with the ISO-10303-21 header.
 *
 * The WASM (~7.6 MB, LGPL-2.1) stays a separate, replaceable file in the hosted build and is
 * fetched only when the first STEP file is opened. The single-file build inlines it as a data URL.
 */
import StepWorker from '../workers/step.worker.ts?worker';
import wasmAsset from 'occt-import-js/dist/occt-import-js.wasm?url';
import { WorkerClient } from '../workers/protocol';
import type { StepWorkerOps } from '../workers/step.ops';
import type { Importer } from './registry';
import { displayUnitsFor } from './stepModel';

let client: WorkerClient<StepWorkerOps> | null = null;
/** Whether the current worker already has the WASM URL. In the single-file build that URL is a
 *  10 MB data: string, so it is sent once per worker rather than with every file. */
let urlSent = false;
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
      const wasmUrl = wasmAsset.startsWith('data:') ? wasmAsset : new URL(wasmAsset, document.baseURI).href;
      const call = w.call('load', { file, name, wasmUrl: urlSent ? '' : wasmUrl }, { onProgress: ctx.onProgress, signal: ctx.signal });
      urlSent = true;
      const model = await call;
      return {
        info: {
          detected: 'step',
          faces: model.stats.faces,
          triangles: model.stats.triangles,
          fileUnits: model.fileUnits,
        },
        model,
        displayUnits: displayUnitsFor(model.fileUnits),
      };
    },
  };
}
