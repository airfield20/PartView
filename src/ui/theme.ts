/**
 * Themes (user request): dark, light, blueprint (blue and white), monochrome (black and white),
 * hacker (black and green), or a custom scheme from four colours. The author's choice travels in
 * the package (`manifest.brand.theme`), so the machinist sees the part the way it was set up.
 * Prints and drawings stay black on white paper in every theme.
 */

export type ThemeId = 'dark' | 'light' | 'shop' | 'blueprint' | 'mono' | 'hacker' | 'custom';

export interface CustomColours {
  bg: string;
  surface: string;
  text: string;
  accent: string;
}

export interface ThemeSpec {
  id: ThemeId;
  /** Only for 'custom'. */
  colours?: CustomColours;
}

/** CSS variables plus the 3D view's colours. */
export interface Palette {
  css: Record<string, string>;
  scheme: 'dark' | 'light';
  viewer: { bg: string; model: string; edge: string; wire: string; grid1: string; grid2: string };
}

export const THEMES: { id: ThemeId; label: string; swatch: [string, string, string] }[] = [
  { id: 'dark', label: 'Dark', swatch: ['#0f1318', '#1a2028', '#4ea1ff'] },
  { id: 'light', label: 'Light', swatch: ['#f4f6f9', '#ffffff', '#1f6feb'] },
  { id: 'shop', label: 'Shop (high contrast)', swatch: ['#000000', '#ffffff', '#ffd400'] },
  { id: 'blueprint', label: 'Blueprint', swatch: ['#0b3a6e', '#ffffff', '#5fa8ff'] },
  { id: 'mono', label: 'Monochrome', swatch: ['#ffffff', '#000000', '#7a7a7a'] },
  { id: 'hacker', label: 'Hacker', swatch: ['#000000', '#0b140b', '#33ff66'] },
  { id: 'custom', label: 'Custom', swatch: ['#2b2d42', '#edf2f4', '#ef233c'] },
];

export const DEFAULT_CUSTOM: CustomColours = { bg: '#2b2d42', surface: '#3a3d5c', text: '#edf2f4', accent: '#ef233c' };

const css = (o: { bg: string; surface: string; surface2: string; border: string; text: string; muted: string; accent: string; accentInk: string; desk: string }) => ({
  '--bg': o.bg,
  '--surface': o.surface,
  '--surface-2': o.surface2,
  '--border': o.border,
  '--text': o.text,
  '--muted': o.muted,
  '--accent': o.accent,
  '--accent-ink': o.accentInk,
  '--desk': o.desk,
});

const FIXED: Record<Exclude<ThemeId, 'custom'>, Palette> = {
  dark: {
    scheme: 'dark',
    css: css({ bg: '#0f1318', surface: '#1a2028', surface2: '#232b35', border: '#323c48', text: '#e8edf3', muted: '#9aa7b6', accent: '#4ea1ff', accentInk: '#06121f', desk: '#3a3f47' }),
    viewer: { bg: '#161b22', model: '#9fb2c6', edge: '#0b0f14', wire: '#c9d4e0', grid1: '#3b4450', grid2: '#262d36' },
  },
  light: {
    scheme: 'light',
    css: css({ bg: '#eef1f5', surface: '#ffffff', surface2: '#e6eaf0', border: '#c9d1db', text: '#17202b', muted: '#556273', accent: '#1f6feb', accentInk: '#ffffff', desk: '#cfd5dd' }),
    viewer: { bg: '#e7ebf0', model: '#a7b6c7', edge: '#1d2530', wire: '#3b4a5c', grid1: '#b9c2cd', grid2: '#d4dae2' },
  },
  // M11: high contrast for the shop floor: black, white, safety yellow; readable at arm's length.
  shop: {
    scheme: 'dark',
    css: css({ bg: '#000000', surface: '#111111', surface2: '#1c1c1c', border: '#bdbdbd', text: '#ffffff', muted: '#e0e0e0', accent: '#ffd400', accentInk: '#000000', desk: '#2a2a2a' }),
    viewer: { bg: '#000000', model: '#c8ccd0', edge: '#000000', wire: '#ffffff', grid1: '#5a5a5a', grid2: '#2a2a2a' },
  },
  blueprint: {
    scheme: 'dark',
    css: css({ bg: '#0a3566', surface: '#0f4582', surface2: '#13509a', border: '#5b8fd0', text: '#ffffff', muted: '#bcd5f3', accent: '#ffffff', accentInk: '#0a3566', desk: '#082b52' }),
    viewer: { bg: '#0d4380', model: '#2a6cb8', edge: '#ffffff', wire: '#ffffff', grid1: '#4f86cc', grid2: '#2c66ad' },
  },
  mono: {
    scheme: 'light',
    css: css({ bg: '#ffffff', surface: '#ffffff', surface2: '#eeeeee', border: '#000000', text: '#000000', muted: '#4a4a4a', accent: '#000000', accentInk: '#ffffff', desk: '#a0a0a0' }),
    viewer: { bg: '#ffffff', model: '#e4e4e4', edge: '#000000', wire: '#000000', grid1: '#b5b5b5', grid2: '#e2e2e2' },
  },
  hacker: {
    scheme: 'dark',
    css: css({ bg: '#000000', surface: '#050c06', surface2: '#0a160c', border: '#1d6b2c', text: '#33ff66', muted: '#22b84a', accent: '#33ff66', accentInk: '#000000', desk: '#001a06' }),
    viewer: { bg: '#000000', model: '#0f3818', edge: '#33ff66', wire: '#33ff66', grid1: '#14632a', grid2: '#0a3314' },
  },
};

