/**
 * M8 — Callouts and notes. Plan test: add three callouts and a saved view, send a link, open it on a
 * phone, tap each callout and see the right geometry, value and note. Plus the user's requests: the
 * machinist's card strip, Show all / Hide all to the corner view, the notepad, machinist callouts.
 */
import type { Page } from '@playwright/test';
import { camera, expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

const balloons = (page: Page) => page.locator('[data-testid^="balloon-"]');

/** The author's part: three callouts (hole, edge, note), a notepad, a saved view. Returns the link. */
async function authorFlange(page: Page, url: string): Promise<{ link: string }> {
  await openApp(page, url);
  await openStep(page, 'flange_mm_AP242.step');
  await page.getByTestId('callouts-panel-toggle').click();
  await expect(page.getByTestId('author-panel')).toBeVisible();

  // 1: a hole (Smart pick), with a note, ± tolerance and Critical.
  await settle(page);
  const hole = (await findPick(page, 'face', 'cylinder', 'mouse', 4))!;
  await page.mouse.click(hole.x, hole.y);
  await page.getByTestId('add-callout').click();
  await expect(page.getByTestId('callout-editor')).toBeVisible();
  await page.getByTestId('callout-note').fill('Ream after heat treat');
  await page.getByTestId('tol-kind-pm').click();
  await page.getByTestId('tol-plus').fill('0.05');
  await page.getByTestId('tol-plus').press('Tab');
  await page.getByTestId('tol-minus').fill('0.02');
  await page.getByTestId('tol-minus').press('Tab');
  await page.getByTestId('severity-critical').click();
  await page.getByTestId('callout-done').click();

  // 2: the outside edge, from the top view.
  await page.evaluate(() => (globalThis as any).__csvViewer.setView('top'));
  await settle(page);
  await page.getByTestId('tool-edge').click();
  const edge = (await findPick(page, 'edge', 'circle', 'mouse', 4))!;
  await page.mouse.click(edge.x, edge.y);
  await page.getByTestId('add-callout').click();
  await page.getByTestId('callout-note').fill('Outside edge');
  await page.getByTestId('severity-check').click();
  await page.getByTestId('callout-done').click();

  // 3: a free note on a flat face, from the front-ish corner view.
  await page.evaluate(() => (globalThis as any).__csvViewer.setView('iso'));
  await settle(page);
  await page.getByTestId('tool-note').click();
  const face = (await findPick(page, 'face', 'plane', 'mouse', 6))!;
  await page.mouse.click(face.x, face.y);
  await page.getByTestId('callout-note').fill('Sealing surface: no scratches');
  await page.getByTestId('callout-done').click();

  await expect(page.getByTestId('callout-list').locator('li')).toHaveCount(3);
  await expect(balloons(page)).toHaveCount(3);
  await page.getByTestId('notepad-edit').fill('Material 6061-T6\nDeburr all edges\nQty 12');
  await page.getByTestId('view-save').click();
  await page.getByTestId('view-name-0').fill('Bore side');
  await page.getByTestId('tool-smart').click();

  // The link title counts the callouts (spec).
  await page.getByTestId('share-open').click();
  await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('share-title')).toHaveValue('flange_mm_AP242 — 3 callouts');
  const link = await page.getByTestId('share-link').inputValue();
  await page.getByTestId('share-close').click();
  return { link };
}

