/**
 * Creating callouts from the UI: from the current measurement (C-1), or as a free note at a pick
 * (C-5). The camera view at that moment is saved with the callout, so tapping it later shows the
 * part as its author saw it. In View mode, callouts are marked as the machinist's.
 */
import { store } from '../store/store';
import { toolById, resultFor, type ToolId } from '../tools/registry';
import { currentGeometry } from '../tools/current';
import { viewerRef } from '../ui/viewerRef';
import type { Ref } from '../measure/measure';
import { anchorFor, newCalloutId, type Callout, type CalloutView } from './model';

function cameraView(): CalloutView {
  const v = viewerRef.current?.savedView();
  return v ?? { cam: [100, -100, 80], target: [0, 0, 0], ortho: true };
}

function add(c: Omit<Callout, 'id' | 'n' | 'view' | 'by'>): string {
  const st = store.getState();
  const id = newCalloutId(st.manifest.callouts ?? []);
  store.dispatch({ type: 'callout/add', callout: { ...c, id, n: 0, view: cameraView(), by: st.mode === 'view' ? 'machinist' : 'author' } });
  // Picks done: show the new callout, and open its editor for the note.
  store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  store.dispatch({ type: 'callout/ui', ui: { selected: id, editing: id, visible: true } });
  return id;
}

/** C-1: the current measurement becomes a callout (the value is stored with it, C-8). */
export function addCalloutFromMeasurement(): string | null {
  const st = store.getState();
  const tool = toolById(st.measure.tool as ToolId);
  const picks = st.measure.picks;
  const m = resultFor(tool, currentGeometry(st), picks);
  if (!m) return null;
  return add({
    kind: 'measure',
    tool: tool.id,
    refs: picks.map((p) => ({ kind: p.kind, id: p.id, point: [...p.point] as [number, number, number] })),
    value: { title: m.title, primary: m.primary, values: m.values, ...(m.approx ? { approx: true } : {}) },
    anchor: anchorFor(m, picks),
    note: '',
    severity: 'info',
  });
}

/** C-5: a free note pinned where the user tapped. */
export function addNoteAt(pick: Ref): string {
  return add({ kind: 'note', refs: [pick], anchor: [...pick.point] as [number, number, number], note: '', severity: 'info' });
}

/** Select a callout: highlight it and turn the camera to its view. */
export function showCallout(id: string): void {
  const c = store.getState().manifest.callouts?.find((x) => x.id === id);
  if (!c) return;
  store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  store.dispatch({ type: 'callout/ui', ui: { selected: id, visible: true } });
  store.dispatch({ type: 'fly/to', view: { name: `Callout ${c.n}`, ...c.view } });
}

/** Show all / Hide all: balloons on or off, and the corner view framed to fit (user request). */
export function setAllCallouts(visible: boolean): void {
  store.dispatch({ type: 'callout/ui', ui: { visible, selected: null } });
  store.dispatch({ type: 'fly/to', view: 'iso' });
}
