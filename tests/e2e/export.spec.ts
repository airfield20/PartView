/**
 * M7 — HTML export. Plan test: export a part too big for a link, open the file with no network,
 * and measure a hole. Both builds (the hosted one exports from dist/viewer-template.html).
 */
import { readFileSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import { appLongTasks, expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

/** Export the open part from the share panel; returns the saved file's path. */
async function exportHtml(page: Page, testInfo: { outputPath: (n: string) => string }): Promise<string> {
  await page.getByTestId('share-open').click();
  await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 30_000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByTestId('share-html').click()]);
  const path = testInfo.outputPath(dl.suggestedFilename());
  await dl.saveAs(path);
  await expect(page.getByTestId('share-copied')).toContainText(`Saved ${dl.suggestedFilename()}`);
  return path;
}

/** Open an exported file in a fresh page with the network off. */
async function openOffline(context: BrowserContext, path: string): Promise<Page> {
  await context.setOffline(true);
  const p = await context.newPage();
  await p.goto(`file://${path}`);
  await p.waitForSelector('html[data-ready=true]');
  await expect.poll(() => p.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 60_000 }).toBe('model');
  return p;
}

for (const target of targets) {
  test.describe(`${target.name} build · HTML export`, () => {
    test('a part too big for a link exports as one file that opens offline in View mode and measures', async ({ page, context, browser, isMobile }, testInfo) => {
      test.setTimeout(150_000);
      await openApp(page, target.url());
      await openStep(page, 'flange_mm_AP242.step');
      await page.getByTestId('share-open').click();
      await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 30_000 });
      // The flange's link (about 8,300 characters) is too long for Teams/Slack and email: the HTML file is recommended.
      await expect(page.getByTestId('share-chat')).toHaveAttribute('data-fits', 'no');
      await expect(page.getByTestId('share-html')).toHaveAttribute('data-recommended', 'yes');
      await expect(page.getByTestId('share-html')).toBeEnabled();
      await page.getByTestId('share-close').click();

      let path = '';
      const long = await appLongTasks(browser, page, async () => {
        path = await exportHtml(page, testInfo);
      });
      expect(long, 'main-thread tasks over 50 ms while exporting').toEqual([]);
      expect(path.endsWith('flange_mm_AP242.PartView.html')).toBe(true);
      const html = readFileSync(path, 'utf8');
      expect(html.includes('<script type="application/octet-stream" id="pkg">1.'), 'package block').toBe(true);
      expect(html.includes('id="occt-wasm"'), 'STEP engine').toBe(true);
      expect(html.includes('id="sample-parts"'), 'test parts never ship in an export').toBe(false);
      expect(html.length).toBeLessThan(13 * 1024 * 1024);

      const shared = await openOffline(context, path);
      await expect(shared.getByTestId('doc-title')).toHaveText('3D Model Machinist View - flange_m');
      await expect(shared.getByTestId('author-mode')).toBeVisible();
      await expect(shared.getByTestId('test-parts-toggle')).toHaveCount(0);
      // Measure a hole: one tap on a cylinder (a bolt hole, Ø 8, or the bore, Ø 40).
      await settle(shared);
      const hole = await findPick(shared, 'face', 'cylinder', isMobile ? 'touch' : 'mouse', 4);
      expect(hole).not.toBeNull();
      if (isMobile) await shared.touchscreen.tap(hole!.x, hole!.y);
      else await shared.mouse.click(hole!.x, hole!.y);
      await expect(shared.getByTestId('result-value')).toHaveText(/^Ø (8|40)\.000 mm$/);
    });

    test('an export can be exported again from Author mode, and the copy opens the same', async ({ page, context, isMobile }, testInfo) => {
      test.skip(isMobile, 'desktop is enough');
      test.setTimeout(180_000);
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const first = await exportHtml(page, testInfo);
      const shared = await openOffline(context, first);
      await shared.getByTestId('author-mode').click();
      const second = await exportHtml(shared, { outputPath: (n) => testInfo.outputPath(`again-${n}`) });
      const a = readFileSync(first, 'utf8');
      const b = readFileSync(second, 'utf8');
      // Same app inside, one package block, no leftovers from the running page.
      expect(b.match(/id="pkg">1\./g)?.length).toBe(1);
      expect(/<html[^>]*data-ready/.test(b), 'ready flag left on <html>').toBe(false);
      expect(Math.abs(b.length - a.length)).toBeLessThan(2000);
      const again = await openOffline(context, second);
      await expect(again.getByTestId('file-name')).toHaveText('cube_hole_AP214IS.step');
      await again.getByTestId('tool-box').click();
      await expect(again.getByTestId('result-value')).toHaveText('50.000 × 50.000 × 50.000 mm');
    });
  });
}
