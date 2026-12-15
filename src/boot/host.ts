/**
 * The viewer inside a small Portable Part file (src/share/smallExport.ts), opened as `?host` in a frame.
 * It tells the page around it that it's ready, and opens the package the page sends back. Only the
 * page that framed it can send one; the package is data the viewer decodes like a link's fragment.
 */
import { openPackage, type BootDeps } from './boot';
import { HOST_PACKAGE, HOST_READY } from '../share/smallExport';

/** Is this viewer the one inside a small file? */
export const isHosted = (search: string, win: Window = window) => new URLSearchParams(search).has('host') && win.parent !== win;

export function listenForHost(deps: BootDeps, win: Window = window): void {
  let opened = false;
  win.addEventListener('message', (e) => {
    if (opened || e.source !== win.parent) return;
    const data = e.data as { type?: unknown; text?: unknown } | null;
    if (!data || data.type !== HOST_PACKAGE || typeof data.text !== 'string' || !/^\d+\.[A-Za-z0-9_-]+$/.test(data.text)) return;
    opened = true;
    void openPackage(data.text, deps);
  });
  // The small file checks this message came from the viewer's own origin before answering.
  win.parent.postMessage({ type: HOST_READY }, '*');
}
