/**
 * Zero point (user request): coordinates are measured from the part's box corner by default; the
 * author can zero on a corner, a hole or circle centre, a face centre, where two edges meet, or
 * another box corner. It travels with the part. The S Pen's side button deselects everything.
 */
import type { Page } from '@playwright/test';
import { expect, findPick, openApp, openSample, settle, targets, test } from './fixtures';

const tap = async (page: Page, p: { x: number; y: number }, isMobile: boolean) => (isMobile ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
const loaded = (page: Page) => expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
/** Where a model point is on screen. */
const screenOf = (page: Page, p: [number, number, number]) =>
  page.evaluate((p) => {
    const v = (globalThis as any).__csvViewer;
    const q = v.active.position.clone().set(...p).project(v.active);
    const r = v.container.getBoundingClientRect();
    return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
  }, p);

for (const target of targets) {
  test.describe(`${target.name} build · zero point`, () => {
    test('default zero is the box corner; zero on a corner; the machinist reads the same numbers', async ({ page, context, isMobile }) => {
      test.setTimeout(90_000);
      await openApp(page, target.url());
      await openSample(page, 'rounded_plate_mm.step');
      await loaded(page);
      // One origin on screen, ever: the zero marker, and no second set of axes by the grid.
      const visibleTriads = () =>
        page.evaluate(() => {
          let n = 0;
          (globalThis as any).__csvViewer.scene.traverseVisible((o: any) => {
            if (o.name === 'axis-triad' || o.name === 'zero-marker') n++;
          });
          return n;
        });
      await expect.poll(visibleTriads).toBe(1);
      // Default: the box corner at X, Y, Z min (−30, −20, 0): the top face centre reads (30, 20, 10).
      await page.getByTestId('callouts-panel-toggle').click();
      await expect(page.getByTestId('zero-label')).toContainText('Box corner (X min, Y min, Z min) (default)');
      // Zero tool: tap the top face; its centre becomes the zero.
      await page.getByTestId('zero-pick').click();
      await expect(page.getByTestId('tool-zero')).toHaveAttribute('aria-pressed', 'true');
      await page.getByTestId('author-panel-close').click();
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('top'));
      await settle(page);
      await tap(page, await screenOf(page, [10, 5, 10]), isMobile);
      await expect(page.getByTestId('result-title')).toHaveText('Zero here: face centre');
      await page.getByTestId('set-zero').click();
      await expect(page.getByTestId('tool-smart')).toHaveAttribute('aria-pressed', 'true');
      // A corner of the top face now reads from the face centre: (30, −20, 0).
      const corner = (await findPick(page, 'vertex', null, isMobile ? 'touch' : 'mouse'))!;
      await tap(page, corner, isMobile);
      await expect(page.getByTestId('result-title')).toHaveText('Corner');
      await expect(page.getByTestId('result-value')).toHaveText(/^\((-?25\.000|-?30\.000), (-?15\.000|-?20\.000), 0\.000\) mm$/);
      // It travels with the part; no Zero tool in Machinist View.
      await page.getByTestId('share-open').click();
      await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 20_000 });
      const link = await page.getByTestId('share-link').inputValue();
      const m = await context.newPage();
      await m.goto(link);
      await loaded(m);
      await expect(m.getByTestId('tool-zero')).toHaveCount(0);
      expect(await m.evaluate(() => (globalThis as any).__csvViewer.scene.getObjectByName('zero-marker')?.visible)).toBe(true);
      const mc = (await findPick(m, 'vertex', null, isMobile ? 'touch' : 'mouse'))!;
      await tap(m, mc, isMobile);
      await expect(m.getByTestId('result-value')).toHaveText(/ 0\.000\) mm$/); // z from the top face
    });

    test('zero where two straight edges meet, and back to a box corner', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'rounded_plate_mm.step');
      await loaded(page);
      await page.getByTestId('tool-zero').click();
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('top'));
      await settle(page);
      // The top edge along X at y = −20, and the one along Y at x = 30 (away from the corner radii).
      await tap(page, await screenOf(page, [0, -20, 10]), isMobile);
      await expect(page.getByTestId('result-prompt')).toHaveText('Tap a second straight edge: zero where they meet');
      await tap(page, await screenOf(page, [30, 0, 10]), isMobile);
      await expect(page.getByTestId('result-title')).toHaveText('Zero here: where two edges meet');
      await page.getByTestId('set-zero').click();
      await page.getByTestId('callouts-panel-toggle').click();
      await expect(page.getByTestId('zero-label')).toContainText('Where two edges meet · (30.000, -20.000, 10.000) mm in the model');
      await page.getByTestId('zero-box').selectOption({ label: 'Box centre' });
      await expect(page.getByTestId('zero-label')).toContainText('Box centre · (0.000, 0.000, 5.000) mm');
    });

    test('the S Pen side button deselects everything', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'rounded_plate_mm.step');
      await loaded(page);
      const corner = (await findPick(page, 'vertex', null, isMobile ? 'touch' : 'mouse'))!;
      await tap(page, corner, isMobile);
      await expect(page.getByTestId('result-card')).toBeVisible();
      await page.evaluate(
        ([x, y]) => {
          for (const type of ['pointerdown', 'pointerup'])
            document
              .querySelector('[data-testid=viewer]')!
              .dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'pen', button: 2, buttons: type === 'pointerdown' ? 2 : 0, clientX: x, clientY: y, bubbles: true }));
        },
        [corner.x, corner.y],
      );
      await expect(page.getByTestId('result-card')).toHaveCount(0);
      // Hovering (not touching) with the button held: deselects too.
      await tap(page, corner, isMobile);
      await expect(page.getByTestId('result-card')).toBeVisible();
      await page.evaluate(
        ([x, y]) =>
          document
            .querySelector('[data-testid=viewer]')!
            .dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'pen', button: -1, buttons: 2, clientX: x, clientY: y, bubbles: true })),
        [corner.x, corner.y],
      );
      await expect(page.getByTestId('result-card')).toHaveCount(0);
    });

    test('S Pen button from a distance: a media button (from Air actions) deselects', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'rounded_plate_mm.step');
      await loaded(page);
      await page.getByTestId('display-toggle').click();
      await page.getByTestId('device-pen-remote').check();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.penRemote)).toMatch(/on|waiting/);
      await page.getByTestId('display-toggle').click();
      const corner = (await findPick(page, 'vertex', null, isMobile ? 'touch' : 'mouse'))!;
      await tap(page, corner, isMobile);
      await expect(page.getByTestId('result-card')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaPlayPause', bubbles: true })));
      await expect(page.getByTestId('result-card')).toHaveCount(0);
      // Off: media buttons are left alone.
      await page.getByTestId('display-toggle').click();
      await page.getByTestId('device-pen-remote').uncheck();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.penRemote ?? 'off')).toBe('off');
    });
  });
}
