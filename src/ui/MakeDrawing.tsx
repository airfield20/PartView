/**
 * "Make a drawing" (plan M9d): pick the views for a drawing of the open model. Each choice is a
 * button with a picture of the part from that side, drawn by projecting the model in drawing style
 * (fast: one hidden viewer, one render per view), and the view's name.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { useStore } from '../store/store';
import { modelContent } from '../store/content';
import { shownModelId } from '../store/state';
import type { StepModel } from '../importers/stepModel';
import { Viewer } from '../viewer/viewer';
import { DRAWING_VIEWS, drawingFile, type DrawingViewId } from '../prints/drawing';
import { addDrawingLines } from './DrawingPane';

const THUMB_W = 200;
const THUMB_H = 150;

/** Pictures of the model from each drawing view (data URLs), made one view at a time. */
async function thumbnails(model: StepModel, onOne: (id: DrawingViewId, url: string) => void, signal: { stop: boolean }): Promise<void> {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${THUMB_W}px;height:${THUMB_H}px;`;
  document.body.appendChild(host);
  const v = new Viewer(host);
  try {
    v.setProjection('ortho');
    v.showModel(model);
    v.setDrawingStyle();
    for (const d of DRAWING_VIEWS) {
      if (signal.stop) return;
      v.fitTight(d.dir, model.positions);
      const off = addDrawingLines(v, model, d.dir, false);
      onOne(d.id, v.renderNow().toDataURL('image/png'));
      off();
      // Let the dialog paint between views.
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    v.dispose();
    host.remove();
  }
}

export function MakeDrawingDialog({ onClose, onMake }: { onClose: () => void; onMake: (file: File) => void }) {
  const modelId = useStore(shownModelId);
  const name = useStore((s) => s.manifest.files.find((f) => f.id === modelId)?.name ?? 'Part');
  const count = useStore((s) => s.manifest.files.filter((f) => f.type === 'drawing').length);
  const [pics, setPics] = useState<Partial<Record<DrawingViewId, string>>>({});
  const [chosen, setChosen] = useState<DrawingViewId[]>(['front', 'top', 'right', 'iso']);
  const [hidden, setHidden] = useState(true);
  const [title, setTitle] = useState(() => `${name.replace(/\.(step|stp)$/i, '')} drawing${count ? ` ${count + 1}` : ''}`);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const model = modelId ? modelContent.get<StepModel>(modelId) : undefined;
    if (!model) return;
    const signal = { stop: false };
    void thumbnails(model, (id, url) => setPics((p) => ({ ...p, [id]: url })), signal);
    return () => {
      signal.stop = true;
    };
  }, [modelId]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    dialog.current?.querySelector<HTMLElement>('button.dv-choice')?.focus();
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const toggle = (id: DrawingViewId) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  // Views keep the order of the list (Front, Top, Right, Isometric …), like a drawing sheet.
  const ordered = DRAWING_VIEWS.map((d) => d.id).filter((id) => chosen.includes(id));
  return (
    <div class="share-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="share-panel make-drawing" role="dialog" aria-modal="true" aria-labelledby="md-title" ref={dialog} data-testid="make-drawing">
        <div class="share-head">
          <h2 id="md-title">Make a drawing</h2>
          <button type="button" class="btn icon small" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <p class="share-note">Choose the views. Every line, corner and face on the drawing can be tapped to measure it from the 3D model.</p>
        <div class="dv-choices" role="group" aria-label="Views">
          {DRAWING_VIEWS.map((d) => (
            <button type="button" key={d.id} class={`dv-choice${chosen.includes(d.id) ? ' on' : ''}`} aria-pressed={chosen.includes(d.id)} onClick={() => toggle(d.id)} data-testid={`dv-choice-${d.id}`}>
              <span class="dv-thumb">{pics[d.id] ? <img src={pics[d.id]} alt="" data-testid={`dv-thumb-${d.id}`} /> : <span class="dv-thumb-wait" />}</span>
              <span class="dv-choice-name">
                <span class="dv-check" aria-hidden="true">
                  {chosen.includes(d.id) ? '✓' : ''}
                </span>
                {d.label}
              </span>
            </button>
          ))}
        </div>
        <div class="md-options">
          <label class="md-name">
            Name
            <input type="text" value={title} maxLength={80} onInput={(e) => setTitle(e.currentTarget.value)} data-testid="md-name" />
          </label>
          <label class="md-hidden">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.currentTarget.checked)} data-testid="md-hidden" /> Show hidden lines (dashed)
          </label>
        </div>
        <div class="editor-actions">
          <button type="button" class="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="btn primary"
            disabled={ordered.length === 0}
            onClick={() => {
              onMake(drawingFile({ v: 1, kind: 'drawing', views: ordered, hidden }, (title.trim() || 'Drawing').replace(/[\\/:*?"<>|#&']/g, ' ')));
              onClose();
            }}
            data-testid="md-make"
          >
            Make drawing ({ordered.length} view{ordered.length === 1 ? '' : 's'})
          </button>
        </div>
      </div>
    </div>
  );
}
