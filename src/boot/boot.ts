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
import type { Manifest, State } from '../store/state';
import { decodeInWorker } from '../codec/client';
import { fileContent, modelContent } from '../store/content';
import { cancelTask, startTask } from '../store/tasks';
import type { ImporterRegistry } from '../importers/registry';
import { isCancelled } from '../workers/protocol';
import { fingerprint, linkOk, nameOfLink } from '../share/fingerprint';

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
export async function openPackage(text: string, deps: BootDeps, { mode = 'view', title }: { mode?: State['mode']; title?: string } = {}): Promise<void> {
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
  const manifest = title ? { ...decoded.manifest, title } : decoded.manifest;
  await openDecoded(manifest, new Map(decoded.files.map((f) => [f.id, new Uint8Array(f.bytes)])), deps, mode);
}

/** Show a decoded package: its settings first, then its model through the normal file path. */
async function openDecoded(manifest: Manifest, bytes: Map<string, Uint8Array>, deps: BootDeps, mode: State['mode']): Promise<void> {
  const { store } = deps;
  for (const f of store.getState().manifest.files) removeFile(f.id, store);
  store.dispatch({ type: 'part/source', source: 'package' });
  store.dispatch({ type: 'mode/set', mode });
  // The package opens in the author's units; the viewer can still switch them for this viewing.
  store.dispatch({ type: 'units/session', units: manifest.units, byUser: true });
  // M5 packages kept their opening view as views[0] ("Saved view"); M8 packages have `start` and named views.
  const start = manifest.start ?? manifest.views?.[0];
  const views = manifest.start ? manifest.views ?? [] : (manifest.views ?? []).filter((v) => v.name !== 'Saved view');
  // The author's icon, title and theme come with the part (none: the Portable Parts defaults).
  store.dispatch({ type: 'brand/set', brand: manifest.brand });
  store.dispatch({ type: 'origin/set', origin: manifest.origin });
  store.dispatch({ type: 'manifest/extras', views, start, callouts: manifest.callouts ?? [], notepad: manifest.notepad ?? '', replies: manifest.replies ?? [] });
  store.dispatch({ type: 'view/open', view: start ?? null });
  // The author chose model only: the part opens with just the model, its zero and the view cube.
  store.dispatch({ type: 'manifest/showcase', on: !!manifest.showcase });
  store.dispatch({ type: 'showcase/set', on: mode === 'view' && !!manifest.showcase });
  // On a phone the notes box would cover half the part: it starts folded ("Notes" opens it).
  if (typeof matchMedia !== 'undefined' && matchMedia('(max-width: 760px)').matches) store.dispatch({ type: 'callout/ui', ui: { notepad: false } });
  if (manifest.files.length === 0) {
    store.dispatch({ type: 'title/set', title: manifest.title });
    store.dispatch({ type: 'notice/shown', notice: { id: 'package', level: 'info', text: 'The shared package holds no files.' } });
    return;
  }
  // The model first, then the prints. New file ids here; references to the package's ids (the
  // default view, print pins) are mapped across.
  const order = [...manifest.files].sort((a, b) => (a.type === 'step' ? -1 : 0) - (b.type === 'step' ? -1 : 0));
  const idMap = new Map<string, string>();
  const jobs: Promise<void>[] = [];
  let titled = false;
  for (const entry of order) {
    let data = bytes.get(entry.id);
    if (!data && entry.url) data = await fetchLink(entry.url, entry.name, deps);
    if (!data) continue;
    const file = new File([data as BlobPart], entry.name, { type: 'application/octet-stream' });
    // A linked file keeps its link and the fingerprint it had when the file was made; if it no
    // longer matches, its callouts are hidden until the author takes the new file (M13).
    const now = entry.url ? fingerprint(data) : '';
    if (entry.url) linkOf.set(file, { url: entry.url, fp: entry.fp ?? now });
    jobs.push(
      openOneFile(file, deps, (id) => {
        idMap.set(entry.id, id);
        if (entry.url && entry.fp && entry.fp !== now) store.dispatch({ type: 'file/changed', id, fp: now });
        if (!titled) {
          titled = true;
          store.dispatch({ type: 'title/set', title: manifest.title });
        }
      }),
    );
  }
  const remap = () => {
    const dv = manifest.defaultView;
    if (dv && dv !== 'model' && idMap.has(dv)) {
      store.dispatch({ type: 'manifest/defaultView', view: idMap.get(dv), split: manifest.defaultSplit });
      store.dispatch({ type: 'workspace/tab', tab: idMap.get(dv)! });
      // Side by side with the 3D model, when the author chose it and there is a model.
      if (manifest.defaultSplit && manifest.files.some((f) => f.type === 'step')) store.dispatch({ type: 'workspace/split', split: true });
    } else if (dv === 'model') store.dispatch({ type: 'manifest/defaultView', view: 'model' });
    else if (!manifest.files.some((f) => f.type === 'step')) {
      const first = order.find((f) => idMap.has(f.id));
      if (first) store.dispatch({ type: 'workspace/tab', tab: idMap.get(first.id)! });
    }
    remapPins(store, idMap);
  };
  // All ids are known once every file has been added: wait for that, not for the imports.
  // (A linked file that couldn't be loaded has no job: its notice says so.)
  await waitFor(() => idMap.size >= jobs.length, 5000);
  remap();
  await Promise.all(jobs);
}

