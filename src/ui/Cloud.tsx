/**
 * Portable Parts Cloud in the app (owner, 2026-12-14):
 *  - signed in: an "Upload to Cloud" button in the header whenever the open part isn't in the
 *    owner's cloud yet ("In your Cloud" once it is); not hidden in the Share panel;
 *  - not signed in: the Share panel ends with a card about the cloud's free and Pro plans.
 * The app only contacts the cloud from our own sites (cloud/config.ts).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { fileContent, modelContent } from '../store/content';
import type { StepModel } from '../importers/stepModel';
import type { ThumbnailSource } from '../cloud/thumbnail';
import { cloudDraft, cloudOrigin, CLOUD_URL } from '../cloud/config';
import { cloudBranding, me, lookup, uploadPackage, savePartVersion, CloudError, type CloudMe } from '../cloud/api';
import { openCloudPart } from '../cloud/current';
import { manifestJson } from '../codec/codec';
import type { State } from '../store/state';
import { keyOfOpenPart, packOpenPart, fileSizeProblem } from '../cloud/pack';
import { copyText } from '../share/clipboard';
import { viewerRef } from './viewerRef';
import { formatBytes } from './format';

type CloudStatus = { kind: 'off' } | { kind: 'checking' } | { kind: 'signedOut' } | { kind: 'signedIn'; me: CloudMe };

let status: CloudStatus = { kind: cloudOrigin() ? 'checking' : 'off' };
const listeners = new Set<() => void>();
let started = false;

function setStatus(s: CloudStatus) {
  status = s;
  listeners.forEach((l) => l());
}

/** Ask the cloud who's signed in (once per page, again after an upload to refresh storage use). */
export async function refreshCloud(): Promise<void> {
  if (!cloudOrigin()) return setStatus({ kind: 'off' });
  const m = await me();
  setStatus(m ? { kind: 'signedIn', me: m } : { kind: 'signedOut' });
}

export function useCloud(): CloudStatus {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    if (!started) {
      started = true;
      void refreshCloud();
    }
    return () => {
      listeners.delete(l);
    };
  }, []);
  return status;
}

const mb = (n: number) => `${Math.round(n / 1_000_000)} MB`;

/** The open part's thumbnail (model first, then a print), for an upload or a saved version. */
async function thumbnailOf(state: State): Promise<Blob | null> {
  const sources: ThumbnailSource[] = [];
  let model: StepModel | undefined;
  for (const file of state.manifest.files) {
    const data = fileContent.get(file.id);
    if (!data || state.loaded[file.id]?.status === 'error') continue;
    sources.push({ name: file.name, type: file.type, data });
    if (file.type === 'step') model ??= modelContent.get<StepModel>(file.id);
  }
  const { partThumbnail } = await import('../cloud/thumbnail');
  return partThumbnail(sources, model);
}

/** What a save would store, to tell whether there are unsaved edits. */
const signature = (state: State) => manifestJson(state.manifest);

/** Autosave waits this long after the last edit (owner, 2026-12-15). */
const AUTOSAVE_DELAY = 10_000;
/** One editing session per page load: its saves update one version, so history keeps a version per session. */
const SAVE_SESSION = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);

/**
 * Autosave (owner, 2026-12-15): the owner's Cloud part, open in Author mode, saves its edits under the
 * same link 10 seconds after the last edit, and when the tab is hidden. The status shows Unsaved changes,
 * Saving… or Saved; a failed save offers Retry. Leaving with unsaved edits asks first. A project's branding
 * shown over the part isn't saved into it, so moving the part out of the project still brings back its own.
 */
function AutoSave({ id }: { id: string }) {
  const manifest = useStore((s) => s.manifest);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const thumbnailSent = useRef(false);
  const saving = useRef(false);
  // The first fully loaded state is what's stored.
  useEffect(() => {
    if (saved === null) setSaved(signature(store.getState()));
  }, [saved]);
  const dirty = saved !== null && signature(store.getState()) !== saved;

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      let state = store.getState();
      const sent = signature(state);
      const open = openCloudPart();
      if (open?.projectBrand && state.manifest.brand === open.projectBrand) state = { ...state, manifest: { ...state.manifest, brand: open.ownBrand } };
      const packed = await packOpenPart(state, state.manifest.title, viewerRef.current?.savedView() ?? null, null);
      // The thumbnail shows the model or a print, which edits rarely change: once per session is enough.
      const thumbnail = thumbnailSent.current ? null : await thumbnailOf(state);
      await savePartVersion(id, packed.bytes, packed.key, thumbnail, SAVE_SESSION);
      thumbnailSent.current = true;
      setSaved(sent);
      void refreshCloud();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  // Save 10 seconds after the last edit (each edit restarts the wait); after a failure, try again in 30 seconds.
  useEffect(() => {
    if (!dirty || busy) return;
    const t = setTimeout(() => void save(), error ? 30_000 : AUTOSAVE_DELAY);
    return () => clearTimeout(t);
  }, [manifest, dirty, busy, error]);
  // Save at once when the tab is hidden (switching apps on a phone, closing the laptop). Always listening,
  // and reading the store then, so an edit made just before switching away is saved too.
  const savedRef = useRef(saved);
  savedRef.current = saved;
  useEffect(() => {
    const now = () => {
      if (document.visibilityState === 'hidden' && savedRef.current !== null && signature(store.getState()) !== savedRef.current) void save();
    };
    document.addEventListener('visibilitychange', now);
    return () => document.removeEventListener('visibilitychange', now);
  }, []);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  if (error) {
    return (
      <button type="button" class="btn cloud-btn cloud-save-error" onClick={() => void save()} data-testid="cloud-save" title={'Not saved: ' + error}>
        <CloudIcon /> <span class="btn-label">Not saved · Retry</span>
      </button>
    );
  }
  const label = busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved';
  return (
    <span class={'cloud-btn cloud-save-status' + (dirty || busy ? ' pending' : '')} role="status" data-testid="cloud-save"
      title={dirty || busy ? 'Your edits save to this part automatically' : 'All edits are saved to your Cloud'}>
      <CloudIcon done={!dirty && !busy} /> <span class="btn-label">{label}</span>
    </span>
  );
}

