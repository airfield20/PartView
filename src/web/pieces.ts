/**
 * The web viewer (the viewer inside a `.web.ppart.html` file, owner 2026-12-15). It carries the app but
 * not its four big pieces: the Brotli decoder, the 3D engine (OpenCascade), the PDF reader (pdf.js and
 * its worker) and the DXF reader. Each is downloaded from portable.parts, and only from there (owner:
 * never a CDN), when something first needs it. A download that fails is tried again until it works:
 * after a growing wait, at once when the browser comes back online, or when the user taps Try again.
 * Every piece is checked against the SHA-256 the build recorded before it's used.
 *
 * The offline viewer never uses this module: it has every piece inside (WEB_VIEWER is false there and
 * the bundler drops the web code paths).
 */
import { store } from '../store/store';

export type PieceId = 'brotli' | 'occt' | 'pdf' | 'pdf-worker' | 'dxf';
export interface PieceInfo {
  /** https://portable.parts/web/<name>, a file that never changes (its name carries its checksum). */
  url: string;
  /** SHA-256 (hex) of the piece's content, after gzip is undone for the WASM pieces. */
  sha256: string;
}

export const WEB_VIEWER = __BUILD_TARGET__ === 'web';

const LABEL: Record<PieceId, string> = {
  brotli: 'the part’s decoder',
  occt: 'the 3D engine',
  pdf: 'the PDF reader',
  'pdf-worker': 'the PDF reader',
  dxf: 'the DXF reader',
};
const NOTICE_ID = 'web-pieces';
const MAX_WAIT_MS = 30_000;

const content = new Map<PieceId, Promise<Uint8Array>>();
const waiting = new Set<PieceId>();
const wakers = new Set<() => void>();

/** Try every waiting download now (the notice's Try again button, and the browser's online event). */
export function retryNow(): void {
  for (const wake of [...wakers]) wake();
}
if (WEB_VIEWER && typeof addEventListener === 'function') addEventListener('online', retryNow);

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wakers.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    wakers.add(done);
  });
}

let shownText = '';
function showWaiting(): void {
  if (!waiting.size) {
    if (shownText) store.dispatch({ type: 'notice/dismissed', id: NOTICE_ID });
    shownText = '';
    return;
  }
  const what = [...new Set([...waiting].map((id) => LABEL[id]))];
  const list = what.length === 1 ? what[0] : `${what.slice(0, -1).join(', ')} and ${what.at(-1)}`;
  const text = `Waiting for a connection to portable.parts to load ${list}. It keeps trying.`;
  // Only when it changes: re-showing the same notice on every attempt would redraw it (and its button).
  if (text === shownText) return;
  shownText = text;
  store.dispatch({ type: 'notice/shown', notice: { id: NOTICE_ID, level: 'info', text, retry: true } });
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** The piece's checked content; waits (and keeps trying) until portable.parts answers. */
export function pieceContent(id: PieceId, pieces: Record<PieceId, PieceInfo> | null = __WEB_PIECES__): Promise<Uint8Array> {
  let p = content.get(id);
  if (!p) {
    p = (async () => {
      const info = pieces?.[id];
      if (!info) throw new Error(`This viewer doesn't know where to get ${LABEL[id]}.`);
      for (let attempt = 0; ; attempt++) {
        try {
          // The name carries the checksum, so a cached copy is always the right one.
          const res = await fetch(info.url, { cache: 'force-cache' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          let bytes: Uint8Array = new Uint8Array(await res.arrayBuffer());
          if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
          if ((await sha256(bytes)) !== info.sha256) throw new Error('the download was damaged');
          waiting.delete(id);
          showWaiting();
          return bytes;
        } catch {
          waiting.add(id);
          showWaiting();
          await pause(Math.min(MAX_WAIT_MS, 2000 * 2 ** Math.min(attempt, 4)));
        }
      }
    })();
    content.set(id, p);
  }
  return p;
}

const urls = new Map<PieceId, Promise<string>>();

/** A Blob URL of a code piece, for import() or a worker (a browser won't start a worker from another site). */
export function pieceUrl(id: PieceId): Promise<string> {
  let u = urls.get(id);
  if (!u) {
    u = pieceContent(id).then((bytes) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'text/javascript' })));
    urls.set(id, u);
  }
  return u;
}

/** A code piece's module. */
export async function importPiece<T>(id: PieceId): Promise<T> {
  return import(/* @vite-ignore */ await pieceUrl(id)) as Promise<T>;
}
