/**
 * Screenshots for the Portable Parts Cloud page (site-src/cloud.html), written to site-src/assets/:
 *   cloud-parts.jpg   My parts with sample parts, projects and real thumbnails
 *   cloud-phone.jpg   a shared Cloud part opened on a phone
 * Run after `npm run build:cloud` (it also needs site/ from build:single):
 *   PW_CHROME_PATH=… node tools/cloud-shots.mjs
 *
 * Thumbnails and packages are made the real way: each sample STEP is opened in the app and sent with
 * Upload to Cloud to a stand-in Cloud, which keeps what the app uploads. Nothing touches the real Cloud.
 */
import { chromium, devices } from '@playwright/test';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 4176;
const server = spawn('node', ['scripts/serve-static.mjs', 'site', String(PORT)], { stdio: 'ignore' });
await wait(500);
const PAGE = `http://127.0.0.1:${PORT}`;
const FAKE = 'https://cloud.test';
const CLOUD = 'https://cloud.portable.parts';
const SITE = resolve('dist-cloud-site');
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const SAMPLES = [
  { file: 'showcase/nist_ftc_10_housing.step', title: 'Housing', folder: 'g', visibility: 'public', days: 0.1 },
  { file: 'shaft_mm_AP203.step', title: 'Drive shaft', folder: 'g', visibility: 'private', days: 1 },
  { file: 'showcase/rebot_rotator_link.step', title: 'Rotator link', folder: 'r', visibility: 'public', days: 2 },
  { file: 'bracket_inch_AP214.step', title: 'Motor bracket', folder: 'r', visibility: 'private', days: 4 },
  { file: 'flange_mm_AP242.step', title: 'Flange', folder: null, visibility: 'public', days: 6 },
  { file: 'cube_hole_AP214IS.step', title: 'Fixture block', folder: null, visibility: 'private', days: 9 },
];
const FOLDERS = [
  { id: 'G'.repeat(22), key: 'g', title: 'Gearbox', brand: null },
  { id: 'R'.repeat(22), key: 'r', title: 'Robot arm', brand: null },
];
const ME = { signedIn: true, username: 'Ana Lima', email: 'ana@example.com', plan: 'free', used: 0, limit: 1e9, maxPart: 5e7, limits: { step: 5e7, pdf: 2.5e7, dxf: 2.5e7, image: 1e7 }, brand: null };

