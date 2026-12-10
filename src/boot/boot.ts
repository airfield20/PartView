/**
 * boot: gets content into the app from wherever it arrives (plan: boot module).
 *
 *   URL fragment (#1.<payload>)   -> openPackage   (M5)
 *   <script id="pkg"> block        -> openPackage   (HTML export, M7; same text)
 *   dropped / picked files         -> openFiles     (M1)
 *   file URLs, /embed              -> M12, M13
 *
 * openPackage(bytes) stays the single entry point for every package source.
 */
import type { Store } from '../store/store';
import type { Manifest } from '../store/state';
import { decodeInWorker } from '../codec/client';
import { fileContent, modelContent } from '../store/content';
import { cancelTask, startTask } from '../store/tasks';
import type { ImporterRegistry } from '../importers/registry';
import { isCancelled } from '../workers/protocol';

export type PackageSource =
  | { kind: 'fragment'; text: string }
  | { kind: 'script'; text: string }
  | { kind: 'none' };

/** Find a package in the page: the HTML export's script block wins over the URL fragment. */
export function detectSource(hash: string, scriptText: string | null | undefined): PackageSource {
  const script = (scriptText ?? '').trim();
  if (script) return { kind: 'script', text: script };
  const frag = hash.startsWith('#') ? hash.slice(1) : hash;
  if (frag.trim()) return { kind: 'fragment', text: frag.trim() };
  return { kind: 'none' };
}


export interface BootDeps {
  store: Store;
  importers: ImporterRegistry;
}

let fileSeq = 0;
const nextFileId = () => `f${fileSeq++}`;

/**
 * Single entry point for a package from every source (link fragment now, the HTML export's block in M7).
 * Decoding runs in the codec worker. The package replaces whatever is open, opens in View mode
 * (the machinist's side), in the author's units, with the author's saved view.
 */
export async function openPackage(text: string, deps: BootDeps): Promise<void> {
  const { store } = deps;
  const fragment = /^\d+\./.test(text) ? text : `1.${text}`;
  const task = startTask(store, 'Shared part');
  let decoded: Awaited<ReturnType<typeof decodeInWorker>>;
  try {
    decoded = await decodeInWorker(fragment, { onProgress: task.progress, signal: task.signal });
  } catch (err) {
    if (!isCancelled(err)) {
      store.dispatch({
        type: 'notice/shown',
        notice: { id: 'package', level: 'error', text: `Couldn't open the shared part: ${err instanceof Error ? err.message : String(err)}` },
      });
    }
    return;
  } finally {
    task.end();
  }
  await openDecoded(decoded.manifest, new Map(decoded.files.map((f) => [f.id, new Uint8Array(f.bytes)])), deps);
}

/** Show a decoded package: its settings first, then its model through the normal file path. */
async function openDecoded(manifest: Manifest, bytes: Map<string, Uint8Array>, deps: BootDeps): Promise<void> {
  const { store } = deps;
  for (const f of store.getState().manifest.files) removeFile(f.id, store);
  store.dispatch({ type: 'mode/set', mode: 'view' });
  // The package opens in the author's units; the viewer can still switch them for this viewing.
  store.dispatch({ type: 'units/session', units: manifest.units, byUser: true });
  // M5 packages kept their opening view as views[0] ("Saved view"); M8 packages have `start` and named views.
  const start = manifest.start ?? manifest.views?.[0];
  const views = manifest.start ? manifest.views ?? [] : (manifest.views ?? []).filter((v) => v.name !== 'Saved view');
  store.dispatch({ type: 'manifest/extras', views, start, callouts: manifest.callouts ?? [], notepad: manifest.notepad ?? '', replies: manifest.replies ?? [] });
  store.dispatch({ type: 'view/open', view: start ?? null });
  // On a phone the notes box would cover half the part: it starts folded ("Notes" opens it).
  if (typeof matchMedia !== 'undefined' && matchMedia('(max-width: 760px)').matches) store.dispatch({ type: 'callout/ui', ui: { notepad: false } });
  const entry = manifest.files.find((f) => f.type === 'step') ?? manifest.files[0];
  if (!entry) {
    store.dispatch({ type: 'title/set', title: manifest.title });
    store.dispatch({ type: 'notice/shown', notice: { id: 'package', level: 'info', text: 'The shared package holds no files.' } });
    return;
  }
  let data = bytes.get(entry.id);
  if (!data && entry.url) data = await download(entry, deps);
  if (!data) return;
  const file = new File([data as BlobPart], entry.name, { type: 'application/octet-stream' });
  await openOneFile(file, deps, () => store.dispatch({ type: 'title/set', title: manifest.title }));
}

