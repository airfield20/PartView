/**
 * Share panel (spec: Share panel, M5): packs the open part into a package in the codec worker, then
 * lists every way to send it and whether each fits. Copy link (rich hyperlink + URL), Markdown, QR.
 * HTML export (any size) arrives in M7, passwords in M6.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { store, useStore } from '../store/store';
import { fileContent } from '../store/content';
import { shownModelId, type Manifest } from '../store/state';
import { encodeInWorker, type EncodeResult } from '../codec/client';
import { CODEC_NAME, CODEC } from '../codec/header';
import { CHANNELS, fitChannels, preselect, shortfallBytes, tierById, type ChannelId } from '../share/tiers';
import { copyLink, copyText, markdownLink } from '../share/clipboard';
import type { Viewer } from '../viewer/viewer';
import { formatBytes, formatInt } from './format';

/** The page address a link opens: this page, without any fragment. */
export function linkBase(): string {
  return location.href.replace(/#.*$/, '');
}

type Status = { kind: 'packing' } | { kind: 'ready'; result: EncodeResult; raw: number } | { kind: 'error'; message: string };

export function SharePanel({ viewer, onClose }: { viewer: Viewer | null; onClose: () => void }) {
  const title = useStore((s) => s.manifest.title);
  const modelId = useStore(shownModelId);
  const file = useStore((s) => s.manifest.files.find((f) => f.id === modelId));
  const units = useStore((s) => s.sessionUnits);
  const [draft, setDraft] = useState(title);
  const [status, setStatus] = useState<Status>({ kind: 'packing' });
  const [selected, setSelected] = useState<ChannelId | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const run = useRef(0);
  const dialog = useRef<HTMLDivElement>(null);

  // The view is captured once, when the panel opens: what the author sees is what the link opens on.
  const view = useMemo(() => viewer?.savedView() ?? null, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    dialog.current?.querySelector<HTMLElement>('input')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Pack (again) when the title settles.
  useEffect(() => {
    if (!file) return;
    const blob = fileContent.get(file.id);
    if (!blob) return;
    const me = ++run.current;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      setStatus({ kind: 'packing' });
      try {
        const manifest: Manifest = {
          v: 1,
          title: draft.trim() || 'Untitled',
          units: { ...units },
          files: [{ id: file.id, name: file.name, type: file.type, bytes: file.bytes }],
          views: view ? [{ name: 'Saved view', ...view }] : [],
          callouts: [],
          replies: [],
        };
        const bytes = await blob.arrayBuffer();
        const result = await encodeInWorker(manifest, [{ id: file.id, bytes }], { signal: ac.signal });
        if (me !== run.current) return;
        setStatus({ kind: 'ready', result, raw: file.bytes });
        setSelected((s) => s ?? preselect(fitChannels(result.fragment.length + linkBase().length + 1)));
      } catch (err) {
        if (me === run.current && !ac.signal.aborted) setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    }, me === 1 ? 0 : 450);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [draft, file?.id, units.display, units.decimals]);

  const commitTitle = () => store.dispatch({ type: 'title/set', title: draft });
  const url = status.kind === 'ready' ? `${linkBase()}#${status.result.fragment}` : '';
  const fits = status.kind === 'ready' ? fitChannels(url.length) : null;
  const shownTitle = draft.trim() || 'Untitled';
  const flash = (msg: string) => {
    setCopied(msg);
    setTimeout(() => setCopied((m) => (m === msg ? null : m)), 2500);
  };
  const doCopyLink = async () => {
    commitTitle();
    const r = await copyLink(url, shownTitle);
    flash(r === 'rich' ? 'Link copied: pastes as a titled link in email and chat, or as the address elsewhere.' : r === 'plain' ? 'Link copied.' : 'Copy failed: select the link below and copy it.');
  };
  const doCopyMarkdown = async () => {
    commitTitle();
    flash((await copyText(markdownLink(url, shownTitle))) ? 'Markdown link copied.' : 'Copy failed.');
  };

  return (
    <div class="share-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="share-panel" role="dialog" aria-modal="true" aria-labelledby="share-heading" ref={dialog} data-testid="share-panel">
        <div class="share-head">
          <h2 id="share-heading">Share</h2>
          <button type="button" class="btn icon small" aria-label="Close" onClick={onClose} data-testid="share-close">
            ×
          </button>
        </div>
        {!file ? (
          <p class="share-empty" data-testid="share-empty">
            Open a STEP file to share it. The demo box can't be shared.
          </p>
        ) : (
          <>
            <label class="share-title">
              <span>Link title</span>
              <input
                type="text"
                value={draft}
                maxLength={120}
                onInput={(e) => setDraft(e.currentTarget.value)}
                onBlur={commitTitle}
                data-testid="share-title"
              />
            </label>
            <p class="share-note">
              Opens in <strong>{units.display}</strong> with {units.decimals} decimals, on the current view. Anyone with the link can open the part; password
              protection arrives in M6.
            </p>

            {status.kind === 'packing' && (
              <div class="share-status" role="status" data-testid="share-packing">
                <div class="spinner" aria-hidden="true" /> Packing…
              </div>
            )}
            {status.kind === 'error' && (
              <div class="share-status err" role="alert" data-testid="share-error">
                Couldn't pack the part: {status.message}
              </div>
            )}
            {status.kind === 'ready' && fits && (
              <>
                <div class="share-summary" data-testid="share-summary">
                  Package <strong>{formatBytes(status.result.packageBytes)}</strong> from {formatBytes(status.raw)} ({CODEC_NAME[CODEC.brotli]}) · link{' '}
                  <strong data-testid="share-chars">{formatInt(url.length)}</strong> characters
                </div>
                <Breakdown result={status.result} />
                <table class="share-table" data-testid="share-table">
                  <thead>
                    <tr>
                      <th>Send by</th>
                      <th>Limit</th>
                      <th>Fits?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fits.map((f) => (
                      <tr
                        key={f.channel.id}
                        class={`${selected === f.channel.id ? 'on' : ''} ${f.channel.comingIn ? 'soon' : f.fits ? 'fits' : 'nofit'}`}
                        onClick={() => setSelected(f.channel.id)}
                        data-testid={`channel-${f.channel.id}`}
                        data-fits={f.fits ? 'yes' : 'no'}
                        aria-selected={selected === f.channel.id}
                      >
                        <td>
                          <div class="ch-name">{f.channel.label}</div>
                          <div class="ch-out">{f.channel.output}</div>
                        </td>
                        <td class="ch-limit">{f.limit ? `${formatInt(f.limit)} chars` : 'any size'}</td>
                        <td class="ch-fit">{f.channel.comingIn ? `In ${f.channel.comingIn}` : f.fits ? '✓ fits' : `✗ ${formatInt(f.over)} over`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {selected && <ChannelAction id={selected} url={url} fits={fits.find((f) => f.channel.id === selected)!} onCopyLink={doCopyLink} onCopyMarkdown={doCopyMarkdown} />}
                <div class="share-actions">
                  <button type="button" class="btn primary" onClick={doCopyLink} data-testid="copy-link">
                    Copy link
                  </button>
                  <button type="button" class="btn" onClick={doCopyMarkdown} data-testid="copy-markdown">
                    Copy Markdown
                  </button>
                  <a class="btn" href={url} target="_blank" rel="noopener" data-testid="open-link" onClick={commitTitle}>
                    Open link
                  </a>
                </div>
                {copied && (
                  <div class="share-copied" role="status" data-testid="share-copied">
                    {copied}
                  </div>
                )}
                <textarea class="share-url" readOnly rows={3} value={url} data-testid="share-link" onFocus={(e) => e.currentTarget.select()} aria-label="Link" />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Breakdown({ result }: { result: EncodeResult }) {
  const files = useStore((s) => s.manifest.files);
  const names = Object.fromEntries(files.map((f) => [f.id, f.name]));
  const total = result.breakdown.reduce((s, p) => s + p.bytes, 0) || 1;
  const COLORS = ['#7ee0ff', '#4ea1ff', '#ffb02e', '#3fb950', '#d2a8ff'];
  return (
    <div class="share-breakdown" data-testid="share-breakdown">
      <div class="bar-track">
        {result.breakdown.map((p, i) => (
          <div key={p.id} class="seg" style={{ width: `${(p.bytes / total) * 100}%`, background: COLORS[i % COLORS.length] }} title={`${p.id === '(manifest)' ? 'Contents list' : names[p.id] ?? p.id}: ${formatBytes(p.bytes)}`} />
        ))}
      </div>
      <div class="legend">
        {result.breakdown.map((p, i) => (
          <span key={p.id}>
            <i style={{ background: COLORS[i % COLORS.length] }} />
            {p.id === '(manifest)' ? 'Contents list' : names[p.id] ?? p.id} {formatBytes(p.bytes)}
          </span>
        ))}
      </div>
    </div>
  );
}

function ChannelAction({ id, url, fits, onCopyLink, onCopyMarkdown }: { id: ChannelId; url: string; fits: ReturnType<typeof fitChannels>[number]; onCopyLink: () => void; onCopyMarkdown: () => void }) {
  const ch = CHANNELS.find((c) => c.id === id)!;
  if (ch.comingIn) {
    return (
      <div class="share-action" data-testid="channel-action">
        The HTML file (the whole app with the part inside, any size, works offline) arrives in milestone {ch.comingIn}.
      </div>
    );
  }
  if (!fits.fits) {
    const kb = shortfallBytes(fits.over);
    return (
      <div class="share-action nofit" data-testid="channel-action">
        The link is {formatInt(fits.over)} characters too long for {ch.id === 'qr' ? 'a QR code' : ch.id === 'text' ? 'a text message' : ch.label} ({tierById(ch.tier!).label} tier, {formatInt(fits.limit!)} characters). It would fit
        with a package about {formatBytes(kb)} smaller. Send the HTML file instead (M7), or use a channel that fits.
      </div>
    );
  }
  if (id === 'qr') return <QrCode text={url} />;
  return (
    <div class="share-action" data-testid="channel-action">
      {id === 'web' ? (
        <button type="button" class="btn" onClick={onCopyMarkdown}>
          Copy Markdown link for the page
        </button>
      ) : (
        <button type="button" class="btn" onClick={onCopyLink}>
          {id === 'text' ? 'Copy link for a text message' : `Copy link for ${ch.label}`}
        </button>
      )}
    </div>
  );
}

/** QR code drawn as one SVG path (no inline styles, so the strict CSP is happy). */
function QrCode({ text }: { text: string }) {
  const d = useMemo(() => {
    const qr = qrcode(0, 'L');
    qr.addData(text, 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    let p = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) p += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { n: n + 8, p };
  }, [text]);
  return (
    <div class="share-action qr" data-testid="channel-action">
      <svg viewBox={`0 0 ${d.n} ${d.n}`} width="240" height="240" role="img" aria-label="QR code of the link" data-testid="share-qr" shape-rendering="crispEdges">
        <rect width={d.n} height={d.n} fill="#fff" />
        <path d={d.p} fill="#000" />
      </svg>
      <span>Scan with a phone camera, or print it on the traveler.</span>
    </div>
  );
}