/** Wait until a condition holds (checked each tick), or the time runs out. */
async function waitFor(cond: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

/** Point callouts pinned to prints at the files' new ids (M9). */
function remapPins(store: BootDeps['store'], idMap: Map<string, string>): void {
  for (const c of store.getState().manifest.callouts ?? []) {
    const pin = c.pin;
    if (pin && idMap.has(pin.file)) store.dispatch({ type: 'callout/update', id: c.id, patch: { pin: { ...pin, file: idMap.get(pin.file)! } } });
  }
}

/**
 * A linked file (M13): load it from its exact link. Relative links resolve next to this page.
 * Always asks the server for its current copy (no stale cache), with progress. On failure it says
 * so and returns nothing.
 */
export async function fetchLink(link: string, label: string, { store }: Pick<BootDeps, 'store'>): Promise<Uint8Array | undefined> {
  const task = startTask(store, label);
  try {
    task.progress({ stage: 'Downloading', done: 0, total: null });
    let res: Response;
    try {
      res = await fetch(link, { signal: task.signal, cache: 'no-cache' });
    } catch (err) {
      if (task.signal.aborted) throw err;
      throw new Error("the server couldn't be reached, or doesn't allow this page to load it");
    }
    if (!res.ok) throw new Error(res.status === 404 ? 'not found (HTTP 404)' : `the server answered HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || null;
    if (!res.body) return new Uint8Array(await res.arrayBuffer());
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let done = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      chunks.push(r.value);
      done += r.value.length;
      task.progress({ stage: 'Downloading', done, total: total && total >= done ? total : null });
    }
    const out = new Uint8Array(done);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  } catch (err) {
    if (!isCancelled(err) && !task.signal.aborted) {
      store.dispatch({
        type: 'notice/shown',
        notice: { id: `dl-${label}`, level: 'error', text: `Couldn't load "${label}" from ${link}: ${err instanceof Error ? err.message : String(err)}.` },
      });
    }
    return undefined;
  } finally {
    task.end();
  }
}

/** Files that came from a link: their link and fingerprint go into the manifest with them. */
const linkOf = new WeakMap<File, { url: string; fp: string }>();

/**
 * Add a file by its exact link (M13, Author mode). It opens like a picked file (a STEP starts a new
 * part, a print joins it), but stays linked: shares point at the link instead of packing the file.
 */
export async function addByUrl(link: string, deps: BootDeps): Promise<boolean> {
  return openLinks([link], deps);
}

/**
 * Open files from their exact links, together (a part and its prints), as linked files. Each one
 * that can't be loaded says so; the others still open. True when all of them loaded.
 */
