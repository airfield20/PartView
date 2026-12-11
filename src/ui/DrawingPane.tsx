/**
 * A drawing made from the model (plan M9d): its views laid out on a sheet, each a locked
 * orthographic view in drawing style (white faces, black edges and silhouettes, dashed hidden
 * lines). Tapping a line, corner or face measures it with the 3D model's exact geometry, through
 * the same tools, result card and callouts as the 3D view; values and dimension lines show on the
 * drawing. Callouts made here keep the view they were made in, and their balloons show in it.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { GreaterDepth } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { store, useStore } from '../store/store';
import { fileContent, modelContent } from '../store/content';
import { shownCallouts, shownModelId } from '../store/state';
import type { StepModel } from '../importers/stepModel';
import { Viewer } from '../viewer/viewer';
import { DRAWING_VIEWS, parseDrawing, silhouette, viewDef, type DrawingDef, type DrawingViewDef } from '../prints/drawing';
import { applyPick, complete, resultFor, toolById, type ToolId } from '../tools/registry';
import { currentGeometry } from '../tools/current';
import { addNoteAt, calloutAction, showCallout } from '../callouts/actions';
import { isOn3d, type Callout } from '../callouts/model';
import { formatValue } from './format';
import { keptListeners, keptPoints, pickSource } from './viewerRef';
import { ResultCard, ToolStrip } from './MeasurePanel';
import { attachLoupe } from './loupe';
import { calloutLabel, calloutLines } from './Callouts';

const defs = new Map<string, Promise<DrawingDef>>();
export function drawingDef(fileId: string): Promise<DrawingDef> {
  let d = defs.get(fileId);
  if (!d) {
    const blob = fileContent.get(fileId);
    if (!blob) return Promise.reject(new Error('the file is gone'));
    d = blob.text().then(parseDrawing);
    d.catch(() => defs.delete(fileId));
    defs.set(fileId, d);
  }
  return d;
}

/** Drawing-style line work for one view: silhouettes (solid) and hidden lines (dashed), as overlays. */
export function addDrawingLines(v: Viewer, model: StepModel, dir: readonly number[], hidden: boolean): () => void {
  const sil = silhouette(model, dir);
  const offs: (() => void)[] = [];
  if (sil.length) offs.push(v.lineOverlay(sil, new LineMaterial({ color: 0x111111, linewidth: 1.6 }), 'drawing-silhouette'));
  if (hidden) {
    const r = v.bounds.radius;
    const all = new Float32Array(model.edges.length + sil.length);
    all.set(model.edges);
    all.set(sil, model.edges.length);
    // Drawn only where something is in front of them: behind the faces, i.e. hidden.
    const m = new LineMaterial({ color: 0x8a919c, linewidth: 1, dashed: true, dashSize: r * 0.035, gapSize: r * 0.025, depthWrite: false });
    m.depthFunc = GreaterDepth;
    // Lines on a visible surface sit a hair in front of it, so they never count as hidden.
    m.polygonOffset = true;
    m.polygonOffsetFactor = -4;
    m.polygonOffsetUnits = -8;
    offs.push(v.lineOverlay(all, m, 'drawing-hidden', -1));
  }
  return () => offs.forEach((o) => o());
}

/** Rows × columns for n views on a landscape or portrait sheet. */
function grid(n: number, portrait: boolean): [number, number] {
  const cols = n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 2 : n <= 6 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  return portrait ? [cols, rows] : [rows, cols];
}

