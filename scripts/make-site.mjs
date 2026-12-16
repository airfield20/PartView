/**
 * The website folder (site/), ready to publish on any static host such as GitHub Pages:
 *   index.html               home page (site-src/index.html)
 *   assets/                  its pictures (site-src/assets/)
 *   PortableParts.ppart.html the app: one HTML file
 *   PartView.PartView.html   the app's name before the rename (2026-12-14): sends old links on, hash and all
 *   web/                     the web viewer for .web.ppart.html files and the pieces it downloads
 *   open-source.html         the licence and the open-source software the app is built with (site-src/)
 *   licenses/                LICENSE, NOTICE and each bundled library's licence text, linked from open-source.html
 *   test-parts/              the Test parts menu's files, loaded by URL next to the app
 *   .nojekyll                GitHub Pages: serve files as they are
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { copySampleFiles } from './sample-parts.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'site');
const app = join(root, 'dist-single/cad-share-viewer.html');
if (!existsSync(app)) throw new Error('make-site: build the single-file app first (npm run build)');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(app, join(out, 'PortableParts.ppart.html'));
cpSync(join(root, 'site-src'), out, { recursive: true });
copyFileSync(join(root, 'site-src/assets/favicon.ico'), join(out, 'favicon.ico')); // browsers ask for /favicon.ico
// Licence texts for the open-source page: ours, then each bundled library's.
mkdirSync(join(out, 'licenses'), { recursive: true });
copyFileSync(join(root, 'LICENSE'), join(out, 'licenses/LICENSE.txt'));
copyFileSync(join(root, 'NOTICE'), join(out, 'licenses/NOTICE.txt'));
cpSync(join(root, 'licenses'), join(out, 'licenses'), { recursive: true });
// The web viewer (owner, 2026-12-15): portable.parts/web/viewer.html is what .web.ppart.html files are
// made from, and the pieces it downloads sit beside it. offline-viewer.html lets a web file save an
// offline copy. Built by `npm run build:web` (dist-web/) and finalize-single (dist/viewer-template.html).
const webDir = join(root, 'dist-web');
if (!existsSync(join(webDir, 'viewer.html'))) throw new Error('make-site: build the web viewer first (npm run build:web)');
mkdirSync(join(out, 'web'), { recursive: true });
copyFileSync(join(webDir, 'viewer.html'), join(out, 'web/viewer.html'));
cpSync(join(webDir, 'pieces'), join(out, 'web'), { recursive: true });
copyFileSync(join(root, 'dist/viewer-template.html'), join(out, 'web/offline-viewer.html'));
const n = copySampleFiles(out).length;
writeFileSync(join(out, '.nojekyll'), '');
// Links and embeds made before the rename keep working: the old page sends them to the new one.
writeFileSync(
  join(out, 'PartView.PartView.html'),
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Portable Parts</title><meta name="robots" content="noindex">` +
    `<script>location.replace('PortableParts.ppart.html' + location.search + location.hash)</script></head>` +
    `<body><a href="PortableParts.ppart.html">PartView is now Portable Parts: open it here</a></body></html>\n`,
);
// Search (owner, 2026-12-15): the sitemap robots.txt points to, and the Cloud page's questions as
// schema.org FAQPage data on each page with questions, made from the page so it always matches what people read.
const PAGES = ['https://portable.parts/', 'https://portable.parts/step-viewer', 'https://portable.parts/cloud', 'https://portable.parts/open-source', 'https://portable.parts/PortableParts.ppart'];
const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  join(out, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    PAGES.map((u) => `  <url><loc>${u}</loc><lastmod>${today}</lastmod></url>\n`).join('') +
    '</urlset>\n',
);
for (const name of ['index.html', 'cloud.html', 'step-viewer.html']) {
  const page = join(out, name);
  let html = readFileSync(page, 'utf8');
  const text = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const faq = [...html.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map((m) => ({
    '@type': 'Question',
    name: text(m[1]),
    acceptedAnswer: { '@type': 'Answer', text: text(m[2]) },
  }));
  if (faq.length < 3) throw new Error(`make-site: ${name} lost its questions`);
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq }).replace(/</g, '\\u003c');
  html = html.replace('</head>', `    <script type="application/ld+json">${ld}</script>\n  </head>`);
  writeFileSync(page, html);
}
console.log(`make-site: wrote site/ (home page, PortableParts.ppart.html, ${n} test files)`);
