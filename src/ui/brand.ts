/**
 * Branding (user request): the author's own icon and page title, kept in the package
 * (`manifest.brand`) so every copy of the part shows them. An uploaded icon is shrunk to icon size
 * first, then cropped square from the centre, so the package carries a few kilobytes, never a photo.
 */
import { parseTheme, type ThemeSpec } from './theme';

export const APP_NAME = 'Portable Parts';
export const APP_TAGLINE = '(free forever)';

/** Pixel size of a stored icon (sharp in the header and as a browser-tab icon on high-density screens). */
export const ICON_PX = 64;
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

/**
 * The source rectangle for "shrink so the short side is `size`, then crop the centre square":
 * the same pixels as cropping the centre square of the original and scaling it to `size`.
 */
export function centreSquare(w: number, h: number): { sx: number; sy: number; side: number } {
  const side = Math.min(w, h);
  return { sx: Math.floor((w - side) / 2), sy: Math.floor((h - side) / 2), side };
}

/** Read an image file and make the stored icon: downscaled to ICON_PX, cropped square from the centre. */
export async function makeIcon(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    let w = img.naturalWidth || 512;
    let h = img.naturalHeight || 512;
    // Downscale first, halving at a time (smooth result), until the short side is near ICON_PX.
    let src: CanvasImageSource = img;
    while (Math.min(w, h) / 2 >= ICON_PX) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w / 2));
      c.height = Math.max(1, Math.round(h / 2));
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, c.width, c.height);
      src = c;
      w = c.width;
      h = c.height;
    }
    // Last step: short side to exactly ICON_PX, then crop the centre square.
    const k = ICON_PX / Math.min(w, h);
    const sw = Math.max(ICON_PX, Math.round(w * k));
    const sh = Math.max(ICON_PX, Math.round(h * k));
    const scaled = document.createElement('canvas');
    scaled.width = sw;
    scaled.height = sh;
    const sg = scaled.getContext('2d')!;
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(src, 0, 0, sw, sh);
    const out = document.createElement('canvas');
    out.width = out.height = ICON_PX;
    const { sx, sy } = centreSquare(sw, sh);
    out.getContext('2d')!.drawImage(scaled, sx, sy, ICON_PX, ICON_PX, 0, 0, ICON_PX, ICON_PX);
    // WebP where the browser can write it (smaller), PNG otherwise; both keep transparency.
    const webp = out.toDataURL('image/webp', 0.9);
    const png = out.toDataURL('image/png');
    return webp.startsWith('data:image/webp') && webp.length < png.length ? webp : png;
  } catch {
    throw new Error("This picture couldn't be read. Try a PNG, JPEG, WebP or SVG file.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The default tab icon (the Portable Parts cube), as in index.html. */
export const DEFAULT_FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 0v10m0 0 9-5m-9 5-9-5' fill='none' stroke='%234ea1ff' stroke-width='2' stroke-linejoin='round'/%3E%3C/svg%3E";

export function applyFavicon(icon: string | undefined): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) link.href = icon ?? DEFAULT_FAVICON;
}
