/**
 * Setting the zero point in Author mode (owner, 2026-12-15): the STEP file inside the part changes so
 * the chosen point becomes its 0,0,0 (src/zero/stepShift.ts), and everything the part keeps in model
 * coordinates moves with it (the store's 'zero/moved'). The machinist's STEP then has the same zero as
 * the measurements.
 *
 * When the file can't be changed, the zero is kept as a setting of the part, as before, and a notice
 * says why: a linked STEP (its file lives at its link), an assembly whose structure can't be moved
 * (built from mapped items, or with shapes on its top level), a length unit the app doesn't know, or a
 * move that would change the model (checked by opening the moved file before using it: same faces and
 * edges, every vertex moved by exactly the offset).
 */
import { store } from '../store/store';
import { fileContent, modelContent } from '../store/content';
import { startTask } from '../store/tasks';
import type { ZeroPoint } from '../store/state';
import type { StepModel } from '../importers/stepModel';
import { importersRef } from '../ui/importersRef';
import { viewerRef } from '../ui/viewerRef';
import { isAssembly, latin1Bytes, latin1Text, mmPerUnit, shiftAssembly, shiftStepPoints, type AssemblyRefusal } from './stepShift';

const REFUSED: Record<AssemblyRefusal, string> = {
  mapped: 'places its parts in a way Portable Parts can\'t move yet (mapped items)',
  'own-shapes': 'has shapes on its top level as well as parts',
  structure: 'has an assembly structure Portable Parts doesn\'t recognise',
};

let busy = false;

function keepAsSetting(origin: ZeroPoint | undefined, why?: string): void {
  store.dispatch({ type: 'origin/set', origin });
  if (why) store.dispatch({ type: 'notice/shown', notice: { id: 'zero-file', level: 'info', text: why, ttlMs: 12000 } });
}

/** Sets the zero point; in Author mode with an embedded STEP, moves the STEP file's zero there too. */
export async function setZero(origin: ZeroPoint | undefined): Promise<void> {
  const state = store.getState();
  const step = state.manifest.files.find((f) => f.type === 'step' && state.loaded[f.id]?.status === 'ready');
  const model = step ? modelContent.get<StepModel>(step.id) : undefined;
  const blob = step ? fileContent.get(step.id) : undefined;
  if (state.mode !== 'author' || !step || !model || !blob || busy) return keepAsSetting(origin);
  // No zero chosen means the model's box corner (X, Y and Z minimum).
  const p = origin?.p ?? model.bbox.min;
  if (Math.hypot(p[0], p[1], p[2]) < 1e-9) return keepAsSetting(origin && { ...origin, p: [0, 0, 0] });
  if (step.url) return keepAsSetting(origin, `"${step.name}" is a linked file, so it can't be changed here. The zero is saved with the part; the STEP file keeps its own zero.`);
  const perUnit = mmPerUnit(model.fileUnits);
  if (!perUnit) return keepAsSetting(origin, `"${step.name}" uses a length unit Portable Parts doesn't know, so its file keeps its own zero. The zero is saved with the part.`);
  const importer = importersRef.current?.find(step.name, new Uint8Array(await blob.slice(0, 512).arrayBuffer()));
  if (!importer) return keepAsSetting(origin);

  busy = true;
  const task = startTask(store, `Moving the zero of ${step.name}`, false);
  try {
    const text = latin1Text(new Uint8Array(await blob.arrayBuffer()));
    const by: [number, number, number] = [-p[0] / perUnit, -p[1] / perUnit, -p[2] / perUnit];
    // An assembly moves its top-level placements; a single part moves its points.
    const shifted = isAssembly(text) ? shiftAssembly(text, by) : shiftStepPoints(text, by);
    if ('refused' in shifted) return keepAsSetting(origin, `"${step.name}" is an assembly that ${REFUSED[shifted.refused]}, so its file keeps its own zero. The zero is saved with the part.`);
    if (!shifted.moved) return keepAsSetting(origin, `"${step.name}" has no points to move, so its file keeps its own zero. The zero is saved with the part.`);
    const file = new File([latin1Bytes(shifted.text) as BlobPart], step.name, { type: blob.type });
    // Open the moved file before using it: same faces and edges, every vertex shifted by exactly -p.
    const moved = (await importer.load(file, step.name, { onProgress: task.progress, signal: task.signal })).model as StepModel | undefined;
    const tol = 1e-4 * Math.max(1, ...model.bbox.max.map((v, i) => Math.abs(v - model.bbox.min[i])));
    const same =
      moved &&
      moved.brep.faces.length === model.brep.faces.length &&
      moved.brep.edges.length === model.brep.edges.length &&
      moved.brep.vertices.length === model.brep.vertices.length &&
      moved.brep.faces.every((f, i) => f.surface.type === model.brep.faces[i].surface.type) &&
      moved.brep.vertices.every((v, i) => v.point.every((x, k) => Math.abs(x - (model.brep.vertices[i].point[k] - p[k])) < tol)) &&
      [0, 1, 2].every((i) => Math.abs(moved.bbox.min[i] - (model.bbox.min[i] - p[i])) < tol && Math.abs(moved.bbox.max[i] - (model.bbox.max[i] - p[i])) < tol);
    if (!moved || !same) return keepAsSetting(origin, `Moving the zero changed "${step.name}" in a way Portable Parts can't check, so its file keeps its own zero. The zero is saved with the part.`);
    // Keep the camera where it is: the same view of the moved model.
    const cam = viewerRef.current?.savedView();
    const view = cam ? { name: 'Current view', ortho: cam.ortho, cam: [cam.cam[0] - p[0], cam.cam[1] - p[1], cam.cam[2] - p[2]] as [number, number, number], target: [cam.target[0] - p[0], cam.target[1] - p[1], cam.target[2] - p[2]] as [number, number, number] } : null;
    fileContent.set(step.id, file);
    modelContent.set(step.id, moved);
    store.dispatch({ type: 'zero/moved', id: step.id, by: [p[0], p[1], p[2]], bytes: file.size, origin: origin && { ...origin, p: [0, 0, 0] }, view });
  } catch (err) {
    keepAsSetting(origin, `Couldn't move the zero of "${step.name}" (${err instanceof Error ? err.message : String(err)}). The zero is saved with the part.`);
  } finally {
    task.end();
    busy = false;
  }
}
