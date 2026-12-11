/**
 * Device settings at work (M11): keep the screen on in Machinist View (Screen Wake Lock API, on by
 * default, spec "Keep screen awake"), and big touch targets for gloved hands.
 */
import { useEffect } from 'preact/hooks';
import { store, useStore } from '../store/store';

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', fn: () => void): void;
}
type WakeNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };

export const wakeLockSupported = () => typeof navigator !== 'undefined' && !!(navigator as WakeNav).wakeLock;

/** Whether the screen is being kept on right now (tests and the Display menu read it). */
export const wakeState = { held: false };

/** Deselect everything: the picks and result, a selected callout, a pin being placed. */
export function deselectAll(): void {
  store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  store.dispatch({ type: 'callout/ui', ui: { selected: null } });
  store.dispatch({ type: 'workspace/pinning', id: null });
}

/** The pen's side (barrel) button is down: pressed while touching or hovering (S Pen and similar). */
export const penButton = (e: PointerEvent) => e.pointerType === 'pen' && (e.button === 2 || (e.buttons & 2) !== 0);

export function useDeviceEffects(): void {
  const mode = useStore((s) => s.mode);
  const wake = useStore((s) => s.device.wake);
  const gloves = useStore((s) => s.device.gloves);

  useEffect(() => {
    document.documentElement.classList.toggle('gloves', gloves);
  }, [gloves]);

  // User request: the S Pen's side button deselects everything (touching or hovering the screen).
  useEffect(() => {
    let held = false;
    const onPen = (e: PointerEvent) => {
      if (e.pointerType !== 'pen') return;
      const down = penButton(e);
      if (down && !held) deselectAll();
      held = down;
    };
    const onMenu = (e: Event) => {
      if ((e as PointerEvent).pointerType === 'pen') e.preventDefault();
    };
    window.addEventListener('pointerdown', onPen, true);
    window.addEventListener('pointermove', onPen, true);
    window.addEventListener('contextmenu', onMenu, true);
    return () => {
      window.removeEventListener('pointerdown', onPen, true);
      window.removeEventListener('pointermove', onPen, true);
      window.removeEventListener('contextmenu', onMenu, true);
    };
  }, []);

  useEffect(() => {
    const nav = navigator as WakeNav;
    if (mode !== 'view' || !wake || !nav.wakeLock) return;
    let lock: WakeLockSentinelLike | null = null;
    let stopped = false;
    const take = async () => {
      if (stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await nav.wakeLock!.request('screen');
        wakeState.held = true;
        document.documentElement.dataset.wake = 'on';
        lock.addEventListener('release', () => {
          wakeState.held = false;
          delete document.documentElement.dataset.wake;
        });
        if (stopped) void lock.release();
      } catch {
        // Refused (battery saver, no user gesture yet): try again on the next tap.
        wakeState.held = false;
      }
    };
    // The browser drops the lock when the tab is hidden: take it again when it's back.
    const onVisible = () => void take();
    const onTap = () => void take();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pointerdown', onTap, { passive: true });
    void take();
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', onTap);
      void lock?.release().catch(() => undefined);
      wakeState.held = false;
      delete document.documentElement.dataset.wake;
    };
  }, [mode, wake]);
}
