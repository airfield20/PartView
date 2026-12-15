/** Theme data and validation shared by packages and Cloud settings. */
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

export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

/** A theme from a package, checked (anything unknown falls back to dark). */
export function parseTheme(raw: unknown): ThemeSpec | undefined {
  const t = raw as Partial<ThemeSpec> | undefined;
  if (!t || typeof t.id !== 'string' || !THEMES.some((x) => x.id === t.id)) return undefined;
  if (t.id !== 'custom') return { id: t.id };
  const c = t.colours as Partial<CustomColours> | undefined;
  if (!c || !isHex(c.bg) || !isHex(c.surface) || !isHex(c.text) || !isHex(c.accent)) return { id: 'custom', colours: { ...DEFAULT_CUSTOM } };
  return { id: 'custom', colours: { bg: c.bg.toLowerCase(), surface: c.surface.toLowerCase(), text: c.text.toLowerCase(), accent: c.accent.toLowerCase() } };
}
