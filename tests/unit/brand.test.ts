import { describe, expect, it } from 'vitest';
import { brandJson, centreSquare, parseBrand } from '../../src/ui/brand';
import { mix, paletteFor, parseTheme } from '../../src/ui/theme';
import { manifestJson, parseManifest } from '../../src/codec/codec';
import type { Manifest } from '../../src/store/state';

const ICON = 'data:image/png;base64,' + 'A'.repeat(400);

describe('branding and themes (user request)', () => {
  it('keeps a valid icon, title and theme; drops the rest', () => {
    expect(parseBrand({ icon: ICON, title: '  Acme Machining  ', theme: { id: 'blueprint' } })).toEqual({ icon: ICON, title: 'Acme Machining', theme: { id: 'blueprint' } });
    expect(parseBrand({ icon: 'https://evil.example/x.png', title: '', theme: { id: 'neon' } })).toBeUndefined();
    expect(parseBrand({ icon: 'data:image/png;base64,' + 'A'.repeat(60_000) })).toBeUndefined(); // too big for an icon
    expect(parseBrand({ title: 'x'.repeat(200) })!.title).toHaveLength(60);
  });

  it('custom themes keep their four colours; bad colours fall back', () => {
    expect(parseTheme({ id: 'custom', colours: { bg: '#112233', surface: '#223344', text: '#FFFFFF', accent: '#ff0000' } })).toEqual({ id: 'custom', colours: { bg: '#112233', surface: '#223344', text: '#ffffff', accent: '#ff0000' } });
    expect(parseTheme({ id: 'custom', colours: { bg: 'red' } })!.colours!.bg).toMatch(/^#[0-9a-f]{6}$/);
    const p = paletteFor({ id: 'custom', colours: { bg: '#000000', surface: '#101010', text: '#ffffff', accent: '#ffff00' } });
    expect(p.scheme).toBe('dark');
    expect(p.css['--accent-ink']).toBe('#000000'); // dark text on a light accent
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('the default (dark, no icon, no title) writes nothing to the package', () => {
    expect(brandJson({ theme: { id: 'dark' } })).toBeUndefined();
    expect(brandJson(undefined)).toBeUndefined();
  });

  it('icons are cropped square from the centre after downscaling', () => {
    // A 64 × 128 (portrait) downscaled picture: the middle 64 rows.
    expect(centreSquare(64, 128)).toEqual({ sx: 0, sy: 32, side: 64 });
    expect(centreSquare(171, 64)).toEqual({ sx: 53, sy: 0, side: 64 });
  });

  it('a package carries the brand and opens with it', () => {
    const m: Manifest = { v: 1, title: 'Part', units: { display: 'mm', decimals: 3 }, files: [{ id: 'f0', name: 'a.step', type: 'step', bytes: 3 }], views: [], replies: [], brand: { icon: ICON, title: 'Acme', theme: { id: 'hacker' } } };
    const back = parseManifest(manifestJson(m));
    expect(back.brand).toEqual({ icon: ICON, title: 'Acme', theme: { id: 'hacker' } });
  });
});
