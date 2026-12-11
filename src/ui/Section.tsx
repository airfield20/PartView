/**
 * Section plane (user request): cut the model along X, Y or Z, parallel to a tapped flat face, or
 * through a tapped hole's axis; a slider (or typed value) moves the cut; Flip shows the other side.
 * The cut faces are filled and hatched; what the cut reveals measures like any other geometry.
 * Session only: not saved in the shared part.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { shownModelId, type PickResult, type Section } from '../store/state';
import type { Viewer } from '../viewer/viewer';
import { featureOf } from '../measure/measure';
import type { Geometry } from '../geometry/brep';

const AXES = ['x', 'y', 'z'] as const;
const MM_PER_IN = 25.4;

/** Is the camera on the +n side of the plane? Then that side is hidden, so you look into the cut. */
function cameraBeyond(viewer: Viewer, n: readonly number[], d: number): boolean {
  const c = viewer.camera.position;
  return c.x * n[0] + c.y * n[1] + c.z * n[2] > d;
}

/** A section along X, Y or Z. Keeps the cut where it is when that axis is already on. */
export function axisSection(viewer: Viewer, axis: 'x' | 'y' | 'z', current: Section | null): Section {
  const i = AXES.indexOf(axis);
  const n: [number, number, number] = [0, 0, 0];
  n[i] = 1;
  const { min, max } = viewer.sectionRange(n);
  const d = current?.mode === axis ? current.d : (min + max) / 2;
  const origin = store.getState().sessionUnits.origin;
  return { mode: axis, n, d, ref: origin ? origin[i] : 0, flip: !cameraBeyond(viewer, n, d) };
}

/**
 * A section from a tapped face: a flat face gives a cut parallel to it, starting halfway through
 * the part; a hole (or boss) gives a cut through its axis, facing you. Null for other faces.
 */
export function sectionFromPick(viewer: Viewer, geo: Geometry, pick: PickResult): Section | null {
  const f = featureOf(geo, pick);
  if (!f) return null;
  if (f.k === 'plane') {
    const n = unit(f.normal);
    const ref = dot(n, f.origin);
    const { min, max } = viewer.sectionRange(n);
    const d = (min + max) / 2;
    return { mode: 'face', n, d, ref, flip: !cameraBeyond(viewer, n, d) };
  }
  if (f.k === 'axis') {
    const a = unit(f.dir);
    const v = viewer.camera.getWorldDirection(viewer.camera.position.clone());
    // Towards the camera, square to the axis (any square direction when looking down the axis).
    let n: number[] = [-v.x, -v.y, -v.z];
    const along = dot(n, a);
    n = n.map((c, i) => c - along * a[i]);
    if (Math.hypot(n[0], n[1], n[2]) < 1e-6) n = Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]);
    const nu = unit(n);
    const d = dot(nu, f.point);
    return { mode: 'axis', n: nu, d, ref: d, flip: false };
  }
  return null;
}

function dot(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: readonly number[], b: readonly number[]): number[] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function unit(a: readonly number[]): [number, number, number] {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

const READOUT: Record<Section['mode'], string> = {
  x: 'X from zero',
  y: 'Y from zero',
  z: 'Z from zero',
  face: 'From the face',
  axis: 'From the axis',
};

/** The Section button (next to Fit) and its panel. Applies the section to the viewer. */
export function SectionControl({ viewer }: { viewer: Viewer | null }) {
  const section = useStore((s) => s.section);
  const picking = useStore((s) => s.sectionPicking);
  const units = useStore((s) => s.sessionUnits);
  const modelId = useStore(shownModelId);
  const status = useStore((s) => {
    const id = shownModelId(s);
    return id ? s.loaded[id]?.status ?? '' : 'demo';
  });
  const [open, setOpen] = useState(false);
  const lastModel = useRef(modelId);

  // Another part: no section (its position meant nothing on the new one).
  useEffect(() => {
    if (lastModel.current !== modelId) {
      lastModel.current = modelId;
      if (store.getState().section || store.getState().sectionPicking) store.dispatch({ type: 'section/set', section: null });
    }
  }, [modelId]);

  useEffect(() => {
    viewer?.setSection(section ? { n: section.n, d: section.d, flip: section.flip } : null);
  }, [viewer, section, status]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  const set = (s: Section | null) => store.dispatch({ type: 'section/set', section: s });
  const range = section && viewer ? viewer.sectionRange(section.n) : { min: 0, max: 0 };
  const toShown = (mm: number) => (units.display === 'in' ? mm / MM_PER_IN : mm);
  const fromShown = (v: number) => (units.display === 'in' ? v * MM_PER_IN : v);
  const decimals = units.decimals;

  return (
    <div class="section-ctl">
      <button
        type="button"
        class={`btn section-btn${section ? ' on' : ''}`}
        aria-pressed={!!section}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="section-toggle"
        title="Section: cut the part to see inside"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M4 8l8-4 8 4v8l-8 4-8-4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          <path d="M3 13l18-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <span class="btn-label">Section</span>
      </button>
      {open && (
        <div class="section-panel" role="group" aria-label="Section plane" data-testid="section-panel">
          <div class="section-modes" role="group" aria-label="Cut along">
            {AXES.map((a) => (
              <button
                type="button"
                key={a}
                aria-pressed={section?.mode === a}
                class={section?.mode === a ? 'on' : ''}
                onClick={() => viewer && set(axisSection(viewer, a, section))}
                data-testid={`section-${a}`}
                title={`Cut across ${a.toUpperCase()}`}
              >
                {a.toUpperCase()}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={picking || section?.mode === 'face' || section?.mode === 'axis'}
              class={picking || section?.mode === 'face' || section?.mode === 'axis' ? 'on' : ''}
              onClick={() => store.dispatch({ type: 'section/picking', on: !picking })}
              data-testid="section-face"
              title="Tap a flat face to cut parallel to it, or a hole to cut through its axis"
            >
              Face
            </button>
          </div>
          {picking && (
            <p class="section-hint" data-testid="section-hint">
              Tap a flat face to cut parallel to it, or a hole to cut through its axis.
            </p>
          )}
          {section && (
            <>
              <input
                type="range"
                class="section-slider"
                min={range.min}
                max={range.max}
                step={(range.max - range.min) / 1000 || 0.001}
                value={section.d}
                onInput={(e) => set({ ...section, d: Number(e.currentTarget.value) })}
                aria-label="Section position"
                data-testid="section-slider"
              />
              <div class="section-row">
                <label class="section-at">
                  <span>{READOUT[section.mode]}</span>
                  <input
                    type="number"
                    step={Math.pow(10, -Math.min(decimals, 4))}
                    value={toShown(section.d - section.ref).toFixed(decimals)}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v)) set({ ...section, d: fromShown(v) + section.ref });
                    }}
                    data-testid="section-value"
                  />
                  <span>{units.display}</span>
                </label>
              </div>
              <div class="section-row">
                <button type="button" class="btn" onClick={() => set({ ...section, flip: !section.flip })} data-testid="section-flip" title="Show the other side of the cut">
                  Flip
                </button>
                <button type="button" class="btn" onClick={() => set(null)} data-testid="section-off">
                  Off
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
