/**
 * M4 measuring UI: the tool strip, the large result card, and the units switch.
 * Replaces the M3 debug panel (its B-rep details live on under "Details" for smart picks).
 * Reads the store and dispatches actions only; the math is in measure and tools.
 */
import { setZero } from '../zero/moveZero';
import { store, useStore } from '../store/store';
import { TOOLS, promptFor, resultFor, toolById, type ToolId } from '../tools/registry';
import { currentGeometry } from '../tools/current';
import { zeroPoint, datumLabel, type Measurement } from '../measure/measure';
import { describeEdge, describeFace, describeVertex, type Geometry } from '../geometry/brep';
import type { PickResult, State, Units } from '../store/state';
import { formatValue } from './format';
import { addCalloutFromMeasurement } from '../callouts/actions';

/** The tool's result for the current picks (also used by the viewer wiring for dimension lines). */
export function currentResult(s: State): Measurement | null {
  const tool = toolById(s.measure.tool as ToolId);
  return resultFor(tool, currentGeometry(s), s.measure.picks);
}

export function ToolStrip() {
  const active = useStore((s) => s.measure.tool);
  const mode = useStore((s) => s.mode);
  return (
    <div class="tool-strip" role="toolbar" aria-label="Measure" data-testid="tool-strip">
      {TOOLS.filter((t) => !t.authorOnly || mode === 'author').map((t) => (
        <button
          type="button"
          key={t.id}
          class={`tool ${active === t.id ? 'on' : ''}`}
          aria-pressed={active === t.id}
          title={`${t.label}${t.spec.startsWith('M-') ? ` (${t.spec})` : ''}`}
          data-testid={`tool-${t.id}`}
          onClick={() => store.dispatch({ type: 'measure/tool', tool: t.id })}
        >
          {t.short}
        </button>
      ))}
    </div>
  );
}

/** Kept points (sharp corners) to measure against, and a way to clear them. */
function KeptPointsRow() {
  const n = useStore((s) => s.kept.length);
  if (!n) return null;
  return (
    <div class="kept-row" data-testid="kept-row">
      <span class="kept-dot" aria-hidden="true" />
      {n} kept point{n > 1 ? 's' : ''}: tap {n > 1 ? 'one' : 'it'} to measure from it
      <button type="button" class="link-btn" onClick={() => store.dispatch({ type: 'kept/clear' })} data-testid="kept-clear">
        Clear
      </button>
    </div>
  );
}

/** The Zero tool's picks become the zero point (packaged); back to Smart pick. */
function setZeroFromPicks(): void {
  const st = store.getState();
  const geo = currentGeometry(st);
  const z = geo ? zeroPoint(geo, st.measure.picks) : null;
  if (!z) return;
  // Moves the STEP file's zero there too, in Author mode (src/zero/moveZero.ts).
  void setZero({ p: z.p, label: z.label });
  store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  store.dispatch({ type: 'measure/tool', tool: 'smart' });
}