for (const target of targets) {
  test.describe(`${target.name} build · callouts`, () => {
    test('author adds three callouts, notes and a view; the machinist taps each card and sees it', async ({ page, browser, isMobile }) => {
      test.skip(isMobile, 'authoring is on desktop; the phone opens the link below');
      test.setTimeout(150_000);
      const { link } = await authorFlange(page, target.url());

      // The machinist, on a phone.
      const phone = await browser.newContext({ ...(await import('@playwright/test')).devices['Pixel 7'] });
      const m = await phone.newPage();
      await m.goto(target.name === 'hosted' ? link.replace(/^.*?(\/#|\/?#)/, `${new URL(page.url()).origin}/#`) : link);
      await m.waitForSelector('html[data-ready=true]');
      await expect(m.getByTestId('callout-strip')).toBeVisible({ timeout: 40_000 });
      await expect.poll(() => m.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
      await expect(m.locator('[data-testid^="callout-card-"]')).toHaveCount(3);
      await expect(m.getByTestId('callout-card-1')).toContainText(/Ø (8|40)\.000 mm/);
      await expect(m.getByTestId('callout-card-1')).toContainText('+0.050 / −0.020');
      await expect(m.getByTestId('callout-card-1')).toContainText('Ream after heat treat');
      await expect(m.getByTestId('callout-card-2')).toContainText('Ø 100.000 mm');
      await expect(m.getByTestId('callout-card-3')).toContainText('Sealing surface: no scratches');
      await expect(balloons(m)).toHaveCount(3);

      // Tap card 2: the camera turns to the view it was made in (top) and its balloon shows.
      await m.getByTestId('callout-card-2').locator('.card-main').tap();
      await settle(m);
      const c2 = await camera(m);
      expect(c2.dir[2]).toBeCloseTo(1, 2);
      await expect(m.getByTestId('balloon-2')).toHaveClass(/selected/);
      await expect(m.getByTestId('callout-card-2')).toHaveClass(/\bon\b/);
      // …and its geometry is highlighted.
      expect(await m.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('pick-highlight'))).toBe(true);

      // Card 3 (made in the corner view) turns back to it.
      await m.getByTestId('callout-card-3').locator('.card-main').tap();
      await settle(m);
      const c3 = await camera(m);
      expect(c3.dir[2]).toBeLessThan(0.9);
      expect(c3.dir[0]).toBeGreaterThan(0.3);

      // Hide all: no balloons, corner view fitted; Show all: back.
      await expect(m.getByTestId('callouts-toggle-all')).toHaveText(/Hide all/);
      await m.getByTestId('callouts-toggle-all').tap();
      await expect(balloons(m)).toHaveCount(0);
      await settle(m);
      const iso = await camera(m);
      expect(iso.dir[0]).toBeGreaterThan(0.4);
      expect(iso.dir[1]).toBeLessThan(-0.4);
      expect(iso.dir[2]).toBeGreaterThan(0.3);
      await expect(m.getByTestId('callouts-toggle-all')).toHaveText(/Show all/);
      await m.getByTestId('callouts-toggle-all').tap();
      await expect(balloons(m)).toHaveCount(3);

      // The notepad: folded on a phone; "Notes" opens it.
      await expect(m.getByTestId('notepad-text')).toHaveCount(0);
      await m.getByTestId('notepad-toggle').tap();
      await expect(m.getByTestId('notepad-text')).toHaveText('Material 6061-T6\nDeburr all edges\nQty 12');

      // Saved views (V-7).
      await m.getByTestId('views-toggle').tap();
      await m.getByTestId('views-item-0').tap();
      await expect(m.getByTestId('views-item-0')).toHaveCount(0);
      await phone.close();
    });

    test('the machinist can add and edit a callout too; the desktop notepad shows and hides', async ({ page, isMobile }) => {
      test.skip(isMobile, 'desktop');
      test.setTimeout(150_000);
      const { link } = await authorFlange(page, target.url());
      await page.goto(link);
      await page.reload();
      await page.waitForSelector('html[data-ready=true]');
      await expect(page.getByTestId('callout-strip')).toBeVisible({ timeout: 40_000 });
      await expect(page.getByTestId('notepad-text')).toBeVisible();
      await page.getByTestId('notepad-toggle').click();
      await expect(page.getByTestId('notepad-text')).toHaveCount(0);

      // Add one: a measurement, then Add callout.
      await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
      await page.getByTestId('tool-box').click();
      await page.getByTestId('add-callout').click();
      await page.getByTestId('callout-note').fill('Check overall size');
      await page.getByTestId('callout-done').click();
      await expect(page.getByTestId('callout-card-4')).toContainText('Added by machinist');
      await expect(page.getByTestId('callout-card-4')).toContainText('100.000 × 100.000 × 12.000 mm');
      // Edit one of the author's.
      await page.getByTestId('card-edit-2').click();
      await page.getByTestId('callout-note').fill('Outside edge: break sharp corner');
      await page.getByTestId('callout-done').click();
      await expect(page.getByTestId('callout-card-2')).toContainText('break sharp corner');
    });
  });
}
