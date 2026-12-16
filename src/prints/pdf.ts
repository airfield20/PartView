/**
 * pdf.js (Apache-2.0), loaded on first use. Parsing runs in pdf.js's own worker (started from a
 * Blob URL in the single file, like the app's other workers). No network: standard PDF fonts come
 * from the system (pdf.js's useSystemFonts), and nothing is fetched for CMaps or image decoders.
 */
import type * as PdfJs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { importPiece, pieceUrl, WEB_VIEWER } from '../web/pieces';

let lib: Promise<typeof PdfJs> | null = null;

export function pdfjs(): Promise<typeof PdfJs> {
  lib ??= (async () => {
    if (WEB_VIEWER) {
      // The web viewer: pdf.js and its worker come from portable.parts (src/web/pieces.ts).
      const m = await importPiece<typeof PdfJs>('pdf');
      // Classic worker (see vite.config.ts webPieces): module workers from Blob URLs fail in file:// pages.
      m.GlobalWorkerOptions.workerPort = new Worker(await pieceUrl('pdf-worker'));
      return m;
    }
    const m = await import('pdfjs-dist');
    const W = (await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')).default;
    m.GlobalWorkerOptions.workerPort = new W();
    return m;
  })();
  lib.catch(() => (lib = null));
  return lib;
}

/** Nothing to fetch: CMaps and image decoders aren't bundled; pdf.js warns and carries on. */
class NoFetchFactory {
  constructor(_opts: unknown) {}
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    throw new Error(`${kind} ${filename} isn't bundled`);
  }
}

const docs = new Map<string, Promise<PDFDocumentProxy>>();

/** The parsed document for a file (cached by file id). */
export function openPdf(id: string, bytes: () => Promise<ArrayBuffer>): Promise<PDFDocumentProxy> {
  let d = docs.get(id);
  if (!d) {
    d = (async () => {
      const m = await pdfjs();
      return m.getDocument({
        data: new Uint8Array(await bytes()),
        isEvalSupported: false,
        useSystemFonts: true,
        useWorkerFetch: false,
        BinaryDataFactory: NoFetchFactory as never,
        disableWorkerRendering: true,
        enableXfa: false,
      } as never).promise;
    })();
    d.catch(() => docs.delete(id));
    docs.set(id, d);
  }
  return d;
}

export function closePdf(id: string): void {
  const d = docs.get(id);
  docs.delete(id);
  d?.then((doc) => doc.loadingTask.destroy()).catch(() => undefined);
}
