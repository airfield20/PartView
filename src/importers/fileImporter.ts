/**
 * M1 catch-all importer: accepts any file, reads it in the file worker with progress,
 * and reports its size, fingerprint and sniffed type. Lowest priority, so real
 * importers registered later (STEP in M2) take over for the files they handle.
 */
import FileWorker from '../workers/file.worker.ts?worker';
import { WorkerClient } from '../workers/protocol';
import type { FileWorkerOps } from '../workers/file.ops';
import type { Importer } from './registry';

let client: WorkerClient<FileWorkerOps> | null = null;
const worker = () => (client ??= new WorkerClient<FileWorkerOps>(() => new FileWorker()));

export interface FileImporterOptions {
  /** Test/QA aid: delay per chunk so the loading animation is visible on small files. */
  slowMsPerChunk?: number;
}

export function createFileImporter(opts: FileImporterOptions = {}): Importer {
  return {
    type: 'file',
    priority: -1000,
    canHandle: () => true,
    async load(file, name, ctx) {
      const r = await worker().call(
        'inspect',
        { file, name, slowMsPerChunk: opts.slowMsPerChunk },
        { onProgress: ctx.onProgress, signal: ctx.signal },
      );
      return { info: { bytes: r.bytes, fingerprint: r.fingerprint, detected: r.detected } };
    },
  };
}
