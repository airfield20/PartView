#!/usr/bin/env node
/**
 * Turns dist-single/ into one self-contained HTML file that runs from file://.
 *
 *  1. Inlines the entry JS (workers are already inlined as Blob URLs by the Vite build) and CSS.
 *  2. Pins the inline script and style in the CSP with sha256 hashes, so the policy still
 *     allows nothing but the app's own code.
 *  3. Writes dist-single/cad-share-viewer.html and removes the now-unneeded assets.
 *
 * M7 injects the package into this template as <script type="application/octet-stream" id="pkg">.
 *
 * With --web (dist-web/, owner 2026-12-15): the web viewer for .web.ppart.html files. The same steps,
 * but none of the big pieces go in (the viewer downloads them from portable.parts/web/, built into
 * dist-web/pieces/), and the CSP also allows blob: scripts, which is how the downloaded, checked PDF
 * and DXF readers run (src/web/pieces.ts). Writes dist-web/viewer.html.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { samplesJson } from './sample-parts.mjs';

const WEB = process.argv.includes('--web');
const dir = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? (WEB ? 'dist-web' : 'dist-single');
const OUT_NAME = WEB ? 'viewer.html' : 'cad-share-viewer.html';
const indexPath = join(dir, 'index.html');
let html = readFileSync(indexPath, 'utf8');

const fail = (msg) => {
  console.error(`finalize-single: ${msg}`);
  process.exit(1);
};

const sha = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
const scriptHashes = [];
const styleHashes = [];

// --- inline entry scripts ---
html = html.replace(/<script type="module"[^>]*\ssrc="\.\/([^"]+)"[^>]*><\/script>/g, (_m, src) => {
  let code = readFileSync(join(dir, src), 'utf8');
  // An inline script ends at the first "</script"; "<!--" switches the HTML tokenizer into a special state.
  code = code.replace(/<\/script/gi, '<\\/script');
  if (code.includes('<!--')) fail(`${src} contains "<!--", which is unsafe to inline`);
  scriptHashes.push(sha(code));
  return `<script type="module">${code}</script>`;
});

// --- inline stylesheets ---
html = html.replace(/<link rel="stylesheet"[^>]*\shref="\.\/([^"]+)"[^>]*>/g, (_m, href) => {
  const css = readFileSync(join(dir, href), 'utf8').replace(/<\/style/gi, '<\\/style');
  styleHashes.push(sha(css));
  return `<style>${css}</style>`;
});

// Drop modulepreload hints for chunks that no longer exist as files.
html = html.replace(/<link rel="modulepreload"[^>]*>/g, '');

if (scriptHashes.length === 0) fail('no entry script found to inline');
if (!html.includes('CSP_SCRIPT_EXTRA') || !html.includes('CSP_STYLE_EXTRA')) fail('CSP placeholders missing');
html = html.replace('CSP_SCRIPT_EXTRA', scriptHashes.join(' ') + (WEB ? ' blob:' : '')).replace('CSP_STYLE_EXTRA', styleHashes.join(' '));

// Any remaining reference to a local asset would break under file://.
const leftover = html.match(/(?:src|href)="\.\/[^"]+"/g);
if (leftover) fail(`unresolved local references: ${leftover.join(', ')}`);

if (WEB) {
  const bodyEndWeb = html.lastIndexOf('</body>');
  if (bodyEndWeb < 0) fail('no </body> in the web viewer');
  // The marker lets the app check it fetched the web viewer before making a .web.ppart.html from it.
  html = html.slice(0, bodyEndWeb) + '<!-- Portable Parts web viewer -->\n' + html.slice(bodyEndWeb);
  writeFileSync(join(dir, OUT_NAME), html);
  rmSync(indexPath);
  if (existsSync(join(dir, 'assets'))) rmSync(join(dir, 'assets'), { recursive: true });
  console.log(`finalize-single: wrote ${join(dir, OUT_NAME)} (${(statSync(join(dir, OUT_NAME)).size / 1024).toFixed(0)} KB) and its pieces: ${readdirSync(join(dir, 'pieces')).join(', ')}`);
  process.exit(0);
}

// OpenCascade WASM for the STEP worker: gzip + base64 in a data block, the same storage the spec uses
// for packages. Inserted before the document's own </body> (the last one).
const wasm = readFileSync(fileURLToPath(new URL('../node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url)));
const wasmB64 = gzipSync(wasm, { level: 9 }).toString('base64');
const bodyEnd = html.lastIndexOf('</body>');
if (bodyEnd < 0) fail('no </body> to insert the WASM block before');
// Brotli WASM for the package codec (M5), the same way.
const brotli = readFileSync(fileURLToPath(new URL('../node_modules/brotli-wasm/pkg.web/brotli_wasm_bg.wasm', import.meta.url)));
const brotliB64 = gzipSync(brotli, { level: 9 }).toString('base64');
const engines =
  `<script type="application/octet-stream" id="occt-wasm">${wasmB64}</script>\n` +
  `<script type="application/octet-stream" id="brotli-wasm">${brotliB64}</script>\n`;
// The export template (M7): the same app without the test parts. HTML exports are this file with a
// package block added; the hosted site serves it so the app there can export too.
// The codec worker checks this marker before using a response as an offline viewer.
const template = html.slice(0, bodyEnd) + engines + '<!-- Portable Parts export template -->\n' + html.slice(bodyEnd);
// The Test parts menu list only; the files load by URL from test-parts/ beside the page.
html = html.slice(0, bodyEnd) + engines + `<script type="application/json" id="sample-parts">${samplesJson().replace(/</g, '\\u003c')}</script>\n` + html.slice(bodyEnd);

const outPath = join(dir, OUT_NAME);
writeFileSync(outPath, html);
const hostedDir = fileURLToPath(new URL('../dist/', import.meta.url));
mkdirSync(hostedDir, { recursive: true });
writeFileSync(join(hostedDir, 'viewer-template.html'), template);
console.log(`finalize-single: wrote dist/viewer-template.html (${(template.length / 1024).toFixed(0)} KB) for exports`);
rmSync(indexPath);
if (existsSync(join(dir, 'assets'))) rmSync(join(dir, 'assets'), { recursive: true });

const remaining = readdirSync(dir).filter((f) => f !== OUT_NAME);
const size = statSync(outPath).size;
console.log(
  `finalize-single: wrote ${outPath} (${(size / 1024).toFixed(0)} KB, ${scriptHashes.length} script, ${styleHashes.length} style)` +
    (remaining.length ? `; other files left: ${remaining.join(', ')}` : ''),
);
