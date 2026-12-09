/**
 * ui: panels, sheets and dialogs. Components only read the store and dispatch actions
 * (or call boot), never reach into other modules' internals.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { cancelTask } from '../store/tasks';
import type { Task } from '../store/state';
import { openFiles, removeFile } from '../boot/boot';
import type { ImporterRegistry } from '../importers/registry';
import { Viewer, webgl2Available } from '../viewer/viewer';
import type { PerfMonitor } from '../perf/longTasks';
import { DETECTED_LABEL, formatBytes, formatExactBytes, percent } from './format';

/** Show the loading animation only for operations that last longer than this. */
const LOADING_DELAY_MS = 150;

export function App({ importers, perf }: { importers: ImporterRegistry; perf: PerfMonitor | null }) {
  const viewerRef = useRef<Viewer | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const add = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    void openFiles(Array.from(files), { store, importers });
    setSheetOpen(true);
  };

  return (
    <div class="app">
      <TopBar />
      <main class="main">
        <section class="viewport" aria-label="3D viewer">
          <ViewerPane viewerRef={viewerRef} />
          <LoadingIndicator />
          <div class="toolbar" role="toolbar" aria-label="View">
            <button type="button" class="btn primary" onClick={() => fileInput.current?.click()} data-testid="open-files">
              <Icon d="M12 16V4m0 0-5 5m5-5 5 5M5 20h14" /> Open files
            </button>
            <button type="button" class="btn" onClick={() => viewerRef.current?.fit()} data-testid="fit-view" title="Fit to view">
              <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /> Fit
            </button>
            <button type="button" class="btn" onClick={() => viewerRef.current?.resetView()} data-testid="reset-view" title="Reset to iso view">
              <Icon d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 0v9m0 0 8-4.5M12 12l-8-4.5" /> Iso
            </button>
          </div>
        </section>
        <FilesPanel open={sheetOpen} onToggle={() => setSheetOpen((o) => !o)} />
      </main>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const input = e.currentTarget;
          add(input.files);
          input.value = '';
        }}
      />
      <DropZone onFiles={add} />
      <Notices />
      {perf && <PerfBadge perf={perf} />}
    </div>
  );
}

function TopBar() {
  const title = useStore((s) => s.manifest.title);
  const units = useStore((s) => s.sessionUnits.display);
  return (
    <header class="topbar">
      <div class="brand" aria-label="CAD Share Viewer">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 0v10m0 0 9-5m-9 5-9-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
        </svg>
        <span class="brand-name">CAD Share Viewer</span>
      </div>
      <div class="doc-title" data-testid="doc-title" title={title}>
        {title}
      </div>
      <div class="units-badge" data-testid="units-badge" title="Display units for this session">
        {units}
      </div>
    </header>
  );
}

function ViewerPane({ viewerRef }: { viewerRef: { current: Viewer | null } }) {
  const host = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!host.current) return;
    if (!webgl2Available()) {
      setProblem('This browser has no WebGL2, which the 3D view needs. Try a current Chrome, Edge, Firefox or Safari.');
      return;
    }
    const v = new Viewer(host.current, {
      onContextLost: () => setProblem('The graphics context was lost. Reload the page to restore the 3D view.'),
    });
    v.showDemo();
    viewerRef.current = v;
    (globalThis as { __csvViewer?: Viewer }).__csvViewer = v;
    return () => {
      v.dispose();
      viewerRef.current = null;
    };
  }, []);
  return (
    <div class="viewer-host" ref={host} data-testid="viewer">
      {problem && (
        <div class="viewer-problem" role="alert">
          {problem}
        </div>
      )}
      {!problem && <div class="demo-label">Demo box · 50 mm cube</div>}
    </div>
  );
}

function LoadingIndicator() {
  const tasks = useStore((s) => s.tasks);
  const [, tick] = useState(0);
  // Re-check visibility after the delay elapses for tasks that haven't reported progress yet.
  useEffect(() => {
    if (tasks.length === 0) return;
    const t = setTimeout(() => tick((n) => n + 1), LOADING_DELAY_MS + 10);
    return () => clearTimeout(t);
  }, [tasks]);
  const now = Date.now();
  const visible = tasks.filter((t) => now - t.startedAt >= LOADING_DELAY_MS);
  if (visible.length === 0) return null;
  const t = visible[0];
  return <LoadingCard task={t} more={visible.length - 1} />;
}

