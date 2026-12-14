/**
 * The app's name in the header, and (author mode) its settings: the author's own icon and page
 * title, and the theme (user request). Hovering the name shows Edit; on touch screens Edit is
 * always shown. Everything set here travels in the package, so the machinist sees it too.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { APP_NAME, APP_TAGLINE, BRAND_TITLE_MAX, applyFavicon, makeIcon, type Brand } from './brand';
import { DEFAULT_CUSTOM, THEMES, applyPalette, paletteFor, type CustomColours, type ThemeId } from './theme';
import { Viewer } from '../viewer/viewer';

/** Apply the brand to the page: theme colours (CSS and 3D view) and the tab icon. */
export function useBrandEffects(): void {
  // This device's theme (M11) wins over the part's.
  const theme = useStore((s) => s.device.theme ?? s.manifest.brand?.theme);
  const icon = useStore((s) => s.manifest.brand?.icon);
  useEffect(() => {
    const p = paletteFor(theme);
    applyPalette(p);
    Viewer.setPalette(p.viewer);
  }, [theme]);
  useEffect(() => applyFavicon(icon), [icon]);
}

function CubeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 0v10m0 0 9-5m-9 5-9-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
    </svg>
  );
}

export function BrandArea() {
  const brand = useStore((s) => s.manifest.brand);
  const mode = useStore((s) => s.mode);
  const [open, setOpen] = useState(false);
  const name = brand?.title || APP_NAME;
  return (
    <div class={`brand${mode === 'author' ? ' editable' : ''}`} data-testid="brand">
      {brand?.icon ? <img class="brand-icon" src={brand.icon} alt="" width={22} height={22} data-testid="brand-icon" /> : <CubeIcon />}
      <span class="brand-name" data-testid="brand-name">
        {name}
        {!brand?.title && <span class="brand-tag"> {APP_TAGLINE}</span>}
      </span>
      {mode === 'author' && (
        <button type="button" class="btn small brand-edit" onClick={() => setOpen(true)} data-testid="brand-edit" title="Your icon, page title and theme" aria-label="Edit your icon, page title and theme">
          ✎<span class="be-text"> Edit</span>
        </button>
      )}
      {open && <BrandDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function BrandDialog({ onClose }: { onClose: () => void }) {
  const brand = useStore((s) => s.manifest.brand) ?? {};
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Brand>) => {
    const next: Brand = { ...(store.getState().manifest.brand ?? {}), ...patch };
    for (const k of Object.keys(next) as (keyof Brand)[]) if (next[k] === undefined || next[k] === '') delete next[k];
    store.dispatch({ type: 'brand/set', brand: Object.keys(next).length ? next : undefined });
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    dialog.current?.querySelector<HTMLElement>('input[type=text]')?.focus();
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const themeId: ThemeId = brand.theme?.id ?? 'dark';
  const custom: CustomColours = brand.theme?.colours ?? DEFAULT_CUSTOM;
  const setCustom = (k: keyof CustomColours, v: string) => set({ theme: { id: 'custom', colours: { ...custom, [k]: v.toLowerCase() } } });
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      set({ icon: await makeIcon(f) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="share-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="share-panel brand-dialog" role="dialog" aria-modal="true" aria-labelledby="brand-heading" ref={dialog} data-testid="brand-dialog">
        <div class="share-head">
          <h2 id="brand-heading">Your branding and theme</h2>
          <button type="button" class="btn icon small" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <p class="share-note">Saved in every link and file you share, so the machinist sees them too.</p>

        <div class="bd-row">
          <div class="bd-icon-box">
            {brand.icon ? <img src={brand.icon} alt="Your icon" width={64} height={64} data-testid="bd-icon-preview" /> : <CubeIcon />}
          </div>
          <div class="bd-icon-actions">
            <div class="display-label">Icon</div>
            <div class="editor-row">
              <button type="button" class="btn" onClick={() => fileInput.current?.click()} disabled={busy} data-testid="bd-icon-upload">
                {busy ? 'Reading…' : brand.icon ? 'Change icon…' : 'Upload icon…'}
              </button>
              {brand.icon && (
                <button type="button" class="btn" onClick={() => set({ icon: undefined })} data-testid="bd-icon-remove">
                  Use the Portable Parts icon
                </button>
              )}
            </div>
            <p class="share-note">Shrunk to icon size and cropped square from the centre.</p>
            {error && (
              <p class="err" role="alert">
                {error}
              </p>
            )}
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              hidden
              data-testid="bd-icon-input"
              onChange={(e) => {
                const input = e.currentTarget;
                void upload(input.files?.[0]);
                input.value = '';
              }}
            />
          </div>
        </div>

        <label class="bd-title">
          <span class="display-label">Page title</span>
          <input
            type="text"
            value={brand.title ?? ''}
            maxLength={BRAND_TITLE_MAX}
            placeholder={`${APP_NAME} ${APP_TAGLINE}`}
            onInput={(e) => set({ title: e.currentTarget.value.slice(0, BRAND_TITLE_MAX) || undefined })}
            data-testid="bd-title"
          />
        </label>

        <div class="display-label">Theme</div>
        <div class="bd-themes" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              type="button"
              key={t.id}
              role="radio"
              aria-checked={themeId === t.id}
              class={`bd-theme${themeId === t.id ? ' on' : ''}`}
              onClick={() => set({ theme: t.id === 'dark' ? undefined : t.id === 'custom' ? { id: 'custom', colours: { ...custom } } : { id: t.id } })}
              data-testid={`theme-${t.id}`}
            >
              <span class="bd-swatch" aria-hidden="true">
                {(t.id === 'custom' ? [custom.bg, custom.text, custom.accent] : t.swatch).map((c, i) => (
                  <span key={i} style={{ background: c }} />
                ))}
              </span>
              {t.label}
            </button>
          ))}
        </div>
        {themeId === 'custom' && (
          <div class="bd-custom" data-testid="theme-custom-colours">
            {(
              [
                ['bg', 'Background'],
                ['surface', 'Panels'],
                ['text', 'Text'],
                ['accent', 'Accent'],
              ] as [keyof CustomColours, string][]
            ).map(([k, label]) => (
              <label key={k} class="bd-colour">
                <input type="color" value={custom[k]} onInput={(e) => setCustom(k, e.currentTarget.value)} data-testid={`theme-colour-${k}`} />
                {label}
              </label>
            ))}
          </div>
        )}

        <div class="editor-actions">
          <button type="button" class="btn primary" onClick={onClose} data-testid="bd-done">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
