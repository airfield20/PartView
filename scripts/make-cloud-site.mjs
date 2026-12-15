/**
 * Portable Parts Cloud's Pages site (dist-cloud-site/), from the cloud build (vite --mode cloud):
 *   index.html     My parts           (cloud-web/index.html)
 *   login.html     sign in / sign up  (cloud-web/login.html; /signup is rewritten to it)
 *   viewer.html    the viewer, served for every /p/<id> (the app's index.html)
 *   assets/        shared code, the codec and STEP engine
 *   _redirects, _headers  Pages routing and headers
 * The cloud API (cloud/) runs as a Worker on /api/* of the same hostname.
 */
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = join(root, 'dist-cloud');
const out = join(root, 'dist-cloud-site');
if (!existsSync(join(built, 'cloud-web', 'index.html'))) throw new Error('make-cloud-site: run `vite build --mode cloud` first');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(built, out, { recursive: true });
// Serve the single-file viewer as data, outside the /p/* page rewrite.
cpSync(join(root, 'dist/viewer-template.html'), join(out, 'viewer-template.bin'));
// The Portable Parts logo for the Cloud screens (made by tools/logo/make_logo.py), and /favicon.ico.
mkdirSync(join(out, 'brand'), { recursive: true });
for (const f of ['logo.webp', 'favicon.ico', 'icon-192.png', 'apple-touch-icon.png']) cpSync(join(root, 'site-src/assets', f), join(out, 'brand', f));
cpSync(join(root, 'site-src/assets/favicon.ico'), join(out, 'favicon.ico'));
renameSync(join(out, 'index.html'), join(out, 'viewer.html'));
renameSync(join(out, 'cloud-web', 'index.html'), join(out, 'index.html'));
renameSync(join(out, 'cloud-web', 'login.html'), join(out, 'login.html'));
rmSync(join(out, 'cloud-web'), { recursive: true, force: true });

writeFileSync(
  join(out, '_redirects'),
  ['# Every part link opens the viewer; it fetches the part from /api/parts/<id>/package.', '/p/*     /viewer   200', '/signup  /login    200', ''].join('\n'),
);

// Analytics (owner): allowed on the cloud's own screens, never on anything that shows a part.
const SERVICE_CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; img-src 'self' https://portable.parts data:; connect-src 'self' https://cloudflareinsights.com; form-action 'self' https://api.workos.com https://portable-parts.authkit.app; base-uri 'none'; frame-ancestors 'none'";
// My parts can pack linked HTTPS attachments into a complete export in the browser.
const PARTS_CSP = SERVICE_CSP
  .replace("connect-src 'self' https://cloudflareinsights.com", "connect-src 'self' https:")
  .replace("img-src 'self' https://portable.parts data:", "img-src 'self' https://portable.parts data: blob:");
writeFileSync(
  join(out, '_headers'),
  [
    '/*',
    '  X-Robots-Tag: noindex, nofollow',
    '  Referrer-Policy: same-origin',
    '  X-Content-Type-Options: nosniff',
    '/',
    `  Content-Security-Policy: ${PARTS_CSP}`,
    '/login',
    `  Content-Security-Policy: ${SERVICE_CSP}`,
    '/signup',
    `  Content-Security-Policy: ${SERVICE_CSP}`,
    '# The viewer: no analytics or other injected scripts (no-transform), and never cached as a page.',
    '/p/*',
    '  Cache-Control: no-store, no-transform',
    '/viewer*',
    '  Cache-Control: no-store, no-transform',
    '',
  ].join('\n'),
);
console.log('make-cloud-site: wrote dist-cloud-site/ (My parts, sign-in, viewer for /p/<id>)');
