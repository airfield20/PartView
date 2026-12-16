/**
 * ui: panels, sheets and dialogs. Components only read the store and dispatch actions
 * (or call boot), never reach into other modules' internals.
 */
import { newerInCloud } from '../cloud/latest';
import { onCloudSite } from '../cloud/config';
import { cloudTabTitle } from '../cloud/current';
import { WorkspaceTabs } from './PrintPane';
import { PrintArea } from './PrintArea';
import { importersRef } from './importersRef';
import { BrandArea, useBrandEffects } from './BrandSettings';
import { useDeviceEffects } from './device';
import { attachLoupe } from './loupe';
import { keptListeners, keptPoints } from './viewerRef';
import { isPrintType } from '../prints/printImporter';
import { isOn3d } from '../callouts/model';
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { retryNow } from '../web/pieces';
import { cancelTask } from '../store/tasks';
import { activeTab, displayTitle, hasModelFile, shownCallouts, shownModelId, type Task } from '../store/state';
import { modelContent } from '../store/content';
import type { StepModel } from '../importers/stepModel';
import { ViewCube } from './ViewCube';
import { ResultCard, ToolStrip, currentResult } from './MeasurePanel';
import { applyPick, complete, resultFor, toolById, type ToolId } from '../tools/registry';
import { currentGeometry } from '../tools/current';
import { DisplayMenu } from './DisplayMenu';
import { SectionControl, sectionFromPick } from './Section';
import { ChangedBanner, FilesButton, FilesPanelHost } from './FilesPanel';
import { CloudButton } from './Cloud';
import { SharePanel } from './SharePanel';
import { AuthorPanel, CalloutEditor, CalloutStrip, NotepadBox, ViewsMenu, calloutLabel, calloutName } from './Callouts';
import { pickSource, viewerRef as sharedViewerRef } from './viewerRef';
import { addNoteAt, calloutAction, showCallout } from '../callouts/actions';
import { loadSamples, sampleLinks, sampleKey, type SamplePart } from '../boot/samples';
import { openFiles, openLinks, removeFile } from '../boot/boot';
import type { ImporterRegistry } from '../importers/registry';
import { Viewer, webgl2Available } from '../viewer/viewer';
import type { PerfMonitor } from '../perf/longTasks';
import { DETECTED_LABEL, formatBytes, formatInt, formatValue, percent } from './format';
import { fullAppUrl, isEmbedUrl } from '../share/embed';

/** M12: this page is the embed view (?embed): View mode, a compact toolbar, Open full screen. */
const EMBED = isEmbedUrl(location.search);

const UNIT_NAMES: Record<string, string> = {
  mm: 'millimetres',
  cm: 'centimetres',
  m: 'metres',
  um: 'micrometres',
  in: 'inches',
  ft: 'feet',
  unknown: 'unstated units (read as millimetres)',
};

/** Show the loading animation only for operations that last longer than this. */
const LOADING_DELAY_MS = 150;

/**
 * Coordinates are shown from the zero point: the author's (packaged), else the part's box corner
 * at X, Y and Z min (user request: the default zero). The 3D view marks it.
 */
/**
 * Sharp corners stay on the model as kept points (user request: measure other things against them,
 * e.g. with Point to point). The views draw them and snap to them.
 */
function useKeptPoints(): void {
  const m = useStore((s) => s.measure);
  const geo = useStore(currentGeometry);
  const kept = useStore((s) => s.kept);
  useEffect(() => {
    if (!geo) return;
    const r = resultFor(toolById(m.tool as ToolId), geo, m.picks);
    const c = r?.values.find((v) => v.key === 'sharpCorner');
    if (c) store.dispatch({ type: 'kept/add', p: [...(c.v as [number, number, number])], label: 'Sharp corner' });
  }, [m, geo]);
  useEffect(() => {
    keptPoints.current = kept;
    sharedViewerRef.current?.setKeptPoints(kept);
    keptListeners.forEach((l) => l());
  }, [kept]);
}

