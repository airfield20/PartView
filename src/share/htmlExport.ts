/**
 * HTML file export (spec: HTML file mode; plan M7). The export is the single-file app with the
 * package in a <script type="application/octet-stream" id="pkg"> block: complete viewer, WASM
 * inlined, workers from Blob URLs, works offline from file://. It never carries the test parts.
 *
 * Where the template comes from:
 *   - running as a single file (or as an export): this very document, minus what the app added at
 *     run time; the big WASM blocks are passed through as they are, never copied into new strings;
 *   - running on the hosted site: dist/viewer-template.html, fetched once from the same origin.
 */

/** The page title before the app changed it. */
import { templateInWorker } from '../codec/client';

const ORIGINAL_TITLE = typeof document !== 'undefined' ? document.title : '';
const BIG_BLOCKS = ['occt-wasm', 'brotli-wasm'];

let hostedTemplate: Promise<{ blob: Blob; bodyEnd: number }> | null = null;

/** The template, as pieces with the package block going between `before` and `after`. */
async function templateParts(): Promise<{ before: BlobPart[]; after: BlobPart[] }> {
  if (document.getElementById('occt-wasm')) return fromThisDocument();
  // Hosted: the codec worker fetches the 11 MB template and hands back a Blob; slicing a Blob costs
  // nothing, while fetching or decoding it here blocked the main thread for 50–200 ms.
  hostedTemplate ??= templateInWorker(new URL('viewer-template.html', document.baseURI).href);
  hostedTemplate.catch(() => (hostedTemplate = null));
  const { blob, bodyEnd } = await hostedTemplate;
  return { before: [blob.slice(0, bodyEnd)], after: [blob.slice(bodyEnd)] };
}

function fromThisDocument(): { before: BlobPart[]; after: BlobPart[] } {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  // Undo what the app did at run time: rendered UI, ready flag, title; drop test parts and any old package.
  clone.removeAttribute('data-ready');
  clone.querySelector('#app')?.replaceChildren();
  const title = clone.querySelector('title');
  if (title) title.textContent = ORIGINAL_TITLE || '3D Model Author View';
  clone.querySelector('#sample-parts')?.remove();
  clone.querySelector('#pkg')?.remove();
  const body = clone.querySelector('body');
  if (body) for (const el of [...body.children]) if (!/^(SCRIPT|NOSCRIPT)$/.test(el.tagName) && el.id !== 'app') el.remove();
  // Leave the big blocks out of the serialized text: markers now, their own text back in as Blob parts.
  const texts: Record<string, string> = {};
  for (const id of BIG_BLOCKS) {
    const live = document.getElementById(id);
    const copy = clone.querySelector(`#${id}`);
    if (!live || !copy) throw new Error(`this copy of the app is missing its ${id} block`);
    texts[id] = live.textContent ?? '';
    copy.textContent = `@@${id}@@`;
  }
  const html = `<!DOCTYPE html>\n${clone.outerHTML}`;
  const end = html.lastIndexOf('</body>');
  const split = (s: string): BlobPart[] => {
    const out: BlobPart[] = [];
    let rest = s;
    for (;;) {
      const m = /@@(occt-wasm|brotli-wasm)@@/.exec(rest);
      if (!m) break;
      out.push(rest.slice(0, m.index), texts[m[1]]);
      rest = rest.slice(m.index + m[0].length);
    }
    out.push(rest);
    return out;
  };
  return { before: split(html.slice(0, end)), after: split(html.slice(end)) };
}

/** A file name from the title: letters, digits, spaces, dots, dashes and underscores only. */
export function exportFileName(title: string): string {
  const base = title.normalize('NFKC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${base || 'part'}.html`;
}

export interface HtmlExport {
  blob: Blob;
  name: string;
}

/** The complete export for a package ("1.<base64url>" text). */
export async function buildHtmlExport(packageText: string, title: string): Promise<HtmlExport> {
  const { before, after } = await templateParts();
  const block = `<script type="application/octet-stream" id="pkg">${packageText}</script>\n`;
  return { blob: new Blob([...before, block, ...after], { type: 'text/html' }), name: exportFileName(title) };
}

/** Hand the file to the browser as a download. */
export function download(file: HtmlExport): void {
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
