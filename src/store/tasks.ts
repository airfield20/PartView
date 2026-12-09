/**
 * App-wide long-running operations. Every operation that reports progress through
 * the worker message layer runs as a task, and the one loading animation reads them.
 */
import type { Progress } from '../workers/protocol';
import type { Store } from './store';

let seq = 0;
const controllers = new Map<string, AbortController>();

export interface TaskHandle {
  id: string;
  signal: AbortSignal;
  progress(p: Progress): void;
  end(): void;
}

export function startTask(store: Store, label: string, cancellable = true): TaskHandle {
  const id = `t${++seq}`;
  const ac = new AbortController();
  controllers.set(id, ac);
  store.dispatch({ type: 'task/started', task: { id, label, progress: null, startedAt: Date.now(), cancellable } });
  return {
    id,
    signal: ac.signal,
    progress: (progress) => store.dispatch({ type: 'task/progress', id, progress }),
    end() {
      controllers.delete(id);
      store.dispatch({ type: 'task/ended', id });
    },
  };
}

export function cancelTask(id: string): void {
  controllers.get(id)?.abort();
}