function useZeroPoint(): void {
  const origin = useStore((s) => s.manifest.origin);
  const geo = useStore(currentGeometry);
  const p = origin?.p ?? (geo ? geo.bbox().min : undefined);
  const key = p ? p.join(',') : '';
  useEffect(() => {
    store.dispatch({ type: 'origin/session', origin: p ? [p[0], p[1], p[2]] : undefined });
    sharedViewerRef.current?.setOrigin(p ?? null);
  }, [key]);
}

/** A copy downloaded from the Cloud says when the Cloud has a newer version (src/cloud/latest.ts). */
function useNewerInCloud() {
  const cloud = useStore((s) => s.manifest.cloud);
  useEffect(() => {
    // On the Cloud's own pages the part is already the latest.
    if (!cloud || onCloudSite()) return;
    const ac = new AbortController();
    void newerInCloud(store.getState().manifest, ac.signal).then((url) => {
      if (url) store.dispatch({ type: 'notice/shown', notice: { id: 'cloud-newer', level: 'info', text: 'This part has a newer version in Portable Parts Cloud.', link: { href: url, label: 'Open the latest' } } });
    });
    return () => ac.abort();
  }, [cloud?.url, cloud?.sha]);
}

export function App({ importers, perf }: { importers: ImporterRegistry; perf: PerfMonitor | null }) {
  const viewerRef = sharedViewerRef;
  const mode = useStore((s) => s.mode);
  const panelOpen = useStore((s) => s.calloutUi.panel && s.mode === 'author');
  // The callout cards show in both modes (user request: in Author mode they were nowhere to be found).
  const hasStrip = useStore((s) => shownCallouts(s).length > 0);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const projection = useStore((s) => s.view.projection);
  const hasColours = useStore((s) => {
    const id = shownModelId(s);
    const c = id ? s.loaded[id]?.info?.colours : undefined;
    return c !== undefined && c !== 'none';
  });
  importersRef.current = importers;
  useBrandEffects();
  useDeviceEffects();
  useNewerInCloud();
  useZeroPoint();
  useKeptPoints();
  const tab = useStore(activeTab);
  const split = useStore((s) => s.workspace.split);
  const hasModel = useStore(hasModelFile);
  // Model only (user request): just the model, the zero marker and the view cube.
  const showcase = useStore((s) => s.showcase);
  const showPrint = tab !== 'model' && !showcase;
  const showModel = !showPrint || (split && hasModel);
  const chrome = !showcase;
  const fileInput = useRef<HTMLInputElement>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const add = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    void openFiles(Array.from(files), { store, importers });
  };

  return (
    <div class={`app${EMBED ? ' embed' : ''}${showcase ? ' showcase' : ''}`}>
      {chrome && (EMBED ? <EmbedBar /> : <TopBar onPick={() => fileInput.current?.click()} onShare={() => setShareOpen(true)} />)}
      {chrome && <WorkspaceTabs />}
      {chrome && <ChangedBanner />}
      <main class={`main${showPrint ? (showModel ? ' split' : ' print-only') : ''}`}>
        <section class={`viewport${panelOpen ? ' panel-open' : ''}${hasStrip ? ' has-strip' : ''}`} aria-label="3D viewer">
          <ViewerPane viewerRef={viewerRef} onViewer={setViewer} />
          <ViewCube viewer={viewer} />
          {showcase && <ShowcaseExit />}
          {chrome && <DisplayMenu hasColours={hasColours} />}
          {chrome && showModel && <ResultCard />}
          {chrome && showModel && mode === 'author' && <AuthorPanel />}
          {chrome && showModel && <CalloutStrip />}
          {chrome && showModel && <ToolStrip />}
          <LoadingIndicator />
          {chrome && (
            <>
              <div class="fit-row">
                {showModel && <SectionControl viewer={viewer} />}
                <button type="button" class="btn fit-btn" onClick={() => viewerRef.current?.fit()} data-testid="fit-view" title="Fit the part to the view">
                  <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /> <span class="btn-label">Fit</span>
                </button>
              </div>
              <div class="projection-toggle" role="radiogroup" aria-label="Projection" data-testid="projection-toggle">
                {(['ortho', 'perspective'] as const).map((p) => (
                  <button
                    type="button"
                    key={p}
                    role="radio"
                    aria-checked={projection === p}
                    class={projection === p ? 'on' : ''}
                    onClick={() => store.dispatch({ type: 'view/projection', projection: p })}
                    data-testid={`projection-${p === 'ortho' ? 'ortho' : 'persp'}`}
                    title={p === 'ortho' ? 'Orthographic: no perspective, true proportions' : 'Perspective: as the eye sees it'}
                  >
                    {p === 'ortho' ? 'Ortho' : 'Persp'}
                  </button>
                ))}
              </div>
            </>
          )}
          {chrome && showModel && mode === 'view' && (
            <div class="view-extras">
              <ViewsMenu />
              <NotepadBox />
            </div>
          )}
        </section>
        {showPrint && (
          <section class={`print-area${!showModel && panelOpen ? ' panel-open' : ''}${!showModel && hasStrip ? ' has-strip' : ''}`} aria-label="Print">
            <PrintArea key={tab} fileId={tab} modelShown={showModel} />
            {/* With the model hidden, the callout list, cards and notepad show over the print. */}
            {!showModel && mode === 'author' && <AuthorPanel />}
            {!showModel && <CalloutStrip />}
            {!showModel && mode === 'view' && (
              <div class="view-extras over-print">
                <ViewsMenu />
                <NotepadBox />
              </div>
            )}
          </section>
        )}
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
      {shareOpen && <SharePanel viewer={viewer} onClose={() => setShareOpen(false)} />}
      {chrome && <CalloutEditor />}
      {!EMBED && chrome && <DropZone onFiles={add} />}
      <Notices />
      {perf && <PerfBadge perf={perf} />}
    </div>
  );
}

