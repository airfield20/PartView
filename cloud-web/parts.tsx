/**
 * Portable Parts Cloud: My parts (plan §7). Static page on Pages; data from /api/*.
 *
 * Upload (owner, 2026-12-14): an Upload button, or drop files anywhere on the page, brings up the
 * upload card. It takes either one .ppart.html file (its package is uploaded) or loose files (a
 * STEP and its prints), which are packed into a Portable Part first. Only package bytes are sent.
 */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import './cloud.css';
import { deletePart, fetchPackage, listParts, me, setVisibility, uploadPackage, type CloudMe, type CloudPart } from '../src/cloud/api';
import { checkLooseFiles, keyOfPackage, packageFromPpartHtml, packLooseFiles } from '../src/cloud/pack';
import { fragmentFor } from '../src/codec/codec';
import { buildHtmlExport, download } from '../src/share/htmlExport';
import { Header } from './shell';

const GB = 1_000_000_000;
function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${Math.round(n / 1000)} KB`;
  if (n < GB) return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)} MB`;
  return `${Number((n / GB).toFixed(2))} GB`;
}
const formatDate = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A .ppart.html (or older .PartView.html) file: any HTML file is read for its package. */
const isPpart = (f: File) => /\.html?$/i.test(f.name);

type Listing = Awaited<ReturnType<typeof listParts>>;

function PartsPage() {
  const [user, setUser] = useState<CloudMe | null>(null);
  const [list, setList] = useState<Listing | null>(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [dropping, setDropping] = useState(false);
  const [pending, setPending] = useState<File[] | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const depth = useRef(0);

  const reload = async () => {
    try {
      setList(await listParts());
      setUser(await me());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void me().then((m) => {
      if (!m) return location.replace('/login?next=/');
      setUser(m);
      void reload();
    });
  }, []);

  // Drop files anywhere on the page to bring up the upload card.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setDropping(true);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const leave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDropping(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDropping(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) setPending(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  if (!user) return <Header />;
  const used = list?.used ?? user.used;
  const limit = list?.limit ?? user.limit;
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const barWidth = used > 0 ? Math.max(1, Math.min(100, (used / limit) * 100)) : 0;

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) setFlash(done);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <Header username={user.username} />
      <main>
        <div class="wrap">
          <div class="heading">
            <h1>My parts</h1>
            <div class="head-actions">
              <button type="button" class="btn primary" onClick={() => picker.current?.click()} data-testid="upload-open">
                Upload
              </button>
              <a class="btn primary" href="https://portable.parts/PortableParts.ppart.html">
                Make a Portable Part
              </a>
            </div>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              accept=".html,.htm,.step,.stp,.pdf,.dxf,.png,.jpg,.jpeg,.webp,.gif"
              data-testid="upload-input"
              onChange={(e) => {
                const files = [...(e.currentTarget.files ?? [])];
                e.currentTarget.value = '';
                if (files.length) setPending(files);
              }}
            />
          </div>
          {flash && (
            <p class="flash" role="status">
              {flash}
            </p>
          )}
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <section class="usage" aria-label="Storage">
            <svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={`${pct}% used`}>
              <rect width="100" height="8" class="track" />
              <rect width={barWidth} height="8" class="fill" />
            </svg>
            <p>
              <strong>{formatBytes(used)}</strong> of {formatBytes(limit)} used ·{' '}
              {user.plan === 'pro'
                ? 'Pro plan: 25 GB, files kept while your plan is active.'
                : 'Free plan: 1 GB, and each file is deleted 90 days after you upload it. Pro keeps files and holds 25 GB, for $3.99 a month or $36 a year.'}
            </p>
          </section>
          {list && list.parts.length > 0 ? (
            <PartsTable parts={list.parts} plan={user.plan} onAct={act} />
          ) : list ? (
            <div class="empty">
              <h2>No parts yet</h2>
              <p>Upload a .ppart.html file, or a STEP model with its prints, and it shows up here with its link. You can also drop files anywhere on this page.</p>
            </div>
          ) : null}
        </div>
      </main>
      <div class={`drop-veil ${dropping ? 'on' : ''}`} aria-hidden="true">
        Drop to upload
      </div>
      {pending && (
        <UploadCard
          files={pending}
          user={user}
          onClose={() => setPending(null)}
          onDone={(title) => {
            setPending(null);
            setFlash(`“${title}” is in your cloud.`);
            void reload();
          }}
        />
      )}
    </>
  );
}

