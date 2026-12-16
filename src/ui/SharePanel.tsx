/**
 * Share panel (spec: Share panel, M5; layout per user QA 2026-12-10): packs the open part into a
 * package in the codec worker, then offers a grid of ways to send it, each saying whether the link
 * fits: Teams or Slack (recommended), HTML file (any size, M7; recommended when the link is too
 * long), Email, Embed in a web page (an iframe of the embed view, M12); and a separate "Share with an AI assistant" (Markdown).
 * Passwords (M6) are postponed until after M11.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { fileContent } from '../store/content';
import { type Manifest } from '../store/state';
import { encodeInWorker, type EncodeResult } from '../codec/client';
import { CODEC_NAME, CODEC } from '../codec/header';
import { AI_CHANNEL, fitChannel, fitChannels, preselect, shortfallBytes, type Channel, type ChannelFit } from '../share/tiers';
import { copyLink, copyText, markdownLink } from '../share/clipboard';
import { embedCode, embedSrc } from '../share/embed';
import { buildHtmlExport, download } from '../share/htmlExport';
import { buildWebExport } from '../share/webExport';
import type { Viewer } from '../viewer/viewer';
import { formatBytes, formatInt } from './format';
import { CloudAdvert } from './Cloud';
import { cloudDraft, onCloudSite } from '../cloud/config';

/** A new share carries its own package, independent of the saved Cloud part. */
export function linkBase(): string {
  if (onCloudSite()) return `${location.origin}/viewer`;
  const url = new URL(location.href);
  url.hash = '';
  if (cloudDraft()) {
    url.searchParams.delete('cloud-new');
    url.searchParams.delete('folder');
  }
  return url.href;
}

type Status = { kind: 'packing' } | { kind: 'ready'; result: EncodeResult; raw: number } | { kind: 'error'; message: string };

