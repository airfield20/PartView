import { useEffect, useRef, useState } from 'preact/hooks';
import { saveAccountBranding } from '../src/cloud/api';
import { APP_NAME, BRAND_TITLE_MAX, makeIcon, type Brand } from '../src/ui/brand';
import { DEFAULT_CUSTOM, THEMES, type CustomColours, type ThemeId } from '../src/ui/theme';

export function BrandFields({ brand, onChange, busy, onBusy }: {
  brand: Brand;
  onChange: (brand: Brand) => void;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [error, setError] = useState('');
  const custom = brand.theme?.colours ?? DEFAULT_CUSTOM;
  const paletteFields: [keyof CustomColours, string][] = [
    ['bg', 'Background'], ['surface', 'Panels'], ['text', 'Text'], ['accent', 'Accent'],
  ];

  async function upload(file?: File) {
    if (!file) return;
    setError('');
    onBusy(true);
    try {
      onChange({ ...brand, icon: await makeIcon(file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      onBusy(false);
    }
  }

  return (
    <fieldset class="branding-fields" disabled={busy}>
      <label>
        Page title
        <input value={brand.title ?? ''} maxLength={BRAND_TITLE_MAX} placeholder={APP_NAME} onInput={(event) => onChange({ ...brand, title: event.currentTarget.value })} />
      </label>
      <div class="branding-icon">
        {brand.icon && <img src={brand.icon} width="48" height="48" alt="Current part icon" />}
        <label>
          Part icon
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={(event) => {
            void upload(event.currentTarget.files?.[0]);
            event.currentTarget.value = '';
          }} />
        </label>
        {brand.icon && <button class="btn" type="button" onClick={() => onChange({ ...brand, icon: undefined })}>Remove icon</button>}
      </div>
      {error && <p class="error" role="alert">{error}</p>}
      <label>
        Theme
        <select value={brand.theme?.id ?? 'dark'} onChange={(event) => {
          const id = event.currentTarget.value as ThemeId;
          onChange({ ...brand, theme: id === 'custom' ? { id, colours: custom } : { id } });
        }}>
          {THEMES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {brand.theme?.id === 'custom' && (
        <div class="branding-colours">
          {paletteFields.map(([name, label]) => (
            <label key={name}>
              {label}
              <input type="color" value={custom[name]} onInput={(event) => onChange({ ...brand, theme: { id: 'custom', colours: { ...custom, [name]: event.currentTarget.value } } })} />
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

export function AccountBrandingDialog({ initial, onClose, onSaved }: {
  initial: Brand | null;
  onClose: () => void;
  onSaved: (brand: Brand | null) => void;
}) {
  const [brand, setBrand] = useState<Brand>(initial ?? {});
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const busy = uploading || saving;

  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);

  async function save() {
    setSaving(true);
    setError('');
    try {
      onSaved((await saveAccountBranding(brand)).brand);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <dialog ref={ref} class="entry-dialog upload-card" aria-labelledby="account-branding" onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void save();
      }}>
        <h2 id="account-branding">Default branding</h2>
        <p class="hint">Used for new parts and loose-file uploads unless a project folder has its own branding.</p>
        <BrandFields brand={brand} onChange={setBrand} busy={busy} onBusy={setUploading} />
        {error && <p class="error" role="alert">{error}</p>}
        <div class="card-actions edit-actions">
          <button class="btn edit-delete" type="button" disabled={busy} onClick={() => setBrand({})}>Reset defaults</button>
          <button class="btn" type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button class="btn primary" type="submit" disabled={busy}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </dialog>
  );
}
