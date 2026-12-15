import { useEffect, useRef, useState } from 'preact/hooks';
import { createFolder, editFolder, editPart, fetchPackage, type CloudFolder, type CloudPart } from '../src/cloud/api';
import { fragmentFor } from '../src/codec/codec';
import { copyText } from '../src/share/clipboard';
import { buildHtmlExport, download } from '../src/share/htmlExport';
import { formatBytes } from '../src/ui/format';

const formatDate = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const icons = {
  edit: 'M12 20h9M16 4l4 4M4 20l4-.8L21 6.2 17.8 3 4.8 16Z',
  download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  share: 'M12 16V3m-4 4 4-4 4 4M8 10H5v11h14V10h-3',
  check: 'm5 12 4 4L19 6',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  chevron: 'm9 6 6 6-6 6',
  part: 'm12 3 8 4.5v9l-8 4.5-8-4.5v-9Zm0 9 8-4.5M12 12 4 7.5m8 4.5v9',
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

function AccessTag({ visibility }: { visibility: CloudFolder['visibility'] }) {
  return <span class={'tag ' + visibility}>{visibility === 'public' ? 'Public' : 'Private'}</span>;
}

export type Editing = { kind: 'folder'; folder?: CloudFolder } | { kind: 'part'; part: CloudPart };

export function PartsTable({ parts, folders, plan, onEdit }: {
  parts: CloudPart[];
  folders: CloudFolder[];
  plan: 'free' | 'pro';
  onEdit: (editing: Editing) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [shareStatus, setShareStatus] = useState<{ id: string; text: string } | null>(null);
  const [downloading, setDownloading] = useState('');
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    if (!shareStatus) return;
    const timeout = window.setTimeout(() => setShareStatus(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [shareStatus]);

  const grouped = new Map(folders.map((folder) => [folder.id, [] as CloudPart[]]));
  const unfiled: CloudPart[] = [];
  for (const part of parts) {
    const group = part.folderId && grouped.get(part.folderId);
    if (group) group.push(part);
    else unfiled.push(part);
  }

  function toggle(folderId: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  async function sharePart(part: CloudPart, visibility: CloudFolder['visibility']) {
    const link = new URL('/p/' + part.id, location.origin).href;
    if (!(await copyText(link))) {
      prompt('Copy this link:', link);
      return;
    }
    setShareStatus({ id: part.id, text: visibility === 'private' ? 'Link copied. Only you can open this private part.' : 'Link copied.' });
  }

  async function downloadPart(part: CloudPart) {
    setDownloading(part.id);
    setDownloadError('');
    try {
      const bytes = await fetchPackage(part.id);
      download(await buildHtmlExport(fragmentFor(bytes), part.title));
    } catch (err) {
      setDownloadError('Couldn’t download “' + part.title + '”. ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDownloading('');
    }
  }

  function partRow(part: CloudPart, folder?: CloudFolder) {
    const visibility = folder?.visibility === 'private' ? 'private' : part.visibility;
    return (
      <tr key={part.id} class={folder ? 'folder-part' : undefined} data-testid="part-row">
        <td class="title">
          <a class="part-title" href={'/p/' + part.id}>
            <span class={'part-thumb' + (part.hasThumbnail && !part.encrypted ? ' has-image' : '')} aria-hidden="true">
              {part.hasThumbnail && !part.encrypted
                ? <img src={'/api/parts/' + part.id + '/thumbnail'} alt="" loading="lazy" decoding="async" />
                : <Icon name="part" />}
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
        <td data-label={part.expiresAt ? 'Deleted on' : 'Kept'}>{part.expiresAt ? formatDate(part.expiresAt) : 'While Pro is active'}</td>
        <td class="actions">
          <div class="acts">
            <button class="btn icon" type="button" title="Edit part" aria-label={'Edit ' + part.title} onClick={() => onEdit({ kind: 'part', part })}>
              <Icon name="edit" />
            </button>
            <button class="btn icon" type="button" title="Share part" aria-label={'Share ' + part.title} onClick={() => void sharePart(part, visibility)}>
              <Icon name={shareStatus?.id === part.id ? 'check' : 'share'} />
            </button>
            <button class="btn icon" type="button" title="Download part" aria-label={'Download ' + part.title} disabled={!!downloading} aria-busy={downloading === part.id} onClick={() => void downloadPart(part)}>
              <Icon name="download" />
            </button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <>
      {shareStatus && <p class="flash" role="status">{shareStatus.text}</p>}
      {downloadError && <p class="error" role="alert">{downloadError}</p>}
      <table class="parts">
        <thead>
          <tr>
            <th>Part</th><th>Access</th><th class="num">Size</th><th>Updated</th><th>{plan === 'pro' ? 'Kept' : 'Deleted on'}</th>
            <th><span class="sr">Actions</span></th>
          </tr>
        </thead>
        {folders.map((folder) => {
          const group = grouped.get(folder.id)!;
          const expanded = !collapsed.has(folder.id);
          return (
            <tbody key={folder.id}>
              <tr class="folder-row" data-testid="folder-row">
                <td class="folder-heading" colSpan={6}>
                  <div class="folder-line">
                    <button class="folder-toggle" type="button" aria-expanded={expanded} onClick={() => toggle(folder.id)}>
                      <Icon name="chevron" />
                      <Icon name="folder" />
                      <span class="folder-name">{folder.title}</span>
                      <span class="folder-count">{group.length} {group.length === 1 ? 'part' : 'parts'}</span>
                    </button>
                    <AccessTag visibility={folder.visibility} />
                    <button class="btn icon" type="button" title="Edit project folder" aria-label={'Edit folder ' + folder.title} onClick={() => onEdit({ kind: 'folder', folder })}>
                      <Icon name="edit" />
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
    </>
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

export function EntryEditor({ editing, folders, onClose, onSaved }: {
  editing: Editing;
  folders: CloudFolder[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const entry = editing.kind === 'part' ? editing.part : editing.folder;
  const [title, setTitle] = useState(entry?.title ?? '');
  const [visibility, setVisibility] = useState(entry?.visibility ?? 'private');
  const [folderId, setFolderId] = useState(editing.kind === 'part' ? editing.part.folderId ?? '' : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = editing.kind === 'part' ? 'Edit part' : entry ? 'Edit project folder' : 'New project folder';

  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  async function save() {
    setSaving(true);
    setError('');
    const settings = { title: title.trim(), visibility };
    try {
      if (editing.kind === 'part') await editPart(editing.part.id, { ...settings, folderId: folderId || null });
      else if (editing.folder) await editFolder(editing.folder.id, settings);
      else await createFolder(settings);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} class="entry-dialog upload-card" aria-labelledby="entry-heading" onCancel={(event) => {
      event.preventDefault();
      if (!saving) onClose();
    }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!saving && title.trim()) void save();
      }}>
        <h2 id="entry-heading">{heading}</h2>
        <label>
          Name
          <input value={title} required maxLength={120} disabled={saving} onInput={(event) => setTitle(event.currentTarget.value)} />
        </label>
        {editing.kind === 'part' && folders.length > 0 && <FolderPicker folders={folders} value={folderId} onChange={setFolderId} disabled={saving} />}
        <label>
          Privacy
          <select value={visibility} disabled={saving} onChange={(event) => setVisibility(event.currentTarget.value === 'public' ? 'public' : 'private')}>
            <option value="private">Private</option>
            <option value="public">Public</option>
          </select>
          {editing.kind === 'folder' ? (
            <small>{visibility === 'private' ? 'Only you can open parts in this folder.' : 'Anyone with a link can open parts set to Public. Private parts stay private.'}</small>
          ) : (
            <small>{folders.find((folder) => folder.id === folderId)?.visibility === 'private'
              ? 'This folder is private. Only you can open parts inside it.'
              : visibility === 'public' ? 'Anyone with the link can open this part.' : 'Only you can open this part.'}</small>
          )}
        </label>
        {error && <p class="error" role="alert">{error}</p>}
        <div class="card-actions">
          <button class="btn" type="button" disabled={saving} onClick={onClose}>Cancel</button>
          <button class="btn primary" type="submit" disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </dialog>
  );
}