export function SharePanel({ viewer, onClose }: { viewer: Viewer | null; onClose: () => void }) {
  const title = useStore((s) => s.manifest.title);
  // The whole part: the model and its prints (M9), or prints alone.
  const allFiles = useStore((s) => s.manifest.files);
  const loaded = useStore((s) => s.loaded);
  const parts = allFiles.filter((f) => fileContent.get(f.id) && loaded[f.id]?.status !== 'error');
  const partKey = parts.map((f) => f.id).join(',');
  const defaultView = useStore((s) => s.manifest.defaultView);
  const defaultSplit = useStore((s) => s.manifest.defaultSplit);
  const showcase = useStore((s) => !!s.manifest.showcase);
  const brand = useStore((s) => s.manifest.brand);
  const origin = useStore((s) => s.manifest.origin);
  const file = parts[0];
  const units = useStore((s) => s.sessionUnits);
  const savedViews = useStore((s) => s.manifest.views);
  const callouts = useStore((s) => s.manifest.callouts);
  const notepad = useStore((s) => s.manifest.notepad);
  const extras = { views: savedViews ?? [], callouts: callouts ?? [], notepad: notepad ?? '' };
  // Spec: the link title defaults to the file name and the callout count ("Part 1234 — 3 callouts").
  const [draft, setDraft] = useState(() => {
    const n = store.getState().manifest.callouts?.length ?? 0;
    return n > 0 && !/\bcallouts?\b/i.test(title) ? `${title} — ${n} callout${n === 1 ? '' : 's'}` : title;
  });
  const [status, setStatus] = useState<Status>({ kind: 'packing' });
  // M13: linked files stay links unless the author packs them in.
  const linked = parts.filter((f) => f.url);
  const [pack, setPack] = useState(false);
  const isLink = (f: (typeof parts)[number]) => !!f.url && !pack;
  const [copied, setCopied] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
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
    const me = ++run.current;
    const ac = new AbortController();
    // Hide the previous package while the new title or packing choice settles.
    setStatus({ kind: 'packing' });
    const t = setTimeout(async () => {
      try {
        const manifest: Manifest = {
          v: 1,
          title: draft.trim() || 'Untitled',
          units: { ...units },
          files: parts.map((f) => ({ id: f.id, name: f.name, type: f.type, bytes: f.bytes, ...(isLink(f) ? { url: f.url, ...(f.fp ? { fp: f.fp } : {}) } : {}) })),
          ...(defaultView && parts.some((f) => f.id === defaultView || defaultView === 'model') ? { defaultView, ...(defaultSplit ? { defaultSplit } : {}) } : {}),
          views: extras.views,
          ...(view ? { start: { name: 'Opening view', ...view } } : {}),
          callouts: extras.callouts,
          ...(extras.notepad ? { notepad: extras.notepad } : {}),
          ...(brand ? { brand } : {}),
          ...(origin ? { origin } : {}),
          ...(showcase ? { showcase: true } : {}),
          replies: [],
        };
        const packed = parts.filter((f) => !isLink(f));
        const contents = await Promise.all(packed.map(async (f) => ({ id: f.id, bytes: await fileContent.get(f.id)!.arrayBuffer() })));
        const result = await encodeInWorker(manifest, contents, { signal: ac.signal });
        if (me !== run.current) return;
        setStatus({ kind: 'ready', result, raw: packed.reduce((n, f) => n + f.bytes, 0) });
      } catch (err) {
        if (me === run.current && !ac.signal.aborted) setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    }, me === 1 ? 0 : 450);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [draft, partKey, defaultView, defaultSplit, showcase, brand, origin, units.display, units.decimals, savedViews, callouts, notepad, pack]);

  const commitTitle = () => store.dispatch({ type: 'title/set', title: draft });
  const url = status.kind === 'ready' ? `${linkBase()}#${status.result.fragment}` : '';
  const fits = status.kind === 'ready' ? fitChannels(url.length) : null;
  const shownTitle = draft.trim() || 'Untitled';
  const flash = (msg: string) => {
    setCopied(msg);
    setTimeout(() => setCopied((m) => (m === msg ? null : m)), 4000);
  };
  const isFileUrl = url.startsWith('file:');
  const share = async (ch: Channel) => {
    commitTitle();
    if (ch.copies === 'rich') {
      const r = await copyLink(url, shownTitle);
      flash(
        r === 'failed'
          ? 'Copy failed: select the link below and copy it.'
          : `Link copied for ${ch.label}: paste it into a message.${r === 'plain' ? ' (This browser copied the address only.)' : ''}`,
      );
    } else if (ch.copies === 'snippet') {
      // M12: the viewer itself in the page, in its embed view (compact toolbar, Open full screen).
      const code = embedCode(embedSrc(url, status.kind === 'ready' ? status.result.fragment : ''), shownTitle);
      flash((await copyText(code)) ? 'Embed code copied: paste it into your page or blog post where the viewer should appear.' : 'Copy failed.');
    } else if (ch.copies === 'file') {
      if (status.kind !== 'ready' || exporting) return;
      setExporting(true);
      try {
        const small = ch.id === 'small';
        const file = small ? await buildWebExport(status.result.fragment, shownTitle) : await buildHtmlExport(status.result.fragment, shownTitle);
        download(file);
        flash(
          small
            ? `Saved ${file.name} (${formatBytes(file.blob.size)}). It loads its 3D engine and readers from portable.parts, so it needs internet. To keep a copy that opens anywhere later, use HTML file.`
            : linked.length && !pack
            ? `Saved ${file.name} (${formatBytes(file.blob.size)}). It loads ${linked.length === 1 ? 'its linked file' : `its ${linked.length} linked files`} from their links: put it where those links work (for links like "${linked[0].url}", in the same folder as the files on your server).`
            : `Saved ${file.name} (${formatBytes(file.blob.size)}). Attach it to an email or put it on a shared drive: it opens in any browser, even offline.`,
        );
      } catch (err) {
        flash(`Couldn't make the HTML file: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setExporting(false);
      }
    } else if (ch.copies === 'markdown') {
      flash((await copyText(markdownLink(url, shownTitle))) ? 'Markdown link copied: paste it into the assistant.' : 'Copy failed.');
    }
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
              Opens in <strong>{units.display}</strong> with {units.decimals} decimals, on the current view. Anyone with the link or file can open the part.
            </p>
            <div class="pack-choice showcase-choice" data-testid="showcase-choice">
              <label class="pack-toggle">
                <input type="checkbox" checked={showcase} onChange={(e) => store.dispatch({ type: 'manifest/showcase', on: e.currentTarget.checked })} data-testid="share-showcase" />
                <span>Open in model only</span>
              </label>
              <p class="pack-explain">
                {showcase
                  ? 'Ticked: the part opens with just the model, its zero and the view cube. Anyone opening it can press Esc, or tap Exit model only, to get the tools back.'
                  : 'Not ticked: the part opens with the toolbars, callouts and prints, as usual.'}
              </p>
            </div>
            {linked.length > 0 && <PackChoice linked={linked.map((f) => ({ name: f.name, url: f.url!, bytes: f.bytes }))} pack={pack} onPack={setPack} />}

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
                <div class="share-grid" role="group" aria-label="Send by">
                  {fits.map((f) => {
                    // With linked files left as links, the HTML file needs them nearby: not "offline" (M13).
                    const fit = f.channel.id === 'html' && linked.length > 0 && !pack ? { ...f, channel: { ...f.channel, output: 'Small; loads the linked files' } } : f;
                    return <ShareTile key={f.channel.id} fit={fit} recommended={preselect(fits) === f.channel.id} busy={(f.channel.id === 'html' || f.channel.id === 'small') && exporting} onShare={share} />;
                  })}
                </div>
                <AiButton fit={fitChannel(AI_CHANNEL, url.length)} onShare={share} />
                {copied && (
                  <div class="share-copied" role="status" data-testid="share-copied">
                    {copied}
                  </div>
                )}
                {isFileUrl && (
                  <p class="share-warn" data-testid="share-file-url">
                    This copy of the app runs from a file on this computer, so its links are <code>file://</code> addresses. They open only on this computer, and
                    Teams and Slack paste them as plain text, not as titled links. Links from the hosted app are web links that paste as titled links.
                  </p>
                )}
                <div class="share-actions">
                  <a class="btn small-link" href={url} target="_blank" rel="noopener" data-testid="open-link" onClick={commitTitle}>
                    Try the link in a new tab
                  </a>
                </div>
                <textarea class="share-url" readOnly rows={3} value={url} data-testid="share-link" onFocus={(e) => e.currentTarget.select()} aria-label="Link" />
              </>
            )}
          </>
        )}
        <CloudAdvert />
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

const ICONS: Record<string, string> = {
  chat: 'M4 5h16v11H8l-4 4V5Zm4 5h8M8 13h5',
  html: 'M14 3H6v18h12V7l-4-4Zm0 0v4h4M9.5 12.5 7.5 14.5l2 2M14.5 12.5l2 2-2 2',
  small: 'M14 3H6v18h12V7l-4-4Zm0 0v4h4M9 15.5a3 3 0 1 0 6 0 3 3 0 0 0-6 0Zm0 0h6M12 12.5c.9.8 1.3 1.8 1.3 3s-.4 2.2-1.3 3c-.9-.8-1.3-1.8-1.3-3s.4-2.2 1.3-3Z',
  email: 'M3 6h18v12H3V6Zm0 0 9 7 9-7',
  web: 'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0Zm0 0h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z',
  ai: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3ZM18 15l.9 2.1 2.1.9-2.1.9L18 21l-.9-2.1-2.1-.9 2.1-.9L18 15Z',
};

function TileIcon({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d={ICONS[id]} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

/** One way to send: icon, name, and whether the link fits; a click copies what that channel takes. */
function ShareTile({ fit, recommended, busy, onShare }: { fit: ChannelFit; recommended: boolean; busy?: boolean; onShare: (c: Channel) => void }) {
  const ch = fit.channel;
  const soon = !!ch.comingIn;
  const status = busy ? 'Making the file…' : soon ? `${ch.output} · arrives in ${ch.comingIn}` : fit.fits ? ch.output : `Link ${formatInt(fit.over)} characters too long`;
  return (
    <button
      type="button"
      class={`share-tile ${recommended ? 'recommended' : ''} ${soon ? 'soon' : fit.fits ? 'fits' : 'nofit'}`}
      disabled={soon || !fit.fits || busy}
      aria-busy={busy}
      onClick={() => onShare(ch)}
      data-testid={`share-${ch.id}`}
      data-fits={fit.fits ? 'yes' : 'no'}
      data-recommended={recommended ? 'yes' : 'no'}
      title={!fit.fits && !soon ? `Needs a package about ${formatBytes(shortfallBytes(fit.over))} smaller. Use the HTML file instead.` : undefined}
    >
      {recommended && <span class="tile-badge">Recommended</span>}
      <TileIcon id={ch.id} />
      <span class="tile-label">{ch.label}</span>
      <span class="tile-status">{status}</span>
    </button>
  );
}

function AiButton({ fit, onShare }: { fit: ChannelFit; onShare: (c: Channel) => void }) {
  return (
    <button type="button" class="btn share-ai" disabled={!fit.fits} onClick={() => onShare(fit.channel)} data-testid="share-ai" data-fits={fit.fits ? 'yes' : 'no'}>
      <TileIcon id="ai" />
      <span>
        {fit.channel.label}
        <small>{fit.fits ? 'Copies a Markdown link for ChatGPT, Claude, Copilot and others' : `Link ${formatInt(fit.over)} characters too long`}</small>
      </span>
    </button>
  );
}

/**
 * M13: the "Pack linked files inside" choice, with what it does to this share spelled out
 * (user request: explain exactly what the checkbox does and how it affects the share).
 */
function PackChoice({ linked, pack, onPack }: { linked: { name: string; url: string; bytes: number }[]; pack: boolean; onPack: (on: boolean) => void }) {
  const relative = linked.some((f) => !/^[a-z][a-z0-9+.-]*:/i.test(f.url));
  const total = linked.reduce((n, f) => n + f.bytes, 0);
  return (
    <div class="pack-choice" data-testid="pack-choice">
      <label class="pack-toggle">
        <input type="checkbox" checked={pack} onChange={(e) => onPack(e.currentTarget.checked)} data-testid="pack-linked" />
        <span>Pack linked files inside</span>
      </label>
      <ul class="pack-files">
        {linked.map((f) => (
          <li key={f.url}>
            <strong>{f.name}</strong> · linked from <code>{f.url}</code>
          </li>
        ))}
      </ul>
      {pack ? (
        <p class="pack-explain" data-testid="pack-explain">
          <strong>Ticked:</strong> copies of these files ({formatBytes(total)}) go inside this link or HTML file, as they are now. The share works anywhere: by
          email, on another site, offline. It's bigger, and it won't pick up later changes to the files on your server.
        </p>
      ) : (
        <p class="pack-explain" data-testid="pack-explain">
          <strong>Not ticked:</strong> these files stay where they are. This link or HTML file only points to them, so it stays small and always shows the
          current version of each file. It works only where those links can be reached
          {relative ? (
            <>
              : a link like <code>{linked.find((f) => !/^[a-z][a-z0-9+.-]*:/i.test(f.url))!.url}</code> means "next to this Portable Parts page", so the Portable Parts file
              must sit in the same folder on the same server as the files
            </>
          ) : (
            <>, and the server hosting them must allow other sites to load them</>
          )}
          . If a linked file changes later, its callouts are hidden until the author reviews them.
        </p>
      )}
    </div>
  );
}
