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

/** Preact hook: re-render when the selected slice changes (compared with Object.is). */
export function useStore<T>(selector: (s: State) => T, s: Store = store): T {
  const [value, setValue] = useState(() => selector(s.getState()));
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  useEffect(() => {
    const check = () => {
      const next = selectorRef.current(s.getState());
      setValue((prev) => (Object.is(prev, next) ? prev : next));
    };
    check();
    return s.subscribe(check);
  }, [s]);
  return value;
}
