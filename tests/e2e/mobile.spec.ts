import { camera, canvasCenter, expect, openApp, sameDir, settle, STEP_FILE, targets, test } from './fixtures';

/** Phone-only checks: touch gestures through CDP (Chromium), bottom sheet and touch-target sizes. */
for (const target of targets) {
  test.describe(`${target.name} build on a phone`, () => {
    test.beforeEach(({ isMobile, browserName }) => {
      test.skip(!isMobile || browserName !== 'chromium', 'phone project only');
    });

    test('one finger orbits, two fingers pinch-zoom', async ({ page, context }) => {
      await openApp(page, target.url());
      await settle(page);
      const cdp = await context.newCDPSession(page);
      const c = await canvasCenter(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });

      const start = await camera(page);
      await touch('touchStart', [c]);
      for (let i = 1; i <= 10; i++) await touch('touchMove', [{ x: c.x + i * 12, y: c.y + i * 3 }]);
      await touch('touchEnd', []);
      await settle(page);
      const orbited = await camera(page);
      expect(sameDir(start, orbited)).toBe(false);

      // Pinch outwards = zoom in.
      await touch('touchStart', [
        { x: c.x - 30, y: c.y },
        { x: c.x + 30, y: c.y },
      ]);
      for (let i = 1; i <= 10; i++) {
        await touch('touchMove', [
          { x: c.x - 30 - i * 8, y: c.y },
          { x: c.x + 30 + i * 8, y: c.y },
        ]);
      }
      await touch('touchEnd', []);
      await settle(page);
      expect((await camera(page)).dist).toBeLessThan(orbited.dist * 0.9);
    });

    test('buttons are at least 48 px and the files sheet opens', async ({ page }) => {
      await openApp(page, target.url());
      for (const id of ['open-files', 'fit-view', 'reset-view', 'files-toggle']) {
        const b = (await page.getByTestId(id).boundingBox())!;
        expect(b.height, id).toBeGreaterThanOrEqual(48);
        expect(b.width, id).toBeGreaterThanOrEqual(48);
      }
      await page.getByTestId('file-input').setInputFiles(STEP_FILE);
      await expect(page.getByTestId('files-toggle')).toHaveText(/Files \(1\)/);
      await expect(page.getByTestId('file-name')).toBeVisible(); // sheet opens on add
      await page.getByTestId('files-toggle').click();
      await expect(page.getByTestId('file-name')).toBeHidden();
    });
  });
}
