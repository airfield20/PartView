import type { Value } from '../measure/measure';
import type { Units } from '../store/state';

/** Human-readable size, binary units (matches Windows Explorer). Exact bytes are shown beside it. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

/**
 * 1234567 → "1,234,567". Deliberately not toLocaleString/Intl: the first Intl call loads
 * ICU number data on the main thread, a 40–50 ms freeze measured in M2.
 */
export function formatInt(n: number): string {
  const s = String(Math.round(n));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatExactBytes(n: number): string {
  return `${formatInt(n)} ${n === 1 ? 'byte' : 'bytes'}`;
}

export function percent(done: number, total: number | null): number | null {
  if (total === null || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

export const DETECTED_LABEL: Record<string, string> = {
  step: 'STEP model',
  pdf: 'PDF',
  dxf: 'DXF drawing',
  png: 'PNG image',
  jpeg: 'JPEG image',
  gif: 'GIF image',
  webp: 'WebP image',
  svg: 'SVG image',
  unknown: 'Unrecognized type',
};

// ---------------------------------------------------------------- measurements (M4)

const MM_PER_IN = 25.4;

/** Fixed decimals without "-0.000". */
function fixed(n: number, d: number): string {
  const s = n.toFixed(d);
  return /^-0\.?0*$/.test(s) ? s.slice(1) : s;
}

/** A length in the session's units: "20.000 mm", "0.7874 in". */
export function formatLength(mm: number, u: Units, withUnit = true): string {
  const v = u.display === 'in' ? mm / MM_PER_IN : mm;
  return withUnit ? `${fixed(v, u.decimals)} ${u.display}` : fixed(v, u.decimals);
}

/** Angles use the same decimals, capped at 3 (0.001° is finer than any part needs). */
export function formatAngle(rad: number, u: Units): string {
  return `${fixed((rad * 180) / Math.PI, Math.min(u.decimals, 3))}°`;
}

/** A measured value as text, number and unit, e.g. "Ø 20.000 mm". */
export function formatValue(v: Value, u: Units): string {
  const pre = v.prefix ? `${v.prefix} ` : '';
  switch (v.q) {
    case 'length':
      // A coordinate (X, Y or Z of a point) is measured from the zero point too.
      return pre + formatLength((v.v as number) - (v.axis !== undefined ? (u.origin?.[v.axis] ?? 0) : 0), u);
    case 'angle':
      return pre + formatAngle(v.v as number, u);
    case 'area': {
      const a = u.display === 'in' ? (v.v as number) / (MM_PER_IN * MM_PER_IN) : (v.v as number);
      return `${fixed(a, u.decimals)} ${u.display}²`;
    }
    case 'point': {
      // From the zero point (user request), when one is set.
      const o = u.origin ?? [0, 0, 0];
      return `(${(v.v as number[]).map((x, i) => formatLength(x - o[i], u, false)).join(', ')}) ${u.display}`;
    }
    case 'size3':
      return `${(v.v as number[]).map((x) => formatLength(x, u, false)).join(' × ')} ${u.display}`;
    case 'count':
      return String(v.v);
    default:
      return String(v.v);
  }
}
