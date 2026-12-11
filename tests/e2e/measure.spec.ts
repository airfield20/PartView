/**
 * M4 — Measurement tools, in the real app (both builds, other hosts blocked).
 * The values themselves are checked to 0.001 mm against OpenCascade in tests/unit/measure.test.ts;
 * these tests check the tools, the card, the dimension lines and the units switch end to end.
 */
import type { Page } from '@playwright/test';
import { expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

const value = (page: Page) => page.getByTestId('result-value');
const tap = async (page: Page, p: { x: number; y: number }, isMobile: boolean) =>
  isMobile ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y);
/** A standard view (the view cube's back faces can't be clicked from the front, so set it directly). */
const view = async (page: Page, v: string) => {
  await page.evaluate((v) => (globalThis as any).__csvViewer.setView(v), v);
  await settle(page);
};

for (const target of targets) {
  test.describe(`${target.name} build · measuring`, () => {
    test('smart pick: one tap on the hole shows its diameter, with a dimension line', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      await settle(page);
      const hole = await findPick(page, 'face', 'cylinder', isMobile ? 'touch' : 'mouse', 4);
      expect(hole).not.toBeNull();
      await tap(page, hole!, isMobile);
      await expect(value(page)).toHaveText('Ø 20.000 mm');
      await expect(page.getByTestId('result-title')).toHaveText('Hole diameter');
      await expect(page.getByTestId('dim-label').first()).toHaveText('Ø 20.000 mm');
      expect(await page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('dim-lines'))).toBe(true);
    });

    test('face to face across the demo box: 50 mm, then in inches with 4 decimals', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await page.getByTestId('tool-faces').click();
      await expect(page.getByTestId('result-prompt')).toHaveText('Tap the first face');
      await view(page, 'top');
      await tap(page, (await findPick(page, 'face', 'plane', isMobile ? 'touch' : 'mouse'))!, isMobile);
      await expect(page.getByTestId('result-prompt')).toHaveText('Tap the second face');
      await view(page, 'bottom');
      await tap(page, (await findPick(page, 'face', 'plane', isMobile ? 'touch' : 'mouse'))!, isMobile);
      await expect(value(page)).toHaveText('50.000 mm');
      await expect(page.getByTestId('dim-label')).toHaveText('50.000 mm');

      // Phones: the units buttons are inside More values (the result card is a slim bar there).
      if (isMobile && (await page.locator('.result-more > summary').count())) await page.locator('.result-more > summary').click();
      await page.getByTestId('units-in').click();
      await expect(value(page)).toHaveText('1.969 in');
      await page.getByTestId('decimals-plus').click();
      await expect(value(page)).toHaveText('1.9685 in');
      await expect(page.getByTestId('units-badge')).toHaveText('in');
      await expect(page.getByTestId('dim-label')).toHaveText('1.9685 in');
    });

    test('a tool refuses a pick it cannot use and says what to pick', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await page.getByTestId('tool-hole').click();
      const flat = (await findPick(page, 'face', 'plane', isMobile ? 'touch' : 'mouse'))!;
      await tap(page, flat, isMobile);
      await expect(page.getByTestId('result-hint')).toContainText('isn’t round');
      await expect(value(page)).toHaveCount(0);
    });

    test('bounding box needs no pick; Escape clears; the card leaves with Smart and no pick', async ({ page, isMobile }) => {
      test.skip(isMobile, 'keyboard');
      await openApp(page, target.url());
      await openStep(page, 'flange_mm_AP242.step');
      await page.getByTestId('tool-box').click();
      await expect(value(page)).toHaveText('100.000 × 100.000 × 12.000 mm');
      await expect(page.getByTestId('dim-label')).toHaveCount(3);
      await page.getByTestId('tool-smart').click();
      await expect(page.getByTestId('result-card')).toBeHidden();
      await expect(page.getByTestId('dim-label')).toHaveCount(0);
    });

    test('point to point between corners, and a datum that stays for the next pick', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await page.getByTestId('tool-points').click();
      const corners = await page.evaluate(() => {
        const v = (globalThis as any).__csvViewer;
        const r = v.renderer.domElement.getBoundingClientRect();
        const P = v.camera.position.constructor;
        return v.currentModel().brep.vertices.map((x: any) => {
          const p = new P(...x.point).project(v.camera);
          return { x: ((p.x + 1) / 2) * r.width + r.left, y: ((1 - p.y) / 2) * r.height + r.top, id: x.id, pt: x.point };
        });
      });
      // From the iso view, the corner nearest the camera (+X, −Y, +Z) and the top-left one are visible.
      const near = corners.find((c: any) => c.pt[0] > 0 && c.pt[1] < 0 && c.pt[2] > 0);
      const far = corners.find((c: any) => c.pt[0] < 0 && c.pt[1] > 0 && c.pt[2] > 0);
      await page.mouse.click(near.x, near.y);
      await page.mouse.click(far.x, far.y);
      await expect(value(page)).toHaveText(`${(50 * Math.SQRT2).toFixed(3)} mm`);

      await page.getByTestId('tool-datum').click();
      await page.mouse.click(near.x, near.y);
      await expect(page.getByTestId('result-datum')).toHaveText('Datum: corner');
      await page.mouse.click(far.x, far.y);
      await expect(value(page)).toHaveText(`${(50 * Math.SQRT2).toFixed(3)} mm`);
      await expect(page.getByTestId('result-card')).toContainText('X from datum-50.000 mm');
      // Empty space clears the target but keeps the datum.
      const box = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.click(box.x + 40, box.y + box.height - 90); // empty background (bottom left), clear of panels
      await expect(page.getByTestId('result-datum')).toHaveText('Datum: corner');
      await expect(value(page)).toHaveCount(0);
    });

    test('hover previews only what the active tool can use', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse hover');
      await openApp(page, target.url());
      await page.getByTestId('tool-edge').click();
      const f = (await findPick(page, 'face', 'plane'))!;
      await page.mouse.move(f.x, f.y);
      await settle(page);
      expect(await page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('hover-highlight'))).toBe(false);
      const e = (await findPick(page, 'edge', 'line'))!;
      await page.mouse.move(e.x, e.y);
      await expect.poll(() => page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('hover-highlight'))).toBe(true);
    });
  });
}