/**
 * Model only (user request): the way back. Escape, or this button, which shows while the pointer
 * moves (or after a tap) and fades after a moment, so the screen is otherwise just the model.
 */
function ShowcaseExit() {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let t = 0;
    const wake = () => {
      setShown(true);
      clearTimeout(t);
      t = window.setTimeout(() => setShown(false), 2500);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && store.dispatch({ type: 'showcase/set', on: false });
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', key);
    };
  }, []);
  return (
    <button
      type="button"
      class={`btn showcase-exit${shown ? '' : ' faded'}`}
      onClick={() => store.dispatch({ type: 'showcase/set', on: false })}
      data-testid="showcase-exit"
      title="Show the toolbars again (Esc)"
    >
      <Icon d="M6 6l12 12M18 6 6 18" /> <span class="btn-label">Exit model only</span>
    </button>
  );
}

/**
 * M12: the embed view's compact toolbar: the part's title, the units, and Open full screen (the
 * page fills the screen where the iframe allows it; elsewhere the full app opens in a new tab).
 * No author tools: an embed only shows the part.
 */
function EmbedBar() {
  const title = useStore(displayTitle);
  // The bar is slim: the part's own title (the browser tab keeps "3D Model Machinist View - …").
  const partTitle = useStore((s) => s.manifest.title);
  const brandTitle = useStore((s) => s.manifest.brand?.title);
  const units = useStore((s) => s.sessionUnits.display);
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    // A Cloud part names the tab "Project - Part" (owner, 2026-12-15).
    document.title = cloudTabTitle() ?? (brandTitle || title);
  }, [title, brandTitle]);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const newTab = () => window.open(fullAppUrl(location.href), '_blank', 'noopener');
  const toggleFull = async () => {
    if (document.fullscreenElement) return void document.exitFullscreen().catch(() => undefined);
    if (!document.fullscreenEnabled) return newTab();
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      newTab();
    }
  };
  return (
    <header class="topbar embed-bar" data-testid="embed-bar">
      <div class="doc-title" data-testid="doc-title" title={partTitle || title}>
        {brandTitle || partTitle || title}
      </div>
      <button
        type="button"
        class="units-badge"
        data-testid="units-badge"
        title={`Display units: ${units}. Click to switch to ${units === 'mm' ? 'inches' : 'millimetres'}.`}
        onClick={() => store.dispatch({ type: 'units/session', units: { display: units === 'mm' ? 'in' : 'mm' }, byUser: true })}
      >
        {units}
      </button>
      <a class="btn icon embed-newtab" href={fullAppUrl(location.href)} target="_blank" rel="noopener" data-testid="embed-new-tab" title="Open in Portable Parts, in a new tab" aria-label="Open in Portable Parts, in a new tab">
        <Icon d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
      </a>
      <button type="button" class="btn primary" onClick={() => void toggleFull()} data-testid="embed-fullscreen" aria-pressed={full}>
        <Icon d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} />{' '}
        <span class="btn-label">{full ? 'Exit full screen' : 'Open full screen'}</span>
      </button>
    </header>
  );
}

