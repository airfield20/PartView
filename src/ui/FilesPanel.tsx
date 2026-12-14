/**
 * Files (M13): every file of the part, packed in or linked, with Download for each (Author and
 * Machinist View, 2D and 3D): the original file, and pictures of the 3D view and of drawing views
 * as PNG or PDF. In Author mode: Add by URL (the exact link typed, no default), and Use new file
 * for a linked file that changed.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import type { ManifestFile } from '../store/state';
import { fileContent } from '../store/content';
import { formatBytes } from './format';
import { addByUrl } from '../boot/boot';
import { importersRef } from './importersRef';
import { canvasPdf, canvasPng, rasterize, saveBlob } from '../share/exportView';
import { linkOk } from '../share/fingerprint';
import { isPrintType } from '../prints/printImporter';

/** Letters, digits, spaces and . _ - only (file names that survive every save dialog). */
export function safeName(s: string): string {
  return s.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'PartView';
}
const stem = (n: string) => n.replace(/\.drawing\.json$/i, '').replace(/\.[^.]+$/, '');

const KIND: Record<string, string> = { step: '3D model (STEP)', pdf: 'PDF print', dxf: 'DXF print', image: 'Image print', drawing: 'Drawing from the 3D model' };

const frames = (n: number) => new Promise<void>((ok) => { const f = (k: number) => (k <= 0 ? ok() : requestAnimationFrame(() => f(k - 1))); f(n); });

/** Wait for an element to appear (a tab just switched to), up to a few seconds. */
async function waitFor<T>(get: () => T | null | undefined, ms = 8000): Promise<T | null> {
  const end = performance.now() + ms;
  for (;;) {
    const v = get();
    if (v) return v;
    if (performance.now() > end) return null;
    await frames(1);
  }
}

/** A picture of the 3D view (balloons and dimensions included). */
export async function picture3d(): Promise<HTMLCanvasElement | null> {
  const st = store.getState();
  if (!(st.workspace.split || st.workspace.tab === 'model')) store.dispatch({ type: 'workspace/tab', tab: 'model' });
  const host = await waitFor(() => document.querySelector<HTMLElement>('[data-testid=viewer]'));
  if (!host) return null;
  await frames(2);
  return rasterize(host, 2, getComputedStyle(host).backgroundColor);
}

/** A picture of a drawing's sheet, every view drawn. */
export async function pictureDrawing(fileId: string): Promise<HTMLCanvasElement | null> {
  store.dispatch({ type: 'workspace/tab', tab: fileId });
  const sheet = await waitFor(() => {
    const s = document.querySelector<HTMLElement>('.drawing-sheet');
    return s && s.querySelectorAll('.dv-host canvas').length > 0 && s.querySelectorAll('.dv-host canvas').length === s.querySelectorAll('.dv-cell').length ? s : null;
  });
  if (!sheet) return null;
  await frames(3);
  const r = sheet.getBoundingClientRect();
  // At least ~2400 px on the long side, for print.
  return rasterize(sheet, Math.max(2, 2400 / Math.max(r.width, r.height, 1)));
}

/**
 * Opens the Files panel. In the header it's a full-size "Download Files" button (owner request);
 * the empty file card keeps a small one for Add by URL before any file is open.
 */
/** The panel's open state lives outside the buttons: adding the first file swaps the empty card's button for the header's. */
let panelOpen = false;
const panelSubs = new Set<() => void>();
function setPanelOpen(v: boolean) {
  panelOpen = v;
  panelSubs.forEach((f) => f());
}

/** Renders the Files panel while it's open; mounted once, in the header. */
export function FilesPanelHost() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((x) => x + 1);
    panelSubs.add(f);
    return () => {
      panelSubs.delete(f);
    };
  }, []);
  return panelOpen ? <FilesPanel onClose={() => setPanelOpen(false)} /> : null;
}

