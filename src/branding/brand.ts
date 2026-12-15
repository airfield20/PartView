import { parseTheme, type ThemeSpec } from './theme';

/** Largest icon data URL accepted from a package (characters). */
const ICON_MAX = 48_000;
export const BRAND_TITLE_MAX = 60;

export interface Brand {
  /** data:image/png or data:image/webp, ICON_PX square. */
  icon?: string;
  title?: string;
  theme?: ThemeSpec;
}

export function parseBrand(raw: unknown): Brand | undefined {
  const b = raw as Record<string, unknown> | undefined;
  if (!b || typeof b !== 'object') return undefined;
  const out: Brand = {};
  if (typeof b.icon === 'string' && b.icon.length <= ICON_MAX && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(b.icon)) out.icon = b.icon;
  if (typeof b.title === 'string' && b.title.trim()) out.title = b.title.trim().slice(0, BRAND_TITLE_MAX);
  const theme = parseTheme(b.theme);
  if (theme) out.theme = theme;
  return Object.keys(out).length ? out : undefined;
}

/** Package JSON for a brand, with a fixed key order (deterministic packages); undefined when empty. */
export function brandJson(b: Brand | undefined): Record<string, unknown> | undefined {
  if (!b) return undefined;
  const o: Record<string, unknown> = {};
  if (b.icon) o.icon = b.icon;
  if (b.title) o.title = b.title;
  if (b.theme && b.theme.id !== 'dark') o.theme = b.theme.id === 'custom' ? { id: 'custom', colours: { ...b.theme.colours } } : { id: b.theme.id };
  return Object.keys(o).length ? o : undefined;
}
