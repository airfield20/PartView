/**
 * M5 — Package format and links. Both builds, other hosts blocked.
 * Plan test: open the cube STEP, copy the link, open it elsewhere, and see the same part in the
 * same view and units. Golden packages from the repo must open in the app too.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, openApp, openStep, settle, TEST_FILES, targets, test } from './fixtures';

const golden = (name: string) => readFileSync(resolve(TEST_FILES, 'golden', `${name}.txt`), 'utf8').trim();
const camDir = (page: Page) =>
  page.evaluate(() => {
    const v = (globalThis as any).__csvViewer;
    const s = v.savedView();
    const d = s.cam.map((c: number, i: number) => c - s.target[i]);
    const l = Math.hypot(...d);
    return { dir: d.map((x: number) => x / l), ortho: s.ortho, target: s.target, dist: l };
  });

/** Make a link for the open part through the share panel. */
async function makeLink(page: Page): Promise<string> {
  await page.getByTestId('share-open').click();
  await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 20_000 });
  return page.getByTestId('share-link').inputValue();
}

for (const target of targets) {
  test.describe(`${target.name} build · links`, () => {
    test('share the cube: the link opens the same part, view and units, in View mode', async ({ page, context, problems }) => {
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      // The author picks a view and inches.
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('top'));
      await page.getByTestId('units-badge').click();
      await expect(page.getByTestId('units-badge')).toHaveText('in');
      await settle(page);
      const before = await camDir(page);

      const url = await makeLink(page);
      expect(url).toContain('#1.');
      // About 4,200 characters: fits Teams/Slack, email and web pages; Teams or Slack is recommended.
      await expect(page.getByTestId('share-chat')).toHaveAttribute('data-fits', 'yes');
      await expect(page.getByTestId('share-chat')).toHaveAttribute('data-recommended', 'yes');
      await expect(page.getByTestId('share-email')).toHaveAttribute('data-fits', 'yes');
      await expect(page.getByTestId('share-web')).toHaveAttribute('data-fits', 'yes');
      await expect(page.getByTestId('share-html')).toBeEnabled(); // any size (M7), not recommended while the link fits
      await expect(page.getByTestId('share-html')).toHaveAttribute('data-recommended', 'no');
      await expect(page.getByTestId('share-ai')).toBeEnabled();
      await expect(page.getByTestId('share-qr')).toHaveCount(0);
      // Order: Teams or Slack, HTML file, Small HTML file (owner, 2026-12-15), Email, Embed in a web page.
      expect(await page.locator('.share-tile').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(['share-chat', 'share-html', 'share-small', 'share-email', 'share-web']);
      if (target.name === 'single-file') await expect(page.getByTestId('share-file-url')).toBeVisible();
      await expect(page.getByTestId('share-breakdown')).toContainText('cube_hole_AP214IS.step');
      await page.getByTestId('share-close').click();

      const other = await context.newPage();
      await openApp(other, url);
      // (On phones the files sheet is folded, so wait on the viewer rather than the file list.)
      await expect.poll(() => other.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 30_000 }).toBe('model');
      await expect(other.getByTestId('doc-title')).toHaveText('3D Model Machinist View - cube_hol');
      await expect(other.getByTestId('units-badge')).toHaveText('in');
      await expect(other.getByTestId('author-mode')).toBeVisible();
      await expect(other.getByTestId('share-open')).toHaveCount(0);
      await settle(other);
      const after = await camDir(other);
      after.dir.forEach((v: number, i: number) => expect(v).toBeCloseTo(before.dir[i], 3));
      after.target.forEach((v: number, i: number) => expect(v).toBeCloseTo(before.target[i], 3));
      expect(after.dist).toBeCloseTo(before.dist, 2);
      expect(after.ortho).toBe(before.ortho);
      // Measuring works on the shared part, in the author's units.
      await other.getByTestId('tool-box').click();
      await expect(other.getByTestId('result-value')).toHaveText('1.969 × 1.969 × 1.969 in');
      // The machinist can switch to Author mode.
      await other.getByTestId('author-mode').click();
      await expect(other.getByTestId('share-open')).toBeVisible();
      expect(problems).toEqual([]);
    });

    test('the link title is editable and changes the link', async ({ page, isMobile }) => {
      test.skip(isMobile, 'covered on desktop');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const first = await makeLink(page);
      await expect(page.getByTestId('share-title')).toHaveValue('cube_hole_AP214IS');
      await page.getByTestId('share-title').fill('Part 1234 Rev B');
      await expect.poll(() => page.getByTestId('share-link').inputValue(), { timeout: 15_000 }).not.toBe(first);
      await expect(page.getByTestId('share-summary')).toBeVisible();
    });

    test('Teams/Slack and Email copy a titled hyperlink plus the URL; AI copies Markdown; web page copies HTML', async ({ page, context, browserName, isMobile }) => {
      test.skip(browserName !== 'chromium' || isMobile || target.name !== 'hosted', 'clipboard permissions: Chromium, http origin');
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const url = await makeLink(page);
      await page.getByTestId('share-chat').click();
      await expect(page.getByTestId('share-copied')).toContainText('Link copied for Teams or Slack');
      const clip = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return { html: await (await item.getType('text/html')).text(), text: await (await item.getType('text/plain')).text() };
      });
      expect(clip.text).toBe(url);
      expect(clip.html).toContain('>cube_hole_AP214IS</a>');
      expect(clip.html).toContain(url.replace(/&/g, '&amp;'));
      await page.getByTestId('share-ai').click();
      await expect(page.getByTestId('share-copied')).toContainText('Markdown');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`[cube_hole_AP214IS](${url})`);
      // M12: embed code is an iframe of the embed view (?embed), with the same package.
      await page.getByTestId('share-web').click();
      await expect(page.getByTestId('share-copied')).toContainText('Embed code copied');
      const src = url.replace('#', '?embed#');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        `<iframe src="${src.replace(/&/g, '&amp;')}" title="cube_hole_AP214IS" width="100%" height="480" style="border:0" allow="fullscreen" loading="lazy"></iframe>`,
      );
    });

    for (const name of ['v1-brotli-cube', 'v1-deflate-cube']) {
      test(`golden package ${name} opens in the app`, async ({ page, isMobile }) => {
        test.skip(isMobile, 'desktop is enough for the format');
        await openApp(page, target.url(`#${golden(name)}`));
        await expect(page.getByTestId('file-detected')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('file-name')).toHaveText('cube_hole_AP214IS.step');
        await expect(page.getByTestId('units-badge')).toHaveText(name === 'v1-brotli-cube' ? 'in' : 'mm');
      });
    }

    test('a link pasted into an open tab opens without a reload; a broken one says so', async ({ page, isMobile }) => {
      test.skip(isMobile, 'desktop');
      await openApp(page, target.url());
      await page.evaluate((h) => (location.hash = h), golden('v1-deflate-cube'));
      await expect(page.getByTestId('file-detected')).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => (location.hash = '1.AQHkFZNVtoo'));
      await expect(page.getByTestId('notice')).toContainText("Couldn't open the shared part");
    });

    test('an ordinary #fragment is not a package', async ({ page, isMobile }) => {
      test.skip(isMobile, 'desktop');
      await openApp(page, target.url('#section-2'));
      await settle(page);
      await expect(page.getByTestId('notice')).toHaveCount(0);
      await expect(page.getByTestId('shown-label')).toHaveText('Demo box · 50 mm cube');
    });

    test('opening a file by hand after a link drops the link and returns to Author mode', async ({ page, isMobile }) => {
      test.skip(isMobile, 'desktop');
      await openApp(page, target.url(`#${golden('v1-brotli-cube')}`));
      await expect(page.getByTestId('author-mode')).toBeVisible({ timeout: 30_000 });
      await page.getByTestId('author-mode').click();
      await openStep(page, 'flange_mm_AP242.step');
      expect(await page.evaluate(() => location.hash)).toBe('');
      await expect(page.getByTestId('doc-title')).toHaveText('3D Model Author View - flange_m');
    });

    test('share is off for the demo box', async ({ page }) => {
      await openApp(page, target.url());
      await expect(page.getByTestId('share-open')).toBeDisabled();
    });
  });
}
