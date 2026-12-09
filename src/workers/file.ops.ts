import type { DetectedKind } from './inspect';

/** Operations offered by file.worker.ts. */
export type FileWorkerOps = {
  inspect: {
    payload: { file: Blob; name: string; slowMsPerChunk?: number };
    result: { bytes: number; fingerprint: string; detected: DetectedKind };
  };
};
