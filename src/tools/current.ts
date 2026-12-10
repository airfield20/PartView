/** The geometry the tools measure: the shown STEP model, or the demo box when none is open. */
import { Geometry } from '../geometry/brep';
import type { StepModel } from '../importers/stepModel';
import { modelContent } from '../store/content';
import { shownModelId, type State } from '../store/state';
import { demoModel } from '../viewer/demoModel';

const cache = new WeakMap<StepModel, Geometry>();

export function currentModel(state: State): StepModel | null {
  const id = shownModelId(state);
  return id ? modelContent.get<StepModel>(id) ?? null : demoModel();
}

export function currentGeometry(state: State): Geometry | null {
  const m = currentModel(state);
  if (!m) return null;
  let g = cache.get(m);
  if (!g) {
    g = new Geometry(m.brep);
    cache.set(m, g);
  }
  return g;
}
