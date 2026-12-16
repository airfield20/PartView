/**
 * A DXF print's drawing (parsed once per file) and how it sits on its sheet: drawing units →
 * sheet CSS pixels (y down) → page coordinates 0..1 (what pins store).
 */
import { fileContent } from '../store/content';
import { parseDxf, type DxfDrawing, type P2 } from './dxf';
import { WEB_VIEWER } from '../web/pieces';

export type { DxfDrawing, Shape } from './dxf';

const cache = new Map<string, Promise<DxfDrawing>>();

export function dxfDrawing(fileId: string): Promise<DxfDrawing> {
  let d = cache.get(fileId);
  if (!d) {
    const blob = fileContent.get(fileId);
    if (!blob) return Promise.reject(new Error('the file is gone'));
    d = blob.text().then(async (text) => {
      // The web viewer downloads the DXF reader first (src/web/dxfParser.ts); elsewhere it's built in.
      if (WEB_VIEWER) await (await import('../web/dxfParser')).loadDxfParser();
      return parseDxf(text);
    });
    d.catch(() => cache.delete(fileId));
    cache.set(fileId, d);
  }
  return d;
}

/** The sheet: the drawing's extents plus a margin; the long side is SHEET_PX CSS pixels at zoom 1. */
const SHEET_PX = 1600;
export function sheetFrame(d: DxfDrawing) {
  const [bx0, by0, bx1, by1] = d.box;
  const m = Math.max(bx1 - bx0, by1 - by0, 1e-9) * 0.04;
  const x0 = bx0 - m;
  const y1 = by1 + m;
  const W = Math.max(bx1 - bx0 + 2 * m, 1e-9);
  const H = Math.max(by1 - by0 + 2 * m, 1e-9);
  const k = SHEET_PX / Math.max(W, H);
  return { x0, y1, W, H, w: W * k, h: H * k, pxPerUnit: k };
}

/** Page coordinates (0..1 from the top left) → drawing units, and back. */
export function pageToDrawing(d: DxfDrawing, xy: [number, number]): P2 {
  const f = sheetFrame(d);
  return [f.x0 + xy[0] * f.W, f.y1 - xy[1] * f.H];
}
export function drawingToPage(d: DxfDrawing, p: P2): [number, number] {
  const f = sheetFrame(d);
  return [(p[0] - f.x0) / f.W, (f.y1 - p[1]) / f.H];
}
