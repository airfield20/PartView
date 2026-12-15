/**
 * Portable Parts Cloud in the app (owner, 2026-12-14), against a mocked cloud API:
 * - signed in: "Upload to Cloud" in the header packs the open part and uploads package bytes,
 *   then the button becomes "In your Cloud";
 * - signed out: the Share panel ends with the cloud advert (free and Pro);
 * - off our sites the app never contacts the cloud.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliDecompressSync, deflateRawSync } from 'node:zlib';
import type { Page, Route } from '@playwright/test';
import { expect, openApp, openStep, SINGLE_FILE_URL, TEST_FILES, test } from './fixtures';

const CLOUD = 'https://cloud.test';
const PAGE_ORIGIN = 'http://127.0.0.1:4174';
const PART_ID = 'AbCdEfGhIjKlMnOpQrStUv';

interface Upload {
  body: Buffer;
  headers: Record<string, string>;
}

async function mockCloud(page: Page, signedIn: boolean): Promise<{ uploads: Upload[]; requests: string[] }> {
  const uploads: Upload[] = [];
  const requests: string[] = [];
  const cors = {
    'Access-Control-Allow-Origin': PAGE_ORIGIN,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type, X-Title, X-Visibility, X-Content-Key',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  };
  await page.route(`${CLOUD}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    requests.push(`${req.method()} ${url.pathname}`);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/api/me') {
      return signedIn
        ? route.fulfill({ status: 200, headers: cors, json: { signedIn: true, username: 'ana', plan: 'free', used: 0, limit: 1e9, maxPart: 5e7, limits: { step: 5e7, pdf: 2.5e7, dxf: 2.5e7, image: 1e7 }, brand: { title: 'Default workshop', theme: { id: 'blueprint' } } } })
        : route.fulfill({ status: 401, headers: cors, json: { signedIn: false } });
    }
    if (url.pathname === '/api/parts/lookup') {
      return uploads.length
        ? route.fulfill({ status: 200, headers: cors, json: { id: PART_ID, link: `${CLOUD}/p/${PART_ID}` } })
        : route.fulfill({ status: 404, headers: cors, json: { error: 'Not in your cloud.' } });
    }
    if (url.pathname === '/api/parts' && req.method() === 'POST') {
      uploads.push({ body: req.postDataBuffer() ?? Buffer.alloc(0), headers: req.headers() });
      return route.fulfill({ status: 201, headers: cors, json: { id: PART_ID, link: `${CLOUD}/p/${PART_ID}` } });
    }
    return route.fulfill({ status: 404, headers: cors, json: { error: 'Not found.' } });
  });
  return { uploads, requests };
}

const withCloud = `${SINGLE_FILE_URL}?cloudapi=${encodeURIComponent(CLOUD)}`;

test('a Cloud part shares its edits and exports a self-contained offline viewer', async ({ page, context, browser }, testInfo) => {
  const site = resolve('dist-cloud-site');
  test.skip(!existsSync(resolve(site, 'viewer.html')), 'Build the Cloud screens with npm run build:cloud first.');
  test.setTimeout(90_000);
  const origin = 'https://cloud.portable.parts';
  const part = `${origin}/p/${PART_ID}`;
  const cube = readFileSync(resolve(TEST_FILES, 'golden/v1-brotli-cube.txt'), 'utf8').trim();
  // Serve the built Pages assets locally, including the /p/* rewrite. Mock only the API.
  await context.route(`${origin}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/me') return route.fulfill({ status: 401, json: { signedIn: false } });
    if (pathname === `/api/parts/${PART_ID}`) return route.fulfill({ json: { mine: false } });
    if (pathname === `/api/parts/${PART_ID}/package`) return route.fulfill({ body: Buffer.from(cube.slice(2), 'base64url') });
    const file = pathname.startsWith('/p/') || pathname === '/viewer' ? 'viewer.html' : pathname.slice(1);
    return route.fulfill({ path: resolve(site, file) });
  });

  await openApp(page, part);
  await page.getByTestId('author-mode').click();
  await page.getByTestId('share-open').click();
  const first = await page.getByTestId('share-link').inputValue();
  await page.getByTestId('share-title').fill('Revision C');
  await expect.poll(() => page.getByTestId('share-link').inputValue()).not.toBe(first);
  const link = new URL(await page.getByTestId('share-link').inputValue());
  expect(link.pathname).toBe('/viewer');
  const pending = page.waitForEvent('download');
  await page.getByTestId('share-html').click();
  const output = testInfo.outputPath('Revision C.ppart.html');
  await (await pending).saveAs(output);

  const reader = await context.newPage();
  for (const url of [link.href, part + link.hash]) {
    await openApp(reader, url);
    await expect(reader.getByTestId('file-detected')).toBeVisible();
    expect(await reader.evaluate(() => (window as any).__csvStore.getState().manifest.title)).toBe('Revision C');
  }
  const offline = await browser.newContext({ offline: true });
  try {
    const copy = await offline.newPage();
    await openApp(copy, pathToFileURL(output).href);
    await expect(copy.getByTestId('file-detected')).toBeVisible();
    await copy.getByTestId('tool-box').click();
    await expect(copy.getByTestId('result-value')).toBeVisible();
  } finally {
    await offline.close();
  }
});

test('the owner\'s edits to a Cloud part autosave under the same link; the tab reads Project - Part', async ({ page, context }) => {
  const site = resolve('dist-cloud-site');
  test.skip(!existsSync(resolve(site, 'viewer.html')), 'Build the Cloud screens with npm run build:cloud first.');
  test.setTimeout(90_000);
  const origin = 'https://cloud.portable.parts';
  const cube = readFileSync(resolve(TEST_FILES, 'golden/v1-brotli-cube.txt'), 'utf8').trim();
  const info = { id: PART_ID, title: 'Housing', visibility: 'private', mine: true, bytes: 1000, updatedAt: 1, folderTitle: 'Gearbox', brand: { title: 'Gearbox Co' } };
  const saves: { body: Buffer; headers: Record<string, string> }[] = [];
  await context.route(`${origin}/**`, (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === '/api/me') return route.fulfill({ json: { signedIn: true, username: 'ana', plan: 'free', used: 1000, limit: 1e9, maxPart: 5e7, limits: { step: 5e7, pdf: 2.5e7, dxf: 2.5e7, image: 1e7 }, brand: null } });
    if (pathname === `/api/parts/${PART_ID}` && req.method() === 'PUT') {
      saves.push({ body: req.postDataBuffer() ?? Buffer.alloc(0), headers: req.headers() });
      return route.fulfill({ json: { id: PART_ID, version: 2, link: `${origin}/p/${PART_ID}?v=1` } });
    }
    if (pathname === `/api/parts/${PART_ID}`) return route.fulfill({ json: info });
    if (pathname === `/api/parts/${PART_ID}/package`) return route.fulfill({ body: Buffer.from(cube.slice(2), 'base64url') });
    if (pathname === '/api/parts/lookup') return route.fulfill({ json: { id: PART_ID, link: `${origin}/p/${PART_ID}` } });
    if (pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: { error: 'Not found.' } });
    const file = pathname.startsWith('/p/') || pathname === '/viewer' ? 'viewer.html' : pathname.slice(1);
    return route.fulfill({ path: resolve(site, file) });
  });

  await openApp(page, `${origin}/p/${PART_ID}?author`);
  await expect(page.getByTestId('file-detected')).toBeVisible();
  await expect(page).toHaveTitle('Gearbox - Housing');
  const status = page.getByTestId('cloud-save');
  await expect(status).toHaveText(/Saved/);
  // An edit autosaves 10 seconds later.
  await page.evaluate(() => (window as any).__csvStore.dispatch({ type: 'notepad/set', text: 'Deburr all edges.' }));
  await expect(status).toHaveText(/Unsaved changes/);
  await expect(status).toHaveText(/Saved/, { timeout: 20_000 });
  expect(saves).toHaveLength(1);
  // Hiding the tab saves at once, in the same editing session, without another thumbnail.
  await page.evaluate(() => (window as any).__csvStore.dispatch({ type: 'notepad/set', text: 'Deburr all edges. Break sharp corners.' }));
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => saves.length, { timeout: 5_000 }).toBe(2);
  expect(saves[1].headers['x-save-session']).toBe(saves[0].headers['x-save-session']);
  expect(saves[0].headers['x-save-session']).toMatch(/^[0-9A-Za-z-]{8,64}$/);
  expect(saves[1].headers['content-type']).toBe('application/octet-stream');
  const form = await new Response(new Uint8Array(saves[0].body), { headers: { 'Content-Type': saves[0].headers['content-type'] } }).formData();
  const bytes = new Uint8Array(await (form.get('package') as File).arrayBuffer());
  const container = brotliDecompressSync(bytes.subarray(2));
  const manifest = JSON.parse(container.subarray(4, 4 + container.readUInt32LE()).toString('utf8'));
  expect(manifest.notepad).toBe('Deburr all edges.');
  // The project's branding is shown, not saved into the part.
  expect(manifest.brand?.title).not.toBe('Gearbox Co');
  expect((form.get('thumbnail') as File).type).toBe('image/jpeg');
});

test('My parts searches and sorts, downloads all parts as a zip, and deletes the account', async ({ page, context }, testInfo) => {
  const site = resolve('dist-cloud-site');
  test.skip(!existsSync(resolve(site, 'viewer.html')), 'Build the Cloud screens with npm run build:cloud first.');
  test.setTimeout(120_000);
  const origin = 'https://cloud.portable.parts';
  const cube = Buffer.from(readFileSync(resolve(TEST_FILES, 'golden/v1-brotli-cube.txt'), 'utf8').trim().slice(2), 'base64url');
  const id = (n: number) => String(n).padStart(22, 'P');
  const folders = [{ id: 'F'.repeat(22), title: 'Gearbox', brand: null }];
  const parts = [
    { id: id(1), title: 'Housing', visibility: 'private', mine: true, bytes: 3000, updatedAt: 3, folderId: folders[0].id },
    { id: id(2), title: 'Bracket', visibility: 'public', mine: true, bytes: 9000, updatedAt: 2, folderId: null },
    { id: id(3), title: 'Axle', visibility: 'public', mine: true, bytes: 1000, updatedAt: 1, folderId: null, expiresAt: Date.now() + 2.5 * 86_400_000 },
  ];
  let deleted = false;
  await context.route(`${origin}/**`, (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === '/api/me' && req.method() === 'DELETE') {
      const { email } = JSON.parse(req.postData() ?? '{}');
      if (email !== 'ana@example.com') return route.fulfill({ status: 403, json: { error: "That email doesn't match this account." } });
      deleted = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname === '/api/me') return route.fulfill({ json: { signedIn: true, username: 'Ana Lima', email: 'ana@example.com', plan: 'free', used: 13000, limit: 1e9, maxPart: 5e7, limits: { step: 5e7, pdf: 2.5e7, dxf: 2.5e7, image: 1e7 }, brand: null } });
    if (pathname === '/api/parts') return route.fulfill({ json: { parts, folders, used: 13000, limit: 1e9 } });
    const m = /^\/api\/parts\/(\w{22})(\/package)?$/.exec(pathname);
    if (m && m[2]) return route.fulfill({ body: cube });
    if (m) return route.fulfill({ json: { ...parts.find((p) => p.id === m[1]), sha: 'c'.repeat(64) } });
    if (pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} });
    const file = pathname === '/' ? 'index.html' : pathname === '/login' ? 'login.html' : pathname.startsWith('/p/') || pathname === '/viewer' ? 'viewer.html' : pathname.slice(1);
    return route.fulfill({ path: resolve(site, file) });
  });
  await page.goto(origin + '/');
  const titles = () => page.getByTestId('part-row').locator('.part-title > span:last-child').allTextContents();
  await expect.poll(titles).toEqual(['Housing', 'Bracket', 'Axle']);

  // A free file due for deletion within a week: a warning with its date, and a download (owner: no email).
  const warning = page.getByTestId('expiry-warning');
  await expect(warning).toContainText('A part will be deleted within 7 days.');
  await expect(warning).toContainText('Axle');
  await expect(warning).toContainText('(in 3 days)');
  await expect(page.getByTestId('expiring-date')).toHaveCount(1);
  await expect(page.getByTestId('expiring-date')).toContainText('in 3 days');
  const saving = page.waitForEvent('download');
  await page.getByTestId('download-expiring').click();
  expect((await saving).suggestedFilename()).toBe('Axle.ppart.html');
  // Sort by name (projects stay on top), then by size.
  await page.getByTestId('parts-sort').selectOption('name');
  await expect.poll(titles).toEqual(['Housing', 'Axle', 'Bracket']);
  await page.getByTestId('parts-sort').selectOption('size');
  await expect.poll(titles).toEqual(['Housing', 'Bracket', 'Axle']);
  // Search by part name, and by project name.
  await page.getByTestId('parts-search').fill('brack');
  await expect.poll(titles).toEqual(['Bracket']);
  await expect(page.getByTestId('folder-row')).toHaveCount(0);
  await page.getByTestId('parts-search').fill('hous'); // a part inside a project, by its own name
  await expect.poll(titles).toEqual(['Housing']);
  await expect(page.getByTestId('folder-row')).toHaveCount(1);
  await page.getByTestId('parts-search').fill('gearbox');
  await expect.poll(titles).toEqual(['Housing']);
  await page.getByTestId('parts-search').fill('zzz');
  await expect(page.getByTestId('no-match')).toBeVisible();
  await page.getByTestId('parts-search').fill('');

  // Download all parts: a zip with a folder per project; each copy remembers its Cloud link and version.
  const waiting = page.waitForEvent('download');
  await page.getByTestId('download-all').click();
  const zipPath = testInfo.outputPath('all.zip');
  await (await waiting).saveAs(zipPath);
  const listing = JSON.parse(execFileSync('python3', ['-I', '-c', 'import json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n: z.getinfo(n).file_size for n in z.namelist()}))', zipPath], { encoding: 'utf8' }));
  expect(Object.keys(listing).sort()).toEqual(['Axle.ppart.html', 'Bracket.ppart.html', 'Gearbox/Housing.ppart.html']);
  for (const size of Object.values(listing) as number[]) expect(size).toBeGreaterThan(1_000_000);

  // Delete account: another email is refused; the account's email signs out to the sign-in page.
  await expect(page.getByRole('region', { name: 'Account' })).toContainText('Ana Lima');
  await expect(page.getByRole('region', { name: 'Account' })).toContainText('ana@example.com');
  await page.getByTestId('delete-account').click();
  await expect(page.getByRole('dialog')).toContainText('Type your email, ana@example.com, to confirm');
  await page.getByTestId('delete-email').fill('someone@example.com');
  await page.getByTestId('delete-confirm').click();
  await expect(page.getByRole('alert')).toContainText("That email doesn't match this account.");
  await page.getByTestId('delete-email').fill('ana@example.com');
  await page.getByTestId('delete-confirm').click();
  await page.waitForURL(origin + '/login');
  expect(deleted).toBe(true);
});

test('sign-in and Create account go through WorkOS', async ({ page, context }) => {
  const site = resolve('dist-cloud-site');
  test.skip(!existsSync(resolve(site, 'login.html')), 'Build the Cloud screens with npm run build:cloud first.');
  const origin = 'https://cloud.portable.parts';
  const starts: { body: string; origin: string | undefined }[] = [];
  let signedIn = false;
  // The Worker answers with 303 redirects. Playwright doesn't intercept the request that follows a
  // redirect it fulfilled (it would reach the live site), so the stand-in forwards with a refresh.
  const go = (route: Route, to: string) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta http-equiv="refresh" content="0;url=${to}">` });
  await context.route(`${origin}/**`, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    // The Worker's side, simulated: start → (WorkOS) → callback. The first attempt comes back expired.
    if (url.pathname === '/api/auth/start' && req.method() === 'POST') {
      starts.push({ body: req.postData() ?? '', origin: req.headers()['origin'] });
      return go(route, starts.length === 1 ? '/login?error=expired' : '/api/auth/callback?code=c&state=s');
    }
    if (url.pathname === '/api/auth/callback') {
      signedIn = true;
      return go(route, '/');
    }
    if (url.pathname === '/api/me') {
      return signedIn
        ? route.fulfill({ json: { signedIn: true, username: 'Ana Lima', email: 'ana@example.com', plan: 'free', used: 0, limit: 1e9, maxPart: 5e7, limits: { step: 5e7, pdf: 2.5e7, dxf: 2.5e7, image: 1e7 }, brand: null } })
        : route.fulfill({ status: 401, json: { signedIn: false } });
    }
    if (url.pathname === '/api/parts') return route.fulfill({ json: { parts: [], folders: [], used: 0, limit: 1e9 } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} });
    const file = url.pathname === '/' ? 'index.html' : url.pathname === '/login' ? 'login.html' : url.pathname.slice(1);
    return route.fulfill({ path: resolve(site, file) });
  });

  // The real page's CSP must let the form's redirect reach WorkOS: Chrome applies form-action to every
  // redirect after a submit (the stand-in above forwards with a refresh, which form-action doesn't cover).
  const headers = readFileSync(resolve(site, '_headers'), 'utf8');
  const loginCsp = headers.split(/\n(?=\S)/).find((block) => block.startsWith('/login'))!;
  expect(loginCsp).toMatch(/form-action 'self' https:\/\/api\.workos\.com https:\/\/portable-parts\.authkit\.app;/);

  await page.goto(origin + '/login');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  await expect(page.locator('input')).toHaveCount(0); // no password, no invitation code
  await expect(page.getByTestId('signin-continue')).toBeVisible();
  await expect(page.getByTestId('signup-continue')).toBeVisible();

  // A problem comes back to this page with a plain message.
  await page.getByTestId('signin-continue').click();
  await page.waitForURL(origin + '/login?error=expired');
  await expect(page.getByTestId('auth-error')).toContainText('took too long');
  expect(starts[0]).toEqual({ body: '', origin });

  // Create account asks WorkOS for its sign-up screen, then lands in My parts.
  await page.getByTestId('signup-continue').click();
  await page.waitForURL(origin + '/');
  expect(starts[1].body).toBe('signup=1');
  await expect(page.locator('.who')).toHaveText('Ana Lima');
});

test('My parts opens the author view and shares a complete viewer file from a legacy package', async ({ page, context, browser }, testInfo) => {
  const site = resolve('dist-cloud-site');
  test.skip(!existsSync(resolve(site, 'viewer.html')), 'Build the Cloud screens with npm run build:cloud first.');
  test.setTimeout(90_000);
  const origin = 'https://cloud.portable.parts';
  const part = { id: PART_ID, title: 'Shared cube', visibility: 'public', mine: true, bytes: 1000, updatedAt: 1 };
  const step = readFileSync(resolve(TEST_FILES, 'cube_hole_AP214IS.step'));
  const pdf = readFileSync(resolve(TEST_FILES, 'prints/flange_drawing.pdf'));
  const printUrl = origin + '/attached-print.pdf';
  const manifest = Buffer.from(JSON.stringify({
    v: 1, title: part.title, units: { display: 'mm', decimals: 3 },
    files: [
      { id: 'step', name: 'cube.step', type: 'step', bytes: step.length },
      { id: 'print', name: 'attached-print.pdf', type: 'pdf', bytes: pdf.length, url: printUrl },
    ],
  }));
  const container = Buffer.concat([manifest, step].flatMap((block) => {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(block.length);
    return [length, block];
  }));
  const bytes = Buffer.concat([Buffer.from([1, 0]), deflateRawSync(container)]);
  await context.route(`${origin}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/me') return route.fulfill({ json: { signedIn: true, username: 'ana', plan: 'free', used: 1000, limit: 1e9 } });
    if (pathname === '/api/parts') return route.fulfill({ json: { parts: [part], folders: [] } });
    if (pathname === `/api/parts/${PART_ID}`) return route.fulfill({ json: part });
    if (pathname === `/api/parts/${PART_ID}/package`) return route.fulfill({ body: bytes });
    if (pathname === '/attached-print.pdf') return route.fulfill({ body: pdf, contentType: 'application/pdf' });
    if (pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: { error: 'Not found.' } });
    const file = pathname === '/' ? 'index.html' : pathname.startsWith('/p/') ? 'viewer.html' : pathname.slice(1);
    return route.fulfill({ path: resolve(site, file) });
  });

  await page.goto(origin);
  await page.getByRole('link', { name: part.title }).click();
  await expect(page.getByTestId('file-detected')).toBeVisible();
  await expect(page.getByTestId('open-files')).toBeVisible();

  await page.goto(origin);
  await page.getByRole('button', { name: 'Share ' + part.title }).click();
  const link = await page.getByLabel('Viewer link').inputValue();
  expect(link).toBe(`${origin}/p/${PART_ID}?v=0`); // tagged with updatedAt (1 ms here)
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Complete file' }).click();
  const filename = testInfo.outputPath('Shared cube.ppart.html');
  await (await waiting).saveAs(filename);

  await openApp(page, link);
  await expect(page.getByTestId('author-mode')).toBeVisible();
  const offline = await browser.newContext({ offline: true });
  try {
    const view = await offline.newPage();
    await openApp(view, pathToFileURL(filename).href);
    await expect(view.getByTestId('author-mode')).toBeVisible();
    await view.getByTestId('tab-attached-print.pdf').click();
    await expect(view.locator('[data-testid=pdf-page][data-rendered="1"]')).toBeVisible();
  } finally {
    await offline.close();
  }
});

test.describe('Portable Parts Cloud in the app', () => {
  test('signed in: Upload to Cloud uploads the package bytes, then shows In your Cloud', async ({ page }) => {
    const cloud = await mockCloud(page, true);
    await openApp(page, withCloud);
    await openStep(page, 'cube_hole_AP214IS.step');
    const background = () => page.evaluate(() => (window as any).__csvViewer.scene.background.getHexString());
    const before = await background();
    await page.getByTestId('cloud-upload').click();
    await expect(page.getByTestId('cloud-dialog')).toContainText('Free plan');
    await page.getByTestId('cloud-title').fill('Cube with hole');
    await page.getByTestId('cloud-public').check();
    await page.getByTestId('cloud-go').click();
    await expect(page.getByTestId('cloud-done')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('cloud-link')).toHaveValue(`${CLOUD}/p/${PART_ID}`);

    expect(cloud.uploads).toHaveLength(1);
    const up = cloud.uploads[0];
    const form = await new Response(new Uint8Array(up.body), { headers: { 'Content-Type': up.headers['content-type'] } }).formData();
    const pkg = form.get('package') as File;
    const thumb = form.get('thumbnail') as File;
    const bytes = new Uint8Array(await pkg.arrayBuffer());
    expect(bytes[0]).toBe(1);
    expect(bytes[1] & 0x0f).toBe(1);
    const container = brotliDecompressSync(bytes.subarray(2));
    const manifest = JSON.parse(container.subarray(4, 4 + container.readUInt32LE()).toString('utf8'));
    expect(manifest.brand).toEqual({ title: 'Default workshop', theme: { id: 'blueprint' } });
    expect(thumb.type).toBe('image/jpeg');
    expect(thumb.size).toBeGreaterThan(100);
    expect(thumb.size).toBeLessThanOrEqual(48 * 1024);
    const dimensions = await page.evaluate(async (data) => {
      const img = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/jpeg' }));
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
      const result = { width: img.width, height: img.height, corner: [pixels[0], pixels[1], pixels[2]], rendered: pixels.some((channel, i) => i % 4 !== 3 && Math.abs(channel - pixels[i % 4]) > 20) };
      img.close();
      return result;
    }, Array.from(new Uint8Array(await thumb.arrayBuffer())));
    expect(Math.max(dimensions.width, dimensions.height)).toBeLessThanOrEqual(512);
    expect(dimensions.rendered).toBe(true);
    // White background with a blue grid (owner); the open part keeps its own colours.
    for (const channel of dimensions.corner) expect(channel).toBeGreaterThan(235);
    expect(await background()).toBe(before);
    if (process.env.THUMB_OUT) writeFileSync(process.env.THUMB_OUT, new Uint8Array(await thumb.arrayBuffer()));
    expect(up.headers['x-visibility']).toBe('public');
    expect(decodeURIComponent(up.headers['x-title'])).toBe('Cube with hole');
    expect(up.headers['x-content-key']).toMatch(/^[0-9a-f]{64}$/);

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('cloud-in')).toBeVisible();
    await expect(page.getByTestId('cloud-upload')).toHaveCount(0);
  });

  test('signed out: no upload button, and the Share panel ends with the cloud advert', async ({ page }) => {
    await mockCloud(page, false);
    await openApp(page, withCloud);
    await openStep(page, 'cube_hole_AP214IS.step');
    await expect(page.getByTestId('cloud-upload')).toHaveCount(0);
    await page.getByTestId('share-open').click();
    const advert = page.getByTestId('cloud-advert');
    await expect(advert).toBeVisible();
    await expect(advert).toContainText('1 GB');
    await expect(advert).toContainText('$3.99 a month or $36 a year');
    await expect(page.getByTestId('cloud-advert-link')).toHaveAttribute('href', 'https://cloud.portable.parts/login');
  });

  test('off our sites the app never contacts the cloud', async ({ page }) => {
    const cloud = await mockCloud(page, true);
    await openApp(page, SINGLE_FILE_URL);
    await openStep(page, 'cube_hole_AP214IS.step');
    await page.getByTestId('share-open').click();
    await expect(page.getByTestId('cloud-advert')).toBeVisible();
    expect(cloud.requests).toEqual([]);
  });
});
