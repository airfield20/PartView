/**
 * Dev monitor that flags any main-thread task over 50 ms (plan M1; spec: "the app never freezes").
 *
 * Uses the Long Tasks API where the browser has it (Chromium). Elsewhere (Firefox, Safari)
 * it falls back to a heartbeat timer that notices when the main thread was blocked.
 * On in dev builds, or in any build when the page URL has ?perf.
 */
export interface LongTaskEntry {
  at: number;
  duration: number;
  source: 'longtask' | 'heartbeat';
}

export interface PerfMonitor {
  readonly method: 'longtask' | 'heartbeat';
  readonly entries: LongTaskEntry[];
  subscribe(fn: () => void): () => void;
  reset(): void;
}

const THRESHOLD_MS = 50;

export function perfMonitorEnabled(search = location.search): boolean {
  return import.meta.env.DEV || new URLSearchParams(search).has('perf');
}

export function startPerfMonitor(): PerfMonitor {
  const entries: LongTaskEntry[] = [];
  const listeners = new Set<() => void>();
  const push = (e: LongTaskEntry) => {
    entries.push(e);
    console.warn(`[perf] main-thread task of ${Math.round(e.duration)} ms (${e.source})`);
    listeners.forEach((l) => l());
  };

  const supportsLongTask =
    typeof PerformanceObserver !== 'undefined' &&
    (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');

  if (supportsLongTask) {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration > THRESHOLD_MS) push({ at: e.startTime, duration: e.duration, source: 'longtask' });
      }
    }).observe({ type: 'longtask' });
  } else {
    // Heartbeat: a 20 ms timer that fires late means the thread was busy.
    // Ignores gaps while the page is hidden, since browsers throttle background timers.
    const PERIOD = 20;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      const blocked = now - last - PERIOD;
      if (blocked > THRESHOLD_MS && document.visibilityState === 'visible') {
        push({ at: last, duration: blocked, source: 'heartbeat' });
      }
      last = now;
    }, PERIOD);
    document.addEventListener('visibilitychange', () => (last = performance.now()));
  }

  const monitor: PerfMonitor = {
    method: supportsLongTask ? 'longtask' : 'heartbeat',
    entries,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reset() {
      entries.length = 0;
      listeners.forEach((l) => l());
    },
  };
  (globalThis as { __csvPerf?: PerfMonitor }).__csvPerf = monitor;
  return monitor;
}
