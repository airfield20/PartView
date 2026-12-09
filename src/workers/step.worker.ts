/// <reference lib="webworker" />
/**
 * STEP importer worker: OpenCascade (occt-import-js WASM) reads the file and tessellates it.
 * Stages: Reading → Starting importer (first file only) → Importing model → Building view.
 * The OpenCascade call is one synchronous WASM call, so cancelling terminates this worker.
 */
import occtimportjs from 'occt-import-js';
import { serve, type OpContext, type Port } from './protocol';
import type { StepWorkerOps } from './step.ops';
import {
  StepImportError,
  checkStepHeader,
  detectStepUnits,
  faceBoundaryEdges,
  mergeMeshes,
  type OcctMesh,
  type StepModel,
} from '../importers/stepModel';

interface Occt {
  ReadStepFile(
    content: Uint8Array,
    params: Record<string, unknown> | null,
  ): { success: boolean; meshes?: OcctMesh[] };
}

/** Mesh settings: chord error 0.1 % of the part's size, 0.5 rad angle. Display only; measuring uses B-rep data (M3). */
const MESH_PARAMS = {
  linearUnit: 'millimeter',
  linearDeflectionType: 'bounding_box_ratio',
  linearDeflection: 0.001,
  angularDeflection: 0.5,
};

let occt: Promise<Occt> | null = null;
/** The WASM URL arrives with the first call only; kept for reloading the engine after a failure. */
let knownWasmUrl = '';

async function engine(wasmUrl: string, ctx: OpContext): Promise<Occt> {
  if (wasmUrl) knownWasmUrl = wasmUrl;
  if (!occt) {
    const url = knownWasmUrl;
    occt = (async () => {
      ctx.progress('Starting importer', 0, null);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Couldn't load the STEP importer (${res.status}).`);
      const wasmBinary = await res.arrayBuffer();
      return (await (occtimportjs as unknown as (opts: object) => Promise<Occt>)({ wasmBinary })) as Occt;
    })();
    occt.catch(() => (occt = null));
  }
  return occt;
}

async function readAll(file: Blob, ctx: OpContext): Promise<Uint8Array> {
  const total = file.size;
  const out = new Uint8Array(total);
  const CHUNK = 1 << 20;
  ctx.progress('Reading', 0, total);
  for (let off = 0; off < total; off += CHUNK) {
    ctx.throwIfCancelled();
    const part = new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer());
    out.set(part, off);
    ctx.progress('Reading', Math.min(total, off + part.length), total);
  }
  return out;
}

serve<StepWorkerOps>(self as unknown as Port, {
  async load({ file, wasmUrl }, ctx) {
    checkStepHeader(new Uint8Array(await file.slice(0, 64).arrayBuffer()), file.size);
    const bytes = await readAll(file, ctx);
    const fileUnits = detectStepUnits(new TextDecoder('latin1').decode(bytes));

    const lib = await engine(wasmUrl, ctx);
    ctx.throwIfCancelled();
    ctx.progress('Importing model', 0, null);
    let result: ReturnType<Occt['ReadStepFile']>;
    try {
      result = lib.ReadStepFile(bytes, MESH_PARAMS);
    } catch (err) {
      occt = null; // the WASM heap may be unusable after an abort
      const oom = /memory|alloc/i.test(String(err));
      throw new StepImportError(
        oom
          ? 'This model is too large for the memory available in this browser tab.'
          : `The STEP importer stopped on this file (${err instanceof Error ? err.message : String(err)}).`,
      );
    }
    if (!result.success) {
      throw new StepImportError("Couldn't read this STEP file. It may be damaged or incomplete; try exporting it again.");
    }
    const meshes = result.meshes ?? [];
    if (meshes.length === 0 || meshes.every((m) => m.index.array.length === 0)) {
      throw new StepImportError('This STEP file has no solid or surface geometry to show.');
    }

    ctx.progress('Building view', 0, 1);
    const merged = mergeMeshes(meshes);
    const edges = faceBoundaryEdges(merged.positions, merged.indices, merged.triFace, (d, t) =>
      ctx.progress('Building view', d, t),
    );
    const { triFace: _tf, ...rest } = merged;
    const model: StepModel = {
      ...rest,
      edges,
      fileUnits,
      stats: {
        faces: merged.faceFirstTri.length,
        triangles: merged.indices.length / 3,
        edgeSegments: edges.length / 6,
        meshes: meshes.length,
      },
    };
    ctx.transfer(
      model.positions.buffer,
      model.normals.buffer,
      model.indices.buffer,
      model.faceFirstTri.buffer,
      model.faceTriCount.buffer,
      model.faceColors.buffer,
      model.edges.buffer,
    );
    return model;
  },
});