// 1. Upload each sample through the app; keep the package and the thumbnail it sends.
const made = [];
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const cors = { 'Access-Control-Allow-Origin': PAGE, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  let last = null;
  await ctx.route(`${FAKE}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (path === '/api/me') return route.fulfill({ headers: cors, json: ME });
    if (path === '/api/branding') return route.fulfill({ headers: cors, json: { brand: null } });
    if (path === '/api/parts' && req.method() === 'POST') {
      const form = await new Response(req.postDataBuffer(), { headers: { 'Content-Type': req.headers()['content-type'] } }).formData();
      last = { pkg: Buffer.from(await form.get('package').arrayBuffer()), thumb: Buffer.from(await form.get('thumbnail').arrayBuffer()) };
      return route.fulfill({ status: 201, headers: cors, json: { id: 'X'.repeat(22), link: `${FAKE}/p/${'X'.repeat(22)}` } });
    }
    return route.fulfill({ status: 404, headers: cors, json: { error: 'Not in your cloud.' } });
  });
  for (const [i, s] of SAMPLES.entries()) {
    const page = await ctx.newPage();
    await page.goto(`${PAGE}/PortableParts.ppart.html?cloudapi=${encodeURIComponent(FAKE)}`);
    await page.locator('html[data-ready="true"]').waitFor();
    await page.getByTestId('file-input').setInputFiles(resolve('test-files', s.file));
    await page.waitForFunction(() => globalThis.__csvViewer?.stats().kind === 'model', null, { timeout: 90_000 });
    await wait(600);
    last = null;
    await page.getByTestId('cloud-upload').click();
    await page.getByTestId('cloud-title').fill(s.title);
    await page.getByTestId('cloud-go').click();
    await page.getByTestId('cloud-done').waitFor({ timeout: 60_000 });
    made.push({ ...s, id: String(i + 1).padStart(22, 'P'), ...last });
    console.log('uploaded', s.title, last.pkg.length, 'bytes,', last.thumb.length, 'byte thumbnail');
    await page.close();
  }
  await ctx.close();
}

// The stand-in Cloud for the Cloud's own screens (My parts and /p/<id>), serving the built Pages site.
const now = Date.now();
const parts = made.map((p) => ({
  id: p.id, title: p.title, visibility: p.visibility, encrypted: false, mine: true, bytes: p.pkg.length, hasThumbnail: true,
  updatedAt: now - p.days * 86_400_000, createdAt: now - p.days * 86_400_000, expiresAt: now + (90 - p.days) * 86_400_000,
  folderId: FOLDERS.find((f) => f.key === p.folder)?.id ?? null, folderTitle: FOLDERS.find((f) => f.key === p.folder)?.title, sha: 'c'.repeat(64), link: `${CLOUD}/p/${p.id}`,
}));
let signedOut = false;
async function serveCloud(ctx) {
  await ctx.route(`${CLOUD}/**`, (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === '/api/me') return signedOut ? route.fulfill({ status: 401, json: { signedIn: false } }) : route.fulfill({ json: { ...ME, used: made.reduce((n, p) => n + p.pkg.length, 0) } });
    if (pathname === '/api/parts') return route.fulfill({ json: { parts, folders: FOLDERS.map(({ key, ...f }) => f), used: made.reduce((n, p) => n + p.pkg.length, 0), limit: 1e9, maxPart: 5e7, limits: ME.limits, plan: 'free' } });
    if (pathname === '/api/branding') return route.fulfill({ json: { brand: null } });
    const m = /^\/api\/parts\/(\w{22})(\/package|\/thumbnail|\/latest)?$/.exec(pathname);
    const part = m && made.find((p) => p.id === m[1]);
    if (part && m[2] === '/package') return route.fulfill({ body: part.pkg, contentType: 'application/octet-stream' });
    if (part && m[2] === '/thumbnail') return route.fulfill({ body: part.thumb, contentType: 'image/jpeg' });
    if (part) return route.fulfill({ json: parts.find((p) => p.id === part.id) });
    if (pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} });
    const file = pathname === '/' ? 'index.html' : pathname.startsWith('/p/') ? 'viewer.html' : pathname.slice(1);
    return route.fulfill({ path: resolve(SITE, file) });
  });
}

// 2. My parts on a wide screen.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1.5 });
  await serveCloud(ctx);
  const page = await ctx.newPage();
  await page.goto(`${CLOUD}/`);
  await page.getByTestId('part-row').nth(5).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.part-thumb img')].every((i) => i.complete && i.naturalWidth > 0));
  await wait(400);
  await page.screenshot({ path: 'site-src/assets/cloud-parts.jpg', type: 'jpeg', quality: 82 });
  console.log('wrote site-src/assets/cloud-parts.jpg');
  await ctx.close();
}

// 3. A shared part on a phone: what the person you send the link to sees.
{
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 2 });
  await serveCloud(ctx);
  // Someone else's public part: View mode, as the person you sent the link to sees it.
  for (const p of parts) p.mine = false;
  signedOut = true;
  const page = await ctx.newPage();
  await page.goto(`${CLOUD}/p/${made[0].id}`);
  await page.waitForFunction(() => globalThis.__csvViewer?.stats().kind === 'model', null, { timeout: 90_000 });
  await wait(1500);
  // Tap a bore so the result bar shows a real measurement.
  const at = await page.evaluate(() => {
    const v = globalThis.__csvViewer;
    const m = v.currentModel();
    const r = v.renderer.domElement.getBoundingClientRect();
    for (let y = r.top + r.height * 0.45; y < r.bottom - 120; y += 6) {
      for (let x = r.left + 30; x < r.right - 30; x += 6) {
        const p = v.pick(x, y, 'touch');
        if (p && p.kind === 'face' && m.brep.faces[p.id].surface.type === 'cylinder' && m.brep.faces[p.id].surface.radius > 3) return { x, y };
      }
    }
    return null;
  });
  if (at) await page.touchscreen.tap(at.x, at.y);
  await wait(1200);
  for (const p of parts) p.mine = true;
  await page.screenshot({ path: 'site-src/assets/cloud-phone.jpg', type: 'jpeg', quality: 82 });
  console.log('wrote site-src/assets/cloud-phone.jpg');
  await ctx.close();
}

await browser.close();
server.kill();
