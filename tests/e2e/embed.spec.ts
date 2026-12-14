/**
 * M12 — Embeds. Plan test: paste the embed code into a test blog page; the viewer loads in the
 * page and opens full screen. (Passwords arrive with M6.) Single-file build on its static server.
 */
import type { Page } from '@playwright/test';
import { expect, openApp, openSample, openStep, SINGLE_FILE_URL, test } from './fixtures';

const BLOG = new URL('blog-test.html', SINGLE_FILE_URL).href;

/** The author: open the cube, copy the embed code from the share panel. */
async function embedCodeFor(page: Page): Promise<string> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, SINGLE_FILE_URL);
  await openStep(page, 'cube_hole_AP214IS.step');
  await page.getByTestId('share-open').click();
  await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('share-web')).toHaveAttribute('data-fits', 'yes');
  await page.getByTestId('share-web').click();
  await expect(page.getByTestId('share-copied')).toContainText('Embed code copied');
  return page.evaluate(() => navigator.clipboard.readText());
}

test('embed code pasted into a blog page shows the part in a compact viewer that opens full screen', async ({ page, browser, isMobile, problems }) => {
  test.skip(isMobile, 'authoring is on desktop; the blog page below is checked at desktop size');
  test.setTimeout(90_000);
  const code = await embedCodeFor(page);
  expect(code).toMatch(/^<iframe src="http:\/\/127\.0\.0\.1:4174\/PortableParts\.ppart\.html\?embed#1\.[^"]+" title="cube_hole_AP214IS"/);

  // A blog post on the same site, with the code pasted into it.
  const reader = await (await browser.newContext()).newPage();
  await reader.route(BLOG, (r) =>
    r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Blog</title><h1>My part</h1><p>Here it is:</p>${code}<p>The end.</p>` }),
  );
  await reader.goto(BLOG);
  const frame = reader.frameLocator('iframe');
  await expect(frame.locator('html[data-ready="true"]')).toBeAttached({ timeout: 20_000 });
  const app = reader.frames().find((f) => f.url().includes('?embed'))!;
  await expect.poll(() => app.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');

  // The compact toolbar: title, units, new tab, full screen; no author tools.
  await expect(frame.getByTestId('embed-bar')).toBeVisible();
  await expect(frame.getByTestId('doc-title')).toHaveText('cube_hole_AP214IS');
  await expect(frame.getByTestId('units-badge')).toHaveText('mm');
  for (const id of ['author-mode', 'share-open', 'open-files', 'test-parts-toggle', 'brand-edit']) await expect(frame.getByTestId(id)).toHaveCount(0);
  expect(await app.evaluate(() => (globalThis as any).__csvStore.getState().mode)).toBe('view');
  // Measuring still works: the tool strip is there.
  await expect(frame.getByTestId('tool-smart')).toBeVisible();
  // The new-tab link opens the full app on the same part (without ?embed).
  const href = await frame.getByTestId('embed-new-tab').getAttribute('href');
  expect(href).toBe(app.url().replace('?embed', ''));

  // Open full screen: the viewer fills the screen; the button then exits.
  await frame.getByTestId('embed-fullscreen').click();
  await expect.poll(() => app.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(frame.getByTestId('embed-fullscreen')).toHaveText('Exit full screen');
  await frame.getByTestId('embed-fullscreen').click();
  await expect.poll(() => app.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(frame.getByTestId('embed-fullscreen')).toHaveText('Open full screen');
  expect(problems).toEqual([]);
});

test('on a phone, the embed view keeps the compact toolbar and the part', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  test.setTimeout(90_000);
  // The cube, shared from a desktop context, opened in the embed view at phone size.
  const desk = await (await page.context().browser()!.newContext()).newPage();
  const code = await embedCodeFor(desk);
  const src = code.match(/src="([^"]+)"/)![1].replace(/&amp;/g, '&');
  await openApp(page, src);
  await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
  await expect(page.getByTestId('embed-bar')).toBeVisible();
  await expect(page.getByTestId('embed-fullscreen')).toBeVisible();
  await expect(page.getByTestId('author-mode')).toHaveCount(0);
  const bar = (await page.getByTestId('embed-bar').boundingBox())!;
  expect(bar.height).toBeLessThanOrEqual(56);
});

test('the author chooses "3D model + print, side by side": the embed opens in split view with both', async ({ page, browser, isMobile }) => {
  test.skip(isMobile, 'authoring is on desktop');
  test.setTimeout(120_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, SINGLE_FILE_URL);
  await openSample(page, 'flange-with-prints');
  await expect(page.getByTestId('file-prints')).toHaveText('+ 4 prints', { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
  await page.getByTestId('default-view').selectOption({ label: '3D model + flange_drawing.pdf, side by side' });
  // The author sees it the way the machinist will.
  await expect(page.getByTestId('tab-split')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('share-open').click();
  await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('share-web').click();
  await expect(page.getByTestId('share-copied')).toContainText('Embed code copied');
  const code = await page.evaluate(() => navigator.clipboard.readText());

  const reader = await (await browser.newContext()).newPage();
  await reader.route(BLOG, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Blog</title>${code}` }));
  await reader.goto(BLOG);
  const frame = reader.frameLocator('iframe');
  await expect(frame.locator('html[data-ready="true"]')).toBeAttached({ timeout: 20_000 });
  const app = reader.frames().find((f) => f.url().includes('?embed'))!;
  await expect.poll(() => app.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
  await expect(frame.getByTestId('tab-split')).toHaveAttribute('aria-pressed', 'true');
  await expect(frame.getByTestId('tab-flange_drawing.pdf')).toHaveAttribute('aria-selected', 'true');
  await expect(frame.locator('main.split')).toBeVisible();
  await expect(frame.locator('[data-testid=pdf-page][data-rendered]').first()).toBeAttached({ timeout: 20_000 });
});