export function DrawingPane({ fileId, withTools }: { fileId: string; withTools: boolean }) {
  const [def, setDef] = useState<DrawingDef | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const modelId = useStore(shownModelId);
  const ready = useStore((s) => (modelId ? s.loaded[modelId]?.status === 'ready' : false));
  const partName = useStore((s) => s.manifest.files.find((f) => f.id === modelId)?.name ?? '');
  const units = useStore((s) => s.sessionUnits.display);
  const box = useRef<HTMLDivElement>(null);
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    let live = true;
    drawingDef(fileId).then((d) => live && setDef(d), (e) => live && setErr(String(e?.message ?? e)));
    return () => {
      live = false;
    };
  }, [fileId]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPortrait(el.clientHeight > el.clientWidth * 1.1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const model = modelId && ready ? modelContent.get<StepModel>(modelId) : undefined;
  const views = (def?.views ?? []).map(viewDef).filter(Boolean) as DrawingViewDef[];
  const [rows, cols] = grid(views.length, portrait);
  return (
    <div class={`drawing-pane${withTools ? ' with-tools' : ''}`} ref={box} data-testid="drawing-pane">
      <div class="drawing-sheet">
        {err && <div class="sheet-placeholder err">This drawing couldn't be read: {err}</div>}
        {def && !modelId && <div class="sheet-placeholder">This drawing is made from the 3D model, which isn't open. Open the part's STEP file to see it.</div>}
        {def && modelId && !model && <div class="sheet-placeholder">Reading the 3D model…</div>}
        {def && model && (
          <div class="drawing-views" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>
            {views.map((vd) => (
              <DrawingView key={vd.id} view={vd} model={model} hidden={def.hidden} siblings={views} />
            ))}
          </div>
        )}
        <div class="drawing-title" data-testid="drawing-title">
          <span class="dt-name">{partName.replace(/\.(step|stp)$/i, '')}</span>
          <span>Made from the 3D model · {units} · each view fitted to its area</span>
          <span data-export-skip>Tap a line, corner or face to measure</span>
        </div>
      </div>
      {withTools && (
        <>
          <ResultCard />
          <ToolStrip />
        </>
      )}
    </div>
  );
}

/** One view of a drawing: its own locked viewer, picking into the shared measurement. */
function DrawingView({ view, model, hidden, siblings }: { view: DrawingViewDef; model: StepModel; hidden: boolean; siblings: DrawingViewDef[] }) {
  const host = useRef<HTMLDivElement>(null);
  const refit = useRef<() => void>(() => undefined);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const measure = useStore((s) => s.measure);
  const units = useStore((s) => s.sessionUnits);
  const callouts = useStore(shownCallouts);
  const selected = useStore((s) => s.calloutUi.selected);
  const visible = useStore((s) => s.calloutUi.visible);

  useEffect(() => {
    if (!host.current) return;
    const v = new Viewer(host.current);
    v.setProjection('ortho');
    v.showModel(model);
    v.setDrawingStyle();
    const el = host.current;
    // Fit the part's outline to this view's area, and again whenever the area changes size
    // (split view, turning the phone, the sheet settling), until the user pans or zooms it.
    let moved = false;
    const fit = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) v.fitTight(view.dir, model.positions);
    };
    fit();
    const offMove = v.onUserMove(() => (moved = true));
    let last = '';
    const ro = new ResizeObserver(() => {
      const size = `${el.clientWidth}x${el.clientHeight}`;
      if (size === last) return;
      last = size;
      if (!moved) requestAnimationFrame(fit);
    });
    ro.observe(el);
    const off = addDrawingLines(v, model, view.dir, hidden);
    el.dataset.view = view.id;
    // Kept points (sharp corners) show and snap here too.
    const showKept = () => v.setKeptPoints(keptPoints.current);
    showKept();
    keptListeners.add(showKept);
    refit.current = () => {
      moved = false;
      fit();
    };
    setViewer(v);
    return () => {
      keptListeners.delete(showKept);
      ro.disconnect();
      offMove();
      off();
      if (pickSource.current === v) pickSource.current = null;
      v.dispose();
    };
  }, [model, view.id, hidden]);

  // Picks and dimensions, the same as the 3D view's (a callout's, while one is selected).
  useEffect(() => {
    const v = viewer;
    if (!v) return;
    const st = store.getState();
    const sel = selected ? callouts?.find((c) => c.id === selected) : undefined;
    if (sel && measure.picks.length === 0 && isOn3d(sel)) {
      v.setHighlight(sel.refs);
      const tool = sel.tool && sel.tool !== 'print' ? toolById(sel.tool as ToolId) : null;
      const again = tool && tool.id !== 'note' ? resultFor(tool, currentGeometry(st), sel.refs) : null;
      v.setDimensions(again?.dims ?? [], (val) => formatValue(val, units));
      return;
    }
    const tool = toolById(measure.tool as ToolId);
    v.setHighlight(measure.picks, { datum: !!tool.keepFirst });
    const r = resultFor(tool, currentGeometry(st), measure.picks);
    v.setDimensions(r?.dims ?? [], (val) => formatValue(val, units));
  }, [viewer, measure, units, callouts, selected]);

  // Balloons: each callout shows in the view of this drawing that best matches the view it was made in.
  useEffect(() => {
    const v = viewer;
    if (!v) return;
    const mine = (c: Callout) => bestView(c, siblings) === view.id;
    const list = visible ? (callouts ?? []).filter((c) => isOn3d(c) && mine(c)) : [];
    v.setCallouts(
      list.map((c) => ({ id: c.id, n: c.n, anchor: c.anchor, severity: c.severity, selected: c.id === selected, by: c.by, label: `${calloutLabel(c, units)}${c.note ? ` · ${c.note}` : ''}`, offset: c.balloon ?? TEXT_BOX_OFFSET, text: calloutLines(c, units), variant: 'box' as const })),
      (id) => showCallout(id, { from: 'pin' }),
      (id, offset) => store.dispatch({ type: 'callout/update', id, patch: { balloon: offset } }),
      calloutAction,
    );
  }, [viewer, callouts, visible, selected, units]);

  // Tap to pick (into the shared measurement); a drag pans. Mouse hover previews.
  useEffect(() => {
    const el = host.current;
    const v = viewer;
    if (!el || !v) return;
    const downs = new Map<number, { x: number; y: number; t: number }>();
    let multi = false;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 && (e.pointerType === 'mouse' || e.pointerType === 'pen')) return;
      downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      if (downs.size > 1) multi = true;
    };
    const onUp = (e: PointerEvent) => {
      const d = downs.get(e.pointerId);
      downs.delete(e.pointerId);
      const wasMulti = multi;
      if (downs.size === 0) multi = false;
      if (!d || wasMulti || loupe.consumed() || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 600) return;
      pickAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 'mouse' : 'touch');
    };
    const pickAt = (x: number, y: number, precision: 'mouse' | 'touch') => {
      const st = store.getState();
      const tool = toolById(st.measure.tool as ToolId);
      const pick = v.pick(x, y, precision, tool.kinds);
      pickSource.current = v;
      if (st.calloutUi.selected) store.dispatch({ type: 'callout/ui', ui: { selected: null } });
      if (tool.id === 'note') {
        if (pick) addNoteAt(pick);
        return;
      }
      const next = applyPick(tool, currentGeometry(st), st.measure.picks, pick);
      store.dispatch({ type: 'measure/picks', picks: next.picks, hint: next.hint });
    };
    let frame = 0;
    let last: PointerEvent | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      last = e;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!last || last.buttons !== 0) return v.setHover(null);
        const st = store.getState();
        const tool = toolById(st.measure.tool as ToolId);
        const geo = currentGeometry(st);
        const p = v.pick(last.clientX, last.clientY, 'mouse', tool.kinds);
        const base = complete(tool, geo ?? null, st.measure.picks) ? (tool.keepFirst ? st.measure.picks.slice(0, 1) : []) : st.measure.picks;
        v.setHover(p && geo && tool.picks > 0 && !tool.accept(geo, p, base) ? p : null, st.measure.picks);
      });
    };
    const onLeave = () => v.setHover(null);
    const onCancel = (e: PointerEvent) => downs.delete(e.pointerId);
    // M11: long-press loupe, as in the 3D view.
    const loupe = attachLoupe(el, v, {
      hover: (x, y) => {
        const st = store.getState();
        const tool = toolById(st.measure.tool as ToolId);
        const geo = currentGeometry(st);
        const p = v.pick(x, y, 'mouse', tool.kinds);
        const base = complete(tool, geo ?? null, st.measure.picks) ? (tool.keepFirst ? st.measure.picks.slice(0, 1) : []) : st.measure.picks;
        v.setHover(p && geo && (tool.picks > 0 || tool.id === 'note') && !tool.accept(geo, p, base) ? p : null, st.measure.picks);
      },
      pick: (x, y) => pickAt(x, y, 'mouse'),
      end: () => v.setHover(null),
    });
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(frame);
      loupe.detach();
    };
  }, [viewer]);

  return (
    <div class="dv-cell" data-testid={`drawing-view-${view.id}`}>
      <div class="dv-host" ref={host} />
      <div class="dv-label">{view.label.toUpperCase()} VIEW</div>
      <button type="button" class="btn icon small dv-fit" title="Fit this view" aria-label={`Fit the ${view.label} view`} onClick={() => refit.current()}>
        ⤢
      </button>
    </div>
  );
}

/** Where a text box sits from its point before it's dragged: further out than a 3D balloon. */
const TEXT_BOX_OFFSET: [number, number] = [70, -46];

/** The drawing view whose direction is nearest the callout's saved view direction. */
function bestView(c: Callout, views: DrawingViewDef[]): string {
  const d = [c.view.cam[0] - c.view.target[0], c.view.cam[1] - c.view.target[1], c.view.cam[2] - c.view.target[2]];
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  let best = views[0]?.id ?? '';
  let score = -Infinity;
  for (const v of views) {
    const vl = Math.hypot(...v.dir) || 1;
    const s = (d[0] * v.dir[0] + d[1] * v.dir[1] + d[2] * v.dir[2]) / (l * vl);
    if (s > score) [score, best] = [s, v.id];
  }
  return best;
}

export { DRAWING_VIEWS };
