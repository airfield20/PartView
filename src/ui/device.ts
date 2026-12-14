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

/**
 * One second of silence as a WAV, looped. A page only gets the phone's media buttons
 * (play/pause from Air actions, headsets) while it is playing sound.
 */
function silentWav(): string {
  const rate = 8000;
  const n = rate;
  const b = new DataView(new ArrayBuffer(44 + n));
  const str = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  b.setUint32(4, 36 + n, true);
  str(8, 'WAVEfmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, rate, true);
  b.setUint32(28, rate, true);
  b.setUint16(32, 1, true);
  b.setUint16(34, 8, true);
  str(36, 'data');
  b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128); // 8-bit silence
  return URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }));
}

/** Media keys that count as the S Pen button (Air actions sends one of these). */
const MEDIA_KEYS = new Set(['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaTrackNext', 'MediaTrackPrevious', 'MediaStop']);

/**
 * User request: the S Pen button deselects whether or not the pen is on the screen. Away from
 * the screen, the press goes to Samsung's Air actions, which can send media controls. This holds
 * the phone's media session with a silent loop so those reach Portable Parts. It takes over media
 * buttons (and can pause other audio) while on, so it's an opt-in device setting.
 */
function usePenRemote(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const ms = (navigator as Navigator & { mediaSession?: MediaSession }).mediaSession;
    const url = silentWav();
    const audio = new Audio(url);
    audio.loop = true;
    audio.setAttribute('data-testid', 'pen-remote-audio');
    document.documentElement.dataset.penRemote = 'waiting';
    const start = () => {
      audio.play().then(
        () => (document.documentElement.dataset.penRemote = 'on'),
        () => undefined, // needs a tap first; tried again on the next one
      );
    };
    const press = () => {
      deselectAll();
      if (audio.paused) start(); // keep the media session after a "pause"
    };
    const actions: MediaSessionAction[] = ['play', 'pause', 'stop', 'nexttrack', 'previoustrack'];
    if (ms) {
      ms.metadata = typeof MediaMetadata !== 'undefined' ? new MediaMetadata({ title: 'Portable Parts', artist: 'S Pen button: deselect' }) : null;
      for (const a of actions) {
        try {
          ms.setActionHandler(a, press);
        } catch {
          /* action not supported here */
        }
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (MEDIA_KEYS.has(e.key)) {
        e.preventDefault();
        press();
      }
    };
    const onTap = () => {
      if (audio.paused) start();
    };
    start();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onTap, true);
    // Another app took the media buttons, or the phone paused us: retake on the next tap.
    const onPause = () => (document.documentElement.dataset.penRemote = 'waiting');
    audio.addEventListener('pause', onPause);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onTap, true);
      if (ms) {
        for (const a of actions) {
          try {
            ms.setActionHandler(a, null);
          } catch {
            /* ignore */
          }
        }
        ms.metadata = null;
      }
      audio.removeEventListener('pause', onPause);
      audio.pause();
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      delete document.documentElement.dataset.penRemote;
    };
  }, [on]);
}

export function useDeviceEffects(): void {
  const mode = useStore((s) => s.mode);
  const penRemote = useStore((s) => s.device.penRemote);
  usePenRemote(penRemote);
  const wake = useStore((s) => s.device.wake);
  const gloves = useStore((s) => s.device.gloves);

  useEffect(() => {
    document.documentElement.classList.toggle('gloves', gloves);
  }, [gloves]);

  // User request: the S Pen's side button deselects everything. Touching or hovering: pointer events;
  // away from the screen: usePenRemote.
  useEffect(() => {
    let held = false;
    const onPen = (e: PointerEvent) => {
      if (e.pointerType !== 'pen') return;
      // On release, `button` names the button let go: not a press.
      const down = e.type === 'pointerup' || e.type === 'pointerleave' ? false : penButton(e);
      if (down && !held) deselectAll();
      held = down;
    };
    const onMenu = (e: Event) => {
      if ((e as PointerEvent).pointerType === 'pen') e.preventDefault();
    };
    window.addEventListener('pointerdown', onPen, true);
    window.addEventListener('pointermove', onPen, true);
    window.addEventListener('pointerup', onPen, true);
    window.addEventListener('pointerleave', onPen, true);
    window.addEventListener('contextmenu', onMenu, true);
    return () => {
      window.removeEventListener('pointerdown', onPen, true);
      window.removeEventListener('pointermove', onPen, true);
      window.removeEventListener('pointerup', onPen, true);
      window.removeEventListener('pointerleave', onPen, true);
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
