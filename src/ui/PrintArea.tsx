/**
 * The print side of the work area (M9): the print pane, callout pins on it (C-6), and the print
 * tools: Note (pin a note where you tap) and, on DXF prints, Measure.
 * Tapping a pin selects its callout and turns the 3D view to it (spec: "a PDF pin tap jumps to the
 * 3D callout"). While a callout's pin is being placed, the next tap on the print places it.
 */
import { useEffect, useState } from 'preact/hooks';
import { formatValue } from './format';
import { dxfDrawing, drawingToPage, pageToDrawing, sheetFrame, type DxfDrawing } from '../prints/dxfSheet';
import { measureDxf, pickDxf, type DxfPick, type P2 } from '../prints/dxf';
import type { Value } from '../measure/measure';
import { store, useStore } from '../store/store';
import { PrintPane } from './PrintPane';
import { DrawingPane } from './DrawingPane';
import { addPrintMeasurement, addPrintNote, setPin, showCallout } from '../callouts/actions';
import { calloutTitle } from '../callouts/model';

type PrintTool = 'pan' | 'note' | 'measure';

/** Screen pixels around a tap that still pick a line or circle on a DXF (finger vs mouse). */
const pickPx = () => (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 22 : 10);

export function PrintArea({ fileId, modelShown }: { fileId: string; modelShown: boolean }) {
  const type = useStore((s) => s.manifest.files.find((f) => f.id === fileId)?.type);
  // A drawing made from the model draws its views live, with the 3D view's tools.
  if (type === 'drawing') return <DrawingPane fileId={fileId} withTools={!modelShown} />;
  return <PrintSheetArea fileId={fileId} />;
}

