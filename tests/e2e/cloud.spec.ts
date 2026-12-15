/**
 * Portable Parts Cloud in the app (owner, 2026-12-14), against a mocked cloud API:
 * - signed in: "Upload to Cloud" in the header packs the open part and uploads package bytes,
 *   then the button becomes "In your Cloud";
 * - signed out: the Share panel ends with the cloud advert (free and Pro);
 * - off our sites the app never contacts the cloud.
 */
import type { Page, Route } from '@playwright/test';
import { expect, openApp, openStep, SINGLE_FILE_URL, test } from './fixtures';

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
    // Package bytes (format 1, Brotli), never HTML.
    expect(up.body[0]).toBe(1);
    expect(up.body[1] & 0x0f).toBe(1);
    expect(up.body.toString('latin1', 0, 64)).not.toMatch(/<html|<script/i);
    expect(up.headers['content-type']).toBe('application/octet-stream');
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
    await expect(page.getByTestId('cloud-advert-link')).toHaveAttribute('href', /\/login$/);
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