function TopBar({ onPick, onShare }: { onPick: () => void; onShare: () => void }) {
  const canShare = useStore((s) => shownModelId(s) !== null || s.manifest.files.some((f) => s.loaded[f.id]?.status === 'ready'));
  const title = useStore(displayTitle);
  const mode = useStore((s) => s.mode);
  const units = useStore((s) => s.sessionUnits.display);
  const fileUnits = useStore((s) => {
    const id = shownModelId(s);
    return id ? String(s.loaded[id]?.info?.fileUnits ?? '') : '';
  });
  const brandTitle = useStore((s) => s.manifest.brand?.title);
  useEffect(() => {
    // The author's page title, when set, names the browser tab (user request).
    // A Cloud part names the tab "Project - Part" (owner, 2026-12-15).
    document.title = cloudTabTitle() ?? (brandTitle || title);
  }, [title, brandTitle]);
  return (
    <header class="topbar">
      <BrandArea />
      <div class="doc-title" data-testid="doc-title" title={title}>
        {title}
      </div>
      <FileCard />
      {mode === 'author' ? (
        <div class="header-actions">
          <button type="button" class="btn primary" onClick={onPick} data-testid="open-files" title="Open a STEP file">
            <Icon d="M12 16V4m0 0-5 5m5-5 5 5M5 20h14" /> <span class="btn-label">Open files</span>
          </button>
          <button type="button" class="btn" onClick={onShare} disabled={!canShare} data-testid="share-open" title={canShare ? 'Share as a link' : 'Open a STEP file to share it'}>
            <Icon d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4M21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />{' '}
            <span class="btn-label">Share</span>
          </button>
          <FilesButton header />
          <CloudButton />
          <CalloutsButton />
          <TestPartsMenu />
        </div>
      ) : (
        <div class="header-actions">
          <button type="button" class="btn primary" onClick={() => store.dispatch({ type: 'mode/set', mode: 'author' })} data-testid="author-mode" title="Edit and share this part">
            <Icon d="M4 20h4L19 9l-4-4L4 16v4Z" /> <span class="btn-label">Open in Author mode</span>
          </button>
          <FilesButton header />
          <CloudButton />
        </div>
      )}
      <button
        type="button"
        class="units-badge"
        data-testid="units-badge"
        title={`${fileUnits ? `Display units: ${units}. The STEP file is in ${UNIT_NAMES[fileUnits] ?? fileUnits}.` : `Display units: ${units}.`} Click to switch to ${units === 'mm' ? 'inches' : 'millimetres'}.`}
        onClick={() => store.dispatch({ type: 'units/session', units: { display: units === 'mm' ? 'in' : 'mm' }, byUser: true })}
      >
        {units}
      </button>
      <FilesPanelHost />
    </header>
  );
}

