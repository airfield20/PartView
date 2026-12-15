/**
 * The web Portable Part file, `<name>.web.ppart.html` (owner, 2026-12-15): the package block plus a
 * full-window frame that opens the viewer from portable.parts. A few kilobytes plus the part, so chat
 * windows can show it. Use it only for that: the offline file (htmlExport.ts) is the default, since it
 * opens later and anywhere, with no internet.
 *
 * How the part gets in: the framed viewer (`?host`) tells this page it's ready; this page answers with
 * the package text by postMessage. No size limit, and the part never travels to a server (the same as
 * a link's fragment). Without internet the frame never says it's ready, and the page explains why.
 *
 * Readers that only look for `<script id="pkg">` (docs/ppf-spec.md §6) read this file as they read
 * the offline one.
 */
import { exportFileName, type HtmlExport } from './htmlExport';

/** The public viewer the small file opens. */
export const SMALL_VIEWER_URL = 'https://portable.parts/PortableParts.ppart.html';
/** Messages between the small file and the framed viewer. */
export const HOST_READY = 'ppart:ready';
export const HOST_PACKAGE = 'ppart:package';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The whole small file as text. `packageText` is "1.<base64url>". */
// The frame stays laid out under the "Opening…" cover: a hidden frame may get no animation frames.
// No HTML comments in this template: the single-file build refuses to inline a script containing one.
export function smallHtml(packageText: string, title: string, viewerUrl = SMALL_VIEWER_URL): string {
  if (!/^\d+\.[A-Za-z0-9_-]*$/.test(packageText)) throw new Error('Not a package.');
  const name = escapeHtml(title.trim() || 'Portable Part');
  const viewer = new URL(viewerUrl);
  viewer.searchParams.set('host', '1');
  const origin = viewer.origin;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Portable Parts (small file: the viewer loads from ${escapeHtml(origin)})">
<title>3D Model Machinist View - ${name}</title>
<style>
html,body{margin:0;height:100%;background:#0f1520;color:#e8ebf0;font:16px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}
iframe{display:block;width:100%;height:100%;border:0}
[hidden]{display:none!important}
#wait{position:fixed;inset:0;z-index:1;background:#0f1520;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center}
#wait p{max-width:34em;margin:0}
#wait a{color:#9db3ff}
</style>
</head>
<body>
<script type="application/octet-stream" id="pkg">${packageText}</script>
<div id="wait"><p id="msg">Opening ${name}…</p></div>
<iframe id="viewer" title="${name}" src="${escapeHtml(viewer.href)}" allow="fullscreen; clipboard-write; screen-wake-lock"></iframe>
<script>
(function () {
  var ORIGIN = ${JSON.stringify(origin)};
  var pkg = document.getElementById('pkg').textContent.trim();
  var frame = document.getElementById('viewer');
  var ready = false;
  // Send the part when the viewer says it's ready, and again when its page has loaded (whichever
  // comes first; the viewer opens only the first). postMessage to ORIGIN reaches only portable.parts.
  function send() {
    frame.contentWindow.postMessage({ type: ${JSON.stringify(HOST_PACKAGE)}, text: pkg }, ORIGIN);
  }
  addEventListener('message', function (e) {
    if (e.source !== frame.contentWindow || e.origin !== ORIGIN || !e.data || e.data.type !== ${JSON.stringify(HOST_READY)}) return;
    ready = true;
    send();
    document.getElementById('wait').hidden = true;
  });
  frame.addEventListener('load', function () {
    try { send(); } catch (err) { /* not the viewer: the timeout below explains */ }
  });
  setTimeout(function () {
    if (ready) return;
    document.getElementById('msg').innerHTML = 'This small Portable Part opens its viewer from <a href="' + ORIGIN + '/">portable.parts</a>, so it needs an internet connection. Connect and reload, or ask the sender for the offline file, which works anywhere.';
  }, 20000);
})();
</script>
</body>
</html>
`;
}

export function buildSmallExport(packageText: string, title: string, viewerUrl = SMALL_VIEWER_URL): HtmlExport {
  return { blob: new Blob([smallHtml(packageText, title, viewerUrl)], { type: 'text/html' }), name: exportFileName(title, true) };
}