export function FilesButton({ header = false }: { header?: boolean }) {
  const n = useStore((s) => s.manifest.files.length);
  const mode = useStore((s) => s.mode);
  if (header ? n === 0 : n !== 0 || mode !== 'author') return null;
  const icon = (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M4 6h6l2 2h8v10H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
      <path d="M12 11v5m0 0-2-2m2 2 2-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
  return (
    <>
      {header ? (
        <button type="button" class="btn files-btn" onClick={() => setPanelOpen(true)} data-testid="files-open" title="Download the model and prints" aria-label="Download Files">
          {icon} <span class="btn-label">Download Files</span>
        </button>
      ) : (
        <button type="button" class="btn icon small files-btn" onClick={() => setPanelOpen(true)} data-testid="files-open" title="Files: add by URL" aria-label="Files">
          {icon}
        </button>
      )}
    </>
  );
}

export function FilesPanel({ onClose }: { onClose: () => void }) {
  const files = useStore((s) => s.manifest.files);
  const loaded = useStore((s) => s.loaded);
  const changed = useStore((s) => s.changed);
  const mode = useStore((s) => s.mode);
  const title = useStore((s) => s.manifest.title);
  const [link, setLink] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const add = async () => {
    if (!link || adding) return;
    setAdding(true);
    setMsg(null);
    const ok = await addByUrl(link, { store, importers: importersRef.current! });
    setAdding(false);
    if (ok) {
      setMsg(`Added from ${link}.`);
      setLink('');
    } else setMsg(`Couldn't load ${link}. See the message at the bottom of the page.`);
  };

  const original = (f: ManifestFile) => {
    const blob = fileContent.get(f.id);
    if (blob) saveBlob(blob, f.name);
  };
  const picture = async (f: ManifestFile, kind: 'png' | 'pdf') => {
    setBusy(`${f.id}-${kind}`);
    setMsg(null);
    try {
      const c = f.type === 'drawing' ? await pictureDrawing(f.id) : await picture3d();
      if (!c) throw new Error('the view isn\'t showing yet');
      const name = safeName(`${stem(f.type === 'drawing' ? f.name : title || f.name)} ${f.type === 'drawing' ? 'drawing' : '3D view'}`);
      if (kind === 'png') saveBlob(await canvasPng(c), `${name}.png`);
      else saveBlob(await canvasPdf(c, name), `${name}.pdf`);
      setMsg(`Saved ${name}.${kind}.`);
    } catch (err) {
      setMsg(`Couldn't save the picture: ${err instanceof Error ? err.message : String(err)}.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div class="share-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="share-panel files-panel" role="dialog" aria-modal="true" aria-labelledby="files-heading" ref={dialog} data-testid="files-panel">
        <div class="share-head">
          <h2 id="files-heading">Files</h2>
          <button type="button" class="btn icon small" aria-label="Close" onClick={onClose} data-testid="files-close">
            ×
          </button>
        </div>
        {mode === 'author' && (
          <form
            class="add-url"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <label for="add-url-input">Add by URL</label>
            <div class="add-url-row">
              <input
                id="add-url-input"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellcheck={false}
                placeholder="flange.step  or  https://airfield20.github.io/PartView/test-parts/flange_mm_AP242.step"
                value={link}
                onInput={(e) => setLink(e.currentTarget.value)}
                data-testid="add-url-input"
              />
              <button type="submit" class="btn primary" disabled={!link || adding} data-testid="add-url-button">
                {adding ? 'Loading…' : 'Add'}
              </button>
            </div>
            <p class="add-url-help">
              Type the file's exact link: it's used just as you type it. A name like <code>flange.step</code> or <code>prints/flange.pdf</code> means "next to this
              PartView page on the same server". The file stays linked: shares point to it, so updating it on your server updates every copy.
              {link && !linkOk(link) && <strong class="err"> That isn't a web address PartView can load.</strong>}
            </p>
          </form>
        )}
        {msg && (
          <p class="files-msg" role="status" data-testid="files-msg">
            {msg}
          </p>
        )}
        {files.length === 0 ? (
          <p class="share-empty">No files yet.</p>
        ) : (
          <ul class="files-list">
            {files.map((f) => {
              const l = loaded[f.id];
              const has = !!fileContent.get(f.id);
              return (
                <li key={f.id} class="files-row" data-testid={`file-row-${f.name}`}>
                  <div class="files-name">
                    <strong>{f.name}</strong> <span class="muted">· {KIND[f.type] ?? f.type} · {formatBytes(f.bytes)}</span>
                  </div>
                  <div class="files-where muted" data-testid={`file-where-${f.name}`}>
                    {f.url ? (
                      <>
                        Linked from <code>{f.url}</code>
                      </>
                    ) : (
                      'Packed inside this PartView'
                    )}
                    {l?.status === 'error' && <span class="err"> · couldn't be read: {l.error}</span>}
                  </div>
                  {f.id in changed && (
                    <div class="files-changed" data-testid={`file-changed-${f.name}`}>
                      Changed since this PartView was made: its callouts are hidden.
                      {mode === 'author' && (
                        <button type="button" class="btn small" onClick={() => store.dispatch({ type: 'file/useNew', id: f.id })} data-testid={`file-usenew-${f.name}`}>
                          Use new file
                        </button>
                      )}
                    </div>
                  )}
                  <div class="files-actions">
                    {f.type !== 'drawing' && (
                      <button type="button" class="btn small" disabled={!has} onClick={() => original(f)} data-testid={`file-download-${f.name}`}>
                        Download {f.type === 'step' ? 'STEP' : 'file'}
                      </button>
                    )}
                    {(f.type === 'drawing' || (!isPrintType(f.type) && l?.status === 'ready')) && (
                      <>
                        <button type="button" class="btn small" disabled={!!busy} onClick={() => void picture(f, 'pdf')} data-testid={`file-pdf-${f.name}`}>
                          {busy === `${f.id}-pdf` ? 'Saving…' : `${f.type === 'drawing' ? 'Drawing' : '3D view'} as PDF`}
                        </button>
                        <button type="button" class="btn small" disabled={!!busy} onClick={() => void picture(f, 'png')} data-testid={`file-png-${f.name}`}>
                          {busy === `${f.id}-png` ? 'Saving…' : `${f.type === 'drawing' ? 'Drawing' : '3D view'} as PNG`}
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** M13: linked files that changed since the PartView was made: their callouts are hidden. */
export function ChangedBanner() {
  const changed = useStore((s) => s.changed);
  const files = useStore((s) => s.manifest.files);
  const mode = useStore((s) => s.mode);
  const [gone, setGone] = useState<string[]>([]);
  const list = files.filter((f) => f.id in changed && !gone.includes(f.id));
  if (!list.length) return null;
  return (
    <div class="changed-banner" role="status" data-testid="changed-banner">
      {list.map((f) => (
        <div key={f.id} class="changed-item">
          <span>
            Callouts on <strong>{f.name}</strong> aren't shown because the file has changed since this PartView was made.
            {mode === 'author' ? ' Use new file keeps them, marked Outdated until each is fixed or marked correct.' : ''}
          </span>
          {mode === 'author' && (
            <button type="button" class="btn small" onClick={() => store.dispatch({ type: 'file/useNew', id: f.id })} data-testid="changed-usenew">
              Use new file
            </button>
          )}
          <button type="button" class="btn icon small" aria-label="Dismiss" onClick={() => setGone((g) => [...g, f.id])} data-testid="changed-dismiss">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
