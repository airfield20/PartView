/**
 * Display menu under the view cube: edges (lines / smooth), colour (STEP colours / none),
 * style (solid / wireframe). Session settings in the store; the viewer applies them.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import type { DeviceSettings, ViewSettings } from '../store/state';
import { THEMES, type ThemeId } from './theme';
import { wakeLockSupported } from './device';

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
        <span class="btn-label">Display</span>
      </button>
      {open && (
        <div class="display-panel" role="group" aria-label="Display options" data-testid="display-panel">
          <button
            type="button"
            class="btn showcase-btn"
            onClick={() => {
              setOpen(false);
              store.dispatch({ type: 'showcase/set', on: true });
            }}
            data-testid="display-showcase"
            title="Hide everything but the model, its zero and the view cube (Esc to come back)"
          >
            Show only the model
          </button>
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
          <DeviceSettingsGroup />
        </div>
      )}
    </div>
  );
}

/** M11: settings for this device only (not shared with the part). */
function DeviceSettingsGroup() {
  const device = useStore((s) => s.device);
  const mode = useStore((s) => s.mode);
  const partTheme = useStore((s) => s.manifest.brand?.theme?.id ?? 'dark');
  const set = (d: Partial<DeviceSettings>) => store.dispatch({ type: 'device/set', device: d });
  const wakeOk = wakeLockSupported();
  return (
    <div class="display-group device-group" data-testid="device-settings">
      <div class="display-label">This device</div>
      <label class="device-row">
        <span>Theme</span>
        <select
          value={device.theme?.id ?? ''}
          onChange={(e) => {
            const v = e.currentTarget.value as ThemeId | '';
            set({ theme: v ? { id: v } : null });
          }}
          data-testid="device-theme"
        >
          <option value="">The part's ({THEMES.find((t) => t.id === partTheme)?.label ?? 'Dark'})</option>
          {THEMES.filter((t) => t.id !== 'custom').map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label class="device-row">
        <span>
          Keep screen on
          <em class="display-note">{!wakeOk ? 'Not supported by this browser.' : mode === 'view' ? 'While viewing a part.' : 'In Machinist View.'}</em>
        </span>
        <input type="checkbox" class="switch" checked={device.wake} disabled={!wakeOk} onChange={(e) => set({ wake: e.currentTarget.checked })} data-testid="device-wake" />
      </label>
      <label class="device-row">
        <span>
          Big buttons
          <em class="display-note">For gloves.</em>
        </span>
        <input type="checkbox" class="switch" checked={device.gloves} onChange={(e) => set({ gloves: e.currentTarget.checked })} data-testid="device-gloves" />
      </label>
      <label class="device-row">
        <span>
          S Pen button from a distance
          <em class="display-note">
            The pen button deselects even with the pen away from the screen. Set Air actions to use media controls. Takes over play/pause while on.
          </em>
        </span>
        <input type="checkbox" class="switch" checked={device.penRemote} onChange={(e) => set({ penRemote: e.currentTarget.checked })} data-testid="device-pen-remote" />
      </label>
    </div>
  );
}
