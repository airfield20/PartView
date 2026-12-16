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

let ownTemplate: Promise<{ before: BlobPart[]; after: BlobPart[] }> | null = null;
let hostedTemplate: Promise<{ blob: Blob; bodyEnd: number }> | null = null;

/** The template, as pieces with the package block going between `before` and `after`. */
async function templateParts(): Promise<{ before: BlobPart[]; after: BlobPart[] }> {
  if (document.getElementById('occt-wasm')) {
    // Built once per session: this document's template doesn't change.
    ownTemplate ??= fromThisDocument();
    ownTemplate.catch(() => (ownTemplate = null));
    return ownTemplate;
  }
  // Hosted: the codec worker fetches the 11 MB template and hands back a Blob; slicing a Blob costs
  // nothing, while fetching or decoding it here blocked the main thread for 50–200 ms.
  // The web viewer (src/web/pieces.ts) has no engines inside: it saves offline copies from portable.parts.
  const path = import.meta.env.MODE === 'cloud' ? '/viewer-template.bin' : import.meta.env.MODE === 'web' ? 'https://portable.parts/web/offline-viewer' : 'viewer-template.html';
  hostedTemplate ??= templateInWorker(new URL(path, document.baseURI).href);
  hostedTemplate.catch(() => (hostedTemplate = null));
  const { blob, bodyEnd } = await hostedTemplate;
  return { before: [blob.slice(0, bodyEnd)], after: [blob.slice(bodyEnd)] };
}

/** Let other work (and the next frame) run between the steps, so none is a long task. */
const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

async function fromThisDocument(): Promise<{ before: BlobPart[]; after: BlobPart[] }> {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  await yieldNow();
  // Leave every big inline block (the WASM blocks, the app's script) out of the serialized text:
  // markers now, their own text back in as Blob parts. Copying megabytes into one new string here
  // blocked the main thread for over 50 ms.
  for (const id of BIG_BLOCKS) if (!document.getElementById(id)) throw new Error(`this copy of the app is missing its ${id} block`);
  // Kept as Blobs, encoded 1 MB at a time: one Blob made from 13 MB of text is a 50 ms task.
  const texts: Blob[] = [];
  const live = [...document.querySelectorAll('script, style')];
  const copies = [...clone.querySelectorAll('script, style')];
  for (let i = 0; i < live.length; i++) {
    const el = live[i];
    const copy = copies[i];
    if (!copy || el.id === 'sample-parts' || el.id === 'pkg') continue;
    const text = el.textContent ?? '';
    if (text.length < 64 * 1024) continue;
    copy.textContent = `@@BIG${texts.length}@@`;
    const parts: Blob[] = [];
    for (let at = 0; at < text.length; at += 1 << 20) {
      parts.push(new Blob([text.slice(at, at + (1 << 20))]));
      await yieldNow();
    }
    texts.push(new Blob(parts));
  }
  // Undo what the app did at run time: rendered UI, ready flag, title; drop test parts and any old package.
  clone.removeAttribute('data-ready');
  clone.querySelector('#app')?.replaceChildren();
  const title = clone.querySelector('title');
  if (title) title.textContent = ORIGINAL_TITLE || '3D Model Author View';
  clone.querySelector('#sample-parts')?.remove();
  clone.querySelector('#pkg')?.remove();
  const body = clone.querySelector('body');
  if (body) for (const el of [...body.children]) if (!/^(SCRIPT|NOSCRIPT|STYLE)$/.test(el.tagName) && el.id !== 'app') el.remove();
  await yieldNow();
  const html = `<!DOCTYPE html>\n${clone.outerHTML}`;
  const end = html.lastIndexOf('</body>');
  const split = (s: string): BlobPart[] => {
    const out: BlobPart[] = [];
    const re = /@@BIG(\d+)@@/g;
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      out.push(s.slice(at, m.index), texts[Number(m[1])]);
      at = m.index + m[0].length;
    }
    out.push(s.slice(at));
    return out;
  };
  return { before: split(html.slice(0, end)), after: split(html.slice(end)) };
}

/**
 * A file name from the title: letters, digits, spaces, dots, dashes and underscores only. Every shared
 * file ends in ".ppart.html", a Portable Part (".PartView.html" before the 2026-12-14 rename); a web file,
 * which loads its viewer from portable.parts, ends in ".web.ppart.html" so the name says it needs internet
 * (owner, 2026-12-15).
 */
export function exportFileName(title: string, web = false): string {
  const base = title.normalize('NFKC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/(\.web)?(\.PartView|\.ppart)?(\.html?)?$/i, '').slice(0, 80).trim();
  return `${base || 'part'}${web ? '.web' : ''}.ppart.html`;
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
