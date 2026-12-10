/// <reference lib="webworker" />
/**
 * STEP importer worker (M3): OpenCascade via the replicad-opencascadejs build reads the file,
 * meshes it for display and extracts exact B-rep data, in one pass (src/importers/occtExtract.ts).
 * Stages: Reading → Starting importer (first file only) → Importing model → Building view.
 * OpenCascade calls are synchronous WASM, so cancelling terminates this worker.
 */
import initOpenCascade from 'replicad-opencascadejs';
import { serve, type OpContext, type Port } from './protocol';
import type { StepWorkerOps, WasmSource } from './step.ops';
import { checkStepHeader, detectStepUnits, StepImportError, type StepModel } from '../importers/stepModel';
import { extractStep } from '../importers/occtExtract';
import { assignColours, readStepColours } from '../importers/stepColors';

/* eslint-disable @typescript-eslint/no-explicit-any */
// The package's types omit Emscripten's instantiateWasm hook, which the runtime supports.
const init = initOpenCascade as unknown as (opts: { instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => object }) => Promise<any>;
let occt: Promise<any> | null = null;
/** The WASM source arrives with the first call to this worker only; kept for a reload after a failure. */
let source: WasmSource | null = null;

async function gunzip(bytes: Uint8Array): Promise<ArrayBuffer> {
  return new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

async function wasmBytes(src: WasmSource): Promise<ArrayBuffer> {
  if (src.gzipBase64) {
    const bin = Uint8Array.from(atob(src.gzipBase64), (c) => c.charCodeAt(0));
    return gunzip(bin);
  }
  const res = await fetch(src.url!);
  if (!res.ok) throw new Error(`Couldn't load the STEP importer (HTTP ${res.status}).`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // Some servers mark the file gzip-encoded, and the browser has already unpacked it: check the magic bytes.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return gunzip(bytes);
  if (bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d) return bytes.buffer as ArrayBuffer;
  throw new Error("The STEP importer's file is damaged.");
}

function engine(src: WasmSource | null, ctx: OpContext): Promise<any> {
  if (src) source = src;
  if (!occt) {
    const from = source;
    occt = (async () => {
      if (!from) throw new Error('The STEP importer has no WASM to start from.');
      ctx.progress('Starting importer', 0, null);
      const binary = await wasmBytes(from);
      // This Emscripten build has no wasmBinary option; instantiateWasm hands it the compiled module.
      return init({
        instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
          WebAssembly.instantiate(binary, imports).then((r) => done(r.instance));
          return {};
        },
      });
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
  async load({ file, wasm }, ctx) {
    checkStepHeader(new Uint8Array(await file.slice(0, 64).arrayBuffer()), file.size);
    const bytes = await readAll(file, ctx);
    const text = new TextDecoder('latin1').decode(bytes);
    const fileUnits = detectStepUnits(text);
    const oc = await engine(wasm, ctx);
    ctx.throwIfCancelled();
    let extracted: Omit<StepModel, 'fileUnits'>;
    try {
      extracted = extractStep(oc, bytes, { onStage: (s, d, t) => ctx.progress(s, d, t) });
    } catch (err) {
      if (err instanceof StepImportError) throw err;
      occt = null; // the WASM heap may be unusable after an abort
      const msg = err instanceof Error ? err.message : String(err);
      throw new StepImportError(
        /memory|alloc/i.test(msg)
          ? 'This model is too large for the memory available in this browser tab.'
          : `The STEP importer stopped on this file (${msg}).`,
      );
    }
    // Surface colours from the file's own entities (this OpenCascade build has no colour reader).
    const { colours, method } = assignColours(extracted.brep.faces, readStepColours(text));
    const model: StepModel = { ...extracted, faceColors: colours, fileUnits, colourMethod: method };
    ctx.transfer(
      model.positions.buffer,
      model.normals.buffer,
      model.indices.buffer,
      model.faceFirstTri.buffer,
      model.faceTriCount.buffer,
      model.faceColors.buffer,
      model.edges.buffer,
      model.edgeOfSegment.buffer,
    );
    return model;
  },
});