/** A file referenced by URL: download it, and warn if it changed since the package was made. */
async function download(entry: Manifest['files'][number], { store }: BootDeps): Promise<Uint8Array | undefined> {
  const task = startTask(store, entry.name);
  try {
    task.progress({ stage: 'Downloading', done: 0, total: entry.bytes || null });
    const res = await fetch(entry.url!, { signal: task.signal, credentials: 'omit' });
    if (!res.ok) throw new Error(`the server answered HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer());
    if (entry.sha256 && crypto?.subtle) {
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource));
      const hex = [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
      if (hex !== entry.sha256.toLowerCase()) {
        store.dispatch({
          type: 'notice/shown',
          notice: { id: `changed-${entry.id}`, level: 'error', text: `"${entry.name}" has changed since this package was made, so measurements and notes may point at the wrong geometry.` },
        });
      }
    }
    return data;
  } catch (err) {
    if (!isCancelled(err)) {
      store.dispatch({
        type: 'notice/shown',
        notice: { id: `dl-${entry.id}`, level: 'error', text: `Couldn't download "${entry.name}" (${err instanceof Error ? err.message : String(err)}). The host must allow downloads from other sites.` },
      });
    }
    return undefined;
  } finally {
    task.end();
  }
}

/** The loading task of each file, so removing a file can cancel its import. */
const taskOfFile = new Map<string, string>();

/**
 * Open a file (drop, file picker or test part). The viewer has one active file at a time:
 * the new file replaces whatever is open, cancelling it if it is still loading.
 * If several files arrive at once, the first STEP file (else the first file) opens and a notice says so.
 */
export function openFiles(files: Iterable<File>, deps: BootDeps): Promise<void> {
  const list = [...files];
  if (list.length === 0) return Promise.resolve();
  const file = list.find((f) => /\.(step|stp)$/i.test(f.name)) ?? list[0];
  if (list.length > 1) {
    deps.store.dispatch({
      type: 'notice/shown',
      notice: { id: 'one-file', level: 'info', text: `One file at a time: opened "${file.name}" and ignored ${list.length - 1} other${list.length > 2 ? 's' : ''}.`, ttlMs: 8000 },
    });
  }
  for (const f of deps.store.getState().manifest.files) removeFile(f.id, deps.store);
  // A file opened by hand: the page is no longer the shared link, and the user is the author.
  clearPackageFragment();
  deps.store.dispatch({ type: 'mode/set', mode: 'author' });
  deps.store.dispatch({ type: 'view/open', view: null });
  return openOneFile(file, deps);
}

/** Drop a package from the address bar, so a reload doesn't reopen it over the user's own file. */
function clearPackageFragment(): void {
  if (typeof location === 'undefined' || typeof history === 'undefined') return;
  if (/^#\d+\./.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}

async function openOneFile(file: File, { store, importers }: BootDeps, afterAdded?: () => void): Promise<void> {
  const id = nextFileId();
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  } catch {
    store.dispatch({
      type: 'notice/shown',
      notice: { id: `read-${id}`, level: 'error', text: `Couldn't read "${file.name}". Folders can't be opened; pick a file.` },
    });
    return;
  }
  const importer = importers.find(file.name, head);
  if (!importer) {
    store.dispatch({
      type: 'notice/shown',
      notice: { id: `noimp-${id}`, level: 'error', text: `No importer can open "${file.name}".` },
    });
    return;
  }

  fileContent.set(id, file);
  store.dispatch({ type: 'file/added', file: { id, name: file.name, type: importer.type, bytes: file.size } });
  afterAdded?.();

  const task = startTask(store, file.name);
  taskOfFile.set(id, task.id);
  try {
    const result = await importer.load(file, file.name, { onProgress: task.progress, signal: task.signal });
    if (result.model !== undefined) modelContent.set(id, result.model);
    const info = result.displayUnits ? { ...result.info, displayUnits: result.displayUnits } : result.info;
    store.dispatch({ type: 'file/loaded', id, info });
  } catch (err) {
    if (isCancelled(err)) {
      store.dispatch({ type: 'file/cancelled', id });
    } else {
      const message = err instanceof Error ? err.message : String(err);
      store.dispatch({ type: 'file/failed', id, error: message });
      store.dispatch({
        type: 'notice/shown',
        // The error also stays in the file list, so the notice closes itself.
        notice: { id: `fail-${id}`, level: 'error', text: `Couldn't open "${file.name}": ${message}`, ttlMs: 8000 },
      });
    }
  } finally {
    taskOfFile.delete(id);
    task.end();
  }
}

/** Close a file: cancels its import if it is still loading. The demo box shows when no file is open. */
export function removeFile(id: string, store: Store): void {
  const t = taskOfFile.get(id);
  if (t) cancelTask(t);
  fileContent.delete(id);
  modelContent.delete(id);
  store.dispatch({ type: 'file/removed', id });
}

/**
 * Called once at startup, and again when the address bar's fragment changes (a link pasted into
 * an open tab). A fragment that isn't a package ("#section") is ignored.
 */
export async function boot(deps: BootDeps, loc: Location = location, doc: Document = document): Promise<void> {
  const source = detectSource(loc.hash, doc.getElementById('pkg')?.textContent);
  if (source.kind === 'none') return;
  if (source.kind === 'fragment' && !/^\d+\./.test(source.text)) return;
  await openPackage(source.text, deps);
}
