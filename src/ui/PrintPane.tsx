/**
 * Print pane (spec F-5; plan M9): one print at a time with pan, wheel and pinch zoom, and page
 * switching. Images show as they are; PDF pages render with pdf.js at the zoom shown (sharp after
 * each zoom settles). DXF (M9c) and drawings made from the model (M9d) plug in as more kinds.
 *
 * The sheet has a fixed size in CSS pixels at zoom 1 (image pixels, or PDF points × 4/3); pan and
 * zoom are one CSS transform. Pins (M9b) are placed in page coordinates 0..1, inside the sheet.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { fileContent } from '../store/content';
import { activeTab, hasModelFile } from '../store/state';
import { isPrintType } from '../prints/printImporter';
import { MakeDrawingDialog } from './MakeDrawing';
import { openFiles } from '../boot/boot';
import { importersRef } from './importersRef';
import { openPdf } from '../prints/pdf';
import { dxfDrawing, sheetFrame, type DxfDrawing, type Shape } from '../prints/dxfSheet';

interface View {
  scale: number;
  x: number;
  y: number;
}

export interface SheetApi {
  /** Client point → page coordinates 0..1 (null outside the sheet). */
  toPage(clientX: number, clientY: number): [number, number] | null;
  /** Centre a page point in the pane. */
  centreOn(xy: [number, number]): void;
}

