/**
 * The one small typed message layer between the main thread and every worker
 * (plan: "Workers communicate through one small typed message layer, set up in M1
 * and reused by every importer").
 *
 * A worker declares its operations as a map  { opName: { payload; result } }.
 * The main thread calls them through WorkerClient.call(), which returns a Promise,
 * forwards progress events, and supports cancellation through an AbortSignal.
 */

/** Stage names shown by the app-wide loading animation (spec: Responsiveness). */
export type Stage =
  | 'Reading'
  | 'Starting importer'
  | 'Downloading'
  | 'Decrypting'
  | 'Decompressing'
  | 'Compressing'
  | 'Starting codec'
  | 'Importing model'
  | 'Building view';

export interface Progress {
  stage: Stage;
  /** Units of work done (bytes, usually). */
  done: number;
  /** Total units, or null when the size is unknown (indeterminate bar). */
  total: number | null;
}

export type OpMap = Record<string, { payload: unknown; result: unknown }>;

export type ToWorker =
  | { kind: 'request'; id: number; op: string; payload: unknown }
  | { kind: 'cancel'; id: number };

export type FromWorker =
  | ({ kind: 'progress'; id: number } & Progress)
  | { kind: 'result'; id: number; value: unknown }
  | { kind: 'error'; id: number; message: string; cancelled: boolean };

/** Minimal port shape shared by Worker, DedicatedWorkerGlobalScope and MessagePort (for tests). */
export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  removeEventListener?(type: 'message', listener: (ev: MessageEvent) => void): void;
  start?(): void;
  terminate?(): void;
}

export class CancelledError extends Error {
  readonly cancelled = true;
  constructor(message = 'Cancelled') {
    super(message);
    this.name = 'CancelledError';
  }
}

export function isCancelled(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { cancelled?: boolean }).cancelled === true;
}

export interface CallOptions {
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
  transfer?: Transferable[];
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
  onProgress?: (p: Progress) => void;
  cleanup: () => void;
}

export interface ClientOptions {
  /**
   * Cancel by terminating the worker instead of asking it to stop. For workers whose
   * operations run one long synchronous call (WASM) that can't check for cancellation.
   * Every call in flight on that worker is cancelled; the next call starts a fresh worker.
   */
  terminateOnCancel?: boolean;
}

/** Main-thread side. Creates its worker lazily on first call. */
export class WorkerClient<Ops extends OpMap> {
  private port: Port | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor(
    private readonly factory: () => Port,
    private readonly options: ClientOptions = {},
  ) {}

  private terminate(): void {
    this.port?.terminate?.();
    this.port = null;
    const all = [...this.pending.values()];
    this.pending.clear();
    all.forEach((p) => {
      p.cleanup();
      p.reject(new CancelledError());
    });
  }

  /** Start the worker now if it isn't running (calls start it lazily otherwise). */
  start(): void {
    this.ensurePort();
  }

  private ensurePort(): Port {
    if (this.port) return this.port;
    const port = this.factory();
    port.addEventListener('message', (ev: MessageEvent) => this.onMessage(ev.data as FromWorker));
    port.start?.();
    this.port = port;
    return port;
  }

  private onMessage(msg: FromWorker): void {
    const p = this.pending.get(msg.id);
    if (!p) return;
    if (msg.kind === 'progress') {
      p.onProgress?.({ stage: msg.stage, done: msg.done, total: msg.total });
      return;
    }
    this.pending.delete(msg.id);
    p.cleanup();
    if (msg.kind === 'result') p.resolve(msg.value);
    else p.reject(msg.cancelled ? new CancelledError(msg.message) : new Error(msg.message));
  }

  call<K extends keyof Ops & string>(
    op: K,
    payload: Ops[K]['payload'],
    opts: CallOptions = {},
  ): Promise<Ops[K]['result']> {
    const port = this.ensurePort();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (opts.signal?.aborted) {
        reject(new CancelledError());
        return;
      }
      const onAbort = () => {
        if (this.options.terminateOnCancel) this.terminate();
        else port.postMessage({ kind: 'cancel', id } satisfies ToWorker);
      };
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress: opts.onProgress,
        cleanup: () => opts.signal?.removeEventListener('abort', onAbort),
      });
      port.postMessage({ kind: 'request', id, op, payload } satisfies ToWorker, opts.transfer ?? []);
    });
  }

  /** Number of calls still in flight (used by tests). */
  get inFlight(): number {
    return this.pending.size;
  }
}

export interface OpContext {
  /** Report progress. Throttled to about one message per 50 ms, plus the final one. */
  progress(stage: Stage, done: number, total: number | null): void;
  signal: AbortSignal;
  /** Throws CancelledError if the caller cancelled. Call between chunks of work. */
  throwIfCancelled(): void;
  /** Hand these buffers to the main thread with the result instead of copying them. */
  transfer(...items: Transferable[]): void;
}

export type Handlers<Ops extends OpMap> = {
  [K in keyof Ops]: (payload: Ops[K]['payload'], ctx: OpContext) => Promise<Ops[K]['result']> | Ops[K]['result'];
};

/** Worker side. Call once at the top of a worker module. */
export function serve<Ops extends OpMap>(port: Port, handlers: Handlers<Ops>): void {
  const controllers = new Map<number, AbortController>();

  port.addEventListener('message', async (ev: MessageEvent) => {
    const msg = ev.data as ToWorker;
    if (msg.kind === 'cancel') {
      controllers.get(msg.id)?.abort();
      return;
    }
    if (msg.kind !== 'request') return;

    const ac = new AbortController();
    controllers.set(msg.id, ac);
    let lastSent = 0;
    let lastStage: Stage | null = null;
    const transfers: Transferable[] = [];
    const ctx: OpContext = {
      transfer(...items) {
        transfers.push(...items);
      },
      signal: ac.signal,
      throwIfCancelled() {
        if (ac.signal.aborted) throw new CancelledError();
      },
      progress(stage, done, total) {
        const now = Date.now();
        const final = total !== null && done >= total;
        // A new stage is always sent, so the loading card never skips a stage.
        if (!final && stage === lastStage && now - lastSent < 50) return;
        lastSent = now;
        lastStage = stage;
        port.postMessage({ kind: 'progress', id: msg.id, stage, done, total } satisfies FromWorker);
      },
    };

    try {
      const handler = handlers[msg.op as keyof Ops];
      if (!handler) throw new Error(`Unknown worker operation "${msg.op}"`);
      const value = await handler(msg.payload as Ops[keyof Ops]['payload'], ctx);
      port.postMessage({ kind: 'result', id: msg.id, value } satisfies FromWorker, transfers);
    } catch (err) {
      const cancelled = isCancelled(err) || ac.signal.aborted;
      const message = err instanceof Error ? err.message : String(err);
      port.postMessage({ kind: 'error', id: msg.id, message, cancelled } satisfies FromWorker);
    } finally {
      controllers.delete(msg.id);
    }
  });
  port.start?.();
}
