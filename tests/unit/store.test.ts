import { describe, expect, it, vi } from 'vitest';
import { displayTitle, initialState, reducer, shownModelId, stripExtension, type State } from '../../src/store/state';
import { createStore } from '../../src/store/store';
import { startTask, cancelTask } from '../../src/store/tasks';

const add = (s: State, id: string, name: string, bytes = 10) =>
  reducer(s, { type: 'file/added', file: { id, name, type: 'file', bytes } });

describe('store reducer', () => {
  it('starts empty with mm, 3 decimals, manifest v1', () => {
    const s = initialState();
    expect(s.manifest).toEqual({ v: 1, title: 'Untitled', units: { display: 'mm', decimals: 3 }, files: [] });
    expect(s.sessionUnits).toEqual({ display: 'mm', decimals: 3 });
    expect(s.tasks).toEqual([]);
  });

  it('adds a file to the manifest, marks it loading, and titles the document after the first file', () => {
    let s = add(initialState(), 'f0', 'cube_hole_AP214IS.step', 19035);
    expect(s.manifest.files).toEqual([{ id: 'f0', name: 'cube_hole_AP214IS.step', type: 'file', bytes: 19035 }]);
    expect(s.loaded.f0).toEqual({ status: 'loading' });
    expect(s.manifest.title).toBe('cube_hole_AP214IS');
    s = add(s, 'f1', 'print.pdf');
    expect(s.manifest.title).toBe('cube_hole_AP214IS');
    expect(s.manifest.files.map((f) => f.id)).toEqual(['f0', 'f1']);
  });

  it('records loaded, failed and cancelled results', () => {
    let s = add(add(add(initialState(), 'a', 'a.step'), 'b', 'b.step'), 'c', 'c.step');
    s = reducer(s, { type: 'file/loaded', id: 'a', info: { bytes: 10 } });
    s = reducer(s, { type: 'file/failed', id: 'b', error: 'boom' });
    s = reducer(s, { type: 'file/cancelled', id: 'c' });
    expect(s.loaded).toEqual({
      a: { status: 'ready', info: { bytes: 10 } },
      b: { status: 'error', error: 'boom' },
      c: { status: 'cancelled' },
    });
  });

  it('ignores load results for a file removed while loading', () => {
    let s = add(initialState(), 'a', 'a.step');
    s = reducer(s, { type: 'file/removed', id: 'a' });
    const after = reducer(s, { type: 'file/loaded', id: 'a', info: {} });
    expect(after).toBe(s);
    expect(after.loaded).toEqual({});
    expect(after.manifest.title).toBe('Untitled');
  });

  it('tracks tasks and their progress', () => {
    let s = reducer(initialState(), {
      type: 'task/started',
      task: { id: 't1', label: 'x', progress: null, startedAt: 0, cancellable: true },
    });
    s = reducer(s, { type: 'task/progress', id: 't1', progress: { stage: 'Reading', done: 5, total: 10 } });
    expect(s.tasks[0].progress).toEqual({ stage: 'Reading', done: 5, total: 10 });
    s = reducer(s, { type: 'task/ended', id: 't1' });
    expect(s.tasks).toEqual([]);
  });

  it('shows and dismisses notices, replacing one with the same id', () => {
    let s = reducer(initialState(), { type: 'notice/shown', notice: { id: 'n', level: 'info', text: 'a' } });
    s = reducer(s, { type: 'notice/shown', notice: { id: 'n', level: 'error', text: 'b' } });
    expect(s.notices).toEqual([{ id: 'n', level: 'error', text: 'b' }]);
    s = reducer(s, { type: 'notice/dismissed', id: 'n' });
    expect(s.notices).toEqual([]);
  });

  it('switches session units without touching the manifest units, clamping decimals', () => {
    let s = reducer(initialState(), { type: 'units/session', units: { display: 'in', decimals: 9 } });
    expect(s.sessionUnits).toEqual({ display: 'in', decimals: 6 });
    expect(s.manifest.units).toEqual({ display: 'mm', decimals: 3 });
    s = reducer(s, { type: 'units/session', units: { decimals: -2 } });
    expect(s.sessionUnits).toEqual({ display: 'in', decimals: 0 });
  });

  it('keeps the units the user chose when another file sets its own', () => {
    let s = reducer(initialState(), { type: 'units/session', units: { display: 'in', decimals: 4 } });
    expect(s.unitsChosen).toBe(false);
    s = reducer(s, { type: 'units/session', units: { display: 'mm' }, byUser: true });
    expect(s.unitsChosen).toBe(true);
    s = reducer(s, { type: 'units/session', units: { display: 'in', decimals: 4 } });
    expect(s.sessionUnits).toEqual({ display: 'mm', decimals: 4 });
  });

  it('sets tool, picks and title', () => {
    let s = reducer(initialState(), { type: 'measure/picks', picks: [{ kind: 'face', id: 3, point: [1, 2, 3] }], hint: null });
    expect(s.measure.picks[0].id).toBe(3);
    s = reducer(s, { type: 'measure/tool', tool: 'hole' });
    expect(s.measure).toEqual({ tool: 'hole', picks: [], hint: null });
    s = reducer(s, { type: 'title/set', title: '  ' });
    expect(s.manifest.title).toBe('Untitled');
    s = reducer(s, { type: 'title/set', title: 'Part 1234 Rev B' });
    expect(s.manifest.title).toBe('Part 1234 Rev B');
  });

  it('keeps state JSON-serializable', () => {
    let s = add(initialState(), 'a', 'a.step');
    s = reducer(s, { type: 'file/loaded', id: 'a', info: { bytes: 1, detected: 'step' } });
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('builds the display title from the mode and the first STEP file', () => {
    let s = initialState();
    expect(displayTitle(s)).toBe('3D Model Author View');
    s = add(s, 'p', 'drawing.pdf');
    expect(displayTitle(s)).toBe('3D Model Author View');
    s = add(s, 'a', 'cube_hole_AP214IS.step');
    s = add(s, 'b', 'other_part.stp');
    expect(displayTitle(s)).toBe('3D Model Author View - cube_hol');
    s = reducer(s, { type: 'file/removed', id: 'a' });
    expect(displayTitle(s)).toBe('3D Model Author View - other_pa');
    expect(displayTitle({ ...s, mode: 'view' })).toBe('3D Model Machinist View - other_pa');
    // A STEP file without the extension counts once its header has been read.
    let t = add(initialState(), 'x', 'PART123');
    t = reducer(t, { type: 'file/loaded', id: 'x', info: { detected: 'step' } });
    expect(displayTitle(t)).toBe('3D Model Author View - PART123');
  });

  it('opens in orthographic projection and toggles', () => {
    let s = initialState();
    expect(s.view.projection).toBe('ortho');
    s = reducer(s, { type: 'view/projection', projection: 'perspective' });
    expect(s.view.projection).toBe('perspective');
    expect(reducer(s, { type: 'view/projection', projection: 'perspective' })).toBe(s);
  });

  it('shows the first loaded STEP model; failed STEP files never name the document', () => {
    let s = initialState();
    s = reducer(s, { type: 'file/added', file: { id: 'a', name: 'broken.step', type: 'step', bytes: 1 } });
    s = reducer(s, { type: 'file/added', file: { id: 'b', name: 'good_part.step', type: 'step', bytes: 1 } });
    expect(shownModelId(s)).toBeNull(); // neither has loaded yet
    s = reducer(s, { type: 'file/failed', id: 'a', error: 'bad' });
    s = reducer(s, { type: 'file/loaded', id: 'b', info: {} });
    expect(shownModelId(s)).toBe('b');
    expect(displayTitle(s)).toBe('3D Model Author View - good_par');
  });

  it('strips extensions', () => {
    expect(stripExtension('a.b.step')).toBe('a.b');
    expect(stripExtension('.hidden')).toBe('.hidden');
    expect(stripExtension('noext')).toBe('noext');
  });
});

describe('createStore', () => {
  it('notifies subscribers on change only, and unsubscribes', () => {
    const st = createStore();
    const fn = vi.fn();
    const off = st.subscribe(fn);
    st.dispatch({ type: 'file/loaded', id: 'missing', info: {} }); // no-op: same state object
    expect(fn).not.toHaveBeenCalled();
    st.dispatch({ type: 'title/set', title: 'x' });
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    st.dispatch({ type: 'title/set', title: 'y' });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(st.getState().manifest.title).toBe('y');
  });
});

describe('tasks', () => {
  it('starts, reports progress, cancels and ends a task', () => {
    const st = createStore();
    const t = startTask(st, 'file.step');
    expect(st.getState().tasks).toHaveLength(1);
    t.progress({ stage: 'Reading', done: 1, total: 2 });
    expect(st.getState().tasks[0].progress?.done).toBe(1);
    expect(t.signal.aborted).toBe(false);
    cancelTask(t.id);
    expect(t.signal.aborted).toBe(true);
    t.end();
    expect(st.getState().tasks).toHaveLength(0);
  });
});