/* ---- colour helpers (hex #rrggbb) ---- */
const rgb = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hex = (c: [number, number, number]) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
/** a × (1 − t) + b × t */
export const mix = (a: string, b: string, t: number) => {
  const x = rgb(a);
  const y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};
const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

/** A whole palette from the four colours the author picks. */
function customPalette(c: CustomColours): Palette {
  const dark = luminance(c.bg) < 0.35;
  const accentInk = luminance(c.accent) > 0.4 ? '#000000' : '#ffffff';
  return {
    scheme: dark ? 'dark' : 'light',
    css: css({
      bg: c.bg,
      surface: c.surface,
      surface2: mix(c.surface, c.text, 0.08),
      border: mix(c.surface, c.text, 0.25),
      text: c.text,
      muted: mix(c.text, c.bg, 0.35),
      accent: c.accent,
      accentInk,
      desk: mix(c.bg, dark ? '#ffffff' : '#000000', 0.12),
    }),
    viewer: {
      bg: mix(c.bg, c.surface, 0.5),
      model: mix(c.surface, c.text, 0.45),
      edge: dark ? mix(c.bg, '#000000', 0.6) : mix(c.text, '#000000', 0.3),
      wire: c.text,
      grid1: mix(c.bg, c.text, 0.22),
      grid2: mix(c.bg, c.text, 0.1),
    },
  };
}

export function paletteFor(t: ThemeSpec | undefined): Palette {
  if (!t || t.id === 'dark') return FIXED.dark;
  if (t.id === 'custom') return customPalette(t.colours ?? DEFAULT_CUSTOM);
  return FIXED[t.id] ?? FIXED.dark;
}

/** A theme from a package, checked (anything unknown falls back to dark). */
export function parseTheme(raw: unknown): ThemeSpec | undefined {
  const t = raw as Partial<ThemeSpec> | undefined;
  if (!t || typeof t.id !== 'string' || !THEMES.some((x) => x.id === t.id)) return undefined;
  if (t.id !== 'custom') return { id: t.id };
  const c = t.colours as Partial<CustomColours> | undefined;
  if (!c || !isHex(c.bg) || !isHex(c.surface) || !isHex(c.text) || !isHex(c.accent)) return { id: 'custom', colours: { ...DEFAULT_CUSTOM } };
  return { id: 'custom', colours: { bg: c.bg.toLowerCase(), surface: c.surface.toLowerCase(), text: c.text.toLowerCase(), accent: c.accent.toLowerCase() } };
}

/** Put a palette on the page (CSS variables, colour scheme, browser bar colour). */
export function applyPalette(p: Palette): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(p.css)) root.style.setProperty(k, v);
  root.style.colorScheme = p.scheme;
  root.dataset.scheme = p.scheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.css['--bg']);
}
