import { useEffect, useRef, useState } from 'preact/hooks';
import { createFolder, deleteFolder, deletePart, editFolder, editPart, fetchPackage, keepVersion, partInfo, partVersions, restoreVersion, type CloudFolder, type CloudPart, type CloudVersion } from '../src/cloud/api';
import { makeCloudPartUrl } from '../src/cloud/config';
import type { Brand } from '../src/branding/brand';
import { brandedCloudFragment, completeCloudFragment } from '../src/cloud/completeExport';
import { copyText } from '../src/share/clipboard';
import { buildHtmlExport, download } from '../src/share/htmlExport';
import { formatBytes } from '../src/ui/format';
import { BrandFields } from './branding';

export const formatDate = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Free files are deleted 90 days after upload. My parts warns about the ones due within a week
 * (owner, 2026-12-15: an in-app warning, no email, since emailing users needs Workers Paid).
 */
export const EXPIRY_WARNING_DAYS = 7;
const DAY = 86_400_000;
export const expiringSoon = (parts: CloudPart[], now = Date.now()) =>
  parts.filter((p) => p.expiresAt && p.expiresAt - now <= EXPIRY_WARNING_DAYS * DAY).sort((a, b) => a.expiresAt! - b.expiresAt!);
/** "today", "tomorrow" or "in 5 days". */
export function untilDeletion(expiresAt: number, now = Date.now()): string {
  const days = Math.ceil((expiresAt - now) / DAY);
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
}
const icons = {
  edit: 'M12 20h9M16 4l4 4M4 20l4-.8L21 6.2 17.8 3 4.8 16Z',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  share: 'm8.7 10.5 6.6-4m-6.6 7 6.6 4',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  newFolder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm9 4v6m-3-3h6',
  newPart: 'm9 2 7 4v8l-7 4-7-4V6Zm0 8 7-4m-7 4L2 6m7 4v8m10-5v8m-4-4h8',
  chevron: 'm9 6 6 6-6 6',
  part: 'm12 3 8 4.5v9l-8 4.5-8-4.5v-9Zm0 9 8-4.5M12 12 4 7.5m8 4.5v9',
};

export function PartsIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={icons[name]} />
      {name === 'share' && <>
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="5" r="3" />
        <circle cx="18" cy="19" r="3" />
      </>}
    </svg>
  );
}

function AccessTag({ visibility }: { visibility: CloudPart['visibility'] }) {
  return <span class={'tag ' + visibility}>{visibility === 'public' ? 'Public' : 'Private'}</span>;
}

export type Editing = { kind: 'folder'; folder?: CloudFolder } | { kind: 'part'; part: CloudPart };

/** The part's link, tagged with its last change so messaging apps fetch a fresh preview after a rename,
 *  a privacy change or a new file (cloud/src/index.ts shareLink). The tag is ignored when it opens. */
function viewerLink(part: CloudPart) {
  return new URL('/p/' + part.id + '?v=' + Math.floor(part.updatedAt / 1000).toString(36), location.origin).href;
}

/** One part as a .ppart.html: the project's branding applied, and it remembers its Cloud link and version. */
async function partExport(part: CloudPart, complete: boolean) {
  // The part's details carry its project's branding, which wins over the part's own (owner).
  const [bytes, info] = await Promise.all([fetchPackage(part.id), partInfo(part.id).catch(() => null)]);
  // The copy remembers its part and version, so it can say when the Cloud has a newer one.
  const cloud = info?.sha ? { url: new URL('/p/' + part.id, location.origin).href, sha: info.sha } : undefined;
  const fragment = complete ? await completeCloudFragment(bytes, viewerLink(part), part.title, info?.brand, cloud) : await brandedCloudFragment(bytes, info?.brand, cloud);
  return buildHtmlExport(fragment, part.title);
}

export async function downloadPartFile(part: CloudPart, complete: boolean) {
  download(await partExport(part, complete));
}

/** Rough size of "Download all parts": each copy carries the offline viewer (about 13 MB) plus its part. */
export const EXPORT_VIEWER_BYTES = 13_300_000;

/**
 * Download all parts (owner, 2026-12-15): every part as a .ppart.html, in a folder per project, zipped.
 * Linked files stay links (as in a part's plain download).
 */
