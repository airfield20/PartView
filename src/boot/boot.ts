/**
 * boot: gets content into the app from wherever it arrives (plan: boot module).
 *
 *   URL fragment (#1.<payload>)   -> openPackage   (decoding arrives in M5)
 *   <script id="pkg"> block        -> openPackage   (HTML export, M7)
 *   dropped / picked files         -> openFiles     (M1)
 *   file URLs, /embed              -> M12, M13
 *
 * openPackage(bytes) stays the single entry point for every package source.
 */
import type { Store } from '../store/store';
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

export class PackageNotSupportedError extends Error {
  constructor() {
    super('This link or file holds a shared package. Opening packages arrives in milestone M5.');
    this.name = 'PackageNotSupportedError';
  }
}

export interface BootDeps {
  store: Store;
  importers: ImporterRegistry;
}

let fileSeq = 0;
const nextFileId = () => `f${fileSeq++}`;

/** Single entry point for package bytes from every source. The codec lands in M5. */
export async function openPackage(_bytes: Uint8Array, _deps: BootDeps): Promise<void> {
  throw new PackageNotSupportedError();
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
  return openOneFile(file, deps);
}

async function openOneFile(file: File, { store, importers }: BootDeps): Promise<void> {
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

/** Called once at startup. */
export async function boot(deps: BootDeps, loc: Location = location, doc: Document = document): Promise<void> {
  const source = detectSource(loc.hash, doc.getElementById('pkg')?.textContent);
  if (source.kind === 'none') return;
  try {
    // Base64url decoding moves into the codec worker in M5; nothing is decoded on the main thread here.
    await openPackage(new Uint8Array(0), deps);
  } catch (err) {
    deps.store.dispatch({
      type: 'notice/shown',
      notice: { id: 'boot', level: 'info', text: err instanceof Error ? err.message : String(err) },
    });
  }
}
