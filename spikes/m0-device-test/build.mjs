#!/usr/bin/env node
/**
 * Builds dist-m0/m0-device-test.html: one file that works from file://.
 * JS and CSS are inlined and pinned in the CSP by sha256 (as is the data: iframe probe script);
 * the OpenCascade WASM goes in a <script type="application/octet-stream"> block, gzipped + base64
 * (the same storage the spec uses for packages in HTML exports).
 */
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = fileURLToPath(new URL('../../dist-m0/', import.meta.url));
await build({ configFile: join(here, 'vite.config.ts'), logLevel: 'warn' });

const sha = (t) => `'sha256-${createHash('sha256').update(t, 'utf8').digest('base64')}'`;
let html = readFileSync(join(out, 'index.html'), 'utf8');
const scripts = [], styles = [];
html = html.replace(/<script type="module"[^>]*\ssrc="\.\/([^"]+)"[^>]*><\/script>/g, (_m, src) => {
  let code = readFileSync(join(out, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  if (code.includes('<!--')) throw new Error(`${src} contains "<!--", unsafe to inline`);
  scripts.push(sha(code));
  return `<script type="module">${code}</script>`;
});
html = html.replace(/<link rel="stylesheet"[^>]*\shref="\.\/([^"]+)"[^>]*>/g, (_m, href) => {
  const css = readFileSync(join(out, href), 'utf8');
  styles.push(sha(css));
  return `<style>${css}</style>`;
});
// The data: iframe inherits this page's CSP, so its inline probe script is allowed by hash too.
const probe = readFileSync(join(here, 'datauri-probe.js'), 'utf8');
scripts.push(sha(probe));
html = html.replace('CSP_SCRIPT_EXTRA', scripts.join(' ')).replace('CSP_STYLE_EXTRA', styles.join(' '));

const wasm = readFileSync(fileURLToPath(new URL('../../node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url)));
const gz = gzipSync(wasm, { level: 9 });
// Insert before the document's own </body> (the last one): the inline script contains "</body>" in a string.
const end = html.lastIndexOf('</body>');
html = html.slice(0, end) + `<script type="application/octet-stream" id="occt-wasm">${gz.toString('base64')}</script>\n` + html.slice(end);

const target = join(out, 'm0-device-test.html');
writeFileSync(target, html);
for (const f of readdirSync(out)) if (f !== 'm0-device-test.html') rmSync(join(out, f), { recursive: true });
console.log(`wrote ${target}: ${(html.length / 1e6).toFixed(1)} MB (WASM ${(wasm.length / 1e6).toFixed(1)} MB → gzip ${(gz.length / 1e6).toFixed(1)} MB)`);
