/**
 * Creating callouts from the UI: from the current measurement (C-1), or as a free note at a pick
 * (C-5). The camera view at that moment is saved with the callout, so tapping it later shows the
 * part as its author saw it. In View mode, callouts are marked as the machinist's.
 */
import { store } from '../store/store';
import { toolById, resultFor, type ToolId } from '../tools/registry';
import { currentGeometry } from '../tools/current';
import { pickSource, viewerRef } from '../ui/viewerRef';
import type { Ref } from '../measure/measure';
import { anchorFor, isOn3d, newCalloutId, type Callout, type CalloutView, type Pin } from './model';
import { hasModelFile } from '../store/state';
import { isPinnable } from '../prints/printImporter';

function cameraView(): CalloutView {
  // Measured in a drawing view: the callout keeps that view, so it shows there and the 3D view turns to it.
  const v = (pickSource.current ?? viewerRef.current)?.savedView();
  return v ?? { cam: [100, -100, 80], target: [0, 0, 0], ortho: true };
}

function add(c: Omit<Callout, 'id' | 'n' | 'view' | 'by'>): string {
  store.dispatch({ type: 'workspace/pinning', id: null });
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

/** C-6 / R-1: a free note pinned to a point on a print (no place on the 3D model). */
export function addPrintNote(pin: Pin): string {
  return add({ kind: 'note', refs: [], anchor: [0, 0, 0], note: '', severity: 'info', pin, on3d: false });
}

/** A measurement made on a print (DXF, drawing) becomes a callout pinned there. */
export function addPrintMeasurement(pin: Pin, value: NonNullable<Callout['value']>, on3d?: { refs: Ref[]; anchor: [number, number, number] }): string {
  return add({ kind: 'measure', tool: 'print', refs: on3d?.refs ?? [], value, anchor: on3d?.anchor ?? [0, 0, 0], note: '', severity: 'info', pin, ...(on3d ? {} : { on3d: false }) });
}

/** C-6: put (or move) a callout's balloon on a print. */
export function setPin(id: string, pin: Pin): void {
  store.dispatch({ type: 'callout/update', id, patch: { pin } });
  store.dispatch({ type: 'workspace/pinning', id: null });
  store.dispatch({ type: 'callout/ui', ui: { selected: id, visible: true } });
}

/** Start placing a callout's pin: show a print (beside the model when there is one), the next tap places it. */
export function startPinning(id: string): void {
  const st = store.getState();
  const prints = st.manifest.files.filter((f) => isPinnable(f.type));
  if (prints.length === 0) return;
  const c = st.manifest.callouts?.find((x) => x.id === id);
  const file = c?.pin?.file && prints.some((p) => p.id === c.pin!.file) ? c.pin.file : prints.some((p) => p.id === st.workspace.tab) ? st.workspace.tab : prints[0].id;
  if (hasModelFile(st)) store.dispatch({ type: 'workspace/split', split: true });
  store.dispatch({ type: 'workspace/tab', tab: file });
  store.dispatch({ type: 'callout/ui', ui: { editing: null, selected: id } });
  store.dispatch({ type: 'workspace/pinning', id });
}

/**
 * Select a callout: highlight it, turn the camera to its view and bring its print pin into view.
 * With one pane showing, the model wins when the callout has a place on it (spec: a pin tap jumps to
 * the 3D callout); a callout made on a print shows its print.
 */
export function showCallout(id: string, opts: { from?: 'pin' } = {}): void {
  const st = store.getState();
  const c = st.manifest.callouts?.find((x) => x.id === id);
  if (!c) return;
  store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  store.dispatch({ type: 'callout/ui', ui: { selected: id, visible: true } });
  const model = hasModelFile(st) && isOn3d(c);
  const pinFile = c.pin && st.manifest.files.some((f) => f.id === c.pin!.file) ? c.pin : null;
  const split = st.workspace.split && hasModelFile(st);
  if (model) {
    if (!split) store.dispatch({ type: 'workspace/tab', tab: 'model' });
    store.dispatch({ type: 'fly/to', view: { name: `Callout ${c.n}`, ...c.view } });
  }
  if (pinFile && (!model || (split && opts.from !== 'pin'))) {
    store.dispatch({ type: 'workspace/tab', tab: pinFile.file });
    store.dispatch({ type: 'workspace/focus', file: pinFile.file, page: pinFile.page, xy: pinFile.xy });
  }
}

/** Show all / Hide all: balloons on or off, and the corner view framed to fit (user request). */
export function setAllCallouts(visible: boolean): void {
  store.dispatch({ type: 'callout/ui', ui: { visible, selected: null } });
  store.dispatch({ type: 'fly/to', view: 'iso' });
}

/** Edit or delete a callout from its balloon or pin (user request: edit and delete in place). */
export function calloutAction(id: string, action: 'edit' | 'delete'): void {
  if (action === 'edit') store.dispatch({ type: 'callout/ui', ui: { editing: id, selected: id } });
  else store.dispatch({ type: 'callout/remove', id });
}