/** Header button: Upload to Cloud, or In your Cloud when this part is already there. */
export function CloudButton() {
  const cloud = useCloud();
  const mode = useStore((s) => s.mode);
  const cloudPart = openCloudPart();
  const files = useStore((s) => s.manifest.files);
  const loaded = useStore((s) => s.loaded);
  const ready = files.length > 0 && files.every((f) => loaded[f.id]?.status === 'ready' || loaded[f.id]?.status === 'error') && files.some((f) => loaded[f.id]?.status === 'ready');
  const filesKey = files.map((f) => `${f.id}:${f.bytes}:${loaded[f.id]?.status}`).join('|');
  const [found, setFound] = useState<{ id: string; link: string } | null | 'checking'>('checking');
  const [open, setOpen] = useState(false);
  const signedIn = cloud.kind === 'signedIn';

  useEffect(() => {
    if (!signedIn || !ready) return;
    let alive = true;
    setFound('checking');
    (async () => {
      try {
        const key = await keyOfOpenPart(store.getState());
        const hit = key ? await lookup(key) : null;
        if (alive) setFound(hit);
      } catch {
        if (alive) setFound(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, ready, filesKey]);

  // The dialog stays open after a successful upload (its link is shown there), while the button
  // behind it turns into "In your Cloud".
  const dialog =
    open && signedIn ? (
      <CloudUploadDialog
        me={cloud.me}
        onClose={() => setOpen(false)}
        onDone={(hit) => {
          setFound(hit);
          void refreshCloud();
        }}
      />
    ) : null;
  // The owner's own Cloud part in Author mode saves back to the same link.
  if (signedIn && ready && cloudPart?.mine && mode === 'author') return <AutoSave id={cloudPart.id} />;
  if (!signedIn || !ready || found === 'checking') return dialog;
  if (found) {
    return (
      <>
        <a class="btn cloud-btn in-cloud" href={found.link} target="_blank" rel="noopener" data-testid="cloud-in" title="This part is in your Portable Parts Cloud">
          <CloudIcon done /> <span class="btn-label">In your Cloud</span>
        </a>
        {dialog}
      </>
    );
  }
  return (
    <>
      <button type="button" class="btn cloud-btn" onClick={() => setOpen(true)} data-testid="cloud-upload" title="Save this part to your Portable Parts Cloud">
        <CloudIcon /> <span class="btn-label">Upload to Cloud</span>
      </button>
      {dialog}
    </>
  );
}

function CloudIcon({ done = false }: { done?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.2 4.5 4.5 0 0 0 7 18Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
      <path d={done ? 'm9 13 2 2 4-4' : 'M12 15V10m0 0-2.2 2.2M12 10l2.2 2.2'} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function CloudUploadDialog({ me: user, onClose, onDone }: { me: CloudMe; onClose: () => void; onDone: (hit: { id: string; link: string }) => void }) {
  const manifestTitle = useStore((s) => s.manifest.title);
  const files = useStore((s) => s.manifest.files);
  const [title, setTitle] = useState(manifestTitle === 'Untitled' ? '' : manifestTitle);
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'busy'; stage: string } | { kind: 'error'; message: string } | { kind: 'done'; link: string }>({ kind: 'idle' });
  const [copied, setCopied] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    dialog.current?.querySelector<HTMLElement>('input')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Per-file-type limits of the plan (the cloud checks the total; the app has the files).
  const tooBig = files.filter((f) => fileSizeProblem(f, user.limits));

  const upload = async () => {
    try {
      setState({ kind: 'busy', stage: 'Packing…' });
      const view = viewerRef.current?.savedView() ?? null;
      const current = store.getState();
      const folderId = cloudDraft()?.folderId;
      const defaults = folderId && current.partSource === 'files' && !current.manifest.brand
        ? (await cloudBranding(folderId)).brand
        : user.brand;
      const packed = await packOpenPart(current, title || manifestTitle, view, defaults);
      if (packed.bytes.length > user.maxPart) throw new CloudError(`This part packs to ${formatBytes(packed.bytes.length)}; parts can be up to ${mb(user.maxPart)} on your plan.`, 413);
      if (user.used + packed.bytes.length > user.limit) throw new CloudError(`This part (${formatBytes(packed.bytes.length)}) would pass your ${formatBytes(user.limit)} of storage.`, 413);
      setState({ kind: 'busy', stage: 'Making thumbnail…' });
      const thumbnail = await thumbnailOf(current);
      setState({ kind: 'busy', stage: 'Uploading…' });
      const hit = await uploadPackage(packed.bytes, packed.title, visibility, packed.key, { thumbnail, folderId });
      setState({ kind: 'done', link: hit.link });
      onDone(hit);
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div class="share-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="share-panel cloud-panel" role="dialog" aria-modal="true" aria-labelledby="cloud-heading" ref={dialog} data-testid="cloud-dialog">
        <div class="share-head">
          <h2 id="cloud-heading">Upload to Cloud</h2>
          <button type="button" class="btn icon small" aria-label="Close" onClick={onClose} data-testid="cloud-close">
            ×
          </button>
        </div>
        {state.kind === 'done' ? (
          <div class="cloud-done" data-testid="cloud-done">
            <p>
              <strong>Saved to your cloud.</strong> {visibility === 'public' ? 'Anyone with the link can open it.' : 'Only you can open it, signed in.'}
            </p>
            <div class="cloud-link-row">
              <input type="text" readOnly value={state.link} data-testid="cloud-link" onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                class="btn"
                onClick={async () => {
                  setCopied(await copyText(state.link));
                }}
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <div class="cloud-actions">
              <a class="btn" href={`${cloudOrigin() ?? CLOUD_URL}/`} target="_blank" rel="noopener">
                Open My parts
              </a>
              <button type="button" class="btn primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <label class="share-title">
              <span>Title</span>
              <input type="text" value={title} placeholder={manifestTitle} maxLength={120} onInput={(e) => setTitle(e.currentTarget.value)} data-testid="cloud-title" />
            </label>
            <div class="cloud-access" role="radiogroup" aria-label="Who can open it">
              {(
                [
                  ['private', 'Private', 'Only you, signed in.'],
                  ['public', 'Public', 'Anyone with the link. Kept out of search engines.'],
                ] as const
              ).map(([v, label, note]) => (
                <label key={v} class={`cloud-choice${visibility === v ? ' on' : ''}`}>
                  <input type="radio" name="cloud-access" value={v} checked={visibility === v} onChange={() => setVisibility(v)} data-testid={`cloud-${v}`} />
                  <span>
                    <strong>{label}</strong>
                    <small>{note}</small>
                  </span>
                </label>
              ))}
            </div>
            <p class="cloud-plan">
              {user.plan === 'pro'
                ? `Pro plan: ${formatBytes(user.used)} of ${formatBytes(user.limit)} used. Kept while your plan is active.`
                : `Free plan: ${formatBytes(user.used)} of ${formatBytes(user.limit)} used. Deleted 90 days after upload; Pro keeps files.`}
            </p>
            {tooBig.length > 0 && (
              <p class="share-status err" role="alert" data-testid="cloud-too-big">
                {tooBig.map((f) => `${f.name} is ${formatBytes(f.bytes)}`).join(', ')}: over your plan's limit for that kind of file.
              </p>
            )}
            {state.kind === 'error' && (
              <p class="share-status err" role="alert" data-testid="cloud-error">
                {state.message}
              </p>
            )}
            <div class="cloud-actions">
              <button type="button" class="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="button" class="btn primary" disabled={state.kind === 'busy' || tooBig.length > 0} onClick={() => void upload()} data-testid="cloud-go">
                {state.kind === 'busy' ? state.stage : 'Upload'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The last thing in the Share panel when not signed in: what the cloud offers. */
export function CloudAdvert() {
  const cloud = useCloud();
  if (cloud.kind === 'signedIn' || cloud.kind === 'checking') return null;
  return (
    <aside class="cloud-advert" data-testid="cloud-advert" aria-label="Portable Parts Cloud">
      <div class="cloud-advert-head">
        <CloudIcon />
        <strong>Portable Parts Cloud</strong>
      </div>
      <p>Keep your parts online with a short link, private or public, and update them any time.</p>
      <div class="cloud-plans">
        <div>
          <strong>Free</strong>
          <span>1 GB · files kept 90 days</span>
        </div>
        <div>
          <strong>Pro</strong>
          <span>25 GB · files kept · $3.99 a month or $36 a year</span>
        </div>
      </div>
      <a class="btn" href={`${CLOUD_URL}/login`} target="_blank" rel="noopener" data-testid="cloud-advert-link">
        Sign in or create an account
      </a>
    </aside>
  );
}
