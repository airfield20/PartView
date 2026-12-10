/**
 * Display menu under the view cube: edges (lines / smooth), colour (STEP colours / none),
 * style (solid / wireframe). Session settings in the store; the viewer applies them.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import type { ViewSettings } from '../store/state';

type Key = 'edges' | 'colour' | 'style';
const GROUPS: { key: Key; label: string; options: { value: string; label: string }[] }[] = [
  { key: 'edges', label: 'Edges', options: [{ value: 'lines', label: 'Lines' }, { value: 'smooth', label: 'Smooth' }] },
  { key: 'colour', label: 'Colour', options: [{ value: 'colour', label: 'Colour' }, { value: 'none', label: 'No colour' }] },
  { key: 'style', label: 'Style', options: [{ value: 'solid', label: 'Solid' }, { value: 'wireframe', label: 'Wireframe' }] },
];

export function DisplayMenu({ hasColours }: { hasColours: boolean }) {
  const view = useStore((s) => s.view);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const set = (key: Key, value: string) => store.dispatch({ type: 'view/display', display: { [key]: value } as Partial<ViewSettings> });

  return (
    // Escape is also handled here, where focus is, so it works even before the window listener is attached.
    <div class="display-menu" ref={root} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        class="btn display-toggle"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        data-testid="display-toggle"
        title="Display options"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          <circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2" />
          <circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2" />
        </svg>
        Display
      </button>
      {open && (
        <div class="display-panel" role="group" aria-label="Display options" data-testid="display-panel">
          {GROUPS.map((g) => (
            <div class="display-group" key={g.key} role="radiogroup" aria-label={g.label}>
              <div class="display-label">{g.label}</div>
              <div class="segmented">
                {g.options.map((o) => (
                  <button
                    type="button"
                    role="radio"
                    key={o.value}
                    aria-checked={view[g.key] === o.value}
                    class={view[g.key] === o.value ? 'on' : ''}
                    onClick={() => set(g.key, o.value)}
                    data-testid={`display-${g.key}-${o.value}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              {g.key === 'colour' && !hasColours && <div class="display-note">This file has no colours.</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