function ViewerPane({ viewerRef, onViewer }: { viewerRef: { current: Viewer | null }; onViewer: (v: Viewer | null) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const modelId = useStore(shownModelId);
  // Bumped when the model's zero moved (src/zero/moveZero.ts): show the moved model.
  const modelRev = useStore((s) => s.modelRev);
  const modelName = useStore((s) => (modelId ? s.manifest.files.find((f) => f.id === modelId)?.name ?? '' : ''));
  const displayUnits = useStore((s) => (modelId ? (s.loaded[modelId]?.info?.displayUnits as 'mm' | 'in' | undefined) : undefined));
  const projection = useStore((s) => s.view.projection);
  const measure = useStore((s) => s.measure);
  const units = useStore((s) => s.sessionUnits);
  const callouts = useStore(shownCallouts);
  const selectedCallout = useStore((s) => s.calloutUi.selected);
  const calloutsVisible = useStore((s) => s.calloutUi.visible);
  const flyTo = useStore((s) => s.flyTo);
  const showcase = useStore((s) => s.showcase);
  useEffect(() => {
    viewerRef.current?.setShowcase(showcase);
  }, [showcase, ready]);
  useEffect(() => {
    if (!host.current) return;
    if (!webgl2Available()) {
      setProblem('This browser has no WebGL2, which the 3D view needs. Try a current Chrome, Edge, Firefox or Safari.');
      return;
    }
    const v = new Viewer(host.current, {
      onContextLost: () => setProblem('The graphics context was lost. Reload the page to restore the 3D view.'),
    });
    v.setProjection(store.getState().view.projection);
    v.showDemo();
    viewerRef.current = v;
    v.setKeptPoints(keptPoints.current);
    onViewer(v);
    setReady(true);
    (globalThis as { __csvViewer?: Viewer }).__csvViewer = v;
    (globalThis as { __csvStore?: typeof store }).__csvStore = store; // tests read state
    return () => {
      v.dispose();
      viewerRef.current = null;
      onViewer(null);
    };
  }, []);

  // Show the first loaded STEP model, or the demo box when there is none.
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !ready) return;
    const model = modelId ? modelContent.get<StepModel>(modelId) : undefined;
    if (model) v.showModel(model);
    else v.showDemo();
    // A shared package opens on the author's saved view, once its model is on screen.
    const open = store.getState().openView;
    if (model && open) {
      v.applySavedView(open);
      store.dispatch({ type: 'view/projection', projection: open.ortho ? 'ortho' : 'perspective' });
      store.dispatch({ type: 'view/open', view: null });
    }
    // A new part: picks (and a datum) belonged to the old one. The tool stays.
    store.dispatch({ type: 'measure/picks', picks: [], hint: null });
  }, [modelId, ready, modelRev]);

  // Highlight the picks and draw the result's dimension lines; or, with a callout selected, its
  // geometry and dimensions (measured again from its picks; its stored value shows regardless, C-8).
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    const st = store.getState();
    const sel = st.calloutUi.selected ? callouts?.find((c) => c.id === st.calloutUi.selected) : undefined;
    if (sel && measure.picks.length === 0) {
      v.setHighlight(sel.refs);
      const tool = sel.tool && sel.tool !== 'print' && isOn3d(sel) ? toolById(sel.tool as ToolId) : null;
      const again = tool && tool.id !== 'note' ? resultFor(tool, currentGeometry(st), sel.refs) : null;
      v.setDimensions(again?.dims ?? [], (val) => formatValue(val, units));
      return;
    }
    v.setHighlight(measure.picks, { datum: !!toolById(measure.tool as ToolId).keepFirst });
    const result = currentResult(st);
    v.setDimensions(result?.dims ?? [], (val) => formatValue(val, units));
  }, [measure, units, modelId, ready, callouts, selectedCallout]);

  // Callout balloons, numbered, coloured by severity (hidden with Hide all).
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    // Balloons belong to the part: none on the demo box while a shared part is still loading.
    const list = calloutsVisible && modelId && !showcase ? (callouts ?? []).filter(isOn3d) : [];
    v.setCallouts(
      list.map((c) => ({ id: c.id, n: c.n, anchor: c.anchor, severity: c.severity, selected: c.id === selectedCallout, by: c.by, label: `${calloutName(c, units)}${c.note ? ` · ${c.note}` : ''}`, offset: c.balloon, text: [`${c.outdated ? '⚠ Outdated · ' : ''}${calloutLabel(c, units)}`], variant: 'pill' as const })),
      (id) => showCallout(id),
      (id, offset) => store.dispatch({ type: 'callout/update', id, patch: { balloon: offset } }),
      calloutAction,
    );
  }, [callouts, calloutsVisible, selectedCallout, modelId, ready, units, showcase]);

  // Smooth camera moves asked for by the UI (callout cards, saved views, Show/Hide all).
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !flyTo) return;
    v.flyTo(flyTo.view);
    store.dispatch({ type: 'fly/done' });
  }, [flyTo, ready]);

  // A short tap or click picks; a drag orbits and picks nothing. Escape clears.
  useEffect(() => {
    const el = host.current;
    if (!el || !ready) return;
    const downs = new Map<number, { x: number; y: number; t: number }>();
    let multi = false;
    const onDown = (e: PointerEvent) => {
      // Mouse: left button only. Pen: not with the side button (that deselects everything).
      if (e.button !== 0 && (e.pointerType === 'mouse' || e.pointerType === 'pen')) return;
      downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
      if (downs.size > 1) multi = true;
    };
    /** Pick what's at a screen point with the active tool (a tap, or a loupe release). */
    const pickAt = (x: number, y: number, precision: 'mouse' | 'touch') => {
      const v = viewerRef.current;
      if (!v) return;
      const st = store.getState();
      if (st.showcase) return; // Model only: taps turn the part, nothing else.
      pickSource.current = null;
      // Section: this tap chooses the face (or hole) to cut by.
      if (st.sectionPicking) {
        const geo = currentGeometry(st);
        const face = v.pick(x, y, precision, ['face']);
        const sec = face && geo ? sectionFromPick(v, geo, face) : null;
        if (sec) store.dispatch({ type: 'section/set', section: sec });
        else store.dispatch({ type: 'notice/shown', notice: { id: 'section-pick', level: 'info', text: 'Tap a flat face, or a hole to cut through its axis.', ttlMs: 3000 } });
        return;
      }
      const tool = toolById(st.measure.tool as ToolId);
      const pick = v.pick(x, y, precision, tool.kinds);
      // A tap on the model leaves a selected callout.
      if (st.calloutUi.selected) store.dispatch({ type: 'callout/ui', ui: { selected: null } });
      // The Note tool: the tap places a free note (C-5).
      if (tool.id === 'note') {
        if (pick) addNoteAt(pick);
        return;
      }
      const next = applyPick(tool, currentGeometry(st), st.measure.picks, pick);
      store.dispatch({ type: 'measure/picks', picks: next.picks, hint: next.hint });
    };
    const onUp = (e: PointerEvent) => {
      const d = downs.get(e.pointerId);
      downs.delete(e.pointerId);
      const wasMulti = multi;
      if (downs.size === 0) multi = false;
      if (!d || wasMulti || loupe?.consumed()) return;
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
      if (moved > 6 || performance.now() - d.t > 600) return;
      pickAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 'mouse' : 'touch');
    };
    /** What the active tool would pick at a point, for the hover preview (null if it can't use it). */
    const preview = (x: number, y: number) => {
      const v = viewerRef.current;
      if (!v) return;
      const st = store.getState();
      if (st.showcase) return v.setHover(null);
      const tool = toolById(st.measure.tool as ToolId);
      const geo = currentGeometry(st);
      const p = v.pick(x, y, 'mouse', tool.kinds);
      const base = complete(tool, geo ?? null, st.measure.picks) ? (tool.keepFirst ? st.measure.picks.slice(0, 1) : []) : st.measure.picks;
      const ok = p && geo && (tool.picks > 0 || tool.id === 'note') && !tool.accept(geo, p, base);
      v.setHover(ok ? p : null, st.measure.picks);
    };
    // M11: long-press loupe for precise picks (the crosshair point is picked as exactly as a mouse click).
    const loupe = viewerRef.current
      ? attachLoupe(el, viewerRef.current, {
          hover: preview,
          pick: (x, y) => pickAt(x, y, 'mouse'),
          end: () => viewerRef.current?.setHover(null),
        })
      : null;
    const onCancel = (e: PointerEvent) => downs.delete(e.pointerId);
    // Mouse hover previews what a click would pick (at most once per frame, never while dragging).
    let hoverFrame = 0;
    let last: PointerEvent | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      last = e;
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const v = viewerRef.current;
        if (!v || !last) return;
        if (last.buttons !== 0) return v.setHover(null);
        // Preview only what the active tool can use.
        const st = store.getState();
        if (st.showcase) return v.setHover(null);
        const tool = toolById(st.measure.tool as ToolId);
        const geo = currentGeometry(st);
        const p = v.pick(last.clientX, last.clientY, 'mouse', tool.kinds);
        const base = complete(tool, geo ?? null, st.measure.picks) ? (tool.keepFirst ? st.measure.picks.slice(0, 1) : []) : st.measure.picks;
        const ok = p && geo && tool.picks > 0 && !tool.accept(geo, p, base);
        v.setHover(ok ? p : null, st.measure.picks);
      });
    };
    const onLeave = () => viewerRef.current?.setHover(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') store.dispatch({ type: 'measure/picks', picks: [], hint: null });
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(hoverFrame);
      window.removeEventListener('keydown', onKey);
      loupe?.detach();
    };
  }, [ready]);

  // The units badge follows the shown model's file units, and returns to the document's units without one.
  // Inches read best with 4 decimals, millimetres with 3. Once the user picks units, they stay.
  useEffect(() => {
    const display = displayUnits ?? store.getState().manifest.units.display;
    store.dispatch({ type: 'units/session', units: { display, decimals: display === 'in' ? 4 : 3 } });
  }, [modelId, displayUnits]);

  useEffect(() => {
    viewerRef.current?.setProjection(projection);
  }, [projection, ready]);

  const display = useStore((s) => s.view);
  useEffect(() => {
    viewerRef.current?.setDisplay({ edges: display.edges, colour: display.colour, style: display.style });
  }, [display.edges, display.colour, display.style, ready]);
  return (
    <div class="viewer-host" ref={host} data-testid="viewer">
      {problem && (
        <div class="viewer-problem" role="alert">
          {problem}
        </div>
      )}
      {!problem && (
        <div class="demo-label" data-testid="shown-label">
          {modelId ? modelName : 'Demo box · 50 mm cube'}
        </div>
      )}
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

/** Author mode: opens the left panel with callouts, the notepad and saved views. */
function CalloutsButton() {
  const n = useStore((s) => s.manifest.callouts?.length ?? 0);
  const open = useStore((s) => s.calloutUi.panel);
  return (
    <button type="button" class={`btn ${open ? 'on' : ''}`} aria-pressed={open} onClick={() => store.dispatch({ type: 'callout/ui', ui: { panel: !open } })} data-testid="callouts-panel-toggle" title="Callouts, notes and saved views">
      <Icon d="M12 3a7 7 0 0 0-7 7c0 4 7 11 7 11s7-7 7-11a7 7 0 0 0-7-7Zm0 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z" /> <span class="btn-label">Callouts ({n})</span>
    </button>
  );
}

/** The open file, in the header (one file at a time): name, size, what was found, remove. */
function FileCard() {
  const files = useStore((s) => s.manifest.files);
  // The part's main file: the model, or the first print when there's no model.
  const f = files.find((x) => !isPrintType(x.type)) ?? files[0];
  const prints = files.filter((x) => x !== f && isPrintType(x.type)).length;
  const l = useStore((s) => (f ? s.loaded[f.id] : undefined));
  if (!f) {
    return (
      <div class="file-card empty" data-testid="file-empty">
        <span>
          No file open · drop a STEP file or prints, or use <strong>Open files</strong>
        </span>
        <FilesButton />
      </div>
    );
  }
  const detected = l?.info?.detected as string | undefined;
  return (
    <div class={`file-card file status-${l?.status ?? 'loading'}`} data-testid="file-item">
      <div class="file-main">
        <div class="file-line">
          <span class="file-name" data-testid="file-name" title={f.name}>
            {f.name}
          </span>
          <span class="file-size" data-testid="file-size">
            {formatBytes(f.bytes)}
          </span>
          {prints > 0 && (
            <span class="file-prints" data-testid="file-prints">
              + {prints} print{prints > 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div class="file-meta">
          {l?.status === 'loading' && <span>Reading…</span>}
          {l?.status === 'ready' && f.type === 'step' && (
            <span data-testid="file-detected" title={`STEP model · ${l.info?.faces} faces · ${formatInt(Number(l.info?.triangles))} triangles · file units ${String(l.info?.fileUnits)}`}>
              STEP model · {l.info?.faces} faces · {formatInt(Number(l.info?.triangles))} triangles · file units{' '}
              <span data-testid="file-units">{String(l.info?.fileUnits)}</span>
            </span>
          )}
          {l?.status === 'ready' && isPrintType(f.type) && (
            <span data-testid="file-detected">
              {f.type === 'drawing' ? 'Drawing' : f.type === 'pdf' ? `PDF print · ${l.info?.pages} page${Number(l.info?.pages) > 1 ? 's' : ''}` : f.type === 'dxf' ? 'DXF drawing' : `Image print${l.info?.width ? ` · ${l.info.width} × ${l.info.height} px` : ''}`} · no 3D model
            </span>
          )}
          {l?.status === 'ready' && f.type !== 'step' && !isPrintType(f.type) && (
            <span data-testid="file-detected">
              {DETECTED_LABEL[detected ?? 'unknown'] ?? detected} · id {String(l.info?.fingerprint ?? '')}
            </span>
          )}
          {l?.status === 'cancelled' && <span class="warn">Cancelled</span>}
          {l?.status === 'error' && (
            <span class="err" data-testid="file-error" title={l.error}>
              {l.error}
            </span>
          )}
        </div>
      </div>
      <button type="button" class="btn icon small" aria-label={`Remove ${f.name}`} title={files.length > 1 ? 'Close the part and its prints' : 'Close file'} onClick={() => files.forEach((x) => removeFile(x.id, store))}>
        <Icon d="M6 6l12 12M18 6 6 18" />
      </button>
    </div>
  );
}

/** Temporary (manual QA only, removed in the final version): the built-in test parts, in a header dropdown. */
function TestPartsMenu() {
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  // HTML exports carry no test parts: then there's no menu at all.
  useEffect(() => {
    loadSamples().then((p) => setAvailable(p.length > 0), () => setAvailable(false));
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!available) return null;
  return (
    <div class="test-menu" ref={root} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button type="button" class="btn test-menu-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="test-parts-toggle" title="Built-in test parts (temporary, for QA)">
        Test<span class="tp-long"> parts</span> <span aria-hidden="true">▾</span>
      </button>
      <div class="test-menu-panel" hidden={!open} data-testid="test-parts-menu">
        <TestParts
          onOpen={(links) => {
            setOpen(false);
            void openLinks(links, { store, importers: importersRef.current! });
          }}
        />
        <p class="build-info" data-testid="build-info">
          Milestone M13 · {__BUILD_TARGET__} build · v{__APP_VERSION__} · test parts load from the test-parts folder next to this page
        </p>
      </div>
    </div>
  );
}

/** Test parts carried inside the app, for manual QA: one tap opens one, like a dropped file. */
function TestParts({ onOpen }: { onOpen: (links: string[]) => void }) {
  const [parts, setParts] = useState<SamplePart[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadSamples().then(setParts, (e) => setError(String(e?.message ?? e)));
  }, []);
  if (error) return <p class="err">Test parts couldn't be loaded: {error}</p>;
  if (!parts || parts.length === 0) return null;
  const groups = [...new Set(parts.map((p) => p.group))];
  return (
    <div class="test-parts" data-testid="test-parts">
      {groups.map((g) => (
        <div key={g}>
          <h3 class="test-parts-group">{g}</h3>
          {parts
            .filter((p) => p.group === g)
            .map((p) => (
              <button type="button" class="test-part" key={sampleKey(p)} onClick={() => onOpen(sampleLinks(p))} data-testid={`sample-${sampleKey(p)}`}>
                <span class="test-part-label">{p.label}</span>
                <span class="test-part-name">{[p.name, ...(p.with ?? [])].map((n) => n.slice(n.lastIndexOf('/') + 1)).join(' + ')}</span>
              </button>
            ))}
        </div>
      ))}
    </div>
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
  useEffect(() => {
    const timers = notices
      .filter((n) => n.ttlMs)
      .map((n) => setTimeout(() => store.dispatch({ type: 'notice/dismissed', id: n.id }), n.ttlMs));
    return () => timers.forEach(clearTimeout);
  }, [notices]);
  if (notices.length === 0) return null;
  return (
    <div class="notices" aria-live="assertive">
      {notices.map((n) => (
        <div class={`notice ${n.level}`} role={n.level === 'error' ? 'alert' : 'status'} key={n.id} data-testid="notice">
          <span>
            {n.text}
            {n.link && <> <a href={n.link.href} target="_blank" rel="noopener" data-testid="notice-link">{n.link.label}</a></>}
          </span>
          {n.retry && (
            <button type="button" class="btn small" onClick={retryNow} data-testid="notice-retry">
              Try again
            </button>
          )}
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
