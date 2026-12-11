/**
 * M11 magnifier loupe (spec: "A long-press shows a magnifier loupe for precise picks"). Press and
 * hold a finger on the model: a round loupe appears above the finger showing the real model 3×
 * larger, with a crosshair on the exact point under the finger. Slide to aim (the item under the
 * crosshair lights up); lift to pick it. Orbit and pan are paused while the loupe is up.
 * Touch and pen only: a mouse is precise enough.
 */
import type { Viewer } from '../viewer/viewer';

const HOLD_MS = 450;
const SLOP_PX = 10;
const SIZE_PX = 150;
const ZOOM = 3;
/** How far above the finger the loupe sits (so the finger doesn't cover it). */
const LIFT_PX = 110;

export interface LoupeHandle {
  /** The last pointer up was the loupe's pick: the normal tap handler should ignore it. */
  consumed(): boolean;
  detach(): void;
}

export function attachLoupe(
  el: HTMLElement,
  viewer: Viewer,
  on: { hover: (x: number, y: number) => void; pick: (x: number, y: number) => void; end: () => void },
): LoupeHandle {
  let timer = 0;
  let start: { id: number; x: number; y: number } | null = null;
  let active = false;
  let consumed = false;
  let pointers = 0;
  let last = { x: 0, y: 0 };
  let frame = 0;

  const box = document.createElement('div');
  box.className = 'loupe';
  box.dataset.testid = 'loupe';
  box.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(SIZE_PX * dpr);
  canvas.height = Math.round(SIZE_PX * dpr);
  canvas.style.width = canvas.style.height = `${SIZE_PX}px`;
  box.appendChild(canvas);
  const cross = document.createElement('span');
  cross.className = 'loupe-cross';
  box.appendChild(cross);

  const place = (x: number, y: number) => {
    // Above the finger; below it when there's no room above.
    const top = y - LIFT_PX - SIZE_PX / 2 < 8 ? y + LIFT_PX - SIZE_PX / 2 : y - LIFT_PX - SIZE_PX / 2;
    const left = Math.min(window.innerWidth - SIZE_PX - 4, Math.max(4, x - SIZE_PX / 2));
    box.style.transform = `translate(${left}px, ${top}px)`;
  };
  const draw = () => {
    frame = 0;
    if (!active) return;
    on.hover(last.x, last.y);
    viewer.renderLoupe(last.x, last.y, canvas, ZOOM);
  };
  const show = () => {
    if (!start) return;
    active = true;
    viewer.setControlsEnabled(false);
    document.body.appendChild(box);
    document.documentElement.dataset.loupe = 'on';
    place(last.x, last.y);
    draw();
    navigator.vibrate?.(10);
  };
  const hide = () => {
    clearTimeout(timer);
    timer = 0;
    start = null;
    if (!active) return;
    active = false;
    box.remove();
    delete document.documentElement.dataset.loupe;
    viewer.setControlsEnabled(true);
    on.end();
  };

  const down = (e: PointerEvent) => {
    pointers++;
    consumed = false;
    if (pointers > 1) return hide(); // a pinch, not a long press
    if (e.pointerType === 'mouse' || e.button !== 0) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    last = { x: e.clientX, y: e.clientY };
    timer = window.setTimeout(show, HOLD_MS);
  };
  const move = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    last = { x: e.clientX, y: e.clientY };
    if (!active) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP_PX) {
        clearTimeout(timer);
        start = null;
      }
      return;
    }
    e.preventDefault();
    place(last.x, last.y);
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const up = (e: PointerEvent) => {
    pointers = Math.max(0, pointers - 1);
    if (start && e.pointerId === start.id && active) {
      consumed = true;
      const { x, y } = last;
      hide();
      on.pick(x, y);
      return;
    }
    if (start && e.pointerId === start.id) hide();
  };
  const cancel = (e: PointerEvent) => {
    pointers = Math.max(0, pointers - 1);
    if (start && e.pointerId === start.id) hide();
  };
  // A long press on touch screens otherwise opens the browser's own menu.
  const menu = (e: Event) => {
    if (active || start) e.preventDefault();
  };
  el.addEventListener('pointerdown', down, true);
  el.addEventListener('pointermove', move, true);
  el.addEventListener('pointerup', up, true);
  el.addEventListener('pointercancel', cancel, true);
  el.addEventListener('contextmenu', menu);
  return {
    consumed: () => consumed,
    detach() {
      hide();
      cancelAnimationFrame(frame);
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', up, true);
      el.removeEventListener('pointercancel', cancel, true);
      el.removeEventListener('contextmenu', menu);
    },
  };
}