export function ResultCard() {
  const m = useStore((s) => s.measure);
  const units = useStore((s) => s.sessionUnits);
  const geo = useStore(currentGeometry);
  const tool = toolById(m.tool as ToolId);
  // Computed here from stable inputs (a selector returning a new object would re-render on every store change).
  const result = resultFor(tool, geo, m.picks);
  const prompt = promptFor(tool, m.picks, geo);
  // Smart pick with nothing picked: no card, just the model.
  if (tool.id === 'smart' && m.picks.length === 0 && !m.hint) return null;
  const narrow = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 760px)').matches;
  const fmt = (v: Parameters<typeof formatValue>[0]) => formatValue(v, units);
  const clear = () => store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  const others = result ? result.values.filter((v) => v.key !== result.primary.key) : [];

  return (
    <div class="result-card" role="region" aria-label="Measurement" aria-live="polite" data-testid="result-card">
      <div class="result-head">
        <span class="result-tool" data-testid="result-tool">
          {tool.label}
          {tool.spec.startsWith('M-') && <span class="result-spec"> · {tool.spec}</span>}
        </span>
        <button type="button" class="btn icon small" aria-label="Clear measurement" title="Clear (Esc)" onClick={clear} data-testid="result-clear">
          ×
        </button>
      </div>
      {tool.keepFirst && m.picks.length > 0 && geo && (
        <div class="result-datum" data-testid="result-datum">
          {datumLabel(geo, m.picks[0])}
        </div>
      )}
      {m.hint && (
        <div class="result-hint" role="alert" data-testid="result-hint">
          {m.hint}
        </div>
      )}
      {prompt && !m.hint && (
        <div class="result-prompt" data-testid="result-prompt">
          {prompt}
        </div>
      )}
      {result && (
        <>
          <div class={`result-value ${result.primary.q === 'size3' ? 'long' : ''}`} data-testid="result-value">
            {result.approx && <span class="approx" title="Uses a picked point on a face">≈ </span>}
            {fmt(result.primary)}
          </div>
          <div class="result-title" data-testid="result-title">
            {result.title}
          </div>
          {others.length > 0 && (
            <details class="result-more" open={!narrow}>
              <summary>More values</summary>
              <dl class="result-lines" data-testid="result-lines">
                {others.map((v) => (
                  <div key={v.key} data-key={v.key}>
                    <dt>{v.label}</dt>
                    <dd>{fmt(v)}</dd>
                  </div>
                ))}
              </dl>
              {narrow && <UnitsControl units={units} />}
            </details>
          )}
          {result.note && <div class="result-note">{result.note}</div>}
          {tool.id === 'zero' ? (
            <button type="button" class="btn primary add-callout" onClick={() => setZeroFromPicks()} data-testid="set-zero" title="Measure coordinates from this point">
              Set as zero
            </button>
          ) : (
            <button type="button" class="btn primary add-callout" onClick={() => addCalloutFromMeasurement()} data-testid="add-callout" title="Turn this measurement into a numbered callout with a note">
              {narrow ? '+ Callout' : '+ Add callout'}
            </button>
          )}
        </>
      )}
      {tool.id === 'smart' && m.picks[0] && geo && <BrepDetails geo={geo} pick={m.picks[0]} />}
      <KeptPointsRow />
      {/* Phones: inside More values, so the card stays a slim bar over the model. */}
      {!(narrow && result && others.length > 0) && <UnitsControl units={units} />}
    </div>
  );
}

function BrepDetails({ geo, pick }: { geo: Geometry; pick: PickResult }) {
  if (pick.kind === 'point') return null; // a kept point isn't part of the model
  const item = pick.kind === 'face' ? geo.face(pick.id) : pick.kind === 'edge' ? geo.edge(pick.id) : geo.vertex(pick.id);
  if (!item) return null;
  const d =
    pick.kind === 'face' ? describeFace(geo.face(pick.id)!) : pick.kind === 'edge' ? describeEdge(geo.edge(pick.id)!) : describeVertex(geo.vertex(pick.id)!);
  return (
    <details class="result-brep">
      <summary>
        Details · <span data-testid="pick-kind">{pick.kind} #{pick.id}</span>
      </summary>
      <div class="brep-headline" data-testid="pick-headline">
        {d.headline}
      </div>
      <dl class="result-lines">
        {d.lines.map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function UnitsControl({ units }: { units: Units }) {
  const set = (u: Partial<Units>) => store.dispatch({ type: 'units/session', units: u, byUser: true });
  return (
    <div class="units-control" data-testid="units-control">
      <div class="seg" role="radiogroup" aria-label="Units">
        {(['mm', 'in'] as const).map((u) => (
          <button type="button" key={u} role="radio" aria-checked={units.display === u} class={units.display === u ? 'on' : ''} onClick={() => set({ display: u })} data-testid={`units-${u}`}>
            {u}
          </button>
        ))}
      </div>
      <div class="decimals" aria-label="Decimals">
        <button type="button" class="btn icon small" aria-label="Fewer decimals" onClick={() => set({ decimals: units.decimals - 1 })} disabled={units.decimals <= 0} data-testid="decimals-minus">
          −
        </button>
        <span data-testid="decimals-value" title="Decimal places">
          {units.decimals} dp
        </span>
        <button type="button" class="btn icon small" aria-label="More decimals" onClick={() => set({ decimals: units.decimals + 1 })} disabled={units.decimals >= 6} data-testid="decimals-plus">
          +
        </button>
      </div>
    </div>
  );
}
