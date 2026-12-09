import { afterEach, describe, expect, it } from 'vitest';
import { MessageChannel, type MessagePort as NodePort } from 'node:worker_threads';
import { CancelledError, WorkerClient, isCancelled, serve, type Port, type Progress } from '../../src/workers/protocol';

type Ops = {
  echo: { payload: { x: number }; result: { y: number } };
  count: { payload: { n: number; delayMs: number }; result: number };
  fail: { payload: null; result: never };
};

/** Adapt a Node MessagePort to the DOM-style Port the protocol expects. */
function adapt(p: NodePort): Port {
  return {
    postMessage: (m) => p.postMessage(m),
    addEventListener: (_t, l) => p.on('message', (data) => l({ data } as MessageEvent)),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const channels: MessageChannel[] = [];

function setup() {
  const ch = new MessageChannel();
  channels.push(ch);
  serve<Ops>(adapt(ch.port2), {
    echo: ({ x }) => ({ y: x * 2 }),
    async count({ n, delayMs }, ctx) {
      for (let i = 1; i <= n; i++) {
        ctx.throwIfCancelled();
        await sleep(delayMs);
        ctx.progress('Reading', i, n);
      }
      return n;
    },
    fail: () => {
      throw new Error('bad file');
    },
  });
  return new WorkerClient<Ops>(() => adapt(ch.port1));
}

afterEach(() => {
  channels.splice(0).forEach((c) => {
    c.port1.close();
    c.port2.close();
  });
});

describe('worker message layer', () => {
  it('returns results', async () => {
    const c = setup();
    await expect(c.call('echo', { x: 21 })).resolves.toEqual({ y: 42 });
    expect(c.inFlight).toBe(0);
  });

  it('runs concurrent calls independently', async () => {
    const c = setup();
    const [a, b] = await Promise.all([c.call('echo', { x: 1 }), c.call('echo', { x: 2 })]);
    expect([a.y, b.y]).toEqual([2, 4]);
  });

  it('forwards progress, always including the final event', async () => {
    const c = setup();
    const events: Progress[] = [];
    const r = await c.call('count', { n: 5, delayMs: 1 }, { onProgress: (p) => events.push(p) });
    expect(r).toBe(5);
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.at(-1)).toEqual({ stage: 'Reading', done: 5, total: 5 });
  });

  it('rejects with the worker error message', async () => {
    const c = setup();
    await expect(c.call('fail', null)).rejects.toThrow('bad file');
  });

  it('cancels through an AbortSignal', async () => {
    const c = setup();
    const ac = new AbortController();
    const p = c.call('count', { n: 100, delayMs: 5 }, { signal: ac.signal });
    setTimeout(() => ac.abort(), 20);
    const err = await p.catch((e) => e);
    expect(err).toBeInstanceOf(CancelledError);
    expect(isCancelled(err)).toBe(true);
    expect(c.inFlight).toBe(0);
  });

  it('rejects immediately when the signal is already aborted', async () => {
    const c = setup();
    const ac = new AbortController();
    ac.abort();
    await expect(c.call('echo', { x: 1 }, { signal: ac.signal })).rejects.toBeInstanceOf(CancelledError);
  });

  it('reports unknown operations', async () => {
    const c = setup() as unknown as WorkerClient<{ nope: { payload: null; result: null } }>;
    await expect(c.call('nope', null)).rejects.toThrow('Unknown worker operation "nope"');
  });
});
