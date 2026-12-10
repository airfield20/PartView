/**
 * Temporary M3 debug panel: the picked face, edge or vertex and its exact B-rep data.
 * M4 replaces it with measurement result cards. Reads the store and the shown model only.
 */
import { useStore, store } from '../store/store';
import { shownModelId } from '../store/state';
import { modelContent } from '../store/content';
import type { StepModel } from '../importers/stepModel';
import { Geometry, describeEdge, describeFace, describeVertex } from '../geometry/brep';
import { demoModel } from '../viewer/demoModel';

export function PickPanel() {
  const sel = useStore((s) => s.selection);
  const modelId = useStore(shownModelId);
  if (!sel) return null;
  // On phones the panel starts as just the headline, so it covers little of the model.
  const narrow = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 760px)').matches;
  // No STEP file shown: the demo box, which has real B-rep data too.
  const model = modelId ? modelContent.get<StepModel>(modelId) : demoModel();
  const geo = model ? new Geometry(model.brep) : null;

  let headline = '';
  let lines: { label: string; value: string }[] = [];
  let raw: unknown = sel;
  if (!geo) {
    headline = `${sel.kind} ${sel.id}`;
  } else if (sel.kind === 'face' && geo.face(sel.id)) {
    ({ headline, lines } = describeFace(geo.face(sel.id)!));
    raw = geo.face(sel.id);
  } else if (sel.kind === 'edge' && geo.edge(sel.id)) {
    ({ headline, lines } = describeEdge(geo.edge(sel.id)!));
    raw = geo.edge(sel.id);
  } else if (sel.kind === 'vertex' && geo.vertex(sel.id)) {
    ({ headline, lines } = describeVertex(geo.vertex(sel.id)!));
    raw = geo.vertex(sel.id);
  }
  const fmt = (v: number) => v.toFixed(3);
  return (
    <div class="pick-panel" role="region" aria-label="Picked item" aria-live="polite" data-testid="pick-panel">
      <div class="pick-head">
        <span class="pick-kind" data-testid="pick-kind">
          {sel.kind} #{sel.id}
        </span>
        <span class="pick-debug">debug · M3</span>
        <button type="button" class="btn icon small" aria-label="Clear selection" onClick={() => store.dispatch({ type: 'selection/set', selection: null })}>
          ×
        </button>
      </div>
      <div class="pick-headline" data-testid="pick-headline">
        {headline}
      </div>
      <details class="pick-details" open={!narrow}>
        <summary>Details</summary>
      <dl class="pick-lines">
        {lines.map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
        <div>
          <dt>Picked point</dt>
          <dd>({sel.point.map(fmt).join(', ')}) mm</dd>
        </div>
      </dl>
      <details>
        <summary>Raw data</summary>
        <pre data-testid="pick-raw">{JSON.stringify(raw, (_k, v) => (typeof v === 'number' ? +v.toPrecision(12) : v), 1)}</pre>
      </details>
      </details>
    </div>
  );
}
