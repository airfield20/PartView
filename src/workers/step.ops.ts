import type { StepModel } from '../importers/stepModel';

/** Operations offered by step.worker.ts. */
export type StepWorkerOps = {
  load: {
    /** wasmUrl is '' after the first call to a worker: it keeps the URL it was given. */
    payload: { file: Blob; name: string; wasmUrl: string };
    result: StepModel;
  };
};