function PrintSheetArea({ fileId }: { fileId: string }) {
  const callouts = useStore((s) => s.manifest.callouts);
  const visible = useStore((s) => s.calloutUi.visible);
  const selected = useStore((s) => s.calloutUi.selected);
  const pinning = useStore((s) => s.workspace.pinning);
  const pinningCallout = callouts?.find((c) => c.id === pinning);
  const kind = useStore((s) => s.manifest.files.find((f) => f.id === fileId)?.type);
  const units = useStore((s) => s.sessionUnits);
  // DXF prints open with Measure on: tapping a line or circle shows its size.
  const [tool, setTool] = useState<PrintTool>(kind === 'dxf' ? 'measure' : 'pan');
  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  const [picks, setPicks] = useState<DxfPick[]>([]);
  useEffect(() => {
    if (kind !== 'dxf') return;
    let live = true;
    dxfDrawing(fileId).then((d) => live && setDrawing(d), () => undefined);
    return () => {
      live = false;
    };
  }, [fileId, kind]);
  const result = drawing && picks.length ? measureDxf(picks, drawing.mmPerUnit) : null;

  const onTap = (xy: [number, number], page: number, scale: number) => {
    if (pinning) {
      setPin(pinning, { file: fileId, page, xy });
      return;
    }
    if (tool === 'note') {
      addPrintNote({ file: fileId, page, xy });
      setTool('pan');
      return;
    }
    if (tool === 'measure' && drawing) {
      const f = sheetFrame(drawing);
      const hit = pickDxf(drawing, pageToDrawing(drawing, xy), pickPx() / (f.pxPerUnit * scale));
      if (!hit) {
        setPicks([]);
      } else {
        // A third pick starts again; a pick that measures nothing on its own waits for a second.
        setPicks((ps) => (ps.length >= 2 || (ps.length === 1 && measureDxf(ps, 1) && !measureDxf([...ps, hit], 1)) ? [hit] : [...ps, hit]));
      }
      return;
    }
    if (selected) store.dispatch({ type: 'callout/ui', ui: { selected: null } });
  };

  const pickAt = (p: DxfPick): P2 => (p.kind === 'point' ? p.p : p.at);
  const marks = () => {
    if (!drawing || (picks.length === 0 && !result)) return null;
    const f = sheetFrame(drawing);
    return (
      <svg class="sheet-marks" viewBox={`${f.x0} ${-f.y1} ${f.W} ${f.H}`} preserveAspectRatio="none" data-testid="dxf-marks">
        <g transform="scale(1,-1)">
          {picks.map((p, i) =>
            p.kind === 'line' ? (
              <line key={i} x1={p.a[0]} y1={p.a[1]} x2={p.b[0]} y2={p.b[1]} class="mark-pick" vector-effect="non-scaling-stroke" />
            ) : p.kind === 'circle' ? (
              <circle key={i} cx={p.c[0]} cy={p.c[1]} r={p.r} class="mark-pick" vector-effect="non-scaling-stroke" />
            ) : null,
          )}
          {result?.marks.map((m, i) => <line key={`m${i}`} x1={m.a[0]} y1={m.a[1]} x2={m.b[0]} y2={m.b[1]} class="mark-dim" vector-effect="non-scaling-stroke" />)}
        </g>
      </svg>
    );
  };
  const dots = (scale: number) =>
    drawing
      ? picks.map((p, i) => {
          const [x, y] = drawingToPage(drawing, pickAt(p.kind === 'circle' && picks.length > 1 ? { kind: 'point', p: p.c, what: '' } : p));
          return <span key={i} class="pick-dot" style={{ left: `${x * 100}%`, top: `${y * 100}%`, transform: `translate(-50%, -50%) scale(${1 / scale})` }} />;
        })
      : null;

  const addCallout = () => {
    if (!drawing || !result) return;
    const last = picks[picks.length - 1];
    const at = result.marks[0] ? [(result.marks[0].a[0] + result.marks[0].b[0]) / 2, (result.marks[0].a[1] + result.marks[0].b[1]) / 2] as P2 : pickAt(last);
    const page = store.getState().workspace.pages[fileId] ?? 1;
    addPrintMeasurement({ file: fileId, page, xy: drawingToPage(drawing, at) }, { title: result.title, primary: result.primary as Value, values: result.values as Value[] });
    setPicks([]);
  };

  const pins = (page: number, scale: number) =>
    visible || pinning
      ? (callouts ?? [])
          .filter((c) => c.pin?.file === fileId && c.pin.page === page)
          .map((c) => (
            <button
              type="button"
              key={c.id}
              class={`pin sev-${c.severity}${selected === c.id ? ' selected' : ''}`}
              style={{ left: `${c.pin!.xy[0] * 100}%`, top: `${c.pin!.xy[1] * 100}%`, transform: `translate(-50%, -100%) scale(${1 / scale})` }}
              onClick={(e) => {
                e.stopPropagation();
                showCallout(c.id, { from: 'pin' });
              }}
              title={`${c.n}. ${calloutTitle(c)}${c.note ? ` — ${c.note}` : ''}`}
              aria-label={`Callout ${c.n}: ${calloutTitle(c)}`}
              data-testid={`pin-${c.n}`}
            >
              <span class="pin-n">{c.n}</span>
            </button>
          ))
      : null;

  return (
    <div class={`print-area-inner${pinning || tool === 'note' ? ' placing' : ''}`}>
      <PrintPane
        fileId={fileId}
        overlay={(page, scale) => (
          <>
            {marks()}
            {dots(scale)}
            {pins(page, scale)}
          </>
        )}
        onTap={onTap}
        tools={
          <div class="print-tools" role="toolbar" aria-label="Print tools">
            {kind === 'dxf' && (
              <button
                type="button"
                class={`btn small${tool === 'measure' ? ' on' : ''}`}
                aria-pressed={tool === 'measure'}
                onClick={() => {
                  setTool(tool === 'measure' ? 'pan' : 'measure');
                  setPicks([]);
                }}
                data-testid="print-measure"
                title="Tap lines, circles and arcs to measure them; two picks measure between them"
              >
                ⟷ Measure
              </button>
            )}
            <button type="button" class={`btn small${tool === 'note' ? ' on' : ''}`} aria-pressed={tool === 'note'} onClick={() => setTool(tool === 'note' ? 'pan' : 'note')} data-testid="print-note" title="Tap the print to pin a note there">
              ✎ Note
            </button>
          </div>
        }
      />
      {tool === 'measure' && drawing && (picks.length > 0 || result) && (
        <div class="result-card print-result" role="region" aria-label="Measurement" aria-live="polite" data-testid="print-result">
          <div class="result-head">
            <span class="result-tool">Measure on the print · {drawing.unitName}</span>
            <button type="button" class="btn icon small" aria-label="Clear measurement" onClick={() => setPicks([])} data-testid="print-result-clear">
              ×
            </button>
          </div>
          {result ? (
            <>
              <div class="result-value" data-testid="print-result-value">
                {formatValue(result.primary as Value, units)}
              </div>
              <div class="result-title" data-testid="print-result-title">
                {result.title}
              </div>
              {result.values.length > 0 && (
                <dl class="result-lines">
                  {result.values.map((v) => (
                    <div key={v.key} data-key={v.key}>
                      <dt>{v.label}</dt>
                      <dd>{formatValue(v as Value, units)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <button type="button" class="btn primary add-callout" onClick={addCallout} data-testid="print-add-callout">
                + Add callout
              </button>
            </>
          ) : (
            <div class="result-prompt">{picks[0]?.kind === 'point' ? `${picks[0].what}: tap a second point, line or circle.` : 'Tap a second line, circle or point.'}</div>
          )}
        </div>
      )}
      {(pinningCallout || tool === 'note') && (
        <div class="print-banner" role="status" data-testid="print-banner">
          {pinningCallout ? `Tap the print where callout ${pinningCallout.n} goes.` : 'Tap the print where the note goes.'}
          <button
            type="button"
            class="btn small"
            onClick={() => {
              store.dispatch({ type: 'workspace/pinning', id: null });
              setTool('pan');
            }}
            data-testid="print-banner-cancel"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
