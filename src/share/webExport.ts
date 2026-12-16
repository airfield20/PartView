/**
 * The web Portable Part file, `<name>.web.ppart.html` (owner, 2026-12-15): the web viewer with the part's
 * package block. The web viewer is the offline viewer without its four big pieces (the Brotli decoder,
 * the 3D engine, the PDF and DXF readers), which it downloads from portable.parts when it needs them
 * (src/web/pieces.ts). About 1 MB plus the part, so chat windows can show it; it needs internet. No
 * frame: the viewer runs in the file's own page. The offline file (htmlExport.ts) stays the default.
 */
import { exportFileName, type HtmlExport } from './htmlExport';

/** The web viewer page; .web.ppart.html files are this page plus a package block (docs/ppf-spec.md §6.1). */
export const WEB_VIEWER_URL = 'https://portable.parts/web/viewer';
// The end of the comment finalize-single.mjs puts in the web viewer (the app's code may not contain "<!" + "--").
const MARKER = 'Portable Parts web viewer -->';

/** A viewer page with the package block put in just before its last </body> (docs/ppf-spec.md §6). */
export function withPackage(viewerHtml: string, packageText: string): string {
  if (!/^\d+\.[A-Za-z0-9_-]*$/.test(packageText)) throw new Error('Not a package.');
  const at = viewerHtml.lastIndexOf('</body>');
  if (at < 0) throw new Error('That isn’t a Portable Parts viewer page.');
  return `${viewerHtml.slice(0, at)}<script type="application/octet-stream" id="pkg">${packageText}</script>\n${viewerHtml.slice(at)}`;
}

let viewer: Promise<string> | null = null;

/** The .web.ppart.html file for a package. Fetches the web viewer from portable.parts (once a session). */
export async function buildWebExport(packageText: string, title: string, viewerUrl = WEB_VIEWER_URL): Promise<HtmlExport> {
  viewer ??= fetch(viewerUrl, { cache: 'no-cache' }).then(async (r) => {
    if (!r.ok) throw new Error(`portable.parts didn’t send the web viewer (HTTP ${r.status})`);
    const text = await r.text();
    if (!text.includes(MARKER)) throw new Error('portable.parts sent something other than the web viewer');
    return text;
  });
  viewer.catch(() => (viewer = null));
  const html = withPackage(await viewer, packageText);
  return { blob: new Blob([html], { type: 'text/html' }), name: exportFileName(title, true) };
}