function LoadingCard({ task, more }: { task: Task; more: number }) {
  const p = task.progress;
  const pct = p ? percent(p.done, p.total) : null;
  const stage = p?.stage ?? 'Starting';
  return (
    <div class="loading" role="status" aria-live="polite" data-testid="loading">
      <div class="spinner" aria-hidden="true" />
      <div class="loading-body">
        <div class="loading-line">
          <strong data-testid="loading-stage">{stage}</strong>
          <span class="loading-label" title={task.label}>
            {task.label}
          </span>
          {more > 0 && <span class="loading-more">+{more} more</span>}
        </div>
        <div
          class={`bar ${pct === null ? 'indeterminate' : ''}`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
          aria-label={`${stage} ${task.label}`}
        >
          <div class="bar-fill" style={{ width: pct === null ? '35%' : `${pct}%` }} />
        </div>
        <div class="loading-meta">
          {p && p.total !== null ? `${formatBytes(p.done)} of ${formatBytes(p.total)} · ${pct}%` : 'Working…'}
        </div>
      </div>
      {task.cancellable && (
        <button type="button" class="btn small" onClick={() => cancelTask(task.id)} data-testid="loading-cancel">
          Cancel
        </button>
      )}
    </div>
  );
}

function FilesPanel({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const files = useStore((s) => s.manifest.files);
  const loaded = useStore((s) => s.loaded);
  return (
    <aside class={`panel ${open ? 'open' : ''}`} aria-label="Files">
      <button type="button" class="panel-handle" onClick={onToggle} aria-expanded={open} data-testid="files-toggle">
        <span class="grip" aria-hidden="true" />
        Files ({files.length})
      </button>
      <div class="panel-body">
        <h2 class="panel-title">Files</h2>
        {files.length === 0 ? (
          <p class="empty">
            Drop any file on the page, or use <strong>Open files</strong>. M1 shows each file's name and size; the STEP
            model view arrives in M2.
          </p>
        ) : (
          <ul class="file-list" data-testid="file-list">
            {files.map((f) => {
              const l = loaded[f.id];
              const detected = l?.info?.detected as string | undefined;
              return (
                <li class={`file status-${l?.status ?? 'loading'}`} key={f.id} data-testid="file-item">
                  <div class="file-main">
                    <div class="file-name" data-testid="file-name" title={f.name}>
                      {f.name}
                    </div>
                    <div class="file-size">
                      <span data-testid="file-size">{formatBytes(f.bytes)}</span>
                      <span class="exact" data-testid="file-bytes">
                        {formatExactBytes(f.bytes)}
                      </span>
                    </div>
                    <div class="file-meta">
                      {l?.status === 'loading' && <span>Reading…</span>}
                      {l?.status === 'ready' && (
                        <span data-testid="file-detected">
                          {DETECTED_LABEL[detected ?? 'unknown'] ?? detected} · id {String(l.info?.fingerprint ?? '')}
                        </span>
                      )}
                      {l?.status === 'cancelled' && <span class="warn">Cancelled</span>}
                      {l?.status === 'error' && <span class="err">Error: {l.error}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn icon"
                    aria-label={`Remove ${f.name}`}
                    title="Remove"
                    onClick={() => removeFile(f.id, store)}
                  >
                    <Icon d="M6 6l12 12M18 6 6 18" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p class="build-info" data-testid="build-info">
          Milestone M1 · {__BUILD_TARGET__} build · v{__APP_VERSION__}
        </p>
      </div>
    </aside>
  );
}

function DropZone({ onFiles }: { onFiles: (f: File[]) => void }) {
  const [active, setActive] = useState(false);
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setActive(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // allow drop, and stop the browser from opening the file
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setActive(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setActive(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) onFilesRef.current(files);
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
  if (!active) return null;
  return (
    <div class="dropzone" data-testid="dropzone" aria-hidden="true">
      <div class="dropzone-inner">Drop files to add them</div>
    </div>
  );
}

function Notices() {
  const notices = useStore((s) => s.notices);
  if (notices.length === 0) return null;
  return (
    <div class="notices" aria-live="assertive">
      {notices.map((n) => (
        <div class={`notice ${n.level}`} role={n.level === 'error' ? 'alert' : 'status'} key={n.id} data-testid="notice">
          <span>{n.text}</span>
          <button
            type="button"
            class="btn icon small"
            aria-label="Dismiss"
            onClick={() => store.dispatch({ type: 'notice/dismissed', id: n.id })}
          >
            <Icon d="M6 6l12 12M18 6 6 18" />
          </button>
        </div>
      ))}
    </div>
  );
}

function PerfBadge({ perf }: { perf: PerfMonitor }) {
  const [, tick] = useState(0);
  useEffect(() => perf.subscribe(() => tick((n) => n + 1)), [perf]);
  const n = perf.entries.length;
  const max = n ? Math.round(Math.max(...perf.entries.map((e) => e.duration))) : 0;
  return (
    <button
      type="button"
      class={`perf ${n ? 'bad' : 'ok'}`}
      data-testid="perf-badge"
      title={`Main-thread tasks over 50 ms (${perf.method}). Click to reset.`}
      onClick={() => perf.reset()}
    >
      {n ? `⚠ ${n} long task${n > 1 ? 's' : ''} · max ${max} ms` : '✓ No long tasks'}
    </button>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}