export function PrintPane({ fileId, overlay, onTap, apiRef, tools }: { fileId: string; overlay?: (page: number, scale: number) => ComponentChildren; onTap?: (xy: [number, number], page: number, scale: number) => void; apiRef?: { current: SheetApi | null }; tools?: ComponentChildren }) {
  const file = useStore((s) => s.manifest.files.find((f) => f.id === fileId));
  const info = useStore((s) => s.loaded[fileId]);
  const pane = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const page = useStore((s) => Math.min(s.workspace.pages[fileId] ?? 1, Math.max(1, Number(s.loaded[fileId]?.info?.pages ?? 1))));
  const setPage = (f: (p: number) => number) => store.dispatch({ type: 'workspace/page', file: fileId, page: f(page) });
  const focus = useStore((s) => (s.workspace.focus?.file === fileId ? s.workspace.focus : null));
  const viewRef = useRef(view);
  viewRef.current = view;
  const pages = Number(info?.info?.pages ?? 1);
  const kind = file?.type;

  // Fit the sheet to the pane (on first show, page change, pane resize).
  const fit = (w = size?.w, h = size?.h) => {
    const el = pane.current;
    if (!el || !w || !h) return;
    const pw = el.clientWidth;
    const ph = el.clientHeight;
    const scale = Math.min(pw / w, ph / h) * 0.94;
    setView({ scale, x: (pw - w * scale) / 2, y: (ph - h * scale) / 2 });
  };
  useLayoutEffect(() => fit(), [size?.w, size?.h]);
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    let last = { w: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === last.w && el.clientHeight === last.h) return;
      last = { w: el.clientWidth, h: el.clientHeight };
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [size?.w, size?.h]);
  // Bring a callout's pin into view (from its card or list row), once the page has its size.
  useEffect(() => {
    if (!focus || !size || focus.page !== page) return;
    const el = pane.current;
    if (!el) return;
    const v = viewRef.current;
    const fitScale = Math.min(el.clientWidth / size.w, el.clientHeight / size.h) * 0.94;
    const scale = Math.max(v.scale, fitScale * 2);
    setView({ scale, x: el.clientWidth / 2 - focus.xy[0] * size.w * scale, y: el.clientHeight / 2 - focus.xy[1] * size.h * scale });
  }, [focus?.seq, size?.w, size?.h, page]);

  // Pan (drag), zoom (wheel, pinch), tap (onTap with page coordinates).
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const pts = new Map<number, { x: number; y: number }>();
    let start: { x: number; y: number; t: number; moved: boolean } | null = null;
    let pinch: { d: number; cx: number; cy: number; v: View } | null = null;
    const zoomAt = (cx: number, cy: number, f: number) => {
      const r = el.getBoundingClientRect();
      const v = viewRef.current;
      const scale = Math.max(0.05, Math.min(40, v.scale * f));
      const k = scale / v.scale;
      const px = cx - r.left;
      const py = cy - r.top;
      setView({ scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, a, input, textarea, .pin')) return;
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) start = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, v: viewRef.current };
        if (start) start.moved = true;
      }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = el.getBoundingClientRect();
        const scale = Math.max(0.05, Math.min(40, (pinch.v.scale * d) / pinch.d));
        const k = scale / pinch.v.scale;
        const px = pinch.cx - r.left;
        const py = pinch.cy - r.top;
        const cx = (a.x + b.x) / 2 - pinch.cx;
        const cy = (a.y + b.y) / 2 - pinch.cy;
        setView({ scale, x: px - (px - pinch.v.x) * k + cx, y: py - (py - pinch.v.y) * k + cy });
        return;
      }
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) start.moved = true;
      if (start?.moved) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    };
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0 && start && !start.moved && performance.now() - start.t < 600 && onTapRef.current) {
        const xy = apiNow.current.toPage(e.clientX, e.clientY);
        if (xy) onTapRef.current(xy, pageRef.current, viewRef.current.scale);
      }
      if (pts.size === 0) start = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, []);
  const apiNow = useRef<SheetApi>(null as unknown as SheetApi);
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  const pageRef = useRef(page);
  pageRef.current = page;

  const api: SheetApi = {
    toPage(cx, cy) {
      const el = pane.current;
      if (!el || !size) return null;
      const r = el.getBoundingClientRect();
      const v = viewRef.current;
      const x = (cx - r.left - v.x) / v.scale / size.w;
      const y = (cy - r.top - v.y) / v.scale / size.h;
      return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? [x, y] : null;
    },
    centreOn([x, y]) {
      const el = pane.current;
      if (!el || !size) return;
      const v = viewRef.current;
      setView({ ...v, x: el.clientWidth / 2 - x * size.w * v.scale, y: el.clientHeight / 2 - y * size.h * v.scale });
    },
  };
  if (apiRef) apiRef.current = api;
  apiNow.current = api;

  const zoomBy = (f: number) => {
    const el = pane.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = viewRef.current;
    const scale = Math.max(0.05, Math.min(40, v.scale * f));
    const k = scale / v.scale;
    const px = r.width / 2;
    const py = r.height / 2;
    setView({ scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
  };

  return (
    <div class="print-pane" data-testid="print-pane">
      <div class="print-canvas" ref={pane} data-testid="print-canvas">
        <div class="sheet" style={{ width: `${size?.w ?? 0}px`, height: `${size?.h ?? 0}px`, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} data-testid="print-sheet">
          {kind === 'image' && <ImageSheet fileId={fileId} onSize={setSize} />}
          {kind === 'pdf' && <PdfSheet fileId={fileId} page={page} scale={view.scale} onSize={setSize} />}
          {kind === 'dxf' && <DxfSheet fileId={fileId} onSize={setSize} />}
          {overlay?.(page, view.scale)}
        </div>
        {info?.status === 'loading' && <div class="print-status">Reading {file?.name}…</div>}
        {info?.status === 'error' && <div class="print-status err">{info.error}</div>}
      </div>
      {tools}
      <div class="print-controls" role="toolbar" aria-label="Print">
        {pages > 1 && (
          <span class="pages">
            <button type="button" class="btn icon small" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} data-testid="page-prev">
              ‹
            </button>
            <span data-testid="page-number">
              {page} / {pages}
            </span>
            <button type="button" class="btn icon small" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} data-testid="page-next">
              ›
            </button>
          </span>
        )}
        <button type="button" class="btn icon small" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)} data-testid="print-zoom-out">
          −
        </button>
        <button type="button" class="btn icon small" aria-label="Zoom in" onClick={() => zoomBy(1.4)} data-testid="print-zoom-in">
          +
        </button>
        <button type="button" class="btn small" onClick={() => fit()} data-testid="print-fit">
          Fit
        </button>
      </div>
    </div>
  );
}

function ImageSheet({ fileId, onSize }: { fileId: string; onSize: (s: { w: number; h: number }) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const blob = fileContent.get(fileId);
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [fileId]);
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      data-testid="print-image"
      onLoad={(e) => {
        const img = e.currentTarget;
        onSize({ w: img.naturalWidth || 800, h: img.naturalHeight || 600 });
      }}
    />
  );
}