export async function exportAllParts(parts: CloudPart[], folders: CloudFolder[], onProgress: (done: number, total: number) => void, zipName = 'Portable Parts - my parts.zip'): Promise<void> {
  const { zipBlobs } = await import('../src/cloud/zip');
  const folderName = new Map(folders.map((f) => [f.id, f.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Project']));
  const used = new Set<string>();
  const entries: { name: string; blob: Blob }[] = [];
  for (const [i, part] of parts.entries()) {
    onProgress(i, parts.length);
    const file = await partExport(part, false);
    const dir = part.folderId && folderName.get(part.folderId);
    let name = (dir ? dir + '/' : '') + file.name;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = (dir ? dir + '/' : '') + file.name.replace(/\.ppart\.html$/, ` (${n}).ppart.html`);
    used.add(name.toLowerCase());
    entries.push({ name, blob: file.blob });
  }
  onProgress(parts.length, parts.length);
  const zip = await zipBlobs(entries);
  download({ blob: zip, name: zipName });
}

export type PartsSort = 'updated' | 'name' | 'size';

const SORTS: Record<PartsSort, (a: CloudPart, b: CloudPart) => number> = {
  updated: (a, b) => b.updatedAt - a.updatedAt,
  name: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }),
  size: (a, b) => b.bytes - a.bytes,
};

export function PartsTable({ parts, folders, plan, onEdit, query = '', sort = 'updated' }: {
  parts: CloudPart[];
  folders: CloudFolder[];
  plan: 'free' | 'pro';
  onEdit: (editing: Editing) => void;
  /** Search (owner, 2026-12-15): parts whose name, or whose project's name, contains this. */
  query?: string;
  sort?: PartsSort;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [sharing, setSharing] = useState<{ part: CloudPart; visibility: CloudPart['visibility'] } | null>(null);
  const [downloading, setDownloading] = useState('');
  const [downloadError, setDownloadError] = useState('');

  const q = query.trim().toLocaleLowerCase();
  const has = (text: string) => text.toLocaleLowerCase().includes(q);
  const grouped = new Map(folders.map((folder) => [folder.id, [] as CloudPart[]]));
  const folderMatches = new Set(q ? folders.filter((folder) => has(folder.title)).map((folder) => folder.id) : folders.map((folder) => folder.id));
  const unfiled: CloudPart[] = [];
  for (const part of [...parts].sort(SORTS[sort])) {
    const group = part.folderId && grouped.get(part.folderId);
    // A project whose name matches shows all its parts.
    if (q && !has(part.title) && !(group && folderMatches.has(part.folderId!))) continue;
    if (group) group.push(part);
    else unfiled.push(part);
  }
  const shownFolders = q ? folders.filter((folder) => folderMatches.has(folder.id) || grouped.get(folder.id)!.length) : folders;

  function toggle(folderId: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  async function downloadPart(part: CloudPart) {
    setDownloading(part.id);
    setDownloadError('');
    try {
      await downloadPartFile(part, false);
    } catch (err) {
      setDownloadError('Couldn’t download “' + part.title + '”. ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDownloading('');
    }
  }

  function partRow(part: CloudPart, folder?: CloudFolder) {
    const visibility = part.visibility;
    return (
      <tr key={part.id} class={folder ? 'folder-part' : undefined} data-testid="part-row">
        <td class="title">
          <a class="part-title" href={'/p/' + part.id + '?author'}>
            <span class={'part-thumb' + (part.hasThumbnail && !part.encrypted ? ' has-image' : '')} aria-hidden="true">
              {part.hasThumbnail && !part.encrypted
                ? <img src={'/api/parts/' + part.id + '/thumbnail'} alt="" loading="lazy" decoding="async" />
                : <PartsIcon name="part" />}
            </span>
            <span>{part.title}</span>
          </a>
        </td>
        <td>
          <AccessTag visibility={visibility} />
          {part.encrypted && <span class="tag encrypted">Encrypted</span>}
        </td>
        <td class="num" data-label="Size">{formatBytes(part.bytes)}</td>
        <td data-label="Updated">{formatDate(part.updatedAt)}</td>
        {part.expiresAt && part.expiresAt - Date.now() <= EXPIRY_WARNING_DAYS * DAY ? (
          <td data-label="Deleted on" class="expiring" data-testid="expiring-date">{formatDate(part.expiresAt)} <small>({untilDeletion(part.expiresAt)})</small></td>
        ) : (
          <td data-label={part.expiresAt ? 'Deleted on' : 'Kept'}>{part.expiresAt ? formatDate(part.expiresAt) : 'While Pro is active'}</td>
        )}
        <td class="actions">
          <div class="acts">
            <button class="btn icon" type="button" title="Edit part" aria-label={'Edit ' + part.title} onClick={() => onEdit({ kind: 'part', part })}>
              <PartsIcon name="edit" />
            </button>
            <button class="btn icon" type="button" title="Share part" aria-label={'Share ' + part.title} onClick={() => setSharing({ part, visibility })}>
              <PartsIcon name="share" />
            </button>
            <button class="btn icon" type="button" title="Download part" aria-label={'Download ' + part.title} disabled={!!downloading} aria-busy={downloading === part.id} onClick={() => void downloadPart(part)}>
              <PartsIcon name="download" />
            </button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <>
      {downloadError && <p class="error" role="alert">{downloadError}</p>}
      <table class="parts">
        <thead>
          <tr>
            <th>Part</th><th>Access</th><th class="num">Size</th><th>Updated</th><th>{plan === 'pro' ? 'Kept' : 'Deleted on'}</th>
            <th><span class="sr">Actions</span></th>
          </tr>
        </thead>
        {shownFolders.map((folder) => {
          const group = grouped.get(folder.id)!;
          // While searching, projects open to show what matched.
          const expanded = !!q || !collapsed.has(folder.id);
          return (
            <tbody key={folder.id}>
              <tr class="folder-row" data-testid="folder-row">
                <td class="folder-heading" colSpan={6}>
                  <div class="folder-line">
                    <button class="folder-toggle" type="button" aria-expanded={expanded} onClick={() => toggle(folder.id)}>
                      <PartsIcon name="chevron" />
                      <PartsIcon name="folder" />
                      <span class="folder-name">{folder.title}</span>
                      <span class="folder-count">{group.length} {group.length === 1 ? 'part' : 'parts'}</span>
                    </button>
                    {group.some((part) => part.visibility === 'public') && (
                      <span class="tag public">{group.filter((part) => part.visibility === 'public').length} public</span>
                    )}
                    <a class="btn icon" href={makeCloudPartUrl(folder.id)} title="Make a Portable Part in this folder" aria-label={'Make a Portable Part in ' + folder.title}>
                      <PartsIcon name="newPart" />
                    </a>
                    <button class="btn icon" type="button" title="Edit project folder" aria-label={'Edit folder ' + folder.title} onClick={() => onEdit({ kind: 'folder', folder })}>
                      <PartsIcon name="edit" />
                    </button>
                  </div>
                </td>
              </tr>
              {expanded && group.map((part) => partRow(part, folder))}
            </tbody>
          );
        })}
        <tbody>{unfiled.map((part) => partRow(part))}</tbody>
      </table>
      {q && !shownFolders.length && !unfiled.length && <p class="no-match" data-testid="no-match">No parts or projects match “{query.trim()}”.</p>}
      {sharing && <SharePart {...sharing} onClose={() => setSharing(null)} />}
    </>
  );
}

function SharePart({ part, visibility, onClose }: { part: CloudPart; visibility: CloudPart['visibility']; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const link = viewerLink(part);

  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  async function copy() {
    setStatus('');
    setError('');
    if (await copyText(link)) setStatus('Link copied.');
    else {
      setError('Couldn’t copy automatically. Copy the selected link.');
      linkInput.current?.select();
    }
  }

  async function saveFile() {
    setSaving(true);
    setStatus('');
    setError('');
    try {
      await downloadPartFile(part, true);
      setStatus('Complete file downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} class="entry-dialog upload-card" aria-labelledby="part-share-heading" onCancel={(event) => {
      event.preventDefault();
      if (!saving) onClose();
    }}>
      <h2 id="part-share-heading">Share {part.title}</h2>
      <label>
        Viewer link
        <input ref={linkInput} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
        <small>{visibility === 'private' ? 'Only you can open this private link. Anyone with the complete file can open it.' : 'Anyone with the link or complete file can open the part.'}</small>
      </label>
      {status && <p class="flash" role="status">{status}</p>}
      {error && <p class="error" role="alert">{error}</p>}
      <div class="card-actions">
        <button class="btn" type="button" disabled={saving} onClick={onClose}>Close</button>
        <button class="btn" type="button" disabled={saving} onClick={() => void copy()}>Copy link</button>
        <button class="btn primary" type="button" disabled={saving} onClick={() => void saveFile()}>{saving ? 'Preparing…' : 'Complete file'}</button>
      </div>
    </dialog>
  );
}

export function FolderPicker({ folders, value, onChange, disabled }: {
  folders: CloudFolder[];
  value: string;
  onChange: (folderId: string) => void;
  disabled: boolean;
}) {
  return (
    <label>
      Project folder
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)}>
        <option value="">No folder</option>
        {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}
      </select>
    </label>
  );
}

export function EntryEditor({ editing, folders, accountBrand, onClose, onSaved }: {
  editing: Editing;
  folders: CloudFolder[];
  accountBrand: Brand | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const entry = editing.kind === 'part' ? editing.part : editing.folder;
  const [title, setTitle] = useState(entry?.title ?? '');
  const [visibility, setVisibility] = useState(editing.kind === 'part' ? editing.part.visibility : 'private');
  const [folderId, setFolderId] = useState(editing.kind === 'part' ? editing.part.folderId ?? '' : '');
  const [brand, setBrand] = useState<Brand | null>(editing.kind === 'folder' ? editing.folder?.brand ?? null : null);
  const [brandingBusy, setBrandingBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // 'all-public' / 'all-private': the project's Make all buttons (projects have no privacy of their own).
  const [confirmation, setConfirmation] = useState<'delete' | 'public' | 'private' | 'all-public' | 'all-private' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const heading = editing.kind === 'part' ? 'Edit part' : entry ? 'Edit project folder' : 'New project folder';

  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  useEffect(() => {
    if (confirmation) cancelButton.current?.focus();
  }, [confirmation]);

  function cancelConfirmation() {
    setError('');
    setConfirmation(null);
  }

  function confirmSave() {
    const changedSetting = editing.kind === 'part' && editing.part.visibility !== visibility ? visibility : null;
    if (changedSetting) {
      setError('');
      setConfirmation(changedSetting);
      return;
    }
    void save();
  }

  async function setAll(privacy: CloudPart['visibility']) {
    if (editing.kind !== 'folder' || !editing.folder) return;
    setSaving(true);
    setError('');
    try {
      await editFolder(editing.folder.id, { allParts: privacy });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      if (editing.kind === 'part') await editPart(editing.part.id, { title: title.trim(), visibility, folderId: folderId || null });
      else if (editing.folder) await editFolder(editing.folder.id, { title: title.trim(), brand });
      else await createFolder({ title: title.trim(), brand });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  async function remove() {
    if (!entry) return;
    setSaving(true);
    setError('');
    try {
      if (editing.kind === 'part') await deletePart(entry.id);
      else await deleteFolder(entry.id);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  function confirmationMessage() {
    if (confirmation === 'delete') {
      const label = editing.kind === 'part' ? 'part' : 'folder';
      const detail = editing.kind === 'part'
        ? 'Existing links to this part will stop working.'
        : 'Its parts will move out of the folder and keep their current access.';
      return 'Deleting the ' + label + ' “' + entry?.title + '” is permanent. ' + detail;
    }
    if (confirmation === 'all-public') return `Anyone with a link will be able to view every part in “${entry?.title}”. Parts you add later keep the privacy you choose for them.`;
    if (confirmation === 'all-private') return `Links to the parts in “${entry?.title}” will stop working for other people.`;
    if (confirmation === 'private') return 'Existing links to this part will no longer work for other people.';
    return 'Anyone with the link will be able to view this part.';
  }

  return (
    <dialog ref={dialog} class="entry-dialog upload-card" aria-labelledby="entry-heading" aria-describedby={confirmation ? 'entry-confirmation-message' : undefined} onCancel={(event) => {
      event.preventDefault();
      if (saving || brandingBusy) return;
      if (confirmation) cancelConfirmation();
      else onClose();
    }}>
      {confirmation ? (
        <div class="entry-confirmation">
          <h2 id="entry-heading">Are you sure?</h2>
          <p id="entry-confirmation-message">{confirmationMessage()}</p>
          {error && <p class="error" role="alert">{error}</p>}
          <div class="card-actions">
            <button ref={cancelButton} class="btn" type="button" disabled={saving} onClick={cancelConfirmation}>Cancel</button>
            {confirmation === 'delete'
              ? <button class="btn danger filled" type="button" disabled={saving} onClick={() => void remove()}>{saving ? 'Deleting…' : 'Delete permanently'}</button>
              : confirmation === 'all-public' || confirmation === 'all-private'
                ? <button class="btn primary" type="button" disabled={saving} onClick={() => void setAll(confirmation === 'all-public' ? 'public' : 'private')}>{saving ? 'Saving…' : confirmation === 'all-public' ? 'Make all public' : 'Make all private'}</button>
                : <button class="btn primary" type="button" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : confirmation === 'public' ? 'Make public' : 'Make private'}</button>}
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!saving && !brandingBusy && title.trim()) confirmSave();
        }}>
          <h2 id="entry-heading">{heading}</h2>
          <label>
            Name
            <input value={title} required maxLength={120} disabled={saving} onInput={(event) => setTitle(event.currentTarget.value)} />
          </label>
          {editing.kind === 'part' && folders.length > 0 && <FolderPicker folders={folders} value={folderId} onChange={setFolderId} disabled={saving} />}
          {editing.kind === 'part' ? (
            <label>
              Privacy
              <select value={visibility} disabled={saving} onChange={(event) => setVisibility(event.currentTarget.value === 'public' ? 'public' : 'private')}>
                <option value="private">Private</option>
                <option value="public">Public</option>
              </select>
              <small>{visibility === 'public' ? 'Anyone with the link can open this part.' : 'Only you can open this part.'}</small>
            </label>
          ) : entry ? (
            <div class="make-all">
              <span>Privacy of every part in this project</span>
              <div class="make-all-buttons">
                <button class="btn" type="button" disabled={saving || brandingBusy} onClick={() => { setError(''); setConfirmation('all-public'); }}>Make all public</button>
                <button class="btn" type="button" disabled={saving || brandingBusy} onClick={() => { setError(''); setConfirmation('all-private'); }}>Make all private</button>
              </div>
              <small>Each part keeps its own privacy. These set them all at once.</small>
            </div>
          ) : null}
          {editing.kind === 'part' && <PartVersions id={editing.part.id} busy={saving} onRestored={onSaved} />}
          {editing.kind === 'folder' && (
            <details class="folder-branding">
              <summary>Project branding</summary>
              <label class="branding-toggle">
                <input type="checkbox" checked={brand !== null} disabled={saving || brandingBusy}
                  onChange={(event) => setBrand(event.currentTarget.checked ? accountBrand ?? {} : null)} />
                Use this folder’s own branding
              </label>
              {brand && <BrandFields brand={brand} onChange={setBrand} busy={saving || brandingBusy} onBusy={setBrandingBusy} />}
            </details>
          )}
          {error && <p class="error" role="alert">{error}</p>}
          <div class="card-actions edit-actions">
            {entry && <button class="btn danger edit-delete" type="button" disabled={saving || brandingBusy} onClick={() => {
              setError('');
              setConfirmation('delete');
            }}>Delete {editing.kind}</button>}
            <button class="btn" type="button" disabled={saving || brandingBusy} onClick={onClose}>Cancel</button>
            <button class="btn primary" type="submit" disabled={saving || brandingBusy || !title.trim()}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/**
 * A part's saved versions (owner, 2026-12-15): Save to Cloud in the viewer adds one under the same link.
 * The free plan keeps the current version only; Pro keeps the last 10, plus versions kept permanently.
 */
function PartVersions({ id, busy, onRestored }: { id: string; busy: boolean; onRestored: () => void }) {
  const [list, setList] = useState<{ keeps: number; versions: CloudVersion[] } | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const load = () => partVersions(id).then(setList, (err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  async function act(task: () => Promise<unknown>, after: () => void) {
    setWorking(true);
    setError('');
    try {
      await task();
      after();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setWorking(false);
    }
  }
  return (
    <details class="folder-branding part-versions" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && !list) void load(); }}>
      <summary>Versions</summary>
      {!list && !error && <p class="hint">Loading…</p>}
      {list && (
        <>
          <ul class="version-list">
            {list.versions.map((v) => (
              <li key={v.n}>
                <span class="version-name">Version {v.n}</span>
                <span class="version-meta">{formatDate(v.createdAt)} · {formatBytes(v.bytes)}</span>
                {v.current
                  ? <span class="tag public">Current</span>
                  : <button class="btn" type="button" disabled={busy || working} onClick={() => void act(() => restoreVersion(id, v.n), onRestored)}>Restore</button>}
                {list.keeps > 1 && (
                  <label class="version-keep">
                    <input type="checkbox" checked={v.kept} disabled={busy || working} onChange={(e) => {
                      const keep = e.currentTarget.checked;
                      void act(() => keepVersion(id, v.n, keep), () => void load());
                    }} />
                    Keep permanently
                  </label>
                )}
              </li>
            ))}
          </ul>
          <small>{list.keeps > 1
            ? `Save to Cloud in the viewer adds a version under the same link. The last ${list.keeps} are kept, plus any you keep permanently.`
            : 'Save to Cloud in the viewer replaces this part under the same link. The free plan keeps the latest version only; Pro keeps the last 10.'}</small>
        </>
      )}
      {error && <p class="error" role="alert">{error}</p>}
    </details>
  );
}
