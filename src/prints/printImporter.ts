/**
 * Prints (spec F-2 … F-5; plan M9): PDF, images, DXF. The importer checks the file and reads what
 * the UI needs to list it (pages, size); drawing happens in the print pane, on demand.
 */
import type { Importer } from '../importers/registry';
import { openPdf } from './pdf';

export type PrintKind = 'pdf' | 'image' | 'dxf' | 'drawing';

const ascii = (head: Uint8Array, n = 64) => String.fromCharCode(...head.subarray(0, n));

export function printKindOf(name: string, head: Uint8Array): PrintKind | null {
  const n = name.toLowerCase();
  if (n.endsWith('.drawing.json')) return 'drawing';
  if (n.endsWith('.pdf') || ascii(head, 5) === '%PDF-') return 'pdf';
  if (/\.(png|jpe?g|webp|gif|svg)$/.test(n)) return 'image';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image';
  if (head[0] === 0xff && head[1] === 0xd8) return 'image';
  if (n.endsWith('.dxf')) return 'dxf';
  return null;
}

export const isPrintType = (t: string): t is PrintKind => t === 'pdf' || t === 'image' || t === 'dxf' || t === 'drawing';
/** Prints a callout's pin can go on (a drawing shows the model's own callouts instead). */
export const isPinnable = (t: string) => t === 'pdf' || t === 'image' || t === 'dxf';

let seq = 0;

export function createPrintImporters(): Importer[] {
  const pdf: Importer = {
    type: 'pdf',
    priority: 50,
    canHandle: (name, head) => printKindOf(name, head) === 'pdf',
    async load(file, name, ctx) {
      ctx.onProgress({ stage: 'Reading', done: 0, total: file.size });
      // A throwaway id: the print pane opens its own copy by file id.
      const tmp = `import-${++seq}`;
      try {
        const doc = await openPdf(tmp, () => file.arrayBuffer());
        const page = await doc.getPage(1);
        const vp = page.getViewport({ scale: 1 });
        return { info: { kind: 'pdf', pages: doc.numPages, widthPt: Math.round(vp.width), heightPt: Math.round(vp.height) } };
      } catch (err) {
        throw new Error(`"${name}" isn't a readable PDF (${err instanceof Error ? err.message : String(err)}).`);
      } finally {
        const { closePdf } = await import('./pdf');
        closePdf(tmp);
      }
    },
  };
  const image: Importer = {
    type: 'image',
    priority: 50,
    canHandle: (name, head) => printKindOf(name, head) === 'image',
    async load(file, name) {
      if (/\.svg$/i.test(name)) return { info: { kind: 'image', pages: 1 } };
      try {
        const bmp = await createImageBitmap(file);
        const info = { kind: 'image', pages: 1, width: bmp.width, height: bmp.height };
        bmp.close();
        return { info };
      } catch {
        throw new Error(`"${name}" isn't an image this browser can show.`);
      }
    },
  };
  const dxf: Importer = {
    type: 'dxf',
    priority: 50,
    canHandle: (name, head) => printKindOf(name, head) === 'dxf',
    async load(file, name) {
      const head = await file.slice(0, 2048).text();
      if (!/\bSECTION\b/.test(head)) throw new Error(`"${name}" isn't a text DXF file (binary DXF isn't supported).`);
      return { info: { kind: 'dxf', pages: 1 } };
    },
  };
  const drawing: Importer = {
    type: 'drawing',
    priority: 60,
    canHandle: (name, head) => printKindOf(name, head) === 'drawing',
    async load(file) {
      const { parseDrawing } = await import('./drawing');
      const def = parseDrawing(await file.text());
      return { info: { kind: 'drawing', pages: 1, views: def.views.length } };
    },
  };
  return [pdf, image, dxf, drawing];
}
