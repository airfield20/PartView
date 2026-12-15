/**
 * Portable Parts Cloud in the app (owner, 2026-12-14), against a mocked cloud API:
 * - signed in: "Upload to Cloud" in the header packs the open part and uploads package bytes,
 *   then the button becomes "In your Cloud";
 * - signed out: the Share panel ends with the cloud advert (free and Pro);
 * - off our sites the app never contacts the cloud.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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
        ? route.fulfill({ status: 200, headers: cors, json: { signedIn: true, username: 'ana', plan: 'free', used: 0, limit: 1e9, maxPart: 5e7, limits: { step: 5e7, pdf: 2.5e7, dxf: 2.5e7, image: 1e7 } } })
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

test.describe('Portable Parts Cloud in the app', () => {
  test('signed in: Upload to Cloud uploads the package bytes, then shows In your Cloud', async ({ page }) => {
    const cloud = await mockCloud(page, true);
    await openApp(page, withCloud);
    await openStep(page, 'cube_hole_AP214IS.step');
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
      const result = { width: img.width, height: img.height, rendered: pixels.some((channel, i) => i % 4 !== 3 && Math.abs(channel - pixels[i % 4]) > 20) };
      img.close();
      return result;
    }, Array.from(new Uint8Array(await thumb.arrayBuffer())));
    expect(Math.max(dimensions.width, dimensions.height)).toBeLessThanOrEqual(512);
    expect(dimensions.rendered).toBe(true);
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