export async function openLinks(links: string[], deps: BootDeps): Promise<boolean> {
  const bad = links.find((l) => !linkOk(l));
  if (bad !== undefined) {
    deps.store.dispatch({ type: 'notice/shown', notice: { id: 'link-bad', level: 'error', text: `"${bad}" isn't a web address Portable Parts can load.`, ttlMs: 8000 } });
    return false;
  }
  const files: File[] = [];
  for (const link of links) {
    const name = nameOfLink(link);
    const data = await fetchLink(link, name, deps);
    if (!data) continue;
    const file = new File([data as BlobPart], name, { type: 'application/octet-stream' });
    linkOf.set(file, { url: link, fp: fingerprint(data) });
    files.push(file);
  }
  if (files.length) await openFiles(files, deps);
  return files.length === links.length;
}

/** The loading task of each file, so removing a file can cancel its import. */
const taskOfFile = new Map<string, string>();

const isStepName = (n: string) => /\.(step|stp)$/i.test(n);
const isPrintName = (n: string) => /\.(pdf|dxf|png|jpe?g|webp|gif|svg)$|\.drawing\.json$/i.test(n);

/**
 * Open files (drop, file picker or test part). One part at a time (M9): a part is one STEP model
 * plus its prints (PDF, DXF, images), or prints alone.
 *   - A STEP file starts a new part: it replaces everything open (cancelling what's still loading).
 *   - Prints join the part that's open (or start one with no model).
 *   - Any other file replaces the part, as before (it's listed with its size).
 * Several STEP files at once: the first opens and a notice says the rest were ignored.
 */
export function openFiles(files: Iterable<File>, deps: BootDeps): Promise<void> {
  const list = [...files];
  if (list.length === 0) return Promise.resolve();
  const steps = list.filter((f) => isStepName(f.name));
  const prints = list.filter((f) => isPrintName(f.name));
  const others = list.filter((f) => !isStepName(f.name) && !isPrintName(f.name));
  const model = steps[0] ?? (prints.length === 0 ? others[0] : undefined);
  const ignored = list.length - (model ? 1 : 0) - prints.length;
  if (ignored > 0) {
    deps.store.dispatch({
      type: 'notice/shown',
      notice: {
        id: 'one-file',
        level: 'info',
        text: `One part at a time: opened ${model ? `"${model.name}"` : 'the prints'}${prints.length && model ? ` with ${prints.length} print${prints.length > 1 ? 's' : ''}` : ''} and ignored ${ignored} other file${ignored > 1 ? 's' : ''}.`,
        ttlMs: 8000,
      },
    });
  }
  // Files opened by hand: the page is no longer the shared link, and the user is the author.
  clearPackageFragment();
  if (model || deps.store.getState().manifest.files.length === 0) {
    deps.store.dispatch({ type: 'part/source', source: 'files' });
  }
  deps.store.dispatch({ type: 'mode/set', mode: 'author' });
  const jobs: Promise<void>[] = [];
  if (model) {
    for (const f of deps.store.getState().manifest.files) removeFile(f.id, deps.store);
    deps.store.dispatch({ type: 'view/open', view: null });
    deps.store.dispatch({ type: 'workspace/tab', tab: 'model' });
    jobs.push(openOneFile(model, deps));
  }
  prints.forEach((p, i) =>
    jobs.push(
      openOneFile(p, deps, (id) => {
        // Show the first new print, unless a model came with it.
        if (i === 0 && !model) deps.store.dispatch({ type: 'workspace/tab', tab: id });
      }),
    ),
  );
  return Promise.all(jobs).then(() => undefined);
}

/** Drop a package from the address bar, so a reload doesn't reopen it over the user's own file. */
function clearPackageFragment(): void {
  if (typeof location === 'undefined' || typeof history === 'undefined') return;
  if (/^#\d+\./.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}

async function openOneFile(file: File, { store, importers }: BootDeps, afterAdded?: (id: string) => void): Promise<void> {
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
  const link = linkOf.get(file);
  store.dispatch({ type: 'file/added', file: { id, name: file.name, type: importer.type, bytes: file.size, ...(link ? { url: link.url, fp: link.fp } : {}) } });
  afterAdded?.(id);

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
