/**
 * The website folder (site/), ready to publish on any static host such as GitHub Pages:
 *   index.html               home page (site-src/index.html)
 *   assets/                  its pictures (site-src/assets/)
 *   PartView.PartView.html   the app: one HTML file
 *   test-parts/              the Test parts menu's files, loaded by URL next to the app
 *   .nojekyll                GitHub Pages: serve files as they are
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { copySampleFiles } from './sample-parts.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'site');
const app = join(root, 'dist-single/cad-share-viewer.html');
if (!existsSync(app)) throw new Error('make-site: build the single-file app first (npm run build)');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(app, join(out, 'PartView.PartView.html'));
cpSync(join(root, 'site-src'), out, { recursive: true });
const n = copySampleFiles(out).length;
writeFileSync(join(out, '.nojekyll'), '');
console.log(`make-site: wrote site/ (home page, PartView.PartView.html, ${n} test files)`);