function PartsTable({ parts, plan, onAct }: { parts: CloudPart[]; plan: 'free' | 'pro'; onAct: (fn: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const [copied, setCopied] = useState('');
  const [downloading, setDownloading] = useState('');
  const [downloadError, setDownloadError] = useState('');

  const downloadPart = async (part: CloudPart) => {
    setDownloading(part.id);
    setDownloadError('');
    try {
      const bytes = await fetchPackage(part.id);
      download(await buildHtmlExport(fragmentFor(bytes), part.title));
    } catch (err) {
      setDownloadError(`Couldn't download “${part.title}”. ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDownloading('');
    }
  };

  return (
    <table class="parts">
      {downloadError && <caption class="error" role="alert">{downloadError}</caption>}
      <thead>
        <tr>
          <th>Part</th>
          <th>Access</th>
          <th class="num">Size</th>
          <th>Updated</th>
          <th>{plan === 'pro' ? 'Kept' : 'Deleted on'}</th>
          <th>
            <span class="sr">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {parts.map((p) => {
          const link = `${location.origin}/p/${p.id}`;
          const flip = p.visibility === 'public' ? 'private' : 'public';
          return (
            <tr key={p.id} data-testid="part-row">
              <td class="title">
                <a href={`/p/${p.id}`}>{p.title}</a>
              </td>
              <td>
                <span class={`tag ${p.visibility}`}>{p.visibility === 'public' ? 'Public' : 'Private'}</span>
                {p.encrypted && <span class="tag encrypted">Encrypted</span>}
              </td>
              <td class="num" data-label="Size">
                {formatBytes(p.bytes)}
              </td>
              <td data-label="Updated">{formatDate(p.updatedAt)}</td>
              <td data-label={p.expiresAt ? 'Deleted on' : 'Kept'}>{p.expiresAt ? formatDate(p.expiresAt) : 'While Pro is active'}</td>
              <td class="actions">
                <div class="acts">
                  <button
                    class="btn small"
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(link).catch(() => prompt('Copy this link:', link));
                      setCopied(p.id);
                      setTimeout(() => setCopied(''), 1500);
                    }}
                  >
                    {copied === p.id ? 'Copied' : 'Copy link'}
                  </button>
                  <button class="btn small" type="button" disabled={!!downloading} onClick={() => void downloadPart(p)}>
                    {downloading === p.id ? 'Downloading…' : 'Download'}
                  </button>
                  <button class="btn small" type="button" onClick={() => void onAct(() => setVisibility(p.id, flip))}>
                    Make {flip}
                  </button>
                  <button
                    class="btn small danger"
                    type="button"
                    onClick={() => {
                      if (confirm(`Delete “${p.title}”? Its link stops working straight away.`)) void onAct(() => deletePart(p.id), 'Part deleted.');
                    }}
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function UploadCard({ files, user, onClose, onDone }: { files: File[]; user: CloudMe; onClose: () => void; onDone: (title: string) => void }) {
  const pparts = files.filter(isPpart);
  const loose = files.filter((f) => !isPpart(f));
  const problems: string[] = [];
  if (pparts.length > 1) problems.push('Upload one .ppart.html file at a time.');
  if (pparts.length && loose.length) problems.push('Upload a .ppart.html file on its own, or a STEP model and its prints together.');
  if (!pparts.length) problems.push(...checkLooseFiles(loose, user.limits));
  const single = pparts.length === 1 && loose.length === 0;
  const fallbackTitle = single ? pparts[0].name.replace(/(\.ppart|\.partview)?\.html?$/i, '') : (loose.find((f) => /\.(step|stp)$/i.test(f.name)) ?? loose[0])?.name.replace(/\.[^.]+$/, '') ?? '';

  const [title, setTitle] = useState(fallbackTitle);
  const [visibility, setVis] = useState<'public' | 'private'>('private');
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !stage && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage]);

  const go = async () => {
    setError('');
    try {
      let bytes: Uint8Array;
      let key: string;
      let name = title.trim();
      if (single) {
        setStage('Reading the file…');
        const found = packageFromPpartHtml(await pparts[0].text());
        if (!found) throw new Error(`${pparts[0].name} doesn't contain a Portable Part.`);
        const info = await keyOfPackage(found.bytes, user.limits);
        bytes = found.bytes;
        key = info.key;
        name ||= info.title || found.title || fallbackTitle;
      } else {
        setStage('Packing…');
        const packed = await packLooseFiles(loose, name);
        bytes = packed.bytes;
        key = packed.key;
        name = packed.title;
      }
      if (bytes.length > user.maxPart) throw new Error(`This part is ${formatBytes(bytes.length)} packed; parts can be up to ${formatBytes(user.maxPart)} on your plan.`);
      setStage('Uploading…');
      await uploadPackage(bytes, name, visibility, key);
      onDone(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStage('');
    }
  };

  return (
    <div class="backdrop" onClick={(e) => e.target === e.currentTarget && !stage && onClose()}>
      <div class="upload-card" role="dialog" aria-modal="true" aria-labelledby="upload-heading" data-testid="upload-card">
        <h2 id="upload-heading">{single ? 'Upload a Portable Part' : 'Make a Portable Part and upload it'}</h2>
        <ul class="files">
          {files.map((f) => (
            <li key={f.name}>
              <span>{f.name}</span>
              <small>{formatBytes(f.size)}</small>
            </li>
          ))}
        </ul>
        {problems.length > 0 ? (
          <ul class="problems" role="alert" data-testid="upload-problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : (
          <>
            {!single && <p class="hint">These files are packed into one Portable Part (model and prints together), then uploaded.</p>}
            <label>
              Title
              <input value={title} maxLength={120} onInput={(e) => setTitle(e.currentTarget.value)} data-testid="upload-title" />
            </label>
            <div class="choices" role="radiogroup" aria-label="Who can open it">
              {(
                [
                  ['private', 'Private', 'Only you, signed in.'],
                  ['public', 'Public', 'Anyone with the link. Kept out of search engines.'],
                ] as const
              ).map(([v, label, note]) => (
                <label key={v} class={`choice ${visibility === v ? 'on' : ''}`}>
                  <input type="radio" name="vis" checked={visibility === v} onChange={() => setVis(v)} data-testid={`upload-${v}`} />
                  <span>
                    <strong>{label}</strong>
                    <small>{note}</small>
                  </span>
                </label>
              ))}
            </div>
            {user.plan === 'free' && <p class="hint">Free plan: this part is deleted 90 days after upload.</p>}
          </>
        )}
        {error && (
          <p class="error" role="alert" data-testid="upload-error">
            {error}
          </p>
        )}
        <div class="card-actions">
          <button type="button" class="btn" disabled={!!stage} onClick={onClose}>
            Cancel
          </button>
          {problems.length === 0 && (
            <button type="button" class="btn primary" disabled={!!stage} onClick={() => void go()} data-testid="upload-go">
              {stage || 'Upload'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

render(<PartsPage />, document.getElementById('root')!);
