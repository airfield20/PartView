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