/** One PDF page: sized in CSS px at zoom 1 (points × 4/3); re-rendered sharply after zooming settles. */
function PdfSheet({ fileId, page, scale, onSize }: { fileId: string; page: number; scale: number; onSize: (s: { w: number; h: number }) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [renderScale, setRenderScale] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  // Settle: render at the shown zoom once it stops changing for a moment.
  useEffect(() => {
    const t = setTimeout(() => setRenderScale(scale), 180);
    return () => clearTimeout(t);
  }, [scale]);
  useEffect(() => {
    let cancelled = false;
    let task: { cancel(): void } | null = null;
    (async () => {
      try {
        const blob = fileContent.get(fileId);
        if (!blob) return;
        const doc = await openPdf(fileId, () => blob.arrayBuffer());
        const p = await doc.getPage(Math.min(page, doc.numPages));
        if (cancelled) return;
        const base = p.getViewport({ scale: 4 / 3 });
        onSize({ w: base.width, h: base.height });
        // Pixels: the shown size × device pixels, capped so huge zooms don't exhaust memory.
        const dpr = window.devicePixelRatio || 1;
        let k = Math.max(0.5, renderScale) * dpr;
        const maxPx = 4096 * 4096;
        if (base.width * base.height * k * k > maxPx) k = Math.sqrt(maxPx / (base.width * base.height));
        const vp = p.getViewport({ scale: (4 / 3) * k });
        const off = document.createElement('canvas');
        off.width = Math.ceil(vp.width);
        off.height = Math.ceil(vp.height);
        const ctx = off.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, off.width, off.height);
        const rt = p.render({ canvasContext: ctx, canvas: off, viewport: vp } as never);
        task = rt;
        await rt.promise;
        if (cancelled || !canvas.current) return;
        // Swap in the finished render in one go (no blank flash while zooming).
        const c = canvas.current;
        c.width = off.width;
        c.height = off.height;
        c.getContext('2d')!.drawImage(off, 0, 0);
        c.dataset.rendered = `${page}`;
        setErr(null);
      } catch (e) {
        if (!cancelled && !(e instanceof Error && e.name === 'RenderingCancelledException')) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [fileId, page, renderScale]);
  return (
    <>
      <canvas ref={canvas} class="pdf-page" data-testid="pdf-page" />
      {err && <div class="sheet-placeholder err">{err}</div>}
    </>
  );
}

/** A DXF drawing as SVG: vector lines that stay sharp at every zoom (strokes don't scale). */
function DxfSheet({ fileId, onSize }: { fileId: string; onSize: (s: { w: number; h: number }) => void }) {
  const [d, setD] = useState<DxfDrawing | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    dxfDrawing(fileId).then(
      (dd) => {
        if (!live) return;
        setD(dd);
        const f = sheetFrame(dd);
        onSize({ w: f.w, h: f.h });
      },
      (e) => live && setErr(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [fileId]);
  if (err) return <div class="sheet-placeholder err">This DXF couldn't be drawn: {err}</div>;
  if (!d) return null;
  const f = sheetFrame(d);
  return (
    <svg class="dxf-svg" viewBox={`${f.x0} ${-f.y1} ${f.W} ${f.H}`} preserveAspectRatio="none" data-testid="dxf-svg" data-shapes={d.shapes.length}>
      <g transform="scale(1,-1)">{d.shapes.map(drawShape)}</g>
    </svg>
  );
}

function drawShape(s: Shape, i: number) {
  const dash = 'dash' in s && s.dash ? { 'stroke-dasharray': '6 4' } : {};
  const common = { stroke: s.color, fill: 'none', 'vector-effect': 'non-scaling-stroke', ...dash };
  switch (s.k) {
    case 'line':
      return <line key={i} x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} {...common} />;
    case 'circle':
      return <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.r} {...common} />;
    case 'arc': {
      const tau = Math.PI * 2;
      const span = ((((s.a1 - s.a0) % tau) + tau) % tau) || tau;
      const p0 = [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)];
      const p1 = [s.c[0] + s.r * Math.cos(s.a0 + span), s.c[1] + s.r * Math.sin(s.a0 + span)];
      // y is flipped by the group, so counter-clockwise in the drawing is sweep-flag 1 here.
      return <path key={i} d={`M${p0[0]} ${p0[1]}A${s.r} ${s.r} 0 ${span > Math.PI ? 1 : 0} 1 ${p1[0]} ${p1[1]}`} {...common} />;
    }
    case 'poly':
      return <polyline key={i} points={s.pts.map((p) => `${p[0]},${p[1]}`).join(' ') + (s.closed ? ` ${s.pts[0][0]},${s.pts[0][1]}` : '')} {...common} />;
    case 'point':
      return <circle key={i} cx={s.at[0]} cy={s.at[1]} r={0.4} fill={s.color} />;
    case 'text':
      return (
        <text key={i} transform={`translate(${s.at[0]} ${s.at[1]}) rotate(${(s.rot * 180) / Math.PI}) scale(1,-1)`} font-size={s.h} fill={s.color} text-anchor={s.anchor} font-family="Lexend, system-ui, sans-serif">
          {s.text}
        </text>
      );
  }
}

/** Tabs over the work area: the 3D model, each print; Split shows model and print together (M9). */
export function WorkspaceTabs() {
  const files = useStore((s) => s.manifest.files);
  const prints = files.filter((f) => isPrintType(f.type));
  const [making, setMaking] = useState(false);
  const split = useStore((s) => s.workspace.split);
  const hasModel = useStore(hasModelFile);
  const mode = useStore((s) => s.mode);
  const def = useStore((s) => s.manifest.defaultView);
  const defSplit = useStore((s) => s.manifest.defaultSplit);
  const active = useStore(activeTab);
  const canMake = mode === 'author' && hasModel && files.some((f) => f.type === 'step');
  if (prints.length === 0 && !canMake) return null;
  const make = (
    <>
      {canMake && (
        <button type="button" class="ws-tab ws-make" onClick={() => setMaking(true)} data-testid="make-drawing-open" title="Make a 2D drawing from the 3D model">
          <span aria-hidden="true">＋</span> Drawing
        </button>
      )}
      {making && <MakeDrawingDialog onClose={() => setMaking(false)} onMake={(f) => void openFiles([f], { store, importers: importersRef.current! })} />}
    </>
  );
  if (prints.length === 0)
    return (
      <div class="workspace-tabs" role="tablist" aria-label="Model and prints" data-testid="workspace-tabs">
        <button type="button" role="tab" aria-selected class="ws-tab on" data-testid="tab-model">
          <span aria-hidden="true">⬡</span> 3D model
        </button>
        {make}
      </div>
    );
  const go = (t: string) => store.dispatch({ type: 'workspace/tab', tab: t });
  const icon = (t: string) => (t === 'pdf' ? '📄' : t === 'dxf' ? '📐' : t === 'drawing' ? '✏' : '🖼');
  return (
    <div class="workspace-tabs" data-testid="workspace-tabs">
      {/* The tabs scroll; Split stays pinned on the right so it's always in sight (user request). */}
      <div class="ws-scroll" role="tablist" aria-label="Model and prints">
      {hasModel && (
        <button type="button" role="tab" aria-selected={active === 'model'} class={`ws-tab ${active === 'model' || (split && hasModel) ? 'on' : ''}`} onClick={() => go('model')} data-testid="tab-model">
          <span aria-hidden="true">⬡</span> 3D model {def === 'model' && <span class="ws-star" title="The machinist opens on this">★</span>}
        </button>
      )}
      {prints.map((p) => (
        <span key={p.id} class={`ws-tab-wrap ${active === p.id ? 'on' : ''}`}>
          <button type="button" role="tab" aria-selected={active === p.id} class={`ws-tab ${active === p.id ? 'on' : ''}`} onClick={() => go(p.id)} data-testid={`tab-${p.name}`} title={p.name}>
            <span aria-hidden="true">{icon(p.type)}</span> <span class="ws-name">{p.name.replace(/\.drawing\.json$/i, '')}</span>
            {def === p.id && <span class="ws-star" title="The machinist opens on this">★</span>}
          </button>
        </span>
      ))}
      {make}
      {mode === 'author' && (
        <label class="ws-default" title="What the machinist sees first">
          Opens on
          <select
            value={def ? (defSplit && hasModel ? `split:${def}` : def) : hasModel ? 'model' : prints[0].id}
            onChange={(e) => {
              const v = e.currentTarget.value;
              const split = v.startsWith('split:');
              store.dispatch({ type: 'manifest/defaultView', view: split ? v.slice(6) : v, split });
              // Show it now as the machinist will see it.
              if (split) {
                store.dispatch({ type: 'workspace/tab', tab: v.slice(6) });
                store.dispatch({ type: 'workspace/split', split: true });
              }
            }}
            data-testid="default-view"
          >
            {hasModel && <option value="model">3D model</option>}
            {prints.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {hasModel &&
              prints.map((p) => (
                <option key={`split:${p.id}`} value={`split:${p.id}`}>
                  3D model + {p.name}, side by side
                </option>
              ))}
          </select>
        </label>
      )}
      </div>
      {hasModel && (
        <button
          type="button"
          class={`ws-split ws-pinned ${split ? 'on' : ''}`}
          aria-pressed={split}
          onClick={() => {
            store.dispatch({ type: 'workspace/split', split: !split });
            if (!split && active === 'model') go(prints[0].id);
          }}
          data-testid="tab-split"
          title="Model and print together: side by side in landscape, stacked in portrait"
        >
          <span aria-hidden="true">◫</span> Split
        </button>
      )}
    </div>
  );
}
