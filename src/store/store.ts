import { useEffect, useRef, useState } from 'preact/hooks';
import { initialState, reducer, type Action, type State } from './state';

export interface Store {
  getState(): State;
  dispatch(action: Action): void;
  subscribe(listener: () => void): () => void;
}

export function createStore(state: State = initialState()): Store {
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch(action) {
      const next = reducer(state, action);
      if (next === state) return;
      state = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app's single store. Features talk to each other only through it. */
export const store = createStore();

/**
 * Preact hook: the selected slice of state, re-rendering when it changes (compared with Object.is).
 * The value is computed during render, so a selector that closes over props or other
 * hook values (e.g. the shown model's id) is always current, not just after the next store change.
 */
export function useStore<T>(selector: (s: State) => T, s: Store = store): T {
  const [, force] = useState(0);
  const value = selector(s.getState());
  const selectorRef = useRef(selector);
  const valueRef = useRef(value);
  selectorRef.current = selector;
  valueRef.current = value;
  useEffect(() => {
    const check = () => {
      if (!Object.is(selectorRef.current(s.getState()), valueRef.current)) force((n) => n + 1);
    };
    check(); // catch changes between render and subscribe
    return s.subscribe(check);
  }, [s]);
  return value;
}
